import { useState } from 'react';
import { RotateCw, RotateCcw } from 'lucide-react';
import { rawParamsSchema, type RawParams } from '@poster/design-schema';
import { Slider } from '../editor/AppearanceControls';
import { Curve } from '../editor/TonePanel';

export const labels: Record<keyof RawParams, string> = {
  masks: '局部蒙版',
  denoise: '明度降噪',
  colorNoise: '彩色降噪',
  sharpness: '锐化',
  edgeMasking: '边缘保护',
  aiDenoise: 'AI 降噪',
  exposure: '曝光',
  temperature: '色温',
  tint: '色调',
  contrast: '对比度',
  highlights: '高光',
  shadows: '阴影',
  whites: '白色色阶',
  blacks: '黑色色阶',
  vibrance: '自然饱和度',
  saturation: '饱和度',
  monochrome: '黑白',
  rgb: 'RGB',
  red: '红',
  green: '绿',
  blue: '蓝',
  hsl: '混色器',
  gradeShadows: '暗部',
  gradeMidtones: '中间调',
  gradeHighlights: '亮部',
  balance: '平衡',
  crop: '裁切',
  turns: '旋转',
};
const channels = ['rgb', 'red', 'green', 'blue'] as const;
const zones = ['gradeShadows', 'gradeMidtones', 'gradeHighlights'] as const;
const light = ['exposure', 'contrast', 'highlights', 'shadows', 'whites', 'blacks'] as const;
const color = ['temperature', 'tint', 'vibrance', 'saturation'] as const;
const colors = ['#ec6c75', '#e7a06c', '#ddd17a', '#83c697', '#71c8c1', '#789fea', '#b091db', '#d887bb'];
export function Histogram({ data }: { data?: number[][] }) {
  const max = Math.max(1, ...(data ?? []).flat());
  return (
    <svg className="raw-histogram" role="img" aria-label="RGB 直方图" viewBox="0 0 256 76" preserveAspectRatio="none">
      {[64, 128, 192].map((x) => (
        <path key={x} d={'M' + x + ' 0v76'} stroke="#ffffff24" />
      ))}
      {data?.map((row, k) => (
        <polygon
          key={k}
          style={{ mixBlendMode: 'screen' }}
          fill={['#ed5354', '#58ca82', '#4e8bf9'][k]}
          opacity={0.82}
          points={
            '0,76 ' +
            row.map((v, i) => i * 2 + 1 + ',' + (76 - 74 * Math.sqrt(v / max))).join(' ') +
            ' 256,76'
          }
        />
      ))}
    </svg>
  );
}
type DevelopProps = { params: RawParams; edit: (params: RawParams) => void };
function patchParams(a: RawParams, edit: DevelopProps['edit']) {
  return (values: Partial<RawParams>) => {
    const result = rawParamsSchema.safeParse({ ...a, ...values });
    if (result.success) edit(result.data);
  };
}

