import React from 'react';
import { Text, View } from 'react-native';
import { paceLabel, type Pace } from '../lib/budget';
import { formatMoney } from '../lib/money';
import { PaceBar } from './charts';
import { Icon } from './components';
import { colors } from './theme';

export function paceColor(p: Pace) {
  return p.status === 'over_budget' ? colors.danger : p.status === 'over_pace' ? colors.warn : colors.primary;
}

export function BudgetRow({ name, icon, color, pace }: { name: string; icon?: string; color?: string; pace: Pace }) {
  return (
    <View style={{ paddingVertical: 8 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        {icon ? <Icon name={icon} size={16} color={color} /> : null}
        <Text style={{ flex: 1, fontWeight: '600', color: colors.text }} numberOfLines={1}>
          {name}
        </Text>
        <Text style={{ color: colors.text, fontVariant: ['tabular-nums'] }}>
          {formatMoney(pace.spent)} <Text style={{ color: colors.faint }}>/ {formatMoney(pace.budget)}</Text>
        </Text>
      </View>
      <PaceBar ratio={pace.ratio} expected={pace.expectedRatio} color={paceColor(pace)} />
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        <Text style={{ fontSize: 12, color: paceColor(pace) }}>{paceLabel(pace)}</Text>
        <Text style={{ fontSize: 12, color: colors.sub }}>
          {pace.remaining >= 0 ? `${formatMoney(pace.perDayLeft)}/day left` : `${formatMoney(-pace.remaining)} over`}
        </Text>
      </View>
    </View>
  );
}
