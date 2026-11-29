import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { useRouter } from 'expo-router';
import { Card, Icon, ListRow, Money, Muted, Screen } from '../../ui/components';
import { useFocusData } from '../../ui/hooks';
import { colors, space, themedSheet } from '../../ui/theme';
import * as repo from '../../db/repo';
import Constants from 'expo-constants';

// From app.json (expo.version), so the screen always matches the installed build.
const APP_VERSION = Constants.expoConfig?.version ?? '';

type Path = '/accounts' | '/categories' | '/budgets' | '/review' | '/receipts' | '/settings' | '/import-export' | '/people' | '/trips' | '/goals' | '/recurring';

export default function More() {
  const router = useRouter();
  const { data } = useFocusData(async (db) => {
    const [debts, pending] = await Promise.all([repo.openDebtTotals(db), repo.pendingCount(db)]);
    return { debts, pending };
  });
  const go = (path: Path) => () => router.push(path);
  const chevron = <Icon name="chevron-forward" size={18} color={colors.faint} />;
  const owed = data?.debts.owedToMe ?? 0;
  const owe = data?.debts.iOwe ?? 0;
  const pending = data?.pending ?? 0;
  return (
    <Screen>
      <Text style={st.section}>Money</Text>
      <Card style={{ paddingVertical: space.xs }}>
        <ListRow icon="wallet" title="Accounts" subtitle="Cash, bank, e-wallets, cards, loans, assets" right={chevron} onPress={go('/accounts')} />
        <ListRow icon="pricetags" iconColor="#E8833A" title="Categories" right={chevron} onPress={go('/categories')} />
        <ListRow icon="pie-chart" iconColor="#7E57C2" title="Budgets" right={chevron} onPress={go('/budgets')} />
        <ListRow icon="repeat" iconColor="#1F8A4C" title="Repeating" subtitle="Salary, rent, subscriptions" right={chevron} onPress={go('/recurring')} />
        <ListRow icon="flag" iconColor="#26A69A" title="Savings goals" subtitle="Save towards a target" right={chevron} onPress={go('/goals')} />
      </Card>

      <Text style={st.section}>Together</Text>
      <Card style={{ paddingVertical: space.xs }}>
        <ListRow
          icon="people"
          iconColor="#3E7CB1"
          title="Split & debts"
          subtitle={owed ? 'Owed to you' : owe ? 'You owe' : 'Split bills, settle up'}
          right={
            owed || owe ? (
              <Money cents={owed || owe} style={{ fontWeight: '700', color: owed ? colors.income : colors.expense }} />
            ) : (
              chevron
            )
          }
          onPress={go('/people')}
        />
        <ListRow icon="airplane" iconColor="#E8833A" title="Trips" subtitle="Dates, local currency, breakdown" right={chevron} onPress={go('/trips')} />
      </Card>

      <Text style={st.section}>Inbox</Text>
      <Card style={{ paddingVertical: space.xs }}>
        <ListRow
          icon="checkmark-done"
          iconColor={colors.transfer}
          title="Review queue"
          subtitle={pending ? `${pending} waiting for you` : 'Scanned transactions waiting for you'}
          right={chevron}
          onPress={go('/review')}
        />
        <ListRow icon="receipt" iconColor={colors.expense} title="Receipts" subtitle="Photos of the receipts you scanned" right={chevron} onPress={go('/receipts')} />
        <ListRow icon="swap-vertical" iconColor={colors.primary} title="Import & export" subtitle="CSV, Excel and backups" right={chevron} onPress={go('/import-export')} />
      </Card>

      <Card style={{ paddingVertical: space.xs }}>
        <ListRow icon="settings" iconColor={colors.sub} title="Settings" subtitle="Appearance, app lock and AI scanning" right={chevron} onPress={go('/settings')} />
      </Card>
      <Muted style={{ textAlign: 'center', marginTop: space.lg, fontSize: 12 }}>PocketDuck {APP_VERSION} · your data stays on this phone</Muted>
    </Screen>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    section: { fontSize: 13, fontWeight: '700', color: colors.sub, marginBottom: space.sm, marginTop: space.xs, marginLeft: space.xs },
  }),
);
