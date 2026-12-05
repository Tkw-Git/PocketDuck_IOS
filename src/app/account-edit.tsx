// Add or update an account (the card's Update button, and every "Add account" button).
// Current value → saving a new value records it as of today (an adjustment, or a value entry for assets).
import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as ImagePicker from 'expo-image-picker';
import * as repo from '../db/repo';
import { computeNetWorth, fxRateFor, setAccountValue } from '../services/networth';
import {
  BASE_CURRENCY, canHoldCurrency, currencyChoices, currencyName, decimalsOf, formatCurrency, isForeign, keypadToMinorUnits, minorToFieldText, minorToRm, normCode,
  rateText,
} from '../lib/currency';
import { keepImage } from '../services/scan';
import { expectExternal } from '../services/appLock';
import { formatMoney, validateAmount, validateRate } from '../lib/money';
import { addMonths, normaliseDate, today } from '../lib/dates';
import { AUTO_COLOR, detectProvider, readableOn } from '../lib/banks';
import { Button, Chip, Field, Icon, Label, Muted, Screen, styles as s } from '../ui/components';
import { AmountField } from '../ui/AmountKeypad';
import { DateField } from '../ui/DateSheet';
import { ProviderBadge } from '../ui/BankLogo';
import { ACCOUNT_COLORS, ASSET_CLASSES, TYPE_LABEL, TYPE_ORDER } from '../ui/labels';
import { goBack } from '../ui/nav';
import { toast } from '../ui/toast';
import { colors, radius, space, themedSheet } from '../ui/theme';

const LIAB = new Set<repo.AccountType>(['credit', 'loan']);
const formatCurrencyAbs = (minor: number, code: string) => formatCurrency(Math.abs(minor), code);
const CARD_COLORS = ['#22304A', '#1F5C4A', '#7A1F2B', '#2E2E35', '#155E75', '#3D2E6B', ...ACCOUNT_COLORS];

