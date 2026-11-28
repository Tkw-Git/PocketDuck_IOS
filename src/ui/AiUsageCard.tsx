// Settings → AI: today's AI reads per provider and what is left of the free limit (where the provider tells us).
import React, { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useSQLiteContext } from 'expo-sqlite';
import * as SecureStore from 'expo-secure-store';
import { deepseekBalance, keyNameFor, loadUsage, PROVIDERS, providerName, type AiProvider } from '../services/ai';
import type { Usage } from '../lib/aiUsage';
import { Button, Muted } from './components';
import { colors, space } from './theme';

interface Row {
  provider: AiProvider;
  usage: Usage;
  balance: string | null;
}

const hhmm = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

function detail(r: Row): string {
  const reads = `${r.usage.count} read${r.usage.count === 1 ? '' : 's'} today`;
  const hit = r.usage.limitHitAt ? ` · hit its limit at ${hhmm(r.usage.limitHitAt)}` : '';
  if (r.provider === 'deepseek') return `${reads} · paid, no free limit${r.balance ? ` · balance ${r.balance}` : ''}${hit}`;
  const q = r.usage.requests;
  if (q) {
    // Groq sends its own count with every reply (requests per day).
    const stale = new Date(q.at).toDateString() !== new Date().toDateString();
    return `${reads} · free limit ${stale ? q.limit.toLocaleString() : `${q.remaining.toLocaleString()} of ${q.limit.toLocaleString()} left`} per day${hit}`;
  }
  if (r.provider === 'groq') return `${reads} · free daily limit shows after your first Groq read${hit}`;
  return `${reads} · free daily limit (Google doesn't say how much is left)${hit}`;
}

export function AiUsageCard({ refresh, autoSwitch }: { refresh: number; autoSwitch: boolean }) {
  const db = useSQLiteContext();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [checking, setChecking] = useState(false);

  const fetchRows = useCallback(
    async (withBalance: boolean): Promise<Row[]> => {
      const out: Row[] = [];
      for (const p of PROVIDERS) {
        let key: string | null = null;
        try {
          key = await SecureStore.getItemAsync(keyNameFor(p));
        } catch {
          key = null;
        }
        if (!key) continue;
        out.push({ provider: p, usage: await loadUsage(db, p), balance: p === 'deepseek' && withBalance ? await deepseekBalance(key) : null });
      }
      return out;
    },
    [db],
  );
  const load = async (withBalance: boolean) => setRows(await fetchRows(withBalance));

  useEffect(() => {
    let live = true;
    fetchRows(true)
      .catch(() => [] as Row[])
      .then((r) => {
        if (live) setRows(r);
      });
    return () => {
      live = false;
    };
  }, [fetchRows, refresh]);

  if (!rows) return null;
  if (!rows.length) return <Muted style={{ marginBottom: space.md }}>Add a key above to see your AI use here.</Muted>;

  return (
    <View style={{ marginBottom: space.md }}>
      {rows.map((r) => (
        <View key={r.provider} style={{ paddingVertical: space.sm, borderBottomWidth: 1, borderBottomColor: colors.line }}>
          <Text style={{ color: colors.text, fontWeight: '700' }}>{providerName(r.provider)}</Text>
          <Muted>{detail(r)}</Muted>
        </View>
      ))}
      <Muted style={{ marginTop: space.sm, fontSize: 12 }}>
        {rows.length > 1
          ? autoSwitch
            ? 'When one hits its limit, the next one with a key reads the image instead (free ones first).'
            : 'Switching is off: a limit stops the scan.'
          : 'Add a second key (Gemini or Groq are free) so scans keep working when this one hits its limit.'}
      </Muted>
      <Button
        title="Refresh"
        icon="refresh"
        kind="ghost"
        loading={checking}
        onPress={async () => {
          setChecking(true);
          await load(true).catch(() => {});
          setChecking(false);
        }}
      />
    </View>
  );
}
