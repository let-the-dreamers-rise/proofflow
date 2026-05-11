import type { SseProgressEvent } from '@proofflow/shared';
import { CFG } from './config';

export function openProgressStream(
  wallet: string,
  onEvent: (e: SseProgressEvent) => void,
): () => void {
  const url = `${CFG.apiUrl}/sse/progress?wallet=${encodeURIComponent(wallet)}`;
  const es = new EventSource(url);

  const dispatch = (raw: string) => {
    try {
      onEvent(JSON.parse(raw) as SseProgressEvent);
    } catch (e) {
      console.error('bad SSE payload', e);
    }
  };
  for (const k of [
    'queued',
    'mpc-handshake',
    'mpc-shard-confirmed',
    'mpc-completed',
    'attestation-issued',
    'error',
  ] as const) {
    es.addEventListener(k, (e) => dispatch((e as MessageEvent).data));
  }
  return () => es.close();
}
