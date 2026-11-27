import React, { useEffect, useMemo, useState } from 'react';
import { Alert, ScrollView, Switch, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import * as repo from '../db/repo';
import {
  buildImport,
  FIELD_LABEL,
  guessMapping,
  planImport,
  type Cell,
  type DateFormat,
  type ImportField,
  type ImportExisting,
  type Mapping,
  type NumberFormat,
} from '../lib/importer';
import { today } from '../lib/dates';
import { formatMoney } from '../lib/money';
import { commitImport, pickSheet, type PickedSheet } from '../services/importer';
import { Banner, Button, Card, Chip, Label, Muted, Screen, Segmented, Title } from '../ui/components';
import { AccountChips } from '../ui/pickers';
import { goBack } from '../ui/nav';
import { colors, space } from '../ui/theme';

const MAIN: ImportField[] = ['date', 'amount', 'out', 'in', 'type'];
const MORE: ImportField[] = ['merchant', 'category', 'account', 'toAccount', 'note', 'time'];
const cellText = (c: Cell) => (c === null || c === undefined ? '' : c instanceof Date ? c.toISOString().slice(0, 10) : String(c));

export default function ImportScreen() {
  const db = useSQLiteContext();
  const router = useRouter();
  const [sheet, setSheet] = useState<PickedSheet | null>(null);
  const [hasHeader, setHasHeader] = useState(true);
  const [map, setMap] = useState<Mapping | null>(null);
  const [dateFormat, setDateFormat] = useState<DateFormat>('auto');
  const [negativeIsExpense, setNegativeIsExpense] = useState(true);
  const [numberFormat, setNumberFormat] = useState<NumberFormat | 'auto'>('auto');
  const [createMissing, setCreateMissing] = useState(true);
  const [skipDuplicates, setSkipDuplicates] = useState(true);
  const [defaultAccount, setDefaultAccount] = useState<string | null>(null);
  const [lookups, setLookups] = useState<{ accounts: repo.Account[]; categories: repo.Category[]; existing: ImportExisting[] } | null>(null);
  const [busy, setBusy] = useState<'pick' | 'import' | null>(null);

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

  const width = sheet ? Math.max(...sheet.rows.slice(0, 50).map((r) => r.length), 0) : 0;
  const headers = useMemo(
    () => (sheet ? Array.from({ length: width }, (_, i) => (hasHeader ? cellText(sheet.rows[0]?.[i]).trim() : '') || `Column ${i + 1}`) : []),
    [sheet, hasHeader, width],
  );
  const body = useMemo(() => (sheet ? (hasHeader ? sheet.rows.slice(1) : sheet.rows) : []), [sheet, hasHeader]);

  const pick = async () => {
    setBusy('pick');
    try {
      const s = await pickSheet();
      if (s) {
        if (s.rows.length < 2) throw new Error('That file has no rows to import.');
        setSheet(s);
        setHasHeader(true);
        setMap(guessMapping(s.rows[0].map(cellText)));
      }
    } catch (e) {
      Alert.alert("Couldn't open the file", (e as Error).message);
    }
    setBusy(null);
  };

  const result = useMemo(() => {
    if (!map || !lookups) return null;
    const built = buildImport(body, map, { dateFormat, negativeIsExpense, numberFormat, today: today() });
    const plan = planImport(
      built.rows,
      { categories: lookups.categories, accounts: lookups.accounts, existing: lookups.existing },
      { defaultAccountId: defaultAccount, createMissing, skipDuplicates },
    );
    return { plan, warnings: built.warnings, problems: [...built.problems, ...plan.problems].sort((a, b) => a.line - b.line) };
  }, [body, map, lookups, dateFormat, negativeIsExpense, numberFormat, defaultAccount, createMissing, skipDuplicates]);

  const run = async () => {
    if (!result || !result.plan.txns.length) return;
    setBusy('import');
    try {
      const n = await commitImport(db, result.plan);
      setBusy(null);
      Alert.alert('Imported', `${n} transaction${n === 1 ? '' : 's'} added.`, [{ text: 'OK', onPress: () => goBack(router) }]);
    } catch (e) {
      setBusy(null);
      Alert.alert('Import failed', `Nothing was saved. ${(e as Error).message}`);
    }
  };

  if (!sheet || !map) {
    return (
      <Screen>
        <Card>
          <Title>Import from CSV / Excel</Title>
          <Muted style={{ marginBottom: space.md }}>
            Bring in transactions from another money app or your own spreadsheet. You choose which column is which and see a preview before anything is saved. Works with
            .csv and .xlsx files, including PocketDuck&apos;s own CSV export.
          </Muted>
          <Muted style={{ marginBottom: space.md }}>Needed: a date column and an amount (or separate money out / money in columns). Everything else is optional.</Muted>
          <Button title="Choose file" icon="document-attach" onPress={pick} loading={busy === 'pick'} />
        </Card>
      </Screen>
    );
  }

  const fieldRow = (f: ImportField) => (
    <View key={f} style={{ marginBottom: space.sm }}>
      <Label>{FIELD_LABEL[f]}</Label>
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <Chip label="—" selected={map[f] === null} onPress={() => setMap({ ...map, [f]: null })} />
        {headers.map((h, i) => (
          <Chip key={i} label={h} selected={map[f] === i} onPress={() => setMap({ ...map, [f]: i })} />
        ))}
      </ScrollView>
    </View>
  );

  const p = result?.plan;
  const needsSign = map.amount !== null && map.type === null && map.out === null && map.in === null;

  return (
    <Screen>
      <Card>
        <Title>{sheet.name}</Title>
        <Muted>
          {body.length} rows · {headers.length} columns
        </Muted>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.sm }}>
          <Text style={{ flex: 1, color: colors.text }}>First row is the column names</Text>
          <Switch value={hasHeader} onValueChange={setHasHeader} accessibilityLabel="First row is the column names" />
        </View>
        <Button title="Choose another file" kind="ghost" onPress={pick} />
      </Card>

      <Title>Columns</Title>
      <Card>
        {MAIN.map(fieldRow)}
        {MORE.map(fieldRow)}
      </Card>

      <Title>Options</Title>
      <Card>
        <Label>Date format</Label>
        <Segmented
          value={dateFormat}
          onChange={setDateFormat}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'dmy', label: 'D/M/Y' },
            { value: 'mdy', label: 'M/D/Y' },
            { value: 'ymd', label: 'Y-M-D' },
          ]}
        />
        <Label>Number format</Label>
        <Segmented
          value={numberFormat}
          onChange={setNumberFormat}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'dot', label: '1,234.50' },
            { value: 'comma', label: '1.234,50' },
          ]}
        />
        {needsSign ? (
          <>
            <Label>Amounts without a Type column</Label>
            <Segmented
              value={negativeIsExpense ? 'neg' : 'all'}
              onChange={(v) => setNegativeIsExpense(v === 'neg')}
              options={[
                { value: 'neg', label: 'Minus = expense' },
                { value: 'all', label: 'All are expenses' },
              ]}
            />
          </>
        ) : null}
        <Label>Account for rows without one</Label>
        {lookups ? <AccountChips accounts={lookups.accounts} value={defaultAccount} onChange={setDefaultAccount} /> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.sm }}>
          <Text style={{ flex: 1, color: colors.text }}>Create missing categories and accounts</Text>
          <Switch value={createMissing} onValueChange={setCreateMissing} accessibilityLabel="Create missing categories and accounts" />
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: space.sm }}>
          <Text style={{ flex: 1, color: colors.text }}>Skip rows I already have</Text>
          <Switch value={skipDuplicates} onValueChange={setSkipDuplicates} accessibilityLabel="Skip rows I already have" />
        </View>
      </Card>

      <Title>Preview</Title>
      {p ? (
        <>
          <Banner
            kind={result!.problems.length ? 'warn' : 'info'}
            text={[
              `${p.txns.length} ready to import`,
              result!.problems.length ? `${result!.problems.length} with problems (skipped)` : '',
              p.duplicates ? `${p.duplicates} you already have (skipped)` : '',
              p.newAccounts.length ? `creates ${p.newAccounts.length} account${p.newAccounts.length > 1 ? 's' : ''} (${p.newAccounts.map((a) => a.name).join(', ')})` : '',
              p.newCategories.length ? `creates ${p.newCategories.length} categor${p.newCategories.length > 1 ? 'ies' : 'y'}` : '',
            ]
              .filter(Boolean)
              .join(' · ')}
          />
          {result!.warnings.map((w) => (
            <Banner key={w} kind="warn" text={w} />
          ))}
          {result!.problems.length ? (
            <Card>
              {result!.problems.slice(0, 6).map((x) => (
                <Muted key={`${x.line}-${x.message}`}>
                  Row {x.line}: {x.message}
                </Muted>
              ))}
              {result!.problems.length > 6 ? <Muted>…and {result!.problems.length - 6} more.</Muted> : null}
            </Card>
          ) : null}
          <Card>
            {p.txns.slice(0, 8).map((x) => {
              const ref = x.category;
              const cat = !ref ? null : 'id' in ref ? lookups?.categories.find((c) => c.id === ref.id)?.name : `${p.newCategories.find((c) => c.key === ref.key)?.name} (new)`;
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
                    </Muted>
                  </View>
                  <Text style={{ color: x.type === 'income' ? colors.income : x.type === 'expense' ? colors.expense : colors.transfer, fontWeight: '700' }}>
                    {x.type === 'expense' ? '-' : x.type === 'income' ? '+' : ''}
                    {formatMoney(x.amount)}
                  </Text>
                </View>
              );
            })}
            {p.txns.length > 8 ? <Muted style={{ marginTop: space.sm }}>…and {p.txns.length - 8} more.</Muted> : null}
            {!p.txns.length ? (
              <Muted>{p.duplicates && !result!.problems.length ? 'Everything in this file is already in PocketDuck.' : 'Nothing to import yet. Check the Date and Amount columns above.'}</Muted>
            ) : null}
          </Card>
          <Button title={`Import ${p.txns.length} transaction${p.txns.length === 1 ? '' : 's'}`} icon="download" onPress={run} disabled={!p.txns.length} loading={busy === 'import'} />
          <Muted style={{ marginTop: space.sm, marginBottom: space.xl }}>Imported rows are marked &quot;import&quot; and teach PocketDuck which category each shop belongs to.</Muted>
        </>
      ) : (
        <Muted>Loading…</Muted>
      )}
    </Screen>
  );
}
