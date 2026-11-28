// Scan inbox: every shared image gets a row with its own progress and result (added, to check, already added, not read).
// Reading runs in the background (services/scanQueue.ts), so leaving this screen doesn't stop it.
import React, { useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { Button, Card, Empty, Icon, Muted, ProgressBar, Screen } from '../ui/components';
import { colors, radius, space, themedSheet } from '../ui/theme';
import { useScanBatch } from '../ui/scanJobs';
import { MASK, useAmountsHidden } from '../ui/privacy';
import { goBack } from '../ui/nav';
import { keepJob, removeJob, retryWithAi, undoJob, type ScanJob } from '../services/scanQueue';
import { resultHeadline, stepLabel, stepProgress, summarise, type Tone } from '../lib/scanJobs';
import { formatMoney } from '../lib/money';
import { shortDate } from '../lib/dates';

const toneColor = (t: Tone) =>
  t === 'ok' ? colors.income : t === 'warn' ? colors.warnText : t === 'error' ? colors.danger : t === 'busy' ? colors.primary : colors.sub;
const toneIcon: Record<Tone, string> = { ok: 'checkmark-circle', warn: 'alert-circle', error: 'close-circle', muted: 'remove-circle-outline', busy: '' };

export default function ScanInbox() {
  const { batch } = useLocalSearchParams<{ batch?: string }>();
  const router = useRouter();
  const { jobs, loaded, error, reload } = useScanBatch(batch);
  const [viewing, setViewing] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const db = useSQLiteContext();

  if (!loaded) {
    return (
      <Screen>
        <View accessibilityRole="progressbar" accessibilityLabel="Loading" style={{ paddingVertical: space.xl }}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </Screen>
    );
  }
  if (error) {
    return (
      <Screen>
        <Empty icon="cloud-offline-outline" text={`Couldn't load the scans. ${error}`} action={<Button title="Try again" kind="secondary" onPress={reload} />} />
      </Screen>
    );
  }
  if (!jobs.length) {
    return (
      <Screen>
        <Empty icon="images-outline" text="No scans yet. Share a receipt or screenshot to PocketDuck from Gallery, WhatsApp or your e-wallet." />
      </Screen>
    );
  }

  const sum = summarise(jobs);
  // Images the phone couldn't read (lists, no total). Each row has "Try AI"; with several, one button asks for all.
  const aiLeft = sum.running ? [] : jobs.filter((j) => j.step === 'done' && j.result === 'failed' && j.detail.canAi);
  const readAllWithAi = async () => {
    setAsking(true);
    try {
      for (const j of aiLeft) await retryWithAi(db, j);
    } finally {
      setAsking(false);
    }
  };
  return (
    <Screen>
      <View style={st.summary}>
        <Text style={st.headline} accessibilityRole="header" accessibilityLiveRegion="polite">
          {sum.headline}
        </Text>
        <ProgressBar value={sum.progress} label={`Scanning, ${sum.finished} of ${sum.total} images done`} color={sum.failed === sum.total && !sum.running ? colors.danger : colors.primary} />
        <Muted style={{ marginTop: space.sm }}>
          {sum.running ? 'Read on your phone, one image at a time. You can leave this screen.' : 'Images are read on your phone first.'}
        </Muted>
      </View>

      {aiLeft.length > 1 ? (
        <Card>
          <Text style={st.askTitle}>{`${aiLeft.length} images couldn't be read on the phone`}</Text>
          <Muted>Transaction lists and unclear photos need AI. Read them with AI?</Muted>
          <Button title={`Read ${aiLeft.length} with AI`} icon="sparkles" onPress={readAllWithAi} loading={asking} style={{ marginTop: space.md }} />
        </Card>
      ) : null}

      <Card style={{ paddingVertical: 0, paddingHorizontal: space.md }}>
        {jobs.map((j, i) => (
          <JobRow key={j.id} job={j} index={i} last={i === jobs.length - 1} onView={() => setViewing(j.image_uri)} />
        ))}
      </Card>

      {sum.toCheck > 0 ? (
        <Button title={`Open Review queue (${sum.toCheck})`} icon="checkmark-done" kind="secondary" onPress={() => router.push('/review')} style={{ marginBottom: space.sm }} />
      ) : null}
      <Button title="Done" icon="checkmark" onPress={() => goBack(router)} />

      <Modal visible={!!viewing} transparent animationType="fade" onRequestClose={() => setViewing(null)}>
        <View style={st.viewer}>
          {viewing ? <Image source={{ uri: viewing }} style={{ flex: 1, width: '100%' }} resizeMode="contain" accessibilityLabel="Shared image" /> : null}
          <Pressable accessibilityRole="button" accessibilityLabel="Close image" onPress={() => setViewing(null)} style={st.viewerClose}>
            <Icon name="close" size={24} color="#fff" />
          </Pressable>
        </View>
      </Modal>
    </Screen>
  );
}

function JobRow({ job, index, last, onView }: { job: ScanJob; index: number; last: boolean; onView: () => void }) {
  const db = useSQLiteContext();
  const router = useRouter();
  const hidden = useAmountsHidden();
  const [busy, setBusy] = useState(false);
  const head = resultHeadline(job);
  const d = job.detail;
  const money = (c?: number) => (c === undefined ? '' : hidden ? MASK : formatMoney(c));
  const act = (fn: (db: ReturnType<typeof useSQLiteContext>, j: ScanJob) => Promise<unknown>) => async () => {
    setBusy(true);
    try {
      await fn(db, job);
    } finally {
      setBusy(false);
    }
  };

  let line: string | null = null;
  let actions: { label: string; onPress: () => void; primary?: boolean }[] = [];
  if (job.step === 'done') {
    switch (job.result) {
      case 'added':
        line = [money(d.amount), d.merchant].filter(Boolean).join(' · ');
        actions = [{ label: 'Undo', onPress: act(undoJob) }];
        break;
      case 'review':
        line = d.count && d.count > 1 ? `${d.count} transactions waiting in the Review queue` : [[money(d.amount), d.merchant].filter(Boolean).join(' · '), d.reason].filter(Boolean).join('\n');
        actions = [{ label: 'Open Review queue', onPress: () => router.push('/review'), primary: true }];
        break;
      case 'duplicate':
        line = d.dup ? `You have ${d.dup.merchant} ${money(d.dup.amount)} on ${shortDate(d.dup.date)}.` : null;
        actions = [
          { label: 'Keep anyway', onPress: act(keepJob) },
          { label: 'Remove', onPress: act(removeJob), primary: true },
        ];
        break;
      case 'failed':
        line = d.canAi ? 'Try AI to read it, or add it by hand.' : 'Add it by hand, or turn on AI in Settings.';
        actions = [...(d.canAi ? [{ label: 'Try AI', onPress: act(retryWithAi), primary: true }] : []), { label: 'Remove', onPress: act(removeJob) }];
        break;
      case 'undone':
        line = [money(d.amount), d.merchant].filter(Boolean).join(' · ') + ' was not saved.';
        break;
      default:
        break;
    }
  }

  const name = `Image ${index + 1}`;
  return (
    <View style={[st.row, !last && st.rowLine]}>
      <Pressable accessibilityRole="imagebutton" accessibilityLabel={`${name}, view full size`} onPress={onView} style={st.thumbWrap}>
        <Image source={{ uri: job.image_uri }} style={[st.thumb, job.result === 'removed' && { opacity: 0.4 }]} resizeMode="cover" />
      </Pressable>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={st.name}>{name}</Text>
        <View style={st.headRow} accessible accessibilityLabel={`${name}: ${head.text}`}>
          {head.tone === 'busy' ? <ActivityIndicator size="small" color={colors.primary} /> : <Icon name={toneIcon[head.tone]} size={18} color={toneColor(head.tone)} />}
          <Text style={[st.head, { color: head.tone === 'busy' ? colors.text : toneColor(head.tone) }]}>{head.text}</Text>
        </View>
        {job.step !== 'done' ? (
          <ProgressBar value={Math.max(stepProgress(job.step), 0.06)} label={`${name}: ${stepLabel(job.step)}`} style={{ marginTop: space.sm }} />
        ) : null}
        {line ? <Text style={st.line}>{line}</Text> : null}
        {actions.length ? (
          <View style={st.actions}>
            {actions.map((a) => (
              <Pressable
                key={a.label}
                accessibilityRole="button"
                accessibilityLabel={`${a.label}, ${name}`}
                disabled={busy}
                onPress={a.onPress}
                style={({ pressed }) => [st.action, a.primary && st.actionPrimary, (pressed || busy) && { opacity: 0.6 }]}
              >
                <Text style={[st.actionText, a.primary && { color: colors.primary }]}>{a.label}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
    summary: { marginBottom: space.lg },
    headline: { fontSize: 20, fontWeight: '700', color: colors.text, marginBottom: space.md },
    askTitle: { fontSize: 15, fontWeight: '700', color: colors.text, marginBottom: 4 },
    row: { flexDirection: 'row', gap: space.md, paddingVertical: space.md },
    rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
    thumbWrap: { width: 56, height: 72, borderRadius: radius.sm, overflow: 'hidden', backgroundColor: colors.segment },
    thumb: { width: 56, height: 72 },
    name: { fontSize: 12, color: colors.sub, fontWeight: '600' },
    headRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 },
    head: { fontSize: 15, fontWeight: '700', flexShrink: 1 },
    line: { color: colors.sub, fontSize: 13, marginTop: 4, lineHeight: 18 },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, marginTop: space.sm },
    action: { minHeight: 48, minWidth: 64, paddingHorizontal: space.md, justifyContent: 'center', alignItems: 'center', borderRadius: radius.md, borderWidth: 1, borderColor: colors.line },
    actionPrimary: { borderColor: colors.primary, backgroundColor: colors.primarySoft },
    actionText: { fontSize: 14, fontWeight: '700', color: colors.text },
    viewer: { flex: 1, backgroundColor: '#000', paddingVertical: 48 },
    viewerClose: { position: 'absolute', top: 16, right: 16, width: 48, height: 48, borderRadius: 24, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.5)' },
  }),
);
