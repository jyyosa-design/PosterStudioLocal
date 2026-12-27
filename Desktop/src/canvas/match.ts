import type { Adjustment, Proposal, DesignElement } from '@poster/design-schema';
import { distanceFrom } from './edge';

export const matchNames = {
  light: '光影匹配',
  color: '智能颜色匹配',
  blend: '主体与背景融合',
  smart: 'AI 智能光影融合',
};
export type MatchMode = keyof typeof matchNames;
const clamp = (v: number, max: number) => Math.max(-max, Math.min(max, v));
type Triple = [number, number, number];
const triple = (f: (i: number) => number): Triple => [f(0), f(1), f(2)];
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
function bucket() {
  let count = 0,
    weight = 0;
  const cast = [0, 0, 0],
    hist = new Uint32Array(256);
  return {
    add(r: number, g: number, b: number) {
      const y = luma(r, g, b);
      hist[Math.round(y)]++;
      count++;
      // Downweight specular highlights, deep blacks and saturated decorations.
      const k = Math.min(1, y / 35, (255 - y) / 38) / (1 + (Math.max(r, g, b) - Math.min(r, g, b)) / 42);
      weight += k;
      cast[0] += (r - y) * k;
      cast[1] += (g - y) * k;
      cast[2] += (b - y) * k;
    },
    read() {
      function q(p: number) {
        let n = 0;
        return hist.findIndex((v) => (n += v) >= count * p);
      }
      return {
        count,
        shadows: q(0.15),
        mid: q(0.5),
        high: q(0.85),
        cast: triple((i) => Math.round(cast[i] / Math.max(1, weight))),
      };
    },
  };
}
// Both rasters are aligned to the target's local frame, including a small
// margin. Only visible surroundings contribute, never pixels behind the subject.
export function measureMatch(
  fg: Uint8ClampedArray,
  bg: Uint8ClampedArray,
  w: number,
  h: number,
  margin: number,
  photo?: MatchOptions['photo'],
) {
  const dist = distanceFrom(fg, w, h, true);
  const radius = Math.max(5, Math.min(w, h) * 0.105);
  const subject = bucket(),
    ambient = bucket(),
    sides = [bucket(), bucket(), bucket(), bucket()];
  const cx = photo ? margin + (w - 2 * margin) * (photo.x + photo.width / 2) : w / 2;
  const cy = photo ? margin + (h - 2 * margin) * (photo.y + photo.height / 2) : h / 2;
  let cutout = false;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const j = y * w + x,
        i = j * 4;
      const a = fg[i + 3];
      if (a > 170) {
        subject.add(fg[i], fg[i + 1], fg[i + 2]);
        continue;
      }
      if (a > 20 || dist[j] > radius || dist[j] < 2 || bg[i + 3] < 160) continue;
      if (x > margin + 1 && y > margin + 1 && x < w - margin - 2 && y < h - margin - 2) cutout = true;
      const r = bg[i],
        g = bg[i + 1],
        b = bg[i + 2];
      ambient.add(r, g, b);
      sides[x < cx ? 0 : 1].add(r, g, b);
      sides[y < cy ? 2 : 3].add(r, g, b);
    }
  const s = subject.read(),
    a = ambient.read();
  if (s.count < 48) throw Error('主体可见区域太小，请选择可见的人物图片或主体组。');
  if (a.count < 48) throw Error('主体周围没有足够的背景。可在取样设置中圈定照片主体，或添加可见背景。');
  const [left, right, top, bottom] = sides.map((b) => b.read());
  const dx = Math.min(left.count, right.count) > 35 ? right.mid - left.mid : 0;
  const dy = Math.min(top.count, bottom.count) > 35 ? bottom.mid - top.mid : 0;
  return { subject: s, ambient: a, dx, dy, cutout };
}
export const looks = { natural: '自然', cinema: '电影感', dramatic: '戏剧光' };
export type MatchOptions = {
  look?: keyof typeof looks;
  sample?: 'auto' | 'all' | 'base';
  referenceId?: string;
  direction?: 'auto' | 'left' | 'right' | 'top' | 'topLeft' | 'topRight';
  shadow?: boolean;
  keepColor?: boolean;
  photo?: { x: number; y: number; width: number; height: number };
};
export const angles = {
  auto: '自动判断',
  topLeft: '左上',
  top: '上方',
  topRight: '右上',
  left: '左侧',
  right: '右侧',
} as const;
const vectors = { topLeft: [-1, -1], top: [0, -1], topRight: [1, -1], left: [-1, 0], right: [1, 0] };
const prefix = 'ps-match-';
const held = 'ps-tuned-';
export function pinMatchStep(a: Adjustment): Adjustment {
  return a.id.startsWith(prefix) ? { ...a, id: a.id.replace(prefix, held) } : a;
}
const keys = {
  light: ['tone', 'key'],
  color: ['color'],
  blend: ['tone', 'key', 'color', 'bounce'],
  smart: ['tone', 'key', 'fill', 'rim', 'color', 'bounce'],
};
export function managedStep(a: Adjustment, mode: MatchMode, keepColor = false) {
  return keys[mode].some(
    (k) => a.id === prefix + k && !(keepColor && (k === 'color' || k === 'bounce')),
  );
}
// The local field is a shortcut parser. Ambiguous edits go to the paired assistant.
export function parseMatchPrompt(raw: string): { mode: MatchMode; options: MatchOptions } | undefined {
  const s = raw.trim().replace(/\s+/g, '');
  if (
    !s ||
    /\d|[?？]|(?:不要|不想|不用|禁止|别|取消|关闭|无需)(?:再|做|进行|自动|调整|改变|给|加|添加|增加|使用|让|对|人物|主体|的|智能){0,5}(?:光影|匹配|融合|补光|提亮|调光|投影|轮廓光|辅光)|替换|移动|删除|换背景|改字|旋转|裁切|重绘|抠图|减弱|加强|改成|下方|右下|左下|再亮|再暗|降低|调低/.test(
      s,
    )
  )
    return;
  if (/^(?:请|帮我)?(?:自动|智能|AI)?(?:匹配颜色|颜色匹配)[。！!]?$/i.test(s))
    return { mode: 'color', options: {} };
  if (
    /^(?:请|帮我)?(?:自动|智能|AI)?(?:主体与背景融合|融合主体和背景|主体融合|背景融合)[。！!]?$/i.test(s)
  )
    return { mode: 'blend', options: {} };
  if (
    !/光影匹配|匹配光影|光影融合|匹配.{0,8}(?:来光|明暗|光影)|(?:人物|主体|背景).{0,16}(?:光影|来光|明暗|补光|融入|融合)|(?:光影|来光|明暗).{0,10}(?:一致|自然|匹配|融合)/.test(
      s,
    )
  )
    return;
  const options: MatchOptions = {};
  if (/电影/.test(s)) options.look = 'cinema';
  else if (/戏剧/.test(s)) options.look = 'dramatic';
  if (/左上/.test(s)) options.direction = 'topLeft';
  else if (/右上/.test(s)) options.direction = 'topRight';
  else if (/左侧|左边/.test(s)) options.direction = 'left';
  else if (/右侧|右边/.test(s)) options.direction = 'right';
  else if (/上方/.test(s)) options.direction = 'top';
  if (/(?:保留|保持|保护|不改|不要改变|不动).{0,12}(?:肤色|颜色|色调)|不调色|只调.{0,6}光影/.test(s))
    options.keepColor = true;
  if (/(?:添加|增加|加上|加入|加点).{0,4}投影/.test(s)) options.shadow = true;
  const smart = !!(options.look || options.shadow || /融合|融入|轮廓光|辅光|反射|多方向/.test(s));
  return { mode: smart ? 'smart' : 'light', options };
}
export function suggestMatch(
  stats: ReturnType<typeof measureMatch>,
  elementId: string,
  mode: MatchMode,
  options: MatchOptions = {},
  target?: DesignElement,
): Proposal {
  const { subject: s, ambient: a } = stats,
    smart = mode === 'smart',
    look = smart ? (options.look ?? 'natural') : 'natural';
  const photo = options.photo,
    cutout = stats.cutout && !photo;
  const old = target?.adjustments ?? [],
    steps: Adjustment[] = [];
  const notes: string[] = [];
  let limited = false;
  const push = (step: Adjustment) => {
    const tuned = old.some((x) => x.id === step.id.replace(prefix, held));
    if (tuned) {
      if (!notes.includes('保留手动精调')) notes.push('保留手动精调');
      return;
    }
    if (photo) {
      const { x, y, width: w, height: h } = photo;
      const v = step.mask?.region?.center;
      const shift = v ? 0.24 : 0;
      step.mask = {
        ...step.mask,
        region: {
          center: [
            x + w * (0.5 + ((v?.[0] ?? 0.5) - 0.5) * shift),
            y + h * (0.5 + ((v?.[1] ?? 0.5) - 0.5) * shift),
          ],
          radius: [(w * (1 - shift)) / 2, (h * (1 - shift)) / 2],
        },
        feather: v ? 0.76 : 0.52,
      };
    }
    const ids = new Set([...old, ...steps].map((x) => x.id));
    if (!ids.has(step.id) && ids.size >= 16) {
      limited = true;
      return;
    }
    steps.push(step);
  };
  const forced =
    options.direction && options.direction !== 'auto' ? vectors[options.direction] : undefined;
  const [dx, dy] = forced ?? [stats.dx, stats.dy];
  const magnitude = Math.hypot(dx, dy);
  const strength = forced ? Math.max(48, Math.hypot(stats.dx, stats.dy)) : magnitude;
  const ux = dx / (magnitude || 1),
    uy = dy / (magnitude || 1);
  const direction =
    (Math.abs(ux) > 0.4 ? (ux > 0 ? '右' : '左') : '') +
    (Math.abs(uy) > 0.4 ? (uy > 0 ? '下' : '上') : '');
  const scale = look === 'dramatic' ? 1.36 : look === 'cinema' ? 1.14 : 1;
  const gain = Math.round(clamp((a.mid + 10 - s.mid) * 0.42, photo ? 20 : 28));
  const contrast = look === 'dramatic' ? 8 : look === 'cinema' ? 4 : 0;
  const ev = Math.min(0.42, Math.round(strength * 0.55) / 100) * scale;
  const spot = (d: number): [number, number] => [0.5 + d * ux, 0.5 + d * uy];
  if (mode !== 'color') {
    const oneSlot =
      old.filter((a) => !managedStep(a, mode, options.keepColor)).length === 15 &&
      (old.length === 15 || old.some((a) => a.id === prefix + 'tone'));
    if (gain || contrast)
      push({
        kind: 'curves',
        id: prefix + 'tone',
        name: '光影 · 明暗关系',
        channel: 'rgb',
        points: [
          [0, 0],
          [45, 45 - contrast],
          [122, 122 + gain],
          [211, 211 + contrast],
          [255, 255],
        ],
        opacity: 0.8,
        mask: {
          luminance: [12, 204],
          feather: 0.78,
          ...(oneSlot && strength > 9
            ? { region: { center: spot(0.22), radius: [0.93, 0.93] as [number, number] } }
            : {}),
        },
      });
    if (strength > 9) {
      push({
        kind: 'exposure',
        id: prefix + 'key',
        name: '光影 · 环境来光',
        stops: +ev.toFixed(2),
        mask: { region: { center: spot(0.43), radius: [0.7, 0.7] }, feather: 0.95, luminance: [8, 212] },
        opacity: 0.72,
      });
      if (smart) {
        push({
          kind: 'exposure',
          id: prefix + 'fill',
          name: '光影 · 暗部反射',
          stops: +(ev * 0.55).toFixed(2),
          opacity: look === 'dramatic' ? 0.24 : 0.45,
          mask: {
            region: { center: spot(-0.34), radius: [0.64, 0.64] },
            feather: 0.94,
            luminance: [4, 142],
          },
        });
        if (cutout)
          push({
            kind: 'exposure',
            id: prefix + 'rim',
            name: '光影 · 轮廓光',
            stops: +(ev * 1.35).toFixed(2),
            opacity: 0.55,
            mask: {
              edge: 0.026,
              region: { center: spot(0.4), radius: [0.84, 0.84] },
              luminance: [6, 222],
              feather: 0.8,
            },
          });
      }
    }
  }
  const cast = triple((i) => Math.round(clamp((a.cast[i] - s.cast[i]) * 0.7, 22)));
  if (mode !== 'light' && !options.keepColor && cast.some(Boolean)) {
    push({
      kind: 'balance',
      id: prefix + 'color',
      name: '颜色 · 环境色温',
      shadows: cast,
      midtones: triple((i) => Math.round(0.68 * cast[i])),
      highlights: triple((i) => Math.round(0.22 * cast[i])),
      preserveLight: true,
      opacity: smart ? 0.48 : 0.82,
      mask: smart ? { luminance: [0, 184], feather: 0.86 } : undefined,
    });
  }
  if ((mode === 'blend' || smart) && cutout && !options.keepColor) {
    const tint = triple((i) => Math.round(Math.min(230, Math.max(5, a.mid + a.cast[i]))));
    const hex = (f: number) =>
      '#' +
      tint
        .map((c) =>
          Math.round(c * f + 255 * (1 - f))
            .toString(16)
            .padStart(2, '0'),
        )
        .join('');
    push({
      id: prefix + 'bounce',
      kind: 'gradient',
      name: '融合 · 边缘环境光',
      dark: hex(1),
      light: hex(0.32),
      opacity: smart ? 0.12 : 0.24,
      mask: { edge: 0.032, luminance: [0, 212], feather: 0.36 },
    });
  }
  // Disable obsolete automatic steps in this mode, leaving hand-tuned and other steps intact.
  for (const a of old)
    if (
      managedStep(a, mode, options.keepColor) &&
      !steps.some((x) => x.id === a.id) &&
      a.enabled !== false
    )
      steps.push({ ...a, enabled: false });
  const operations: Proposal['operations'] = steps.map((adjustment) => ({
    type: 'set_style',
    target: { elementId },
    style: { adjustment },
  }));
  if (smart && options.shadow) {
    if (target?.shadow || target?.layerEffects?.dropShadow) notes.push('保留已有投影');
    else if (!cutout || strength <= 9 || !target) notes.push('缺少透明轮廓或光向，跳过投影');
    else {
      const edge = Math.min(target.width, target.height),
        len = Math.min(100, edge * 0.014 * scale);
      operations.push({
        type: 'set_style',
        target: { elementId },
        style: {
          shadow: {
            color: '#10141b42',
            blur: Math.min(200, Math.max(2, Math.round(edge * 0.021))),
            offsetX: Math.round(-ux * len),
            offsetY: Math.round(-uy * len),
          },
        },
      });
    }
  }
  if (limited) notes.push('调整位不足，已精简');
  if (!operations.length)
    throw Error(
      limited
        ? '已用满 16 个调整位，原有调整已保留。请移除不需要的调整后重试。'
        : notes.length
          ? notes.join(' · ')
          : mode === 'color'
            ? '主体与背景的色偏已经接近，无需额外校色。'
            : '主体光影已经接近背景，无需额外调整。',
    );
  return {
    title: smart ? looks[look] : matchNames[mode],
    summary: [
      '主体中间调 ' + s.mid,
      '周围背景 ' + a.mid,
      mode === 'color' ? '' : strength > 9 ? (forced ? '指定' : '来光偏') + direction : '光向不明显',
      photo ? '局部柔边蒙版' : '',
      ...notes,
    ]
      .filter(Boolean)
      .join(' · '),
    operations,
  };
}
