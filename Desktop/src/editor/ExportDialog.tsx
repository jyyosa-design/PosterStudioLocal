
import { useState } from 'react';
import { Download, Check } from 'lucide-react';
import type { DesignDocument } from '@poster/design-schema';
import { Dialog, Field, ErrorBox, Spinner } from '../components/ui';
import { TemplatePreview } from '../components/TemplatePreview';
import { exportPoster } from '../canvas/PosterCanvas';
import type { PsdExportReport } from '../psd/export';
export function ExportDialog({
  design,
  name,
  onClose,
}: {
  design: DesignDocument;
  name: string;
  onClose: () => void;
}) {
  const [format, setFormat] = useState<'png' | 'jpeg' | 'webp' | 'psd'>('png'),
    [filename, setFilename] = useState(name),
    [scale, setScale] = useState(1),
    [quality, setQuality] = useState(0.95),
    [transparent, setTransparent] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [done, setDone] = useState(false),
    [report, setReport] = useState<PsdExportReport | null>(null);
  const psd = format === 'psd',
    multiplier = psd ? 1 : scale;
  const width = Math.round(design.canvas.width * multiplier),
    height = Math.round(design.canvas.height * multiplier);
  const tooLarge = !psd && (width > 16000 || height > 16000 || width * height > 32_000_000);
  const fullBleed = design.elements.some(
    (e) =>
      e.visible &&
      e.type === 'image' &&
      e.x <= 0 &&
      e.y <= 0 &&
      e.width + e.x >= design.canvas.width &&
      e.height + e.y >= design.canvas.height,
  );
  return (
    <Dialog title="导出你的设计" onClose={() => !busy && onClose()}>
      {design.boards?.length ? (
        <p className="hint">仅导出当前画板「{design.boardName ?? '画板 1'}」</p>
      ) : null}
      <div className="export-preview">
        <TemplatePreview design={design} />
      </div>
      <form
        onChange={() => setDone(false)}
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError('');
          setDone(false);
          setReport(null);
          try {
            let blob: Blob;
            if (psd) {
              const writer = () => new Worker(new URL('../psd/writer.worker.ts', import.meta.url), { type: 'module' });
              const { exportLayeredPsd } = await import('../psd/export');
              const result = await exportLayeredPsd(design, writer);
              blob = result.blob;
              setReport(result.report);
            } else blob = await exportPoster(design, format, scale, transparent, quality);
            const url = URL.createObjectURL(blob),
              a = document.createElement('a');
            a.href = url;
            let stem = '';
            for (const c of filename.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').normalize('NFC')) {
              if (new TextEncoder().encode(stem + c).length > 120) break;
              stem += c;
            }
            a.download = `${stem.replace(/[. ]+$/, '') || 'poster'}.${format === 'jpeg' ? 'jpg' : format}`;
            a.click();
            setTimeout(() => URL.revokeObjectURL(url), 10000);
            setDone(true);
          } catch (e) {
            setError(e instanceof Error ? e.message : '导出失败');
          } finally {
            setBusy(false);
          }
        }}
      >
        {psd && (
          <p className="hint">可编辑图层与合并预览均在本机生成。</p>
        )}
        <Field label="文件名称">
          <input
            value={filename}
            required
            maxLength={200}
            disabled={busy}
            onChange={(e) => setFilename(e.target.value)}
          />
        </Field>
        <div className="row">
          <Field label="文件格式">
            <select
              value={format}
              disabled={busy}
              onChange={(e) => {
                setError('');
                setFormat(e.target.value as typeof format);
                setDone(false);
                setReport(null);
              }}
            >
              <option value="png">PNG · 无损</option>
              <option value="jpeg">JPG · 轻量</option>
              <option value="webp">WebP · 高效</option>
              <option value="psd">Photoshop PSD（可编辑图层）</option>
            </select>
          </Field>
          <Field label="输出倍率（最多 4 倍）">
            <input
              type="number"
              min={0.1}
              max={4}
              step={0.1}
              value={multiplier || ''}
              disabled={busy || psd}
              required
              onChange={(e) => setScale(+e.target.value)}
            />
          </Field>
        </div>
        {!psd && (
          <div className="scale-presets">
            {[1, 1.5, 2, 3, 4].map((v) => (
              <button
                key={v}
                type="button"
                aria-pressed={scale === v}
                disabled={
                  busy ||
                  Math.max(design.canvas.width, design.canvas.height) * v > 16000 ||
                  design.canvas.width * design.canvas.height * v * v > 32000000
                }
                onClick={() => {
                  setScale(v);
                  setDone(false);
                }}
              >
                {v}×
              </button>
            ))}
          </div>
        )}
        <div className="export-size">
          输出尺寸{' '}
          <strong>
            {width} × {height} px
          </strong>
        </div>
        {psd ? (
          <p className="hint">
            按原始画布尺寸导出真正的分层
            PSD。保留可兼容文字、形状与分组；复杂效果仅在对应图层栅格化。字体不嵌入，接收电脑需安装相应字体。最大
            100 MB。
          </p>
        ) : format === 'png' ? (
          <label className="checkbox">
            <input
              type="checkbox"
              checked={transparent}
              disabled={busy}
              onChange={(e) => setTransparent(e.target.checked)}
            />
            透明背景
          </label>
        ) : (
          <Field label={`图片质量 ${Math.round(quality * 100)}%`}>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.01}
              value={quality}
              disabled={busy}
              onChange={(e) => setQuality(+e.target.value)}
            />
          </Field>
        )}{' '}
        {format === 'png' && transparent && fullBleed && (
          <p className="hint">
            透明背景只移除画布底色。当前有铺满画布的图片，如需露出透明区域，请先在图层面板隐藏它。
          </p>
        )}
        <ErrorBox error={tooLarge ? '导出限单边 16000 像素、总计 3200 万像素，请降低倍率。' : error} />
        {done && (
          <p className="success">
            <Check size={15} />
            文件已生成，请选择保存位置。
          </p>
        )}
        {report && (
          <div role="status" style={{ maxHeight: 180, overflow: 'auto' }}>
            <p>
              {report.layers} 个设计图层；{report.editableText} 个原生文字层；{report.vectorShapes}{' '}
              个矢量形状。
            </p>
            {report.warnings.map((w, i) => (
              <p className="hint" key={i}>
                {w}
              </p>
            ))}
          </div>
        )}
        <footer>
          <button type="button" disabled={busy} onClick={onClose}>
            取消
          </button>
          <button className="primary" disabled={busy || tooLarge || !filename.trim()}>
            {busy ? <Spinner /> : <Download size={16} />}{' '}
            {busy ? '正在生成文件' : psd ? '导出分层 PSD' : '导出图片'}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}
