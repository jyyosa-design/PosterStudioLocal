// Worker-local device. The caller serializes jobs, including error scopes.
// 1M pixels per dispatch keeps even 16-bit RGBA well below default binding limits.
export const tilePixels = 1 << 20;
type Stage = { code: string; pipeline: GPUComputePipeline };
let device: GPUDevice | undefined;
let last: Stage | undefined;
let finish: Stage | undefined;
// Only the two-pass RAW path uses this bounded pool. Programmable kernels
// always get fresh buffers. Bind the exact range so arrayLength excludes stale rows.
let scratch: GPUBuffer[] = [];
let draftSource: WeakRef<ArrayBuffer> | undefined;
export function releaseGpuScratch() {
  draftSource = undefined;
  for (const b of scratch) b.destroy();
  scratch = [];
}
async function compile(d: GPUDevice, code: string): Promise<Stage> {
  d.pushErrorScope('validation');
  try {
    const module = d.createShaderModule({ code });
    const pipeline = await d.createComputePipelineAsync({
      layout: 'auto',
      compute: { module, entryPoint: 'main' },
    });
    return { code, pipeline };
  } finally {
    const err = await d.popErrorScope();
    if (err) throw Error(err.message);
    if (device !== d) throw Error('WebGPU 设备已断开');
  }
}
export const windows = /Windows/i.test(navigator.userAgent);
let adapter: GPUAdapter | null | undefined;
// A RAW worker can select WebGL from the adapter vendor before opening a WebGPU device.
export async function computeAdapter() {
  if (!adapter) {
    const preferred = windows
      ? await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null)
      : null;
    adapter = preferred ?? await navigator.gpu?.requestAdapter();
  }
  return adapter;
}

async function computeDevice() {
  if (!device) {
    const selected = await computeAdapter();
    if (!selected) throw Error('当前环境未提供 WebGPU');
    const d = await selected.requestDevice().catch((error) => {
      adapter = undefined;
      throw error;
    });
    device = d;
    void d.lost.then(() => {
      if (device === d) {
        adapter = undefined;
        releaseGpuScratch();
        device = last = finish = undefined;
      }
    });
  }
  return device;
}

// An optional second pass writes RGBA8 back into the input buffer. Read the
// visible pixels and optional histogram in a single mapping.
export async function kernel(code: string, finish8?: string) {
  const d = await computeDevice();
  if (last?.code !== code) last = await compile(d, code);
  if (finish8 && finish?.code !== finish8) finish = await compile(d, finish8);
  const pipeline = last.pipeline;
  const second = finish8 ? finish!.pipeline : undefined;
  return async (
    input: ArrayBufferView<ArrayBuffer>,
    params: Float32Array<ArrayBuffer>,
    pixels: number,
    local?: Float32Array<ArrayBuffer>,
    output?: Uint8Array<ArrayBuffer> | Uint8ClampedArray<ArrayBuffer>,
    offset = 0,
    immutableDraft = false,
    counters?: Uint32Array<ArrayBuffer>,
  ) => {
    if (second && (!local || pixels > tilePixels || input.byteLength !== pixels * 8))
      throw Error('预览分块参数不匹配');
    const size = second ? pixels * 4 : input.byteLength;
    const bytes = output?.byteLength ?? size;
    if (offset < 0 || offset + bytes > size) throw Error('GPU 读回范围无效');
    const buffers = second ? scratch : [];
    function allocate(index: number, size: number, usage: number): GPUBufferBinding {
      if (!buffers[index] || buffers[index].size < size) {
        buffers[index]?.destroy();
        buffers[index] = d.createBuffer({ size, usage });
      }
      return { buffer: buffers[index], size };
    }
    d.pushErrorScope('out-of-memory');
    d.pushErrorScope('validation');
    try {
      // Keep the input intact across slider frames. Pack the smaller RGBA8 result
      // after it only when both fit in the original 8 MiB strip budget.
      const alignment = d.limits.minStorageBufferOffsetAlignment;
      const end = Math.ceil(input.byteLength / alignment) * alignment;
      const retain = second && immutableDraft && input.byteLength === input.buffer.byteLength &&
        end + size <= tilePixels * 8;
      const resultOffset = retain ? end : 0;
      const src = allocate(
        0,
        retain ? end + size : input.byteLength,
        GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | (second ? GPUBufferUsage.COPY_SRC : 0),
      );
      const dest = allocate(1, input.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC);
      const p = allocate(2, params.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
      const readSize = bytes + (counters?.byteLength ?? 0);
      const read = allocate(3, readSize, GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST).buffer;
      src.size = input.byteLength;
      if (!retain || draftSource?.deref() !== input.buffer) d.queue.writeBuffer(src.buffer, 0, input);
      if (second) draftSource = retain ? new WeakRef(input.buffer) : undefined;
      d.queue.writeBuffer(p.buffer, 0, params);
      const encoder = d.createCommandEncoder();
      function dispatch(stage: GPUComputePipeline, bindings: GPUBufferBinding[]) {
        const pass = encoder.beginComputePass();
        pass.setPipeline(stage);
        pass.setBindGroup(
          0,
          d.createBindGroup({
            layout: stage.getBindGroupLayout(0),
            entries: bindings.map((resource, binding) => ({ binding, resource })),
          }),
        );
        pass.dispatchWorkgroups(Math.ceil(pixels / 128));
        pass.end();
      }
      dispatch(pipeline, [src, dest, p]);
      let stats: GPUBufferBinding | undefined;
      if (second && local) {
        const q = allocate(4, local.byteLength, GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST);
        d.queue.writeBuffer(q.buffer, 0, local);
        const bindings = [dest, { buffer: src.buffer, offset: resultOffset, size }, q];
        if (counters) {
          stats = allocate(5, counters.byteLength,
            GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC);
          encoder.clearBuffer(stats.buffer);
          bindings.push(stats);
        }
        dispatch(second, bindings);
      }
      encoder.copyBufferToBuffer(second ? src.buffer : dest.buffer, resultOffset + offset, read, 0, bytes);
      if (stats && counters) encoder.copyBufferToBuffer(stats.buffer, 0, read, bytes, counters.byteLength);
      d.queue.submit([encoder.finish()]);
      await read.mapAsync(GPUMapMode.READ, 0, readSize);
      try {
        // Copy once into the final frame when possible. No mapped view escapes unmap().
        const target = output ?? new Uint8Array(bytes);
        const mapped = read.getMappedRange(0, readSize);
        new Uint8Array(target.buffer, target.byteOffset, bytes).set(new Uint8Array(mapped, 0, bytes));
        if (counters) counters.set(new Uint32Array(mapped, bytes, counters.length));
        return target;
      } finally {
        read.unmap();
      }
    } catch (e) {
      if (second) releaseGpuScratch();
      throw e;
    } finally {
      if (!second) buffers.forEach((b) => b.destroy());
      const error = await d.popErrorScope(),
        memory = await d.popErrorScope();
      if (error || memory || device !== d) {
        if (second) releaseGpuScratch();
        throw Error((error ?? memory)?.message ?? 'WebGPU 设备已断开');
      }
    }
  };
}
