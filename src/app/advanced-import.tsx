// Advanced import: copy a prompt, let any chat AI read long PDFs / spreadsheets / other apps' exports,
// paste its JSON back, check the preview, import. Reuses the CSV importer's matching, duplicate check and save.
import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as Clipboard from 'expo-clipboard';
import * as repo from '../db/repo';
import { extractJson, parseAiImport, PROMPT, type ParsedAiImport } from '../lib/aiImport';
import { planImport, type ImportExisting } from '../lib/importer';
import { today } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { commitImport, pickJsonText } from '../services/importer';
import { Banner, Button, Card, Icon, Label, Muted, Screen, Title } from '../ui/components';
import { AccountChips } from '../ui/pickers';
import { goBack } from '../ui/nav';
import { toast } from '../ui/toast';
import { colors, radius, space } from '../ui/theme';

/** One line of the "how it works" strip: icon, then text. */
function HowRow({ icon, text, last }: { icon: string; text: string; last?: boolean }) {
  return (
    <View style={{ flexDirection: 'row', gap: space.md }}>
      <View style={{ alignItems: 'center' }}>
        <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name={icon} size={16} color={colors.primary} />
        </View>
        {last ? null : <View style={{ width: 2, flex: 1, minHeight: 10, backgroundColor: colors.line, marginVertical: 2 }} />}
      </View>
      <Text style={{ flex: 1, color: colors.text, paddingTop: 5, paddingBottom: last ? 0 : space.md, lineHeight: 20 }}>{text}</Text>
    </View>
  );
}

function ToggleRow({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.sm }}>
      <Text style={{ flex: 1, color: colors.text }}>{label}</Text>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label} />
    </View>
  );
}

