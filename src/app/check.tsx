// "Check bill": one image (shared, camera or gallery) -> read on the phone for free -> edit -> add.
// "Scan with AI" sends the image + the text the phone read to the AI for items, SST or a screenshot list.
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Image, Pressable, Text, TextInput, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as repo from '../db/repo';
import { aiReady, loadAiConfig, providerName, type AiConfig } from '../services/ai';
import { aiExtract, existingFor, keepImage, prepareImage, readOnPhone, saveReceiptFor, type AiRead, type PhoneRead, type Prepared } from '../services/scan';
import { takeCheck, type CheckOrigin } from '../services/checkSession';
import { imageKey } from '../lib/aiUsage';
import { notAutoAddedBecause, sureEnough } from '../lib/billFinder';
import { checkReceipt, findDuplicate, type DraftTxn, type Extract } from '../lib/ocr';
import { formatMoney, parseAmount, toCents } from '../lib/money';
import { planReceiptSplit, type AssignItem } from '../lib/receiptAssign';
import { ME, recordsFor, type Who } from '../lib/split';
import { listPeople, saveSplit, type Person } from '../services/splits';
import { AssignItems } from '../ui/AssignItems';
import { normaliseDate, today } from '../lib/dates';
import { merchantKey } from '../lib/merchant';
import { Banner, Button, Card, Empty, Label, Muted, ProgressBar, Screen, Segmented, Title, styles as s } from '../ui/components';
import { AmountField } from '../ui/AmountKeypad';
import { DateField } from '../ui/DateSheet';
import { AccountChips } from '../ui/pickers';
import { CategoryGrid } from '../ui/CategoryGrid';
import { loadLookups, type Lookups } from '../ui/hooks';
import { goBack } from '../ui/nav';
import { colors, space } from '../ui/theme';
import { useSaveGuard } from '../ui/useSaveGuard';

type Phase = 'reading' | 'ready' | 'ai' | 'saved' | 'empty';

