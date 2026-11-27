import React from 'react';
import { ScrollView } from 'react-native';
import type { Account } from '../db/repo';
import { Chip } from './components';
import { bankLogo } from './BankLogo';
import { space } from './theme';
import { cardColor } from '../lib/banks';

export function AccountChips({ accounts, value, onChange, exclude }: { accounts: Account[]; value: string | null; onChange: (id: string) => void; exclude?: string | null }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: space.sm }}>
      {accounts
        .filter((a) => !a.archived && a.id !== exclude)
        .map((a) => (
          <Chip key={a.id} label={a.name} icon={a.icon} leading={bankLogo(a, 16)} color={cardColor(a)} selected={a.id === value} onPress={() => onChange(a.id)} />
        ))}
    </ScrollView>
  );
}
