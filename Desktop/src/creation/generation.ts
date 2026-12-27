import { z } from 'zod';

const command = z
  .object({
    reviewId: z.string().uuid(),
    expectedVersion: z.number().int().positive(),
    action: z.enum(['start', 'status', 'cancel']),
    idempotencyKey: z.string().min(8).max(100),
    prompt: z.string().trim().min(1).max(1600).optional(),
  })
  .strict();
type State = 'running' | 'completed' | 'cancelled' | 'unknown';
type Output = { assetId: string; width: number; height: number; sha256: string };
type Job = {
  key: string;
  state: State;
  prompt: string;
  controller: AbortController;
  result?: Output;
  message?: string;
};
type Run = (prompt: string, signal: AbortSignal) => Promise<Output>;

// Exactly one launch per explicit grant. A lost reply never releases the
// reservation. No promises about refunds or the provider's actual charges.
export class Generation {
  private job?: Job;
  status() {
    const job = this.job;
    if (!job) return;
    return {
      idempotencyKey: job.key,
      state: job.state,
      message: job.message,
      ...job.result,
      provider: 'agy',
      kind: 'text',
      modelVerified: false,
      automaticRetries: 0,
    };
  }
  cancel() {
    if (this.job?.state === 'running') {
      this.job.state = 'cancelled';
      this.job.controller.abort();
    }
  }
  handle(input: unknown, consume: () => boolean, run: Run, notify: () => void) {
    const a = command.parse(input);
    if (this.job) {
      if (a.idempotencyKey !== this.job.key) throw Error('本轮 AGY 委托次数已用完，未再次发送');
      if (a.action === 'start' && a.prompt !== this.job.prompt) throw Error('幂等键已使用');
      if (a.action === 'cancel') {
        this.cancel();
        notify();
      }
      return this.status()!;
    }
    if (a.action !== 'start' || !a.prompt) throw Error('没有对应任务，开始时请提供文字描述');
    if (!consume()) throw Error('尚未授权本轮 AGY 文字生图');
    const job: Job = {
      key: a.idempotencyKey,
      state: 'running',
      controller: new AbortController(),
      prompt: a.prompt,
    };
    this.job = job;
    notify();
    void Promise.resolve()
      .then(() => {
        job.controller.signal.throwIfAborted();
        return run(job.prompt, job.controller.signal);
      })
      .then(
        (result) => {
          if (job.state === 'running') {
            job.result = result;
            job.state = 'completed';
          }
        },
        (e) => {
          if (job.state === 'running') {
            job.state = 'unknown';
            job.message = e instanceof Error ? e.message : '未获得可验证结果，请核对服务记录';
          }
        },
      )
      .finally(notify);
    return this.status()!;
  }
}