export default function AdvancedImportScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const [parsed, setParsed] = useState<ParsedAiImport | null>(null);
  const [lookups, setLookups] = useState<{ accounts: repo.Account[]; categories: repo.Category[]; existing: ImportExisting[] } | null>(null);
  const [defaultAccount, setDefaultAccount] = useState<string | null>(null);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [updateBalances, setUpdateBalances] = useState(true);
  const [busy, setBusy] = useState<'file' | 'paste' | 'import' | null>(null);

  useEffect(() => {
    (async () => {
      const [accounts, categories, txns] = await Promise.all([repo.listAccounts(db), repo.listCategories(db), repo.listTransactions(db)]);
      setLookups({
        accounts,
        categories,
        existing: txns.map((t) => ({ id: t.id, amount: t.amount, date: t.date, merchantKey: t.merchant_key, time: t.time, type: t.type, accountId: t.account_id, toAccountId: t.to_account_id })),
      });
      setDefaultAccount((a) => a ?? accounts.find((x) => ['bank', 'cash', 'ewallet'].includes(x.type))?.id ?? accounts[0]?.id ?? null);
    })();
  }, [db]);

  const [copied, setCopied] = useState(false);
  const copyPrompt = async () => {
    await Clipboard.setStringAsync(PROMPT);
    setCopied(true);
    toast('Prompt copied. Send it to your AI with your files.');
  };

  const load = async (text: string) => {
    try {
      setParsed(parseAiImport(extractJson(text), { today: today() }));
    } catch (e) {
      Alert.alert("Couldn't read the reply", (e as Error).message);
    }
  };
  const paste = async () => {
    setBusy('paste');
    await load(await Clipboard.getStringAsync());
    setBusy(null);
  };
  const upload = async () => {
    setBusy('file');
    try {
      const f = await pickJsonText();
      if (f) await load(f.text);
    } catch (e) {
      Alert.alert("Couldn't open the file", (e as Error).message);
    }
    setBusy(null);
  };

  const plan = useMemo(() => {
    if (!parsed || !lookups) return null;
    return planImport(
      parsed.rows,
      { categories: lookups.categories, accounts: lookups.accounts, existing: lookups.existing },
      { defaultAccountId: defaultAccount, createMissing: true, skipDuplicates },
    );
  }, [parsed, lookups, defaultAccount, skipDuplicates]);

  const balanceInfo = useMemo(() => {
    if (!parsed || !lookups) return { fresh: 0, existing: 0 };
    const names = new Set(lookups.accounts.map((a) => a.name.trim().toLowerCase()));
    const existing = parsed.balances.filter((b) => names.has(b.name.trim().toLowerCase())).length;
    return { fresh: parsed.balances.length - existing, existing };
  }, [parsed, lookups]);

  const run = async () => {
    if (!parsed || !plan) return;
    setBusy('import');
    try {
      const n = await commitImport(db, plan, { trips: parsed.trips, balances: parsed.balances, updateBalances });
      setBusy(null);
      const bal = balanceInfo.fresh + (updateBalances ? balanceInfo.existing : 0);
      Alert.alert('Imported', [`${n} transaction${n === 1 ? '' : 's'} added.`, bal ? `${bal} account balance${bal === 1 ? '' : 's'} set.` : ''].filter(Boolean).join(' '), [
        { text: 'OK', onPress: () => goBack(router) },
      ]);
    } catch (e) {
      setBusy(null);
      Alert.alert('Import failed', `Nothing was saved. ${(e as Error).message}`);
    }
  };

  if (!parsed) {
    return (
      <Screen>
        <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800', marginBottom: space.xs }}>Let your AI do the typing</Text>
        <Muted style={{ marginBottom: space.lg }}>
          For long PDF statements, many files at once, or history from another money app.
        </Muted>

        <Card>
          <HowRow icon="copy-outline" text="Tap Copy prompt." />
          <HowRow icon="paper-plane-outline" text="Send it to any AI chat you use, with your statements, spreadsheets or app export attached." />
          <HowRow icon="clipboard-outline" text="Copy the AI's whole reply and paste it here." last />
        </Card>

        <Button title={copied ? 'Prompt copied' : 'Copy prompt'} icon={copied ? 'checkmark-circle' : 'copy-outline'} onPress={copyPrompt} style={{ marginTop: space.sm }} />
        <Muted style={{ marginTop: space.sm }}>Tip: for big files, turn on the AI&apos;s thinking mode. If it stops part-way, say &quot;continue&quot;.</Muted>

        <Pressable
          onPress={paste}
          disabled={!!busy}
          accessibilityRole="button"
          accessibilityLabel="Paste the AI's reply"
          style={({ pressed }) => ({
            marginTop: space.xl,
            borderWidth: 2,
            borderStyle: 'dashed',
            borderColor: colors.primary,
            borderRadius: radius.lg,
            paddingVertical: space.xl,
            alignItems: 'center',
            gap: space.sm,
            backgroundColor: pressed ? colors.primarySoft : 'transparent',
          })}
        >
          <Icon name={busy === 'paste' ? 'hourglass-outline' : 'clipboard-outline'} size={28} color={colors.primary} />
          <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 16 }}>Paste the AI&apos;s reply</Text>
          <Muted>Reads the JSON from your clipboard</Muted>
        </Pressable>
        <Button title="or upload a saved .json file" kind="ghost" onPress={upload} loading={busy === 'file'} disabled={!!busy} />
        <Muted style={{ textAlign: 'center' }}>Nothing is saved until you check the preview.</Muted>
      </Screen>
    );
  }

  const p = plan;
  const cats = lookups?.categories ?? [];
  const problems = [...parsed.problems, ...(p?.problems ?? [])].sort((a, b) => a.line - b.line);
  const tripsUsed = parsed.trips.filter((t) => p?.txns.some((x) => x.trip?.toLowerCase() === t.name.toLowerCase()));

  return (
    <Screen>
      <Card>
        <Title>{parsed.source || 'AI import'}</Title>
        <Muted>
          {parsed.rows.length + parsed.problems.length + parsed.foreign.count} rows read · {parsed.balances.length} account balance{parsed.balances.length === 1 ? '' : 's'}
        </Muted>
        <Button title="Paste a different reply" kind="ghost" onPress={() => setParsed(null)} />
      </Card>

      <Title>Options</Title>
      <Card>
        <Label>Account for rows without one</Label>
        {lookups ? <AccountChips accounts={lookups.accounts} value={defaultAccount} onChange={setDefaultAccount} /> : null}
        <ToggleRow label="Skip rows I already have" value={skipDuplicates} onChange={setSkipDuplicates} />
        {balanceInfo.existing ? (
          <ToggleRow label={`Update balance of ${balanceInfo.existing} existing account${balanceInfo.existing === 1 ? '' : 's'}`} value={updateBalances} onChange={setUpdateBalances} />
        ) : null}
      </Card>

      <Title>Preview</Title>
      {p ? (
        <>
          <Banner
            kind={problems.length || parsed.foreign.count ? 'warn' : 'info'}
            text={[
              `${p.txns.length} ready to import`,
              problems.length ? `${problems.length} with problems (skipped)` : '',
              p.duplicates ? `${p.duplicates} you already have (skipped)` : '',
              p.newAccounts.length || balanceInfo.fresh
                ? `creates accounts: ${[...new Set([...p.newAccounts.map((a) => a.name), ...parsed.balances.filter((b) => !lookups?.accounts.some((a) => a.name.trim().toLowerCase() === b.name.trim().toLowerCase())).map((b) => b.name)])].join(', ')}`
                : '',
              p.newCategories.length ? `creates ${p.newCategories.length} categor${p.newCategories.length > 1 ? 'ies' : 'y'}` : '',
              tripsUsed.length ? `trips: ${tripsUsed.map((t) => t.name).join(', ')}` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          />
          {parsed.foreign.count ? (
            <Banner kind="warn" text={`${parsed.foreign.count} item${parsed.foreign.count === 1 ? '' : 's'} in ${parsed.foreign.currencies.join(', ')} left out: PocketDuck records RM only.`} />
          ) : null}
          {problems.length ? (
            <Card>
              {problems.slice(0, 6).map((x) => (
                <Muted key={`${x.line}-${x.message}`}>
                  Row {x.line}: {x.message}
                </Muted>
              ))}
              {problems.length > 6 ? <Muted>…and {problems.length - 6} more.</Muted> : null}
            </Card>
          ) : null}
          <Card>
            {p.txns.slice(0, 10).map((x) => {
              const ref = x.category;
              const cat = !ref ? null : 'id' in ref ? cats.find((c) => c.id === ref.id)?.name : `${p.newCategories.find((c) => c.key === ref.key)?.name} (new)`;
              return (
                <View key={x.line} style={{ flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.line }}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={{ color: colors.text, fontWeight: '600' }} numberOfLines={1}>
                      {x.merchant || cat || (x.type === 'transfer' ? 'Transfer' : '—')}
                    </Text>
                    <Muted>
                      {x.date}
                      {x.time ? ` ${x.time}` : ''} · {x.type}
                      {cat ? ` · ${cat}` : ''}
                      {x.trip ? ` · ✈ ${x.trip}` : ''}
                    </Muted>
                  </View>
                  <Text style={{ color: x.type === 'income' ? colors.income : x.type === 'expense' ? colors.expense : colors.transfer, fontWeight: '700' }}>
                    {x.type === 'expense' ? '-' : x.type === 'income' ? '+' : ''}
                    {formatMoney(x.amount)}
                  </Text>
                </View>
              );
            })}
            {p.txns.length > 10 ? <Muted style={{ marginTop: space.sm }}>…and {p.txns.length - 10} more.</Muted> : null}
            {!p.txns.length ? <Muted>{p.duplicates ? 'Every transaction here is already in PocketDuck.' : 'No transactions to import.'}</Muted> : null}
          </Card>
          {parsed.balances.length ? (
            <>
              <Title>Balances</Title>
              <Card>
                {parsed.balances.map((b) => (
                  <View key={b.name} style={{ flexDirection: 'row', paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.line }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={{ color: colors.text, fontWeight: '600' }} numberOfLines={1}>
                        {b.name}
                      </Text>
                      <Muted>
                        {b.type} · as of {b.asOf}
                      </Muted>
                    </View>
                    <Text style={{ color: b.balance < 0 ? colors.expense : colors.text, fontWeight: '700' }}>{formatMoney(b.balance)}</Text>
                  </View>
                ))}
              </Card>
            </>
          ) : null}
          <Button
            title={p.txns.length ? `Import ${p.txns.length} transaction${p.txns.length === 1 ? '' : 's'}` : 'Save balances'}
            icon="download"
            onPress={run}
            disabled={!p.txns.length && !parsed.balances.length}
            loading={busy === 'import'}
          />
          <Muted style={{ marginTop: space.sm, marginBottom: space.xl }}>Check a few rows against your statement. AI can misread numbers.</Muted>
        </>
      ) : (
        <Muted>Loading…</Muted>
      )}
    </Screen>
  );
}
