import React, { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import * as repo from '../db/repo';
import { nestingError } from '../lib/categories';
import { Button, Card, Chip, Field, Icon, Label, ListRow, Muted, Screen, Segmented, Title, styles as s } from '../ui/components';
import { useFocusData } from '../ui/hooks';
import { ACCOUNT_COLORS } from '../ui/labels';
import { useKeyboardHeight } from '../ui/keyboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radius, space } from '../ui/theme';

const ICONS = [
  'restaurant', 'cafe', 'cart', 'car', 'bus', 'train', 'bicycle', 'speedometer', 'bag-handle', 'shirt', 'flash', 'water', 'wifi',
  'home', 'film', 'game-controller', 'musical-notes', 'medkit', 'fitness', 'school', 'book', 'people', 'paw', 'cut', 'airplane',
  'gift', 'heart', 'shield-checkmark', 'receipt', 'briefcase', 'trophy', 'trending-up', 'cash', 'pricetag', 'ellipsis-horizontal',
];

interface Draft {
  id?: string;
  name: string;
  kind: 'expense' | 'income';
  parent_id: string | null;
  icon: string;
  color: string;
}

export default function Categories() {
  const [kind, setKind] = useState<'expense' | 'income'>('expense');
  const [draft, setDraft] = useState<Draft | null>(null);
  const kb = useKeyboardHeight();
  const insets = useSafeAreaInsets();
  const { data, reload, db } = useFocusData((d) => repo.listCategories(d));
  if (!data) return <Screen>{null}</Screen>;
  const tops = data.filter((c) => c.kind === kind && !c.parent_id);
  const hasChildren = !!draft?.id && data.some((c) => c.parent_id === draft.id);

  const save = async () => {
    if (!draft?.name.trim()) return Alert.alert('Name', 'Enter a name.');
    const err = nestingError(data, draft.id, draft.parent_id);
    if (err) return Alert.alert('Can’t move this category', err);
    await repo.saveCategory(db, { ...draft, name: draft.name.trim() });
    setDraft(null);
    reload();
  };
  const remove = (c: repo.Category) =>
    Alert.alert(`Delete "${c.name}"?`, 'Transactions keep their amounts but become uncategorised. Sub-categories move to the top level.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await repo.deleteCategory(db, c.id);
          setDraft(null);
          reload();
        },
      },
    ]);

  return (
    <Screen footer={<Button title="Add category" icon="add" onPress={() => setDraft({ name: '', kind, parent_id: null, icon: 'pricetag', color: ACCOUNT_COLORS[0] })} style={{ flex: 1 }} />}>
      <Segmented
        value={kind}
        onChange={setKind}
        options={[
          { value: 'expense', label: 'Expense' },
          { value: 'income', label: 'Income' },
        ]}
      />
      {tops.map((t) => (
        <Card key={t.id} style={{ paddingVertical: space.xs }}>
          <ListRow icon={t.icon} iconColor={t.color} title={t.name} right={<Icon name="create-outline" size={18} color={colors.faint} />} onPress={() => setDraft({ ...t })} />
          {data
            .filter((c) => c.parent_id === t.id)
            .map((c) => (
              <View key={c.id} style={{ paddingLeft: 28 }}>
                <ListRow icon={c.icon} iconColor={c.color} title={c.name} right={<Icon name="create-outline" size={18} color={colors.faint} />} onPress={() => setDraft({ ...c })} />
              </View>
            ))}
        </Card>
      ))}
      <Modal visible={!!draft} animationType="slide" transparent onRequestClose={() => setDraft(null)}>
        <Pressable style={{ flex: 1, backgroundColor: colors.backdrop }} onPress={() => setDraft(null)} />
        {draft ? (
          <View style={{ backgroundColor: colors.bg, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, maxHeight: '85%', padding: space.lg, paddingBottom: Math.max(space.lg + kb, insets.bottom + space.sm) }}>
            <ScrollView keyboardShouldPersistTaps="handled">
              <Title>{draft.id ? 'Edit category' : 'New category'}</Title>
              <Field label="Name" value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} autoFocus={!draft.id} />
              <Label>Inside (optional)</Label>
              {hasChildren ? (
                <Muted style={{ marginBottom: space.sm }}>This category has sub-categories, so it stays at the top level.</Muted>
              ) : null}
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', display: hasChildren ? 'none' : 'flex' }}>
                <Chip label="Top level" selected={!draft.parent_id} onPress={() => setDraft({ ...draft, parent_id: null })} />
                {tops
                  .filter((t) => t.id !== draft.id)
                  .map((t) => (
                    <Chip key={t.id} label={t.name} selected={draft.parent_id === t.id} onPress={() => setDraft({ ...draft, parent_id: t.id, color: draft.id ? draft.color : t.color })} />
                  ))}
              </View>
              <Label>Icon</Label>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: space.md }}>
                {ICONS.map((i) => (
                  <Pressable key={i} onPress={() => setDraft({ ...draft, icon: i })} style={[s.rowIcon, { backgroundColor: draft.icon === i ? draft.color : colors.card }]}>
                    <Icon name={i} size={18} color={draft.icon === i ? '#fff' : colors.sub} />
                  </Pressable>
                ))}
              </View>
              <Label>Colour</Label>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: space.lg }}>
                {ACCOUNT_COLORS.map((c) => (
                  <Pressable key={c} onPress={() => setDraft({ ...draft, color: c })} style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: c, borderWidth: draft.color === c ? 3 : 0, borderColor: colors.text }} />
                ))}
              </View>
            </ScrollView>
            {/* Always in reach, outside the scroll: users did not find Save at the end of the list. */}
            <View style={{ flexDirection: 'row', gap: space.sm, paddingTop: space.md, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line }}>
              {draft.id ? <Button title="Delete" icon="trash-outline" kind="danger" onPress={() => remove(draft as repo.Category)} /> : null}
              <Button title="Save" icon="checkmark" onPress={save} style={{ flex: 1 }} />
            </View>
          </View>
        ) : null}
      </Modal>
    </Screen>
  );
}
