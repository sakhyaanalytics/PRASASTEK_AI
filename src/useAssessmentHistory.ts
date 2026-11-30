import {useCallback, useEffect, useRef, useState} from 'react';
import {apiRequest} from './apiClient.mjs';
import type {ApiOutcome} from './apiClient.d.mts';
import {classifyHistoryOutcome, HISTORY_DISPLAY_LIMIT, HISTORY_PATH} from './assessmentHistoryClient.mjs';
import type {HistoryResponse} from './assessmentHistoryClient.d.mts';

// QUICKWIN-07 — loads the newest Persistent Local Governance History records for the Pulse and
// Monitoring. Only the latest request may update state; stale or unmounted responses are dropped.

export type HistoryState =
  | {phase: 'loading'; result: HistoryResponse | null; error: ''}
  | {phase: 'ready'; result: HistoryResponse; error: ''}
  | {phase: 'error'; result: null; error: string};

const REQUEST_TIMEOUT_MS = 10000;
const timed = <T,>(p: Promise<ApiOutcome<T>>): Promise<ApiOutcome<T>> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<ApiOutcome<T>>(resolve => {
    timer = setTimeout(() => resolve({ok: false, kind: 'network', error: 'Request timed out'}), REQUEST_TIMEOUT_MS);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(timer));
};

/** Re-reads when `refreshToken` changes; `reload` is for user-initiated refreshes. */
export function useAssessmentHistory(refreshToken = 0): [HistoryState, () => void] {
  const [state, setState] = useState<HistoryState>({phase: 'loading', result: null, error: ''});
  const requestId = useRef(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const load = useCallback(() => {
    const id = ++requestId.current;
    timed(apiRequest(`${HISTORY_PATH}?limit=${HISTORY_DISPLAY_LIMIT}`)).then(outcome => {
      if (!mounted.current || id !== requestId.current) return;
      const c = classifyHistoryOutcome(outcome);
      // A failed re-read never keeps showing earlier records as if they were current.
      setState(c.ok ? {phase: 'ready', result: c.result, error: ''} : {phase: 'error', result: null, error: c.message});
    });
  }, []);
  useEffect(() => { load(); }, [load, refreshToken]);
  const reload = useCallback(() => { setState(s => ({phase: 'loading', result: s.result, error: ''})); load(); }, [load]);
  return [state, reload];
}
