// Pure rules for the Scan inbox: one job per shared image, its steps, what happened to it, and the batch summary.
// The runner (services/scanQueue.ts) does the work; this file decides and words it, so it can be unit-tested.

export type JobStep = 'waiting' | 'reading' | 'finding' | 'ai' | 'done';
/** added = saved (Undo possible) · review = waiting in the Review queue · duplicate = looks already saved
 *  failed = nothing usable · removed = you removed it · undone = added, then undone */
export type JobResult = 'added' | 'review' | 'duplicate' | 'failed' | 'removed' | 'undone';

export interface JobDetail {
  amount?: number; // cents
  merchant?: string;
  date?: string;
  /** Rows found in a transaction-history screenshot. */
  count?: number;
  /** Why it needs a check / why it failed. */
  reason?: string;
  /** The existing record this looks like. */
  dup?: { merchant: string; amount: number; date: string };
  /** The bill read on the phone, kept so "Keep anyway" can save it. */
  draft?: unknown;
  accountId?: string | null;
  /** AI could help (it is set up and not switched off). */
  canAi?: boolean;
}

export interface JobView {
  step: JobStep;
  result: JobResult | null;
  detail: JobDetail;
}

const STOPS: JobStep[] = ['waiting', 'reading', 'finding', 'ai', 'done'];

/** 0..1 for the step bar. AI is optional, so a job that skips it jumps from finding to done. */
export function stepProgress(step: JobStep): number {
  return STOPS.indexOf(step) / (STOPS.length - 1);
}

export function stepLabel(step: JobStep): string {
  switch (step) {
    case 'waiting':
      return 'Waiting';
    case 'reading':
      return 'Reading text';
    case 'finding':
      return 'Finding the total';
    case 'ai':
      return 'Asking AI';
    case 'done':
      return 'Done';
  }
}

export type Tone = 'ok' | 'warn' | 'error' | 'muted' | 'busy';

/** The headline for one image row, e.g. "Added", "Needs a check", "Couldn't find a total". */
export function resultHeadline(j: JobView): { text: string; tone: Tone } {
  if (j.step !== 'done') return { text: `${stepLabel(j.step)}…`, tone: 'busy' };
  switch (j.result) {
    case 'added':
      return { text: 'Added', tone: 'ok' };
    case 'review':
      return j.detail.count && j.detail.count > 1
        ? { text: `Found ${j.detail.count} transactions`, tone: 'ok' }
        : { text: 'Needs a check', tone: 'warn' };
    case 'duplicate':
      return { text: 'Already added?', tone: 'warn' };
    case 'failed':
      return { text: j.detail.reason ?? "Couldn't read this image", tone: 'error' };
    case 'undone':
      return { text: 'Undone', tone: 'muted' };
    case 'removed':
      return { text: 'Removed', tone: 'muted' };
    default:
      return { text: 'Done', tone: 'muted' };
  }
}

export interface BatchSummary {
  total: number;
  finished: number;
  added: number;
  toCheck: number;
  failed: number;
  running: boolean;
  /** 0..1, counting partial progress of the image being read. */
  progress: number;
  headline: string;
}

/** "2 of 3 done" and the overall bar. Removed images still count as finished. */
export function summarise(jobs: JobView[]): BatchSummary {
  const total = jobs.length;
  const finished = jobs.filter((j) => j.step === 'done').length;
  const added = jobs.filter((j) => j.step === 'done' && j.result === 'added').length;
  // Only 'review' items wait in the Review queue; possible duplicates are decided right here (Keep / Remove).
  // Transactions waiting in the Review queue (a screenshot can hold many).
  const toCheck = jobs.filter((j) => j.step === 'done' && j.result === 'review').reduce((s, j) => s + Math.max(1, j.detail.count ?? 1), 0);
  const dupes = jobs.filter((j) => j.step === 'done' && j.result === 'duplicate').length;
  const failed = jobs.filter((j) => j.step === 'done' && j.result === 'failed').length;
  const running = finished < total;
  const progress = total ? jobs.reduce((s, j) => s + stepProgress(j.step), 0) / total : 0;
  let headline: string;
  if (!total) headline = 'Nothing to scan';
  else if (running) headline = `${finished} of ${total} done`;
  else if (failed === total) headline = total === 1 ? 'No total found in this image' : `None of the ${total} images had a total`;
  else {
    const parts = [
      added ? `${added} added` : null,
      toCheck ? `${toCheck} to check in the Review queue` : null,
      dupes ? `${dupes} already added?` : null,
      failed ? `${failed} not read` : null,
    ].filter(Boolean);
    headline = parts.length ? `All done · ${parts.join(' · ')}` : 'All done';
  }
  return { total, finished, added, toCheck, failed, running, progress, headline };
}

export interface PhoneFacts {
  /** This build can read text on the phone (ML Kit). */
  ocr: boolean;
  /** Some text was found. */
  hasText: boolean;
  /** A single bill total + draft was found. */
  hasBill: boolean;
  /** The image looks like a list of transactions (needs AI for every row). */
  looksLikeList: boolean;
  /** Clear total, date, shop you've used before — safe to add without a check. */
  sure: boolean;
  /** An existing record matches this bill. */
  duplicate: boolean;
}

export interface Settings {
  /** AI is set up (key or server) and the scan mode is not "No AI". */
  aiReady: boolean;
  /** Scan mode "Always AI". */
  alwaysAi: boolean;
  /** "Add automatically when sure". */
  autoAdd: boolean;
  /** The user tapped "Try AI" on this image. */
  forceAi: boolean;
}

export type Plan = { kind: 'ai' } | { kind: 'add' } | { kind: 'review' } | { kind: 'duplicate' } | { kind: 'fail'; reason: string };

/**
 * What to do with one image after the phone read it. AI runs on its own only for "Always AI" or a build that
 * can't read on the phone; an image the phone can't read (a transaction list, no total) fails with `canAi`,
 * and the inbox asks before using AI ("Try AI" / "Read with AI").
 */
export function planJob(p: PhoneFacts, s: Settings): Plan {
  if (s.aiReady && (s.forceAi || s.alwaysAi || !p.ocr)) return { kind: 'ai' };
  if (!p.ocr) return { kind: 'fail', reason: 'Reading needs the app build or AI' };
  if (!p.hasText) return { kind: 'fail', reason: 'No text found' };
  if (p.looksLikeList) return { kind: 'fail', reason: 'A list of transactions needs AI' };
  if (!p.hasBill) return { kind: 'fail', reason: "Couldn't find a total" };
  if (p.duplicate) return { kind: 'duplicate' };
  if (s.autoAdd && p.sure) return { kind: 'add' };
  return { kind: 'review' };
}

/** Jobs left half-way when the app was closed go back to Waiting so they run again. */
export function resumeStep(step: JobStep): JobStep {
  return step === 'done' ? 'done' : 'waiting';
}
