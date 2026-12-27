import type { RenderInput } from './engine';

// The full-resolution LibRaw decode is synchronous. Never run a speculative
// decode on the interactive worker or allow it to queue for multiple photos.
export function canPredecode(pixels: number, cores: number, memory?: number) {
  return pixels > 0 && pixels <= 36_000_000 && cores >= 6 && (memory === undefined || memory >= 8);
}

export function predecoder(target: Worker, resources: { worker: string; wasm: string }) {
  let timer: number | undefined;
  let stop: (() => void) | undefined;
  let inFlight: Promise<void> | undefined;
  let attempted = false;
  let idle: number | undefined;
  function cancelTimer() {
    clearTimeout(timer);
    if (idle !== undefined) window.cancelIdleCallback(idle);
    idle = undefined;
  }
  function cancel() {
    cancelTimer();
    stop?.();
  }
  function schedule(input: RenderInput, pixels: number) {
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory;
    if (attempted || !canPredecode(pixels, navigator.hardwareConcurrency, memory)) return;
    cancelTimer();
    const start = () => {
      if (document.hidden) return;
      attempted = true;
      inFlight = new Promise<void>((resolve) => {
        let decoder: Worker | undefined;
        const timeout = setTimeout(done, 30000);
        function done() {
          clearTimeout(timeout);
          document.removeEventListener('visibilitychange', onVisibility);
          decoder?.terminate();
          stop = undefined;
          resolve();
        }
        function onVisibility() {
          if (document.hidden) done();
        }
        stop = done;
        document.addEventListener('visibilitychange', onVisibility);
        try {
          decoder = new Worker(resources.worker, { type: 'module' });
          decoder.onerror = done;
          decoder.onmessage = ({ data }) => {
            try {
              if (data.warmed?.sourceId === input.sourceId)
                target.postMessage(data, [data.warmed.data.buffer]);
            } finally {
              done();
            }
          };
          decoder.postMessage({ ...input, wasm: resources.wasm, full: true, warmOnly: true });
        } catch {
          // Unsupported workers or memory pressure simply leave on-demand decode in place.
          done();
        }
      });
    };
    timer = window.setTimeout(() => {
      if (window.requestIdleCallback) idle = window.requestIdleCallback(start, { timeout: 1200 });
      else start();
    }, 550);
  }
  return { cancel, cancelTimer, schedule, pending: () => (stop ? inFlight : undefined) };
}