export default function AccountEdit() {
  // id=new&type=bank|credit|loan|asset… presets the type; value= prefills the amount (from Scan balance).
  // currency= presets the currency; base=Cash (from "Add another currency") names the new account "Cash CNY".
  const { id, type: typeParam, name: nameParam, value: valueParam, currency: currencyParam, base } = useLocalSearchParams<{
    id: string;
    type?: string;
    name?: string;
    value?: string;
    currency?: string;
    base?: string;
  }>();
  const isNew = !id || id === 'new';
  const db = useSQLiteContext();
  const router = useRouter();

  const [acc, setAcc] = useState<repo.Account | null>(null);
  const [current, setCurrent] = useState(0); // signed cents now
  const [hasTxns, setHasTxns] = useState(false);
  const [name, setNameState] = useState(nameParam ?? (base && isForeign(currencyParam) ? `${base} ${normCode(currencyParam)}` : base) ?? '');
  const [nameTouched, setNameTouched] = useState(!!nameParam);
  const setName = (v: string) => {
    setNameTouched(true);
    setNameState(v);
  };
  // The account's own currency (cash, bank and e-wallet only; the rest stay RM).
  const [currency, setCurrencyState] = useState(normCode(currencyParam));
  const [savedCurrency, setSavedCurrency] = useState(BASE_CURRENCY);
  const [held, setHeld] = useState<string[]>([]);
  const [otherCode, setOtherCode] = useState<string | null>(null);
  // Today's rate: undefined while loading, null when offline with nothing cached (then the user types one).
  const [fx, setFx] = useState<{ code: string; value: number | null } | undefined>(undefined);
  const [ownRate, setOwnRate] = useState('');
  const [type, setType] = useState<repo.AccountType>((typeParam as repo.AccountType) || 'bank');
  const [assetClass, setAssetClass] = useState<string>('retirement');
  const [value, setValue] = useState(valueParam ? (Number(valueParam) / 100).toFixed(2) : '');
  const [color, setColor] = useState<string>(AUTO_COLOR);
  const [logoUri, setLogoUri] = useState<string | null>(null);
  const [dueDay, setDueDay] = useState('');
  const [stmtDay, setStmtDay] = useState('');
  const [limit, setLimit] = useState('');
  const [rate, setRate] = useState('');
  const [maturity, setMaturity] = useState('');
  const [fd, setFd] = useState(false);
  const [include, setInclude] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    if (isNew) return;
    const a = await repo.getAccount(db, id);
    if (!a) return;
    setAcc(a);
    setNameState(a.name);
    setNameTouched(true);
    setCurrencyState(normCode(a.currency));
    setSavedCurrency(normCode(a.currency));
    setType(a.type);
    setAssetClass(a.asset_class ?? 'retirement');
    setColor(a.color || AUTO_COLOR);
    setLogoUri(a.logo_uri ?? null);
    setDueDay(a.credit_due_day ? String(a.credit_due_day) : '');
    setStmtDay(a.credit_statement_day ? String(a.credit_statement_day) : '');
    setLimit(a.credit_limit ? (a.credit_limit / 100).toFixed(2) : '');
    setRate(a.interest_rate ? String(a.interest_rate) : '');
    setMaturity(a.maturity_date ?? '');
    setFd(!!a.interest_rate && a.type !== 'loan');
    setInclude(!!a.include_in_networth);
    const nw = await computeNetWorth(db);
    const av = nw.accounts.find((x) => x.account.id === id);
    // Investment accounts edit the uninvested cash only (holdings are valued from trades and prices).
    // A foreign account edits its own currency (CNY 10.00), not the RM value.
    const v = av ? (a.type === 'investment' ? av.cash : av.native) : a.opening_balance;
    setCurrent(v);
    const shown = LIAB.has(a.type) ? -v : v;
    // A value from Scan balance wins over the stored one.
    if (!valueParam) setValue(shown ? minorToFieldText(shown, a.currency) : '0');
    setHasTxns((await repo.listTransactions(db, { accountId: id, limit: 1 })).length > 0);
  }, [db, id, isNew, valueParam]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  // Currencies already held by other accounts come first in the picker.
  useEffect(() => {
    repo.listAccounts(db, true).then((list) => setHeld([...new Set(list.map((a) => normCode(a.currency)).filter(isForeign))]));
  }, [db]);

  const holdsCurrency = canHoldCurrency(type);
  const cur = holdsCurrency ? currency : BASE_CURRENCY;
  const foreign = isForeign(cur);
  // The currency can't change once records are saved in it: their amounts would mean something else.
  const currencyLocked = !isNew && hasTxns;

  useEffect(() => {
    if (!foreign) return;
    let alive = true;
    // A rate for another code reads as "loading" (marketRate checks the code), so no reset is needed here.
    fxRateFor(db, cur)
      .then((r) => alive && setFx({ code: cur, value: r }))
      .catch(() => alive && setFx({ code: cur, value: null }));
    return () => {
      alive = false;
    };
  }, [db, cur, foreign]);

  const setCurrency = (code: string) => {
    const c = normCode(code);
    setCurrencyState(c);
    setOwnRate('');
    // "Cash" → "Cash CNY" while the user has not typed a name of their own.
    if (base && !nameTouched) setNameState(isForeign(c) ? `${base} ${c}` : base);
  };

  const marketRate = fx && fx.code === cur ? fx.value : undefined;
  const typedRate = Number(ownRate.replace(',', '.'));
  const fxUse = foreign ? (marketRate ?? (typedRate > 0 ? typedRate : null)) : 1;
  const typedCents = (() => {
    const v = validateAmount(value, 'Value');
    return 'error' in v ? null : v.cents;
  })();
  const choices = currencyChoices(held);
  const shownChoices = choices.includes(cur) ? choices : [choices[0], cur, ...choices.slice(1)];

  const provider = detectProvider(name);
  const liab = LIAB.has(type);
  const valueLabel = type === 'credit' ? 'Amount owed now' : type === 'loan' ? 'Outstanding loan' : type === 'investment' ? 'Uninvested cash' : 'Current value';

  const pickIcon = async () => {
    expectExternal();
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], allowsEditing: true, aspect: [1, 1], quality: 0.7 });
    if (res.canceled || !res.assets?.length) return;
    setLogoUri(keepImage(res.assets[0].uri) ?? res.assets[0].uri);
  };

  const setTerm = (months: number) => {
    const t = today();
    setMaturity(addMonths(t.slice(0, 7), months) + t.slice(7));
  };

  const save = async () => {
    if (!name.trim()) return Alert.alert('Name', 'Give the account a name.');
    const vv = validateAmount(value, valueLabel);
    if ('error' in vv) return Alert.alert('Check the amount', vv.error);
    // Minor units of the account's currency (RM sen, CNY fen, JPY yen).
    const minor = keypadToMinorUnits(vv.cents, cur);
    const signed = liab ? -minor : minor;
    if (foreign && !fxUse) return Alert.alert('Exchange rate', `No rate for ${cur} right now (offline?). Type how many RM 1 ${cur} is worth.`);
    // Changing the currency of an account with no records: start again at the typed value.
    const restart = !isNew && cur !== savedCurrency;
    const lim = type === 'credit' ? validateAmount(limit, 'Credit limit') : { cents: 0 };
    if ('error' in lim) return Alert.alert('Check the amount', lim.error);
    const useRate = type === 'loan' || (type === 'asset' && fd);
    const rv = useRate ? validateRate(rate) : { rate: null };
    if ('error' in rv) return Alert.alert('Interest rate', rv.error);
    const mat = useRate && maturity ? normaliseDate(maturity) : null;
    if (useRate && maturity && !mat) return Alert.alert('Maturity date', 'Use the format YYYY-MM-DD.');
    const day = (v: string) => {
      const n = parseInt(v, 10);
      return n >= 1 && n <= 31 ? n : null;
    };
    setSaving(true);
    try {
      const newId = await repo.saveAccount(db, {
        id: acc?.id,
        name: name.trim(),
        type,
        asset_class: type === 'asset' ? assetClass : null,
        currency: cur,
        // New accounts start at the value; existing ones keep their opening balance and get an adjustment.
        opening_balance: isNew || restart ? signed : acc?.opening_balance ?? 0,
        color,
        icon: repo.iconFor(type),
        credit_due_day: type === 'credit' ? day(dueDay) : null,
        credit_statement_day: type === 'credit' ? day(stmtDay) : null,
        credit_limit: type === 'credit' && lim.cents ? lim.cents : null,
        interest_rate: rv.rate,
        maturity_date: mat,
        include_in_networth: include ? 1 : 0,
        archived: acc?.archived ?? 0,
        sort_order: acc?.sort_order,
        provider: provider?.key ?? null,
        logo_uri: logoUri,
      });
      // A typed rate (offline) is kept like a fetched one until a live rate replaces it.
      if (foreign && marketRate == null && fxUse) await repo.upsertFx(db, cur, fxUse);
      if (isNew || restart) {
        if (type === 'asset' && signed) await repo.addBalanceEntry(db, newId, signed, today());
        toast(isNew ? 'Account added' : 'Saved');
      } else if (signed !== current) {
        const { delta } = await setAccountValue(db, newId, signed);
        toast(`Updated · ${foreign ? formatCurrencyAbs(delta, cur) : formatMoney(Math.abs(delta))} ${delta >= 0 ? 'added' : 'removed'}`);
      } else toast('Saved');
      goBack(router);
    } catch (e) {
      Alert.alert('Not saved', (e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  const remove = () =>
    Alert.alert('Delete account?', hasTxns ? 'This account has transactions. Archive it instead to keep your history.' : 'This cannot be undone without a backup.', [
      { text: 'Cancel', style: 'cancel' },
      hasTxns
        ? {
            text: 'Archive',
            onPress: async () => {
              await repo.saveAccount(db, { ...acc!, archived: 1 });
              goBack(router);
            },
          }
        : {
            text: 'Delete',
            style: 'destructive' as const,
            onPress: async () => {
              await repo.deleteAccount(db, id);
              goBack(router);
            },
          },
    ]);

  const autoColor = provider?.color ?? '#1F5C4A';

  return (
    <Screen
      footer={
        <>
          {!isNew ? <Button title="Delete" icon="trash-outline" kind="danger" onPress={remove} /> : null}
          <Button title="Save" icon="checkmark" onPress={save} loading={saving} style={{ flex: 1 }} />
        </>
      }
    >
      <Stack.Screen options={{ title: isNew ? 'New account' : name || 'Account' }} />

      <View style={st.valueHead}>
        <Label>{valueLabel}</Label>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Scan a balance screenshot"
          onPress={() => router.push({ pathname: '/scan-balance', params: acc ? { account: acc.id } : {} })}
          style={st.scanBtn}
        >
          <Icon name="scan-outline" size={16} color={colors.primary} />
          <Text style={st.scanText}>Scan</Text>
        </Pressable>
      </View>
      <AmountField value={value} onChange={setValue} big hideLabel prefix={foreign ? cur : 'RM'} decimals={decimalsOf(cur)} />
      {foreign ? (
        <View style={st.rateBox}>
          <Text style={st.rateText} accessibilityLiveRegion="polite">
            {marketRate === undefined
              ? 'Getting today’s rate…'
              : fxUse
                ? `${typedCents ? `≈ ${formatMoney(minorToRm(keypadToMinorUnits(typedCents, cur), cur, fxUse))} · ` : ''}${rateText(cur, fxUse)}${marketRate ? ' today' : ' (yours)'}`
                : `No rate for ${cur} right now (offline). Type one below.`}
          </Text>
          {marketRate === null ? (
            <AmountField label={`Your rate: RM for 1 ${cur}`} value={ownRate} onChange={setOwnRate} prefix="RM" decimals={4} placeholder="e.g. 0.62" />
          ) : null}
        </View>
      ) : null}
      <Muted style={{ fontSize: 12, marginTop: foreign ? 0 : -space.sm, marginBottom: space.sm }}>
        {isNew ? 'The account starts at this amount.' : 'Saving a new value records it as of today. It does not count as spending or income.'}
        {foreign ? ' Net worth counts it in RM at today’s rate.' : ''}
      </Muted>
      {!isNew && type !== 'asset' ? (
        <Text style={st.link} onPress={() => router.push({ pathname: '/txn/[id]', params: { id: 'new', type: 'transfer', accountId: acc?.id ?? '' } })}>
          Move money
        </Text>
      ) : null}

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.md }}>
        <View style={{ paddingBottom: space.md }}>
          <ProviderBadge account={{ name, type, logo_uri: logoUri }} size={44} />
        </View>
        <View style={{ flex: 1 }}>
          <Field label="Account" value={name} onChangeText={setName} placeholder="e.g. Maybank Savings, TNG, CIMB Visa, EPF" />
        </View>
      </View>
      {name.trim() ? <Muted style={{ fontSize: 12, marginTop: -space.sm, marginBottom: space.sm }}>{provider ? `Recognised: ${provider.name}` : 'Not in our bank list — that is fine.'}</Muted> : null}

      <Label>Type</Label>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.sm }}>
        {TYPE_ORDER.map((t) => (
          <Chip key={t} label={TYPE_LABEL[t]} icon={repo.iconFor(t)} selected={type === t} onPress={() => setType(t)} />
        ))}
      </View>
      {holdsCurrency ? (
        <>
          <Label>Currency</Label>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: space.xs }} contentContainerStyle={{ paddingVertical: 2 }}>
            {shownChoices.map((c) => (
              <Chip
                key={c}
                label={c === BASE_CURRENCY ? 'RM' : c}
                selected={cur === c && otherCode === null}
                onPress={currencyLocked ? undefined : () => (setOtherCode(null), setCurrency(c))}
              />
            ))}
            {!currencyLocked ? <Chip label="Other…" icon="create-outline" selected={otherCode !== null} onPress={() => setOtherCode((o) => (o === null ? '' : o))} /> : null}
          </ScrollView>
          {otherCode !== null && !currencyLocked ? (
            <TextInput
              value={otherCode}
              onChangeText={(t) => {
                const c = t.replace(/[^a-z]/gi, '').toUpperCase().slice(0, 3);
                setOtherCode(c);
                if (c.length === 3) setCurrency(c);
              }}
              autoCapitalize="characters"
              autoCorrect={false}
              maxLength={3}
              placeholder="3-letter code, e.g. NZD"
              placeholderTextColor={colors.faint}
              accessibilityLabel="Currency code"
              style={st.codeInput}
            />
          ) : null}
          <Muted style={{ fontSize: 12, marginBottom: space.sm }}>
            {currencyLocked
              ? `${currencyName(cur)}. The currency can't change once records are saved. To hold another currency, add another account.`
              : foreign
                ? `${currencyName(cur)}. The balance and its records are kept in ${cur}.`
                : 'Ringgit. Pick another currency for cash or an account abroad (e.g. CNY, SGD).'}
          </Muted>
        </>
      ) : null}
      {type === 'asset' ? (
        <>
          <Label>Kind of asset</Label>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginBottom: space.sm }}>
            {ASSET_CLASSES.map((c) => (
              <Chip key={c.value} label={c.label} selected={assetClass === c.value} onPress={() => setAssetClass(c.value)} />
            ))}
          </View>
        </>
      ) : null}

      {type === 'credit' ? (
        <View style={{ flexDirection: 'row', gap: space.md }}>
          <View style={{ flex: 1 }}>
            <AmountField label="Statement day" value={stmtDay} onChange={setStmtDay} prefix="" decimals={0} max={31} placeholder="e.g. 15" />
          </View>
          <View style={{ flex: 1 }}>
            <AmountField label="Due day" value={dueDay} onChange={setDueDay} prefix="" decimals={0} max={31} placeholder="e.g. 5" />
          </View>
          <View style={{ flex: 1 }}>
            <AmountField label="Limit (RM)" value={limit} onChange={setLimit} prefix="" />
          </View>
        </View>
      ) : null}

      {type === 'loan' ? (
        <>
          <AmountField label="Interest rate % p.a. (optional)" value={rate} onChange={setRate} prefix="" suffix="%" max={100} placeholder="e.g. 3.5" />
          <DateField label="Loan ends (optional)" value={maturity} onChange={setMaturity} optional placeholder="Not set" />
        </>
      ) : null}

      {type === 'asset' ? (
        fd ? (
          <View style={st.fdBox}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={s.rowTitle}>Fixed deposit</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="Remove fixed deposit" hitSlop={8} onPress={() => (setFd(false), setRate(''), setMaturity(''))}>
                <Icon name="close" size={20} color={colors.sub} />
              </Pressable>
            </View>
            <View style={{ flexDirection: 'row', gap: space.md }}>
              <View style={{ flex: 1 }}>
                <AmountField label="Interest p.a. (optional)" value={rate} onChange={setRate} prefix="" suffix="%" max={100} placeholder="3.5" />
              </View>
              <View style={{ flex: 1.3 }}>
                <DateField label="Matures on (optional)" value={maturity} onChange={setMaturity} optional placeholder="Pick a date" />
              </View>
            </View>
            <View style={{ flexDirection: 'row', gap: space.sm }}>
              {[3, 6, 12].map((m) => (
                <Chip key={m} label={m === 12 ? '1 yr' : `${m} mo`} onPress={() => setTerm(m)} />
              ))}
            </View>
          </View>
        ) : (
          <Pressable accessibilityRole="button" onPress={() => setFd(true)} style={st.fdAdd}>
            <Icon name="add" size={18} color={colors.text} />
            <Text style={s.rowTitle}>Fixed deposit?</Text>
            <Muted>Add interest & maturity</Muted>
          </Pressable>
        )
      ) : null}

      <Label>Card colour</Label>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: space.md }} contentContainerStyle={{ gap: 10, paddingVertical: 2 }}>
        <Pressable accessibilityRole="radio" accessibilityState={{ selected: color === AUTO_COLOR }} accessibilityLabel="Auto colour from the bank" onPress={() => setColor(AUTO_COLOR)} style={[st.swatch, { backgroundColor: autoColor }, color === AUTO_COLOR && st.swatchOn]}>
          <Text style={{ color: readableOn(autoColor), fontWeight: '800', fontSize: 12 }}>Auto</Text>
        </Pressable>
        {CARD_COLORS.map((c) => (
          <Pressable key={c} accessibilityRole="radio" accessibilityState={{ selected: color === c }} accessibilityLabel={`Colour ${c}`} onPress={() => setColor(c)} style={[st.swatch, { backgroundColor: c }, color === c && st.swatchOn]} />
        ))}
      </ScrollView>

      <Label>Custom icon (optional)</Label>
      <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.md }}>
        <Button title="Choose from gallery" icon="image-outline" kind="secondary" onPress={pickIcon} style={{ flex: 1 }} />
        {logoUri ? <Button title="Remove" kind="ghost" onPress={() => setLogoUri(null)} /> : null}
      </View>

      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: space.lg }}>
        <Text style={s.rowTitle}>Include in net worth</Text>
        <Switch value={include} onValueChange={setInclude} trackColor={{ true: colors.primary }} />
      </View>

    </Screen>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    valueHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    scanBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, minHeight: 36, borderRadius: 18, backgroundColor: colors.primarySoft, marginBottom: 6 },
    scanText: { color: colors.primary, fontWeight: '700' },
    link: { color: colors.primary, fontWeight: '700', marginBottom: space.md, paddingVertical: 4 },
    rateBox: { marginTop: -space.sm, marginBottom: space.xs, gap: space.xs },
    rateText: { color: colors.sub, fontSize: 14, fontVariant: ['tabular-nums'] },
    codeInput: {
      borderWidth: 1,
      borderColor: colors.line,
      borderRadius: radius.md,
      paddingHorizontal: space.md,
      paddingVertical: 10,
      fontSize: 16,
      color: colors.text,
      backgroundColor: colors.card,
      marginBottom: space.sm,
      letterSpacing: 2,
    },
    fdBox: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.lg, padding: space.md, marginBottom: space.md, gap: space.sm, backgroundColor: colors.card },
    fdAdd: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderWidth: 1, borderStyle: 'dashed', borderColor: colors.line, borderRadius: radius.lg, padding: space.md, marginBottom: space.md, flexWrap: 'wrap' },
    swatch: { width: 56, height: 36, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center' },
    swatchOn: { borderWidth: 3, borderColor: colors.primary },
  }),
);