export default function CheckBill() {
  const db = useSQLiteContext();
  const router = useRouter();
  const started = useRef(false);
  const [phase, setPhase] = useState<Phase>('reading');
  const [origin, setOrigin] = useState<CheckOrigin>('gallery');
  const [cfg, setCfg] = useState<AiConfig | null>(null);
  const [lk, setLk] = useState<Lookups | null>(null);
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [phone, setPhone] = useState<PhoneRead | null>(null);
  const [ai, setAi] = useState<AiRead | null>(null);
  const [aiError, setAiError] = useState<string | null>(null);
  const [pick, setPick] = useState<boolean[]>([]); // screenshot rows to add
  const [dupRows, setDupRows] = useState<boolean[]>([]);
  const [saved, setSaved] = useState<{ ids: string[]; label: string; auto: boolean } | null>(null);
  const [autoSkip, setAutoSkip] = useState<string | null>(null);
  // Assign the items (AI receipts): editable rows and who had each one.
  const [items, setItems] = useState<AssignItem[]>([]);
  const [picks, setPicks] = useState<Record<string, Who[]>>({});
  const [people, setPeople] = useState<Person[]>([]);
  const [keepPhoto, setKeepPhoto] = useState(true);
  const [splitNote, setSplitNote] = useState<string | null>(null);

  // Form
  const [type, setType] = useState<'expense' | 'income'>('expense');
  const [amount, setAmount] = useState('');
  const [merchant, setMerchant] = useState('');
  const [date, setDate] = useState(today());
  const [time, setTime] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const fill = (d: DraftTxn) => {
    setType(d.type);
    setAmount(d.amount ? (d.amount / 100).toFixed(2) : '');
    setMerchant(d.merchant === 'Receipt' ? '' : d.merchant);
    setDate(d.date);
    setTime(d.time);
    setCategory(d.categoryId);
    setNote(d.note);
  };

  /** Saves one bill. Returns the transaction id, or null if not saved. */
  const saveOne = async (p: Prepared | null, r: PhoneRead | null, aiRead: AiRead | null, d: DraftTxn & { accountId: string }) => {
    const imageUri = p && keepPhoto ? keepImage(p.uri) : null;
    const receiptId = await saveReceiptFor(db, imageUri, aiRead ? editedExtract(aiRead.extract) : null, r?.ocr?.text ?? null, d.amount);
    const id = await repo.saveTransaction(db, {
      type: d.type,
      amount: d.amount,
      account_id: d.accountId,
      to_account_id: null,
      category_id: d.categoryId,
      date: d.date,
      time: d.time,
      merchant: d.merchant,
      note: d.note,
      source: aiRead ? (aiRead.extract.kind === 'screenshot' ? 'screenshot' : 'receipt') : 'receipt',
      receipt_id: receiptId,
    });
    await repo.setSetting(db, 'last_account', d.accountId);
    return id;
  };

  /** The AI's receipt with the rows as edited on screen. */
  const editedExtract = (x: Extract): Extract =>
    x.kind === 'receipt' && items.length ? { ...x, items: items.map((i) => ({ name: i.name.trim() || 'Item', qty: i.qty, amount: i.amount / 100 })) } : x;

  /** The phone couldn't read this image: offer AI instead of spending AI credit unasked. */
  const askAi = (c: AiConfig, p: Prepared, r: PhoneRead) =>
    Alert.alert(
      'Read it with AI?',
      r.bill?.looksLikeList
        ? "This looks like a list of transactions. The phone can't read each row, but AI can."
        : "The phone couldn't find a total in this image. AI can try to read it.",
      [
        { text: 'Not now', style: 'cancel' },
        { text: `Use AI (${providerName(c.provider)})`, onPress: () => void runAi(c, p, r) },
      ],
    );

  const runAi = async (c: AiConfig, p: Prepared, r: PhoneRead | null, fresh = false) => {
    setPhase('ai');
    setAiError(null);
    try {
      const res = await aiExtract(db, c, p, r?.ocr?.text ?? null, 'auto', fresh);
      setAi(res);
      if (res.extract.kind === 'receipt' && res.drafts[0]) fill(res.drafts[0]);
      if (res.extract.kind === 'receipt') {
        setItems(res.extract.items.map((it, n) => ({ id: `i${n}`, name: it.name, qty: it.qty, amount: toCents(it.amount) })));
        setPicks({});
      }
      if (res.extract.kind === 'screenshot') {
        const existing = await existingFor(db, res.drafts);
        const dups = res.drafts.map((d) => !!findDuplicate(d, existing));
        setDupRows(dups);
        setPick(dups.map((x) => !x));
      }
    } catch (e) {
      setAiError((e as Error).message);
    }
    setPhase('ready');
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    (async () => {
      const job = takeCheck();
      if (!job) return setPhase('empty');
      setOrigin(job.origin);
      const [c, lookups, last, ppl] = await Promise.all([loadAiConfig(db), loadLookups(db), repo.getSetting(db, 'last_account'), listPeople(db)]);
      setPeople(ppl);
      setCfg(c);
      setLk(lookups);
      const open = lookups.accounts.filter((a) => !a.archived);
      setAccount(open.find((a) => a.id === last)?.id ?? open[0]?.id ?? null);
      let p: Prepared;
      try {
        p = await prepareImage(job.image.uri, job.image.width, job.image.height);
      } catch (e) {
        setPhone({ ocr: null, bill: null, draft: null, known: false, error: (e as Error).message });
        return setPhase('ready');
      }
      setPrepared(p);
      const r = await readOnPhone(db, p);
      setPhone(r);
      if (r.draft) fill(r.draft);
      // AI already read this same image earlier: load that saved read (free, instant) instead of asking again.
      if (await repo.getAiCache(db, imageKey(p.base64, 'auto')).catch(() => null)) {
        setPhase('ready');
        return runAi(c, p, r);
      }
      const canAi = !aiReady(c) && c.shareMode !== 'ocr';
      // AI straight away: "Always AI", or this build can't read on the phone (Expo Go / browser).
      if (canAi && (c.shareMode === 'always' || !r.ocr)) {
        setPhase('ready');
        return runAi(c, p, r);
      }
      // The phone read it but found no single bill (a transaction list, or no total): ask before using AI.
      if (canAi && !(r.draft && r.bill?.total && !r.bill.looksLikeList)) {
        setPhase('ready');
        return askAi(c, p, r);
      }
      // "Add automatically when sure" (shared images only).
      if (job.origin === 'share' && c.autoAdd && r.bill && r.draft && sureEnough(r.bill, r.known) && open.length) {
        const accId = open.find((a) => a.id === last)?.id ?? open[0].id;
        // Never auto-add a bill that is already saved (the same receipt shared twice): show the card instead.
        const dup = findDuplicate(r.draft, await existingFor(db, [r.draft]));
        if (dup) {
          const t = await repo.getTransaction(db, dup);
          setAutoSkip(`Not added automatically: you already have ${t?.merchant || 'this bill'} ${formatMoney(t?.amount ?? r.draft.amount)} on ${t?.date ?? r.draft.date}.`);
          return setPhase('ready');
        }
        const id = await saveOne(p, r, null, { ...r.draft, accountId: accId });
        if (id) {
          setSaved({ ids: [id], label: `${formatMoney(r.draft.amount)} · ${r.draft.merchant}`, auto: true });
          return setPhase('saved');
        }
      }
      setPhase('ready');
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [db]);



  const formDraft = (): (DraftTxn & { accountId: string }) | null => {
    const cents = parseAmount(amount);
    const d = normaliseDate(date);
    if (!cents) return Alert.alert('Amount', 'Enter an amount above 0.'), null;
    if (!d) return Alert.alert('Date', 'Use the format YYYY-MM-DD.'), null;
    if (!account) return Alert.alert('Account', 'Choose an account (add one in More → Accounts).'), null;
    const m = merchant.trim() || 'Receipt';
    return { type, amount: cents, date: d, time, merchant: m, merchantKey: merchantKey(m), categoryId: category, note, method: null, accountId: account };
  };

  // Add, Add rows and Save for later run one at a time: a quick double tap must not save the bill twice.
  // After a save the form is replaced by the "Added" card, so the guard stays on until Undo brings the form back.
  const saving = useSaveGuard();

  const addBill = saving.wrap(async (): Promise<boolean> => {
    const d = formDraft();
    if (!d) return false;
    // Items given to friends: check the split adds up before saving anything.
    const plan = ai?.extract.kind === 'receipt' && d.type === 'expense' && items.length ? planReceiptSplit(items, picks, d.amount) : null;
    if (plan?.needed && plan.result?.error) {
      Alert.alert('Check the items', plan.result.error);
      return false;
    }
    const dup = findDuplicate(d, await existingFor(db, [d]));
    if (dup) {
      const t = await repo.getTransaction(db, dup);
      const addAnyway = await new Promise<boolean>((resolve) =>
        Alert.alert(
          'Already added?',
          `You have ${t?.merchant || 'a transaction'} ${formatMoney(t?.amount ?? d.amount)} on ${t?.date ?? d.date}. Add this one too?`,
          [
            { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
            { text: 'Add anyway', onPress: () => resolve(true) },
          ],
          { cancelable: true, onDismiss: () => resolve(false) },
        ),
      );
      if (!addAnyway) return false;
    }
    const id = await saveOne(prepared, phone, ai, d);
    setSplitNote(null);
    if (plan?.needed && plan.result) {
      const txn = await repo.getTransaction(db, id);
      if (txn) {
        const names: Record<Who, string> = { [ME]: 'Me', ...Object.fromEntries(people.map((x) => [x.id, x.name])) };
        await saveSplit(db, { txn, title: d.merchant, mode: 'item', payer: ME, shares: plan.result.shares, itemsByPerson: plan.itemsByPerson, names });
        const rec = recordsFor(d.amount, plan.result.shares, ME);
        const owed = rec.debts.filter((x) => x.direction === 'owed_to_me');
        const who = owed.map((x) => `${names[x.person]} ${formatMoney(x.amount)}`).join(', ');
        setSplitNote(`Owed to you: ${who}.${rec.myExpense ? ` Your share ${formatMoney(rec.myExpense)} stays in spending.` : ''}`);
      }
    }
    setSaved({ ids: [id], label: `${formatMoney(d.amount)} · ${d.merchant}`, auto: false });
    setPhase('saved');
    return true;
  });

  const addRows = saving.wrap(async (): Promise<boolean> => {
    if (!ai || !account) {
      Alert.alert('Account', 'Choose an account first.');
      return false;
    }
    const rows = ai.drafts.filter((_, i) => pick[i]);
    if (!rows.length) {
      Alert.alert('Nothing ticked', 'Tick the rows to add.');
      return false;
    }
    const ids: string[] = [];
    // One saved image for the whole screenshot, linked to every row taken from it.
    const imageUri = prepared ? keepImage(prepared.uri) : null;
    const receiptId = imageUri ? await saveReceiptFor(db, imageUri, ai.extract, null, 0) : null;
    for (const d of rows) {
      ids.push(
        await repo.saveTransaction(db, {
          type: d.type, amount: d.amount, account_id: account, to_account_id: null, category_id: d.categoryId,
          date: d.date, time: d.time, merchant: d.merchant, note: d.method, source: 'screenshot', receipt_id: receiptId,
        }),
      );
    }
    await repo.setSetting(db, 'last_account', account);
    setSaved({ ids, label: `${rows.length} transaction${rows.length > 1 ? 's' : ''}`, auto: false });
    setPhase('saved');
    return true;
  });

  const later = saving.wrap(async (): Promise<boolean> => {
    const drafts = ai?.extract.kind === 'screenshot' ? ai.drafts.filter((_, i) => pick[i]) : [formDraftLoose()];
    const imageUri = prepared ? keepImage(prepared.uri) : null;
    const receiptId = imageUri ? await saveReceiptFor(db, imageUri, ai ? editedExtract(ai.extract) : null, phone?.ocr?.text ?? null, drafts[0]?.amount ?? 0) : null;
    const existing = await existingFor(db, drafts);
    await repo.addSuggestions(
      db,
      ai?.extract.kind ?? 'receipt',
      drafts.map((d) => ({ payload: { ...d, accountId: account, receiptId, warning: ai?.warning ?? phone?.bill?.notes.join(' ') ?? null }, duplicateOf: findDuplicate(d, existing) })),
      imageUri,
    );
    router.replace('/review');
    return true;
  });

  /** The form as a draft without validation (for "Save for later"). */
  const formDraftLoose = (): DraftTxn => {
    const m = merchant.trim() || 'Receipt';
    return { type, amount: parseAmount(amount) ?? 0, date: normaliseDate(date) ?? today(), time, merchant: m, merchantKey: merchantKey(m), categoryId: category, note, method: null };
  };

  const undo = async () => {
    if (!saved) return;
    for (const id of saved.ids) await repo.deleteTransaction(db, id);
    setSaved(null);
    setPhase('ready');
    saving.release(); // the form is back: it can be added again
  };

  if (phase === 'empty') return <Screen><Empty icon="image-outline" text="No image to check. Share a receipt to PocketDuck, or use the Scan tab." /></Screen>;
  if (!lk || !cfg)
    return (
      <Screen>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, marginBottom: space.sm }}>Opening the image…</Text>
        <ProgressBar value={0.1} label="Opening the image" />
      </Screen>
    );

  const canAi = cfg.shareMode !== 'ocr';
  const aiNotReady = aiReady(cfg);
  const isList = ai?.extract.kind === 'screenshot';
  const receipt = ai?.extract.kind === 'receipt' ? ai.extract : null;

  return (
    <Screen>
      {prepared ? <Image source={{ uri: prepared.uri }} style={{ width: '100%', height: 220, borderRadius: 12, marginBottom: space.md, backgroundColor: colors.line }} resizeMode="contain" /> : null}

      {phase === 'saved' && saved ? (
        <Card style={{ alignItems: 'center' }}>
          <Title>{saved.auto ? 'Added automatically' : 'Added'}</Title>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: '700', marginBottom: space.md }}>{saved.label}</Text>
          {splitNote ? <Muted style={{ textAlign: 'center', marginTop: -space.sm, marginBottom: space.md }}>{splitNote} See More → Split & debts.</Muted> : null}
          <View style={{ flexDirection: 'row', gap: space.sm, alignSelf: 'stretch' }}>
            {splitNote ? null : <Button title="Undo" icon="arrow-undo" kind="secondary" style={{ flex: 1 }} onPress={undo} />}
            <Button title="Done" icon="checkmark" style={{ flex: 1 }} onPress={() => goBack(router)} />
          </View>
          {saved.ids.length === 1 && type === 'expense' && !splitNote ? (
            <Button
              title="Split this bill"
              icon="people-outline"
              kind="ghost"
              style={{ alignSelf: 'stretch', marginTop: space.sm }}
              onPress={() => router.replace({ pathname: '/split', params: { txn: saved.ids[0] } })}
            />
          ) : null}
        </Card>
      ) : (
        <>
          {phase === 'reading' || phase === 'ai' ? (
            <View style={{ marginBottom: space.md }} accessibilityLiveRegion="polite">
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, marginBottom: space.sm }}>
                <ActivityIndicator size="small" color={colors.primary} />
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15, flex: 1 }}>
                  {phase === 'reading' ? 'Reading text on your phone…' : `Asking ${providerName(cfg.provider)}…`}
                </Text>
                <Muted>{phase === 'reading' ? 'Step 1 of 2' : 'Step 2 of 2'}</Muted>
              </View>
              <ProgressBar value={phase === 'reading' ? 0.4 : 0.8} label={phase === 'reading' ? 'Reading text' : 'Asking AI'} />
              {phase === 'ai' ? <Muted style={{ marginTop: space.sm, fontSize: 12 }}>Usually 3–10 seconds.</Muted> : null}
            </View>
          ) : null}
          {phase !== 'reading' && phone && !phone.ocr && !ai ? (
            <Banner kind="warn" text={phone.error ?? 'Reading on the phone needs the PocketDuck app build (not Expo Go or the browser). Use "Scan with AI", or type it in.'} />
          ) : null}
          {phone?.ocr && phone.error && !ai ? <Banner kind="warn" text={phone.error} /> : null}
          {!ai && phone?.bill ? (
            phone.bill.confidence === 'high' ? <Banner text="Read on your phone — looks right." /> : phone.bill.notes.map((n) => <Banner key={n} kind="warn" text={n} />)
          ) : null}
          {phase === 'ready' && !ai && origin === 'share' && cfg?.autoAdd && phone?.bill && !phone.bill.looksLikeList && (autoSkip || notAutoAddedBecause(phone.bill, phone.known)) ? (
            <Banner text={(autoSkip ?? notAutoAddedBecause(phone.bill, phone.known))!} />
          ) : null}
          {ai?.cached ? <Banner text={`Saved AI read of this image${ai.provider ? ` (${providerName(ai.provider)})` : ''}. No AI used this time. Tap Retry to read it again.`} /> : null}
          {ai?.switchNote ? <Banner text={ai.switchNote} /> : null}
          {ai?.warning ? <Banner kind="warn" text={ai.warning} /> : null}
          {aiError ? <Banner kind="warn" text={aiError} /> : null}

          {isList && ai ? (
            <Card>
              <Title>{ai.drafts.length} transactions found</Title>
              {ai.drafts.map((d, i) => (
                <Pressable key={i} onPress={() => setPick(pick.map((v, j) => (j === i ? !v : v)))} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.line }}>
                  <Text style={{ fontSize: 18, color: pick[i] ? colors.primary : colors.faint }}>{pick[i] ? '☑' : '☐'}</Text>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={s.rowTitle} numberOfLines={1}>{d.merchant}</Text>
                    <Muted>{d.date}{d.time ? ` ${d.time}` : ''}{d.categoryId ? ` · ${lk.category.get(d.categoryId)?.name ?? ''}` : ''}{dupRows[i] ? ' · probably already added' : ''}</Muted>
                  </View>
                  <Text style={{ fontWeight: '700', color: d.type === 'income' ? colors.income : colors.text }}>{d.type === 'income' ? '+' : '-'}{formatMoney(d.amount)}</Text>
                </Pressable>
              ))}
              <Label>Account</Label>
              <AccountChips accounts={lk.accounts} value={account} onChange={setAccount} />
              <Button title={`Add ${pick.filter(Boolean).length} transactions?`} icon="checkmark" onPress={addRows} />
              {cfg && prepared ? <Button title="Retry" icon="refresh" kind="secondary" onPress={() => runAi(cfg, prepared, phone, true)} disabled={phase !== 'ready'} style={{ marginTop: space.sm }} /> : null}
            </Card>
          ) : (
            <Card>
              <Segmented value={type} onChange={setType} options={[{ value: 'expense', label: 'Expense' }, { value: 'income', label: 'Income' }]} />
              <AmountField label="Amount (RM)" value={amount} onChange={setAmount} big />
              <DateField label="Date" value={date} onChange={setDate} />
              <Label>Shop</Label>
              <TextInput value={merchant} onChangeText={setMerchant} placeholder="Shop name" placeholderTextColor={colors.faint} style={[s.input, { marginBottom: space.md }]} />
              <Label>Category</Label>
              <CategoryGrid categories={lk.categories} kind={type} value={category} onChange={setCategory} />
              <Label>Paid from</Label>
              <AccountChips accounts={lk.accounts} value={account} onChange={setAccount} />
              {receipt ? (
                <View style={{ marginTop: space.sm, marginBottom: space.md }}>
                  <AssignItems
                    items={items}
                    onItems={setItems}
                    picks={picks}
                    onPicks={setPicks}
                    people={people}
                    onAddPerson={(x) => setPeople((ps) => [x, ...ps])}
                    keepPhoto={keepPhoto}
                    onKeepPhoto={setKeepPhoto}
                    extras={(
                      [
                        ['Subtotal', receipt.subtotal],
                        ['Service charge', receipt.service_charge],
                        ['SST', receipt.tax],
                        ['Discount', receipt.discount ? -receipt.discount : null],
                      ] as [string, number | null][]
                    )
                      .filter(([, v]) => v !== null && v !== 0)
                      .map(([label, v]) => ({ label, amount: toCents(v as number) }))}
                    warning={checkReceipt({ ...(editedExtract(receipt) as typeof receipt), total: (parseAmount(amount) ?? 0) / 100 }).message}
                  />
                </View>
              ) : null}
              {ai && !receipt ? <Text style={{ color: colors.text, fontWeight: '700', marginBottom: space.md }}>Add this as a bill?</Text> : null}
              <Button title={receipt ? 'Use this receipt' : 'Add as bill'} icon="checkmark" onPress={addBill} disabled={phase !== 'ready'} />
              {receipt && cfg && prepared ? <Button title="Retry" icon="refresh" kind="secondary" onPress={() => runAi(cfg, prepared, phone, true)} disabled={phase !== 'ready'} style={{ marginTop: space.sm }} /> : null}
            </Card>
          )}

          {canAi && !ai ? (
            aiNotReady ? (
              <Banner kind="warn" text={`Scan with AI: ${aiNotReady}`} onPress={() => router.push('/settings')} />
            ) : (
              <Button
                title={`✨ Scan with AI (${providerName(cfg.provider)})`}
                kind="secondary"
                onPress={() => prepared && runAi(cfg, prepared, phone)}
                loading={phase === 'ai'}
                disabled={!prepared || phase !== 'ready'}
                style={{ marginBottom: space.sm }}
              />
            )
          ) : null}
          {canAi && !ai && !aiNotReady ? (
            <Muted style={{ marginBottom: space.md, fontSize: 12 }}>
              Reads every item, service charge and SST, or every row of a screenshot.{cfg.provider === 'deepseek' ? ' Uses your DeepSeek balance.' : ''}
            </Muted>
          ) : null}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button title="Save for later" icon="time-outline" kind="ghost" style={{ flex: 1 }} onPress={later} disabled={phase !== 'ready' || (isList && !pick.some(Boolean))} />
            <Button title="Discard" icon="close" kind="ghost" style={{ flex: 1 }} onPress={() => goBack(router)} />
          </View>
          {origin === 'share' ? <Muted style={{ marginTop: space.md, fontSize: 12 }}>Shared images are read on your phone. Nothing is saved until you tap Add.</Muted> : null}
        </>
      )}
    </Screen>
  );
}
