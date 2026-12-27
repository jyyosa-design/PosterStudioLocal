// One controller belongs to one paired bridge, not to a global user or a recent window.
import { createConnection } from 'node:net';
import { createInterface } from 'node:readline';
import { randomUUID } from 'node:crypto';

const uuid = (value) =>
  typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(value);

export function projectDispatch(send, notify, { ackMs = 15000, runMs = 0, readMs = runMs } = {}) {
  let binding,
    active,
    timer,
    recovering = false,
    closed = false;
  const used = new Set();
  const status = (state, reviewId, note) => notify({ state, reviewId, binding, note });
  function cancel(reviewId, reason = 'cancelled') {
    if (!active || active.id !== reviewId || active.ending) return;
    clearTimeout(timer);
    active.ending = reason;
    status('cancelling', reviewId);
    send({ type: 'interrupt', reviewId });
  }
  function timeout(ms) {
    clearTimeout(timer);
    if (!ms) return; // Accepted turns may finish without ever reading the canvas.
    const id = active.id;
    timer = setTimeout(() => cancel(id, 'timeout'), ms);
    timer.unref();
  }
  function command(msg) {
    if (!msg || closed) return;
    const { action, project, reviewId } = msg;
    if (action === 'bind' && typeof project === 'string' && project.length && project.length <= 512) {
      binding ??= { project, key: randomUUID() };
      return status(binding.project === project ? 'bound' : 'wrongProject');
    }
    if (!uuid(reviewId)) return;
    if (!binding || binding.project !== project || binding.key !== msg.key)
      return status('wrongProject', reviewId);
    if (action === 'cancel') return cancel(reviewId);
    if (action !== 'start') return;
    if (used.has(reviewId))
      return status(
        active?.id === reviewId ? (active.ending ? 'cancelling' : active.state) : 'expired',
        reviewId,
      );
    if (recovering) {
      if (used.size < 4096) used.add(reviewId);
      return status('interrupted', reviewId);
    }
    if (active) return status('busy', reviewId);
    // Never evict receipts and accidentally run an old request again.
    if (used.size >= 4096) return status('expired', reviewId);
    used.add(reviewId);
    active = { id: reviewId, state: 'sending' };
    status('sending', reviewId);
    timeout(ackMs);
    const instruction = typeof msg.instruction === 'string' ? msg.instruction : undefined;
    send({ type: 'start', reviewId, ...(instruction ? { instruction } : {}) });
  }
  function host(msg) {
    if (closed) return;
    if (msg.type === 'recovering' && !recovering) {
      recovering = true;
      clearTimeout(timer);
      const id = active?.id;
      active = undefined;
      status('recovering', id);
      return;
    }
    if (msg.type === 'recovered' && recovering) {
      recovering = false;
      status('recovered');
      return;
    }
    if (!active || active.id !== msg.reviewId) return;
    if (msg.type === 'accepted' && !active.ending && active.state === 'sending') {
      active.state = 'accepted';
      timeout(readMs);
      status('accepted', active.id);
    }
    if (msg.type === 'finished') {
      clearTimeout(timer);
      const { id, ending } = active;
      active = undefined;
      status(ending || (msg.ok ? 'finished' : 'failed'), id, !ending && msg.ok ? msg.note : undefined);
    }
  }
  function permits(reviewId) {
    return !closed && !!active && !active.ending && active.id === reviewId;
  }
  function read(reviewId) {
    if (!permits(reviewId) || active.state === 'read') return;
    active.state = 'read';
    timeout(runMs);
    send({ type: 'read', reviewId });
    status('read', reviewId);
  }
  return {
    command,
    host,
    permits,
    read,
    cancel,
    binding: () => binding,
    recovering: () => recovering,
    suspend: () => cancel(active?.id),
    close() {
      cancel(active?.id);
      closed = true;
      clearTimeout(timer);
    },
  };
}

// The launcher passes a private Unix socket only to its own stdio child.
// Only the review ID and plain user instruction travel to the launcher at start.
export function attachProject(path, pairingCode, notify, dispose, attach) {
  const socket = createConnection(path);
  const send = (msg) => socket.write(JSON.stringify(msg) + '\n');
  const controller = projectDispatch(send, notify);
  socket.once('connect', () => send({ type: 'pair', pairingCode }));
  socket.on('error', () => socket.destroy());
  socket.once('close', dispose);
  createInterface({ input: socket }).on('line', (line) => {
    try {
      const msg = JSON.parse(line);
      if (msg.type === 'attach' && attach) attach(msg.pipe);
      else controller.host(msg);
    } catch {
      socket.destroy();
    }
  });
  return {
    ...controller,
    transport: (type) => send({ type }),
    images: (reviewId, count) => send({ type: 'images', reviewId, count }),
    close() {
      controller.close();
      socket.end();
    },
  };
}
