import type { Program } from '@poster/design-schema';
import variant from '@jitl/quickjs-singlefile-browser-release-sync';
import { newQuickJSWASMModuleFromVariant, shouldInterruptAfterDeadline } from 'quickjs-emscripten-core';

export type Invocation = {
  program: Program;
  width: number;
  height: number;
  rgba?: ArrayBuffer;
  preview?: boolean;
};

// A preview worker lives only for one gesture. Share the WASM module,
// never the VM context, runtime limits, globals or input buffer.
let previewModule: ReturnType<typeof newQuickJSWASMModuleFromVariant> | undefined;

// No host functions, module loader, credentials, or DOM enter this VM.
// Only a bounded JSON string or a copy of the original fixed-length buffer can leave it.
export async function execute({ program, width, height, rgba, preview }: Invocation) {
  const bufferBytes = rgba?.byteLength ?? 0;
  if (bufferBytes > 96_000_000 || (rgba && bufferBytes !== width * height * 4))
    throw Error('像素缓冲区超出画板限制');
  const engine = await (preview && program.kind === 'draw'
    ? (previewModule ??= newQuickJSWASMModuleFromVariant(variant))
    : newQuickJSWASMModuleFromVariant(variant));
  const vm = engine.newContext();
  vm.runtime.setMemoryLimit(32 * 1024 * 1024 + bufferBytes);
  vm.runtime.setMaxStackSize(384 * 1024);
  vm.runtime.setInterruptHandler(
    shouldInterruptAfterDeadline(Date.now() + 1350 + Math.ceil(bufferBytes / 2000)),
  );
  const input = vm.newArrayBuffer(rgba ?? new ArrayBuffer(0));
  try {
    vm.setProp(vm.global, 'input', input);
    const p = Object.fromEntries(program.controls.map((c) => [c.key, c.value]));
    const source = `"use strict";
      const p=${JSON.stringify(p)}, w=${width}, h=${height}, pixels=new Uint8ClampedArray(input);
      const run=()=>{\n${program.code}\n};
      JSON.stringify(run() ?? []);`;
    const result = vm.evalCode(source, 'poster-tool.js', { type: 'global' });
    if (result.error) {
      result.error.dispose();
      throw Error('脚本出错或超出执行预算，请检查语法、循环和内存用量。');
    }
    try {
      if (rgba) {
        const view = vm.getArrayBuffer(input);
        try {
          if (view.value.length !== rgba.byteLength) throw Error('像素缓冲区大小不一致');
          return view.value.slice().buffer;
        } finally {
          view.dispose();
        }
      }
      if (vm.typeof(result.value) !== 'string') throw Error('脚本需要返回数组');
      const output = vm.getString(result.value);
      if (output.length > 1_600_000) throw Error('输出太大，请减少采样点');
      return JSON.parse(output) as unknown;
    } finally {
      result.value.dispose();
    }
  } finally {
    input.dispose();
    vm.dispose();
  }
}
