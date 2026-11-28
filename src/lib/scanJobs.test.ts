import { describe, expect, it } from 'vitest';
import { planJob, resultHeadline, resumeStep, stepProgress, summarise, type JobView, type PhoneFacts, type Settings } from './scanJobs';

const facts = (p: Partial<PhoneFacts> = {}): PhoneFacts => ({ ocr: true, hasText: true, hasBill: true, looksLikeList: false, sure: false, duplicate: false, ...p });
const set = (s: Partial<Settings> = {}): Settings => ({ aiReady: false, alwaysAi: false, autoAdd: true, forceAi: false, ...s });
const job = (step: JobView['step'], result: JobView['result'] = null, detail: JobView['detail'] = {}): JobView => ({ step, result, detail });

describe('planJob (what happens to one shared image)', () => {
  it('adds a sure bill from a known shop automatically', () => {
    expect(planJob(facts({ sure: true }), set())).toEqual({ kind: 'add' });
  });
  it('sends an unsure bill to the Review queue, and a sure one too when auto-add is off', () => {
    expect(planJob(facts(), set())).toEqual({ kind: 'review' });
    expect(planJob(facts({ sure: true }), set({ autoAdd: false }))).toEqual({ kind: 'review' });
  });
  it('never auto-adds a bill that looks already saved', () => {
    expect(planJob(facts({ sure: true, duplicate: true }), set())).toEqual({ kind: 'duplicate' });
  });
  it('asks before using AI on a list or an unreadable image: it fails until the user taps Try AI', () => {
    expect(planJob(facts({ looksLikeList: true, hasBill: false }), set({ aiReady: true }))).toEqual({ kind: 'fail', reason: 'A list of transactions needs AI' });
    expect(planJob(facts({ hasBill: false }), set({ aiReady: true }))).toEqual({ kind: 'fail', reason: "Couldn't find a total" });
    expect(planJob(facts({ looksLikeList: true, hasBill: false }), set({ aiReady: true, forceAi: true }))).toEqual({ kind: 'ai' });
  });
  it('uses AI for Always AI, Try AI, and builds without on-phone reading — only when AI is set up', () => {
    expect(planJob(facts({ sure: true }), set({ aiReady: true, alwaysAi: true }))).toEqual({ kind: 'ai' });
    expect(planJob(facts({ hasBill: false }), set({ aiReady: true, forceAi: true }))).toEqual({ kind: 'ai' });
    expect(planJob(facts({ ocr: false, hasText: false, hasBill: false }), set({ aiReady: true }))).toEqual({ kind: 'ai' });
    expect(planJob(facts({ looksLikeList: true, hasBill: false }), set())).toEqual({ kind: 'fail', reason: 'A list of transactions needs AI' });
  });
  it('explains failures in plain words', () => {
    expect(planJob(facts({ ocr: false, hasText: false, hasBill: false }), set())).toEqual({ kind: 'fail', reason: 'Reading needs the app build or AI' });
    expect(planJob(facts({ hasText: false, hasBill: false }), set())).toEqual({ kind: 'fail', reason: 'No text found' });
    expect(planJob(facts({ hasBill: false }), set())).toEqual({ kind: 'fail', reason: "Couldn't find a total" });
  });
});

describe('progress and wording', () => {
  it('steps move the bar from 0 to 1', () => {
    expect(stepProgress('waiting')).toBe(0);
    expect(stepProgress('reading')).toBe(0.25);
    expect(stepProgress('done')).toBe(1);
  });
  it('headlines each result', () => {
    expect(resultHeadline(job('reading'))).toEqual({ text: 'Reading text…', tone: 'busy' });
    expect(resultHeadline(job('done', 'added'))).toEqual({ text: 'Added', tone: 'ok' });
    expect(resultHeadline(job('done', 'review', { count: 4 }))).toEqual({ text: 'Found 4 transactions', tone: 'ok' });
    expect(resultHeadline(job('done', 'review'))).toEqual({ text: 'Needs a check', tone: 'warn' });
    expect(resultHeadline(job('done', 'failed', { reason: "Couldn't find a total" }))).toEqual({ text: "Couldn't find a total", tone: 'error' });
  });
  it('summarises a batch while running and when finished', () => {
    const running = summarise([job('done', 'added'), job('finding'), job('waiting')]);
    expect(running.headline).toBe('1 of 3 done');
    expect(running.running).toBe(true);
    expect(running.progress).toBeCloseTo((1 + 0.5 + 0) / 3);
    const done = summarise([job('done', 'added'), job('done', 'review'), job('done', 'failed'), job('done', 'removed')]);
    expect(done.headline).toBe('All done · 1 added · 1 to check in the Review queue · 1 not read');
    expect(done.running).toBe(false);
    expect(summarise([job('done', 'failed'), job('done', 'failed')]).headline).toBe('None of the 2 images had a total');
    expect(summarise([]).headline).toBe('Nothing to scan');
  });
  it('restarts half-read jobs after the app was closed', () => {
    expect(resumeStep('ai')).toBe('waiting');
    expect(resumeStep('done')).toBe('done');
  });
});

describe('emulator fix: duplicates are not in the Review queue', () => {
  it('counts possible duplicates apart from items to check', () => {
    const s = summarise([job('done', 'duplicate'), job('done', 'duplicate'), job('done', 'review')]);
    expect(s.toCheck).toBe(1);
    expect(s.headline).toBe('All done · 1 to check in the Review queue · 2 already added?');
  });
});

describe('fix round 1: screenshots report transactions, not images', () => {
  it('counts every row a screenshot found', () => {
    const s = summarise([job('done', 'review', { count: 4 }), job('done', 'review', { count: 5 })]);
    expect(s.toCheck).toBe(9);
    expect(s.headline).toBe('All done · 9 to check in the Review queue');
  });
});
