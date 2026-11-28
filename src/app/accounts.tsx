import React from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { computeNetWorth } from '../services/networth';
import { TYPE_LABEL, TYPE_ORDER } from '../ui/labels';
import { Button, Card, Empty, ListRow, Money, Screen, Title } from '../ui/components';
import { useFocusData } from '../ui/hooks';
import { bankLogo } from '../ui/BankLogo';
import { colors, space } from '../ui/theme';
import { cardColor } from '../lib/banks';
import { formatCurrency, isForeign } from '../lib/currency';
import { formatMoney } from '../lib/money';
import { MASK, useAmountsHidden } from '../ui/privacy';

export default function Accounts() {
  const router = useRouter();
  const { data } = useFocusData((db) => computeNetWorth(db));
  const hidden = useAmountsHidden();
  if (!data) return <Screen>{null}</Screen>;
  return (
    <Screen>
      {data.accounts.length === 0 ? <Empty text="No accounts yet." /> : null}
      {TYPE_ORDER.map((type) => {
        const list = data.accounts.filter((a) => a.account.type === type);
        if (!list.length) return null;
        return (
          <View key={type}>
            <Title>{TYPE_LABEL[type]}</Title>
            <Card style={{ paddingVertical: space.xs }}>
              {list.map(({ account: a, value, native, currency, rate }) => (
                <ListRow
                  key={a.id}
                  icon={a.icon}
                  iconColor={cardColor(a)}
                  leading={bankLogo(a)}
                  title={a.name}
                  subtitle={
                    isForeign(currency) && !hidden
                      ? `${rate ? `≈ ${formatMoney(value)}` : 'No rate yet'}${a.include_in_networth ? '' : ' · not in net worth'}`
                      : !a.include_in_networth ? 'Not in net worth' : a.credit_due_day ? `Due day ${a.credit_due_day}` : null
                  }
                  right={
                    isForeign(currency) ? (
                      <Text style={{ fontWeight: '700', color: native < 0 ? colors.expense : colors.text, fontVariant: ['tabular-nums'] }}>{hidden ? MASK : formatCurrency(native, currency)}</Text>
                    ) : (
                      <Money cents={value} colored={value < 0} style={{ fontWeight: '700' }} />
                    )
                  }
                  onPress={() => router.push({ pathname: '/account/[id]', params: { id: a.id } })}
                />
              ))}
            </Card>
          </View>
        );
      })}
      <Button title="Add account" icon="add" onPress={() => router.push({ pathname: '/account-edit', params: { id: 'new' } })} style={{ marginTop: space.md }} />
    </Screen>
  );
}
