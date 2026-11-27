import React, { useState } from 'react';
import { Alert } from 'react-native';
import { useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { exportBackup, exportCsv } from '../services/backup';
import { Button, Card, Muted, Screen, Title } from '../ui/components';
import { space } from '../ui/theme';

export default function ImportExport() {
  const router = useRouter();
  const db = useSQLiteContext();
  const [busy, setBusy] = useState<'csv' | 'backup' | null>(null);
  const share = async (kind: 'csv' | 'backup') => {
    setBusy(kind);
    try {
      if (kind === 'csv') await exportCsv(db);
      else await exportBackup(db);
    } catch (error) {
      Alert.alert('Could not export', (error as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Screen>
      <Card>
        <Title>Import transactions</Title>
        <Muted style={{ marginBottom: space.md }}>Bring in a CSV or Excel file. Check the preview before saving.</Muted>
        <Button title="Import CSV or Excel" icon="push" onPress={() => router.push('/import')} disabled={!!busy} />
      </Card>
      <Card>
        <Title>Advanced import with AI</Title>
        <Muted style={{ marginBottom: space.md }}>
          Long PDF statements, several files, or data from another money app. Send our prompt to any AI chat with your files, then paste its reply back.
        </Muted>
        <Button title="Advanced import" icon="sparkles" kind="secondary" onPress={() => router.push('/advanced-import')} disabled={!!busy} />
      </Card>
      <Card>
        <Title>Export transactions</Title>
        <Muted style={{ marginBottom: space.md }}>Share a CSV copy of your transaction history.</Muted>
        <Button title="Export CSV" icon="document-text" onPress={() => share('csv')} loading={busy === 'csv'} disabled={!!busy} />
      </Card>
      <Card>
        <Title>Back up your data</Title>
        <Muted style={{ marginBottom: space.md }}>Share a backup file for safekeeping. AI keys are not included.</Muted>
        <Button title="Back up now" icon="cloud-upload" onPress={() => share('backup')} loading={busy === 'backup'} disabled={!!busy} />
      </Card>
    </Screen>
  );
}
