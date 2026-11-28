import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Text, View } from 'react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { goBack } from '../../ui/nav';
import * as repo from '../../db/repo';
import { computeNetWorth, refreshAccountFx, type AccountValue } from '../../services/networth';
import { formatMoney } from '../../lib/money';
import { canHoldCurrency, formatCurrency, isForeign, rateText } from '../../lib/currency';
import { MASK, useAmountsHidden } from '../../ui/privacy';
import { Button, Card, ListRow, Money, Muted, Screen, Title, styles as s } from '../../ui/components';
import { loadLookups, type Lookups } from '../../ui/hooks';
import { TxnRow } from '../../ui/TxnRow';
import { ProviderBadge } from '../../ui/BankLogo';
import { TYPE_LABEL } from '../../ui/labels';
import { colors, space } from '../../ui/theme';

const LIAB = new Set<repo.AccountType>(['credit', 'loan']);

// Account history: balance, holdings / value history and recent records. Editing lives in /account-edit.
export default function AccountScreen() {
  // id=new&type=… (old links) opens the add form instead.
  const { id, type: typeParam } = useLocalSearchParams<{ id: string; type?: string }>();
  const isNew = id === 'new';
  const db = useSQLiteContext();
  const router = useRouter();

  const [acc, setAcc] = useState<repo.Account | null>(null);
  const [val, setVal] = useState<AccountValue | null>(null);
  const [txns, setTxns] = useState<repo.Txn[]>([]);
  const [entries, setEntries] = useState<{ id: string; value: number; as_of: string }[]>([]);
  const [lk, setLk] = useState<Lookups | null>(null);
  const hidden = useAmountsHidden();

  useEffect(() => {
    if (isNew) router.replace({ pathname: '/account-edit', params: { id: 'new', type: typeParam ?? 'bank' } });
  }, [isNew, router, typeParam]);

  const load = useCallback(async () => {
    if (isNew) return;
    setLk(await loadLookups(db));
    const a = await repo.getAccount(db, id);
    if (!a) return;
    setAcc(a);
    // A foreign account needs today's rate for its RM value (cached per day).
    if (isForeign(a.currency)) await refreshAccountFx(db);
    const nw = await computeNetWorth(db);
    setVal(nw.accounts.find((x) => x.account.id === id) ?? null);
    setTxns(await repo.listTransactions(db, { accountId: id, limit: 30 }));
    if (a.type === 'asset') setEntries(await repo.balanceEntries(db, id));
  }, [db, id, isNew]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  const archive = () =>
    Alert.alert(acc?.archived ? 'Unarchive account?' : 'Archive account?', 'Archived accounts are hidden from pickers but keep their history.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: acc?.archived ? 'Unarchive' : 'Archive',
        onPress: async () => {
          await repo.saveAccount(db, { ...acc!, archived: acc!.archived ? 0 : 1 });
          load();
        },
      },
    ]);

  const remove = () =>
    Alert.alert('Delete account?', txns.length ? 'This account has transactions. Archive it instead to keep your history.' : 'This cannot be undone without a backup.', [
      { text: 'Cancel', style: 'cancel' },
      ...(txns.length
        ? []
        : [
            {
              text: 'Delete',
              style: 'destructive' as const,
              onPress: async () => {
                await repo.deleteAccount(db, id);
                goBack(router);
              },
            },
          ]),
    ]);

  if (!acc || !lk) return <Screen>{null}</Screen>;
  const value = val?.value ?? 0;
  const owed = LIAB.has(acc.type) ? -value : null;
  const foreign = !!val && isForeign(val.currency);

  return (
    <Screen>
      <Stack.Screen options={{ title: acc.name }} />
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginBottom: space.xs }}>
          <ProviderBadge account={acc} size={40} />
          <Muted style={{ flex: 1 }}>{TYPE_LABEL[acc.type]}{acc.archived ? ' · archived' : ''}</Muted>
        </View>
        {foreign && val ? (
          <>
            <Text style={[s.big, { color: colors.text, fontVariant: ['tabular-nums'] }]} accessibilityLabel={hidden ? 'Balance hidden' : undefined}>
              {hidden ? MASK : formatCurrency(val.native, val.currency)}
            </Text>
            <Muted>
              {val.rate ? `≈ ${hidden ? MASK : formatMoney(value)} · ${rateText(val.currency, val.rate)}` : `No ${val.currency} rate yet: counted as RM 0 until one is fetched. Edit to type a rate.`}
            </Muted>
          </>
        ) : (
          <Money cents={owed !== null ? owed : value} style={s.big} />
        )}
        {owed !== null ? <Muted>{owed >= 0 ? 'owed' : 'in credit'}</Muted> : null}
        {acc.type === 'credit' && acc.credit_limit ? <Muted>Available {formatMoney(acc.credit_limit - Math.max(0, owed ?? 0))} of {formatMoney(acc.credit_limit)}</Muted> : null}
        {acc.type === 'credit' && acc.credit_due_day ? <Muted>Statement day {acc.credit_statement_day ?? '–'} · due day {acc.credit_due_day}</Muted> : null}
        {acc.type === 'investment' && val ? <Muted>Holdings {formatMoney(value - val.cash)} · cash {formatMoney(val.cash)}</Muted> : null}
        {acc.type === 'loan' && (acc.interest_rate || acc.maturity_date) ? (
          <Muted>{[acc.interest_rate ? `${acc.interest_rate}% p.a.` : null, acc.maturity_date ? `ends ${acc.maturity_date}` : null].filter(Boolean).join(' · ')}</Muted>
        ) : null}
        {acc.type === 'asset' && acc.interest_rate ? <Muted>{acc.interest_rate}% p.a.{acc.maturity_date ? ` · matures ${acc.maturity_date}` : ''} · value includes interest to date</Muted> : null}
      </Card>

      <View style={{ flexDirection: 'row', gap: space.sm, marginBottom: space.md }}>
        {acc.type === 'asset' ? (
          <Button title="Update value" icon="create" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/account-edit', params: { id: acc.id } })} />
        ) : acc.type === 'investment' ? (
          <Button title="Add holding" icon="add" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/holding/new', params: { accountId: acc.id } })} />
        ) : (
          <Button title="Add" icon="add" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/txn/[id]', params: { id: 'new', accountId: acc.id } })} />
        )}
        <Button title="Edit" kind="secondary" icon="settings-outline" style={{ flex: 1 }} onPress={() => router.push({ pathname: '/account-edit', params: { id: acc.id } })} />
      </View>
      {canHoldCurrency(acc.type) && !acc.archived ? (
        // One currency per account: CNY cash next to RM cash is its own account ("Cash CNY").
        <Button
          title={foreign ? 'Add another currency' : `Hold ${acc.type === 'cash' ? 'cash' : 'money'} in another currency`}
          icon="globe-outline"
          kind="ghost"
          style={{ marginTop: -space.sm, marginBottom: space.md }}
          onPress={() =>
            router.push({
              pathname: '/account-edit',
              params: { id: 'new', type: acc.type, base: acc.name.replace(/\s+[A-Z]{3}$/, ''), ...(foreign ? {} : { currency: 'CNY' }) },
            })
          }
        />
      ) : null}

      {acc.type === 'investment' && val?.holdings.length ? (
        <>
          <Title>Holdings</Title>
          <Card style={{ paddingVertical: space.xs }}>
            {val.holdings.map((h) => (
              <ListRow
                key={h.holding.id}
                title={h.holding.name ?? h.holding.symbol}
                subtitle={`${h.position.qty} units`}
                right={<Money cents={h.value} style={{ fontWeight: '700' }} />}
                onPress={() => router.push({ pathname: '/holding/[id]', params: { id: h.holding.id } })}
              />
            ))}
          </Card>
        </>
      ) : null}

      {acc.type === 'asset' ? (
        <>
          <Title>Value history</Title>
          <Card style={{ paddingVertical: space.xs }}>
            {entries.length ? entries.map((e) => <ListRow key={e.id} title={formatMoney(e.value)} subtitle={e.as_of} />) : <Muted>No updates yet.</Muted>}
          </Card>
        </>
      ) : null}

      {txns.length ? (
        <>
          <Title>Recent</Title>
          <Card style={{ paddingVertical: space.xs }}>
            {txns.map((t) => (
              <TxnRow key={t.id} t={t} lk={lk} showDate />
            ))}
          </Card>
        </>
      ) : null}

      <Button title={acc.archived ? 'Unarchive' : 'Archive'} kind="ghost" onPress={archive} style={{ marginTop: space.md }} />
      <Button title="Delete account" kind="danger" onPress={remove} style={{ marginTop: space.sm }} />
    </Screen>
  );
}
