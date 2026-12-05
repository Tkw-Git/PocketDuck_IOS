import React, { useState } from 'react';
import { Alert, View } from 'react-native';
import * as repo from '../db/repo';
import { budgetOverview } from '../services/budgets';
import { monthOf, today } from '../lib/dates';
import { parseAmount } from '../lib/money';
import { Button, Card, Icon, Muted, Screen, Title, styles as s } from '../ui/components';
import { BudgetRow } from '../ui/BudgetRow';
import { useFocusData } from '../ui/hooks';
import { AmountField } from '../ui/AmountKeypad';
import { colors, space } from '../ui/theme';

export default function Budgets() {
  const month = monthOf(today());
  const [edits, setEdits] = useState<Record<string, string>>({});
  const { data, reload, db } = useFocusData(async (d) => {
    const [ov, cats, budgets] = await Promise.all([budgetOverview(d, month), repo.listCategories(d), repo.listBudgets(d)]);
    return { ov, cats: cats.filter((c) => c.kind === 'expense' && !c.parent_id), budgets: new Map(budgets.map((b) => [b.category_id, b.amount])) };
  });
  if (!data) return <Screen>{null}</Screen>;

  const saveAll = async () => {
    for (const [cat, v] of Object.entries(edits)) {
      if (v.trim() === '') await repo.setBudget(db, cat, null);
      else {
        const c = parseAmount(v);
        if (c === null) return Alert.alert('Budget', `"${v}" is not a valid amount.`);
        await repo.setBudget(db, cat, c);
      }
    }
    setEdits({});
    reload();
  };

  return (
    <Screen footer={<Button title="Save budgets" icon="checkmark" onPress={saveAll} disabled={!Object.keys(edits).length} style={{ flex: 1 }} />}>
      {data.ov.total ? (
        <Card>
          <BudgetRow name="All budgets this month" pace={data.ov.total} />
        </Card>
      ) : null}
      {data.ov.lines.length ? (
        <Card>
          {data.ov.lines.map((l) => (
            <BudgetRow key={l.category.id} name={l.category.name} icon={l.category.icon} color={l.category.color} pace={l.pace} />
          ))}
        </Card>
      ) : null}

      <Title>Monthly budget per category</Title>
      <Muted style={{ marginBottom: space.md }}>Same amount every month. Leave blank for no budget. Sub-categories count towards their parent.</Muted>
      <Card style={{ paddingVertical: space.xs }}>
        {data.cats.map((c) => {
          const current = data.budgets.get(c.id);
          const v = edits[c.id] ?? (current ? (current / 100).toFixed(0) : '');
          return (
            <View key={c.id} style={[s.row, { paddingVertical: 6 }]}>
              <View style={[s.rowIcon, { backgroundColor: c.color + '22' }]}>
                <Icon name={c.icon} size={18} color={c.color} />
              </View>
              <Muted style={{ flex: 1, color: colors.text, fontWeight: '600', fontSize: 15 }}>{c.name}</Muted>
              <AmountField
                value={v}
                onChange={(t) => setEdits((e) => ({ ...e, [c.id]: t }))}
                label={`${c.name} budget`}
                hideLabel
                prefix=""
                placeholder="—"
                style={{ width: 140, marginBottom: 0 }}
              />
            </View>
          );
        })}
      </Card>
    </Screen>
  );
}
