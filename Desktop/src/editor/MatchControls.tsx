import { useEffect, useState } from 'react';
import { Sparkles, SlidersHorizontal, Scan, Sun } from 'lucide-react';
import type { DesignDocument, DesignElement } from '@poster/design-schema';
import { sampleLayer } from '../canvas/analysis';
import { lowerLayers } from '../canvas/matchLayers';
import { angles, matchNames, type MatchOptions, type MatchMode } from '../canvas/match';
import './matchControls.css';

type Box = NonNullable<MatchOptions['photo']>;
const clamp = (v: number, max: number) => Math.min(max, Math.max(0, v));
function PhotoRegion({
  layer,
  box,
  change,
}: {
  layer: DesignElement;
  box: Box;
  change: (b: Box) => void;
}) {
  const [src, set] = useState('');
  useEffect(() => {
    let live = true;
    sampleLayer(layer, 440)
      .then((c) => {
        if (live) set(c.toDataURL());
      })
      .catch(() => {
        if (live) set('error');
      });
    return () => {
      live = false;
    };
  }, [layer]);
  const move = (x: number, y: number, width = box.width, height = box.height) =>
    change({ x: clamp(x - width / 2, 1 - width), y: clamp(y - height / 2, 1 - height), width, height });
  const cx = box.x + box.width / 2,
    cy = box.y + box.height / 2;
  return (
    <div className="match-photo">
      <small>点击或拖动椭圆圈定主体，圈外取样。方向键可微调位置。</small>
      {src && src !== 'error' ? (
        <div
          className="match-frame"
          style={{
            aspectRatio: layer.width / layer.height,
            width: 'min(100%, ' + (190 * layer.width) / layer.height + 'px)',
          }}
          role="group"
          tabIndex={0}
          aria-label="定位照片主体"
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            const r = e.currentTarget.getBoundingClientRect();
            move((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) {
              const r = e.currentTarget.getBoundingClientRect();
              move((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
            }
          }}
          onKeyDown={(e) => {
            const k = e.key;
            if (!k.startsWith('Arrow')) return;
            e.preventDefault();
            move(
              cx + 0.01 * (+(k === 'ArrowRight') - +(k === 'ArrowLeft')),
              cy + 0.01 * (+(k === 'ArrowDown') - +(k === 'ArrowUp')),
            );
          }}
        >
          <img alt="" draggable={false} src={src} />
          <i
            style={{
              left: box.x * 100 + '%',
              top: box.y * 100 + '%',
              width: box.width * 100 + '%',
              height: box.height * 100 + '%',
            }}
          />
        </div>
      ) : (
        <small>{src ? '预览读取失败，请检查素材' : '读取照片…'}</small>
      )}
      {(['width', 'height'] as const).map((k) => (
        <label key={k}>
          {k === 'width' ? '宽度' : '高度'}
          <input
            type="range"
            min={8}
            max={100}
            value={Math.round(box[k] * 100)}
            onChange={(e) =>
              move(
                cx,
                cy,
                k === 'width' ? +e.target.value / 100 : box.width,
                k === 'height' ? +e.target.value / 100 : box.height,
              )
            }
          />
          {Math.round(box[k] * 100)}%
        </label>
      ))}
    </div>
  );
}

export function MatchControls({
  doc,
  layer,
  options,
  set,
  busy,
  run,
  repaint,
}: {
  doc: DesignDocument;
  layer: DesignElement;
  options: MatchOptions;
  set: (v: MatchOptions) => void;
  busy: boolean;
  run: (mode: MatchMode) => void;
  repaint?: () => void;
}) {
  const lower = lowerLayers(doc.elements, layer.id).filter((e) => !e.clipToBelow);
  const change = (patch: MatchOptions) => set({ ...options, ...patch });
  const toggle = () =>
    change({
      photo: options.photo ? undefined : { x: 0.3, y: 0.15, width: 0.4, height: 0.7 },
      referenceId: undefined,
      shadow: false,
    });
  return (
    <fieldset className="light-tools" aria-label="光影与融合" disabled={busy}>
      <div className="light-heading">
        <Sun size={16} />
        光影与融合
      </div>
      <small>{busy ? '分析画面中…' : '本地取样 · 比较三种风格后再接受'}</small>
      <button className="smart-match" onClick={() => run('smart')}>
        <Sparkles size={15} />
        AI 智能光影融合
      </button>
      <div className="match-quick">
        {(['light', 'color', 'blend'] as const).map((k, i) => (
          <button key={k} onClick={() => run(k)} aria-label={matchNames[k]} title={matchNames[k]}>
            {['光影匹配', '颜色匹配', '主体融合'][i]}
          </button>
        ))}
      </div>
      <button aria-pressed={!!options.photo} className="match-circle" onClick={toggle}>
        <Scan size={15} />
        {options.photo ? '退出圈选' : '单张照片 · 圈定主体'}
      </button>
      {options.photo && (
        <PhotoRegion layer={layer} box={options.photo} change={(photo) => change({ photo })} />
      )}
      <details>
        <summary>
          <SlidersHorizontal size={14} />
          取样与来光<span>{angles[options.direction ?? 'auto']}</span>
        </summary>
        {!options.photo && (
          <label>
            参考背景
            <select
              aria-label="参考背景"
              value={options.referenceId ? 'ref:' + options.referenceId : (options.sample ?? 'auto')}
              onChange={(e) => {
                const v = e.target.value;
                change(
                  v.startsWith('ref:')
                    ? { referenceId: v.slice(4) }
                    : { referenceId: undefined, sample: v as MatchOptions['sample'] },
                );
              }}
            >
              <option value="auto">自动 · 排除文字与标题</option>
              <option value="base">再排除装饰与光效</option>
              <option value="all">所有下方图层</option>
              {lower.length > 0 && (
                <optgroup label="只参考指定图层">
                  {lower.map((e) => (
                    <option key={e.id} value={'ref:' + e.id}>
                      {e.name}
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </label>
        )}
        <label>
          来光方向
          <select
            aria-label="来光方向"
            value={options.direction ?? 'auto'}
            onChange={(e) => change({ direction: e.target.value as MatchOptions['direction'] })}
          >
            {Object.entries(angles).map(([k, l]) => (
              <option value={k} key={k}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input
            type="checkbox"
            checked={!!options.keepColor}
            onChange={(e) => change({ keepColor: e.target.checked })}
          />
          融合时保留原色
        </label>
        {!options.photo && (
          <label>
            <input
              type="checkbox"
              checked={!!options.shadow}
              onChange={(e) => change({ shadow: e.target.checked })}
            />
            智能融合时添加柔和投影
          </label>
        )}
        <small>保护高光和深黑。再次匹配会更新自动项，保留手动精调。</small>
      </details>
      {repaint && (
        <button className="match-fill" onClick={repaint}>
          <Sparkles size={14} />
          AI 局部重绘
        </button>
      )}
    </fieldset>
  );
}