export function Develop({ params: a, edit }: DevelopProps) {
  const [channel, setChannel] = useState<(typeof channels)[number]>('rgb');
  const [zone, setZone] = useState<(typeof zones)[number]>(zones[0]);
  const [band, setBand] = useState(0);
  const patch = patchParams(a, edit);
  const slider = (k: (typeof light)[number] | (typeof color)[number]) => (
    <Slider
      key={k}
      label={labels[k]}
      min={k === 'exposure' ? -5 : -100}
      max={k === 'exposure' ? 5 : 100}
      step={k === 'exposure' ? 0.05 : 1}
      value={a[k]}
      onChange={(v) => patch({ [k]: v })}
    />
  );
  return (
    <>
      <details open>
        <summary>光线</summary>
        <div className="raw-section raw-basic">{light.map(slider)}</div>
      </details>
      <details open>
        <summary>颜色</summary>
        <div className="raw-section raw-basic">
          <div className="raw-line">
            <small>白平衡 · 相对原片</small>
            <button aria-pressed={a.monochrome} onClick={() => patch({ monochrome: !a.monochrome })}>
              黑白
            </button>
          </div>
          <div className="raw-white-balance">{color.map(slider)}</div>
        </div>
      </details>
      <details>
        <summary>色调曲线</summary>
        <div className="raw-section">
          <div className="raw-line">
            {channels.map((k) => (
              <button key={k} aria-pressed={channel === k} onClick={() => setChannel(k)}>
                {labels[k]}
              </button>
            ))}
            <button
              title="还原通道"
              onClick={() =>
                patch({
                  [channel]: [
                    [0, 0],
                    [255, 255],
                  ],
                })
              }
            >
              <RotateCcw size={13} />
            </button>
          </div>
          <Curve
            key={channel}
            preview
            a={{ kind: 'curves', id: 'raw', name: channel, channel, points: a[channel] }}
            edit={(v) => {
              if (v.kind === 'curves') patch({ [channel]: v.points });
            }}
          />
        </div>
      </details>
      <details>
        <summary>混色器 · HSL</summary>
        <div className="raw-section">
          <div className="raw-line">
            {colors.map((color, i) => (
              <button
                key={color}
                className="raw-color"
                style={{ background: color }}
                aria-pressed={band === i}
                aria-label={['红色', '橙色', '黄色', '绿色', '青色', '蓝色', '紫色', '洋红色'][i]}
                onClick={() => setBand(i)}
              />
            ))}
          </div>
          {['色相', '饱和度', '明亮度'].map((label, i) => (
            <Slider
              key={label}
              label={label}
              min={-100}
              value={a.hsl[band][i]}
              onChange={(v) => {
                const hsl = structuredClone(a.hsl);
                hsl[band][i] = v;
                patch({ hsl });
              }}
            />
          ))}
        </div>
      </details>
      <details>
        <summary>颜色分级</summary>
        <div className="raw-section">
          <div className="raw-line">
            {zones.map((k) => (
              <button key={k} aria-pressed={zone === k} onClick={() => setZone(k)}>
                {labels[k]}
              </button>
            ))}
          </div>
          <div
            className="raw-hues"
            style={{ background: 'linear-gradient(to right,red,yellow,lime,cyan,blue,magenta,red)' }}
          >
            <i style={{ left: a[zone][0] / 3.6 + '%' }} />
          </div>
          <Slider
            label="色相"
            value={a[zone][0]}
            max={360}
            onChange={(v) => patch({ [zone]: [v, a[zone][1]] })}
          />
          <Slider label="强度" value={a[zone][1]} onChange={(v) => patch({ [zone]: [a[zone][0], v] })} />
          <Slider label="平衡" min={-100} value={a.balance} onChange={(balance) => patch({ balance })} />
        </div>
      </details>
    </>
  );
}

export function CropPanel({ params: a, edit }: DevelopProps) {
  const patch = patchParams(a, edit);
  const crop = a.crop;
  return (
    <section>
      <h3>裁切与旋转</h3>
      <div className="raw-section">
        <div className="raw-line">
          <button onClick={() => patch({ turns: (a.turns + 1) % 4 })}>
            <RotateCw size={14} />
            顺时针 90°
          </button>
          <button onClick={() => patch({ crop: [0, 0, 1, 1], turns: 0 })}>还原构图</button>
        </div>
        {['左边距', '上边距', '右边距', '下边距'].map((label, i) => {
          const j = i % 2;
          const first = crop[j],
            last = 1 - first - crop[j + 2];
          return (
            <Slider
              key={label}
              label={label}
              value={(i < 2 ? first : last) * 100}
              max={Math.round(99 - (i < 2 ? last : first) * 100)}
              unit="%"
              onChange={(v) => {
                const next = [...crop] as RawParams['crop'];
                if (i < 2) next[j] = v / 100;
                next[j + 2] = Math.max(0.01, 1 - v / 100 - (i < 2 ? last : first));
                patch({ crop: next });
              }}
            />
          );
        })}
      </div>
    </section>
  );
}
