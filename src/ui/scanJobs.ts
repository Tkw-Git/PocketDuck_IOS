import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { useSQLiteContext } from 'expo-sqlite';
import { jobsVersion, latestBatchId, listBatch, subscribeJobs, type ScanJob } from '../services/scanQueue';

/** Live list of one batch's scan jobs (the newest batch when `batchId` is empty). Re-reads on every job change. */
export function useScanBatch(batchId?: string | null) {
  const db = useSQLiteContext();
  const version = useSyncExternalStore(subscribeJobs, jobsVersion, jobsVersion);
  const [state, setState] = useState<{ batchId: string | null; jobs: ScanJob[]; loaded: boolean; error: string | null }>({
    batchId: batchId ?? null,
    jobs: [],
    loaded: false,
    error: null,
  });

  const load = useCallback(async () => {
    try {
      const id = batchId || (await latestBatchId(db));
      const jobs = id ? await listBatch(db, id) : [];
      setState({ batchId: id, jobs, loaded: true, error: null });
    } catch (e) {
      setState((s) => ({ ...s, loaded: true, error: (e as Error).message }));
    }
  }, [db, batchId]);

  useEffect(() => {
    load();
  }, [load, version]);

  return { ...state, reload: load };
}
