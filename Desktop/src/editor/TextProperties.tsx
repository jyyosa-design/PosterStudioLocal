import { directory } from '../services/directory';
import { TextFitHint } from './TextFitHint';
import { useState } from 'react';
import { Search, Star } from 'lucide-react';
import { FONT_CATALOG, type DesignElement } from '@poster/design-schema';
import { Field } from '../components/ui';
import { Color, Num } from './Controls';
import { workspaceFonts, registerFont } from '../services/workspaceFonts';
function read(key: string): string[] {
  try {
    return JSON.parse(localStorage.getItem(key + (directory?.marker.id ?? '')) ?? '[]');
  } catch {
    return [];
  }
}
function persist(key: string, value: string[]) {
  try {
    localStorage.setItem(key + (directory?.marker.id ?? ''), JSON.stringify(value));
  } catch {
    /* Font preferences are optional; the document remains server-persisted. */
  }
}
export function TextProperties({
  element: e,
  onChange: patch,
}: {
  element: DesignElement;
  onChange: (p: Partial<DesignElement>) => void;
}) {
  const fonts = directory ? [...FONT_CATALOG, ...workspaceFonts] : FONT_CATALOG;
  const [search, setSearch] = useState(''),
    [filter, setFilter] = useState('全部'),
    [favorites, setFavorites] = useState(() => read('poster-font-favorites')),
    [recent, setRecent] = useState(() => read('poster-font-recent'));
  const filtered = fonts.filter(
    (f) =>
      (filter === '全部' ||
        filter === f.language ||
        (filter === '收藏' && favorites.includes(f.family)) ||
        (filter === '最近' && recent.includes(f.family))) &&
      `${f.label} ${f.family}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()),
  );
  return (
    <>
      <section className="panel-section">
        <Field label="文字内容">
          <textarea
            aria-label="文字内容"
            maxLength={10000}
            value={e.text ?? ''}
            onChange={(v) => patch({ text: v.target.value })}
          />
        </Field>
        <TextFitHint element={e} apply={(fontSize) => patch({ fontSize })} />
        <Color label="填充颜色" value={e.fill} onChange={(v) => patch({ fill: v, fillToken: undefined })} />
        <Field label="字体">
          <select
            aria-label="字体"
            value={e.fontFamily ?? 'Noto Sans SC'}
            onChange={(event) => patch({ fontFamily: event.target.value })}
          >
            {fonts.map((f) => (
              <option key={f.family} value={f.family}>
                {f.label}
              </option>
            ))}
          </select>
        </Field>
        {directory && (
          <Field label="导入本地字体">
            <input
              type="file"
              accept=".otf,.ttf,.woff,.woff2"
              onChange={async (event) => {
                const file = event.target.files?.[0];
                if (!file) return;
                try {
                  patch({ fontFamily: await registerFont(file, true) });
                } catch (e) {
                  alert((e as Error).message);
                }
              }}
            />
          </Field>
        )}
      </section>
      <details className="panel-section">
        <summary>浏览与收藏字体</summary>
        <div className="search">
          <Search size={13} />
          <input
            aria-label="搜索字体"
            placeholder="搜索已安装字体…"
            value={search}
            onChange={(v) => setSearch(v.target.value)}
          />
        </div>
        <div className="font-shortcuts">
          {['全部', '中文', '英文', ...(directory ? ['本地'] : []), '收藏', '最近'].map((f) => (
            <button className={filter === f ? 'active' : ''} key={f} onClick={() => setFilter(f)}>
              {f}
            </button>
          ))}
        </div>
        <div className="font-results">
          {filtered.map((f) => (
            <div className="font-result" key={f.family}>
              <button
                aria-label={`使用字体${f.family}`}
                className={(e.fontFamily ?? 'Noto Sans SC') === f.family ? 'selected' : ''}
                style={{ fontFamily: f.family }}
                onClick={() => {
                  patch({ fontFamily: f.family });
                  const next = [f.family, ...recent.filter((x) => x !== f.family)].slice(0, 4);
                  setRecent(next);
                  persist('poster-font-recent', next);
                }}
              >
                {f.label}
              </button>
              <button
                className={favorites.includes(f.family) ? 'favorite' : ''}
                aria-label={`${favorites.includes(f.family) ? '取消收藏' : '收藏'}字体${f.family}`}
                aria-pressed={favorites.includes(f.family)}
                onClick={() => {
                  const next = favorites.includes(f.family)
                    ? favorites.filter((x) => x !== f.family)
                    : [...favorites, f.family];
                  setFavorites(next);
                  persist('poster-font-favorites', next);
                }}
              >
                <Star size={12} />
              </button>
            </div>
          ))}
        </div>
        {!filtered.length && <p className="hint">没有匹配的已安装字体</p>}
        <p className="hint">
          内置字体按需加载，Arial 和 Georgia 使用设备字体。
          {directory && '缺少的字形会使用系统字体，也可以导入本地字体。'}
        </p>
      </details>
      <details className="panel-section" open>
        <summary>字号与排版</summary>
        <div className="row">
          <Num
            label="字号"
            value={e.fontSize ?? 48}
            min={1}
            max={2000}
            onChange={(fontSize) => patch({ fontSize })}
          />
          <Field label="字重">
            <select
              aria-label="字重"
              value={e.fontWeight ?? 400}
              onChange={(v) => patch({ fontWeight: +v.target.value })}
            >
              <option value={400}>常规 400</option>
              <option value={700}>粗体 700</option>
              <option value={900}>特粗 900</option>
            </select>
          </Field>
        </div>
        <input
          aria-label="字号滑块"
          type="range"
          min={8}
          max={Math.max(240, e.fontSize ?? 48)}
          step={1}
          value={e.fontSize ?? 48}
          onChange={(v) => patch({ fontSize: +v.target.value })}
        />
        <div className="font-shortcuts">
          {[20, 32, 48, 64, 96, 144].map((size) => (
            <button key={size} aria-label={`字号设为${size}`} onClick={() => patch({ fontSize: size })}>
              {size}
            </button>
          ))}
        </div>
        <div className="text-options">
          <label className="checkbox">
            <input
              type="checkbox"
              checked={e.fontStyle === 'italic'}
              onChange={(v) => patch({ fontStyle: v.target.checked ? 'italic' : 'normal' })}
            />
            斜体
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={!!e.underline}
              onChange={(v) => patch({ underline: v.target.checked })}
            />
            下划线
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={!!e.linethrough}
              onChange={(v) => patch({ linethrough: v.target.checked })}
            />
            删除线
          </label>
        </div>
        <div className="segmented">
          {(['left', 'center', 'right'] as const).map((align, i) => (
            <button
              key={align}
              className={(e.textAlign ?? 'left') === align ? 'active' : ''}
              onClick={() => patch({ textAlign: align })}
            >
              {['左对齐', '居中', '右对齐'][i]}
            </button>
          ))}
        </div>
        <div className="row">
          <Num
            label="行距"
            value={e.lineHeight ?? 1.2}
            min={0.5}
            max={5}
            step={0.1}
            onChange={(lineHeight) => patch({ lineHeight })}
          />
          <Num
            label="字距"
            value={e.letterSpacing ?? 0}
            min={-100}
            max={1000}
            onChange={(letterSpacing) => patch({ letterSpacing })}
          />
        </div>
        <div className="row">
          <Field label="大小写">
            <select
              aria-label="文字大小写"
              value={e.textTransform ?? 'none'}
              onChange={(v) => patch({ textTransform: v.target.value as 'none' })}
            >
              <option value="none">保持原文</option>
              <option value="uppercase">英文大写</option>
              <option value="lowercase">英文小写</option>
            </select>
          </Field>
          <Field label="文字方向">
            <select
              aria-label="文字方向"
              value={e.textDirection ?? 'horizontal'}
              onChange={(v) => patch({ textDirection: v.target.value as 'horizontal' })}
            >
              <option value="horizontal">横排</option>
              <option value="vertical">竖排 · 单列直立字</option>
            </select>
          </Field>
        </div>
        {(e.textDirection === 'vertical' || (e.textTransform && e.textTransform !== 'none')) && (
          <p className="hint">此模式在上方文字内容中编辑，保留原文，画布显示变换后的排版。</p>
        )}
      </details>
      <details className="panel-section">
        <summary>渐变文字</summary>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={!!e.textGradient}
            onChange={(v) =>
              patch({
                textGradient: v.target.checked
                  ? { from: e.fill === 'transparent' ? '#172126' : e.fill, to: '#6f55c4', angle: 0 }
                  : undefined,
              })
            }
          />
          启用渐变填充
        </label>
        {e.textGradient && (
          <>
            <div className="row">
              <Color
                label="文字渐变起色"
                value={e.textGradient.from}
                onChange={(from) => patch({ textGradient: { ...e.textGradient!, from } })}
              />
              <Color
                label="文字渐变末色"
                value={e.textGradient.to}
                onChange={(to) => patch({ textGradient: { ...e.textGradient!, to } })}
              />
            </div>
            <Num
              label="文字渐变角度"
              value={e.textGradient.angle}
              min={-360}
              max={360}
              onChange={(angle) => patch({ textGradient: { ...e.textGradient!, angle } })}
            />
          </>
        )}
      </details>
    </>
  );
}
