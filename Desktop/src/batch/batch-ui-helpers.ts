import type {BatchSpec} from '@poster/design-schema';
import {exampleBatchCsv} from './batch-data';
export function errText(e: unknown): string {
  if (e instanceof Error && e.message) return e.message;
  if (typeof e === 'string' && e) return e;
  return '未知错误';
}

export function isAbortErr(e: unknown): boolean {
  return (
    (e instanceof DOMException && e.name === 'AbortError') ||
    (e instanceof Error && e.name === 'AbortError') ||
    (typeof e === 'object' && e !== null && (e as { name?: string }).name === 'AbortError')
  );
}

export function isConflictErr(e: unknown): boolean {
  const raw = errText(e).toLowerCase();
  const code = (e as { code?: string | number } | null)?.code;
  const status = (e as { status?: number } | null)?.status;
  return (
    code === 'CONFLICT' ||
    code === 'conflict' ||
    status === 409 ||
    raw.includes('conflict') ||
    raw.includes('冲突') ||
    raw.includes('cas') ||
    raw.includes('version mismatch') ||
    raw.includes('版本')
  );
}

export function emptySpec(): BatchSpec {
  return {
    columns: [],
    rows: [],
    skuColumn: '',
    bindings: [],
    imageOverrides: [],
    filenamePattern: '{sku}',
    format: 'png',
    scale: 1,
  };
}

export function pickSkuColumn(columns: string[]): string {
  const hit = columns.find((c) => /^(sku|商品编码|商品编号|编码|货号|id)$/i.test(c.trim()));
  return hit ?? columns[0] ?? '';
}

export function formatTime(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 静态 UTF-8 数据模板（仅表头+示例行，不是渲染结果）。 */
export function downloadCsvSample() {
  const blob = new Blob([exampleBatchCsv()], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = '批量数据模板.csv';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
