import type { Guide, DesignDocument } from '@poster/design-schema';
type Box = { left: number; top: number; width: number; height: number };
type Gap = { from: number; to: number; cross: number };
type Snap = { delta: number; line?: number; gaps: Gap[] };
export type Alignment = { x: Snap; y: Snap };

export function snapLayers(
  box: Box,
  neighbors: Box[],
  d: DesignDocument,
  zoom: number,
  free = false,
): Alignment {
  const tolerance = 6 / zoom;
  function axis(axis: 'x' | 'y'): Snap {
    const horizontal = axis === 'x',
      start = horizontal ? 'left' : 'top',
      size = horizontal ? 'width' : 'height',
      other = horizontal ? 'top' : 'left',
      crossSize = horizontal ? 'height' : 'width';
    const a = box[start],
      length = box[size],
      end = a + length,
      cross = box[other] + box[crossSize] / 2;
    let best = Infinity,
      line: number | undefined;
    function offer(delta: number, guide?: number) {
      if (!free && Math.abs(delta) <= tolerance && Math.abs(delta) < Math.abs(best)) {
        best = delta;
        line = guide;
      }
    }
    function align(n: number) {
      offer(n - a, n);
      offer(n - end, n);
      offer(n - a - length / 2, n);
    }
    for (const g of d.guides ?? []) if (g.axis === axis) align(g.value);
    align(0);
    align(d.canvas[size] / 2);
    align(d.canvas[size]);
    const left: Box[] = [],
      right: Box[] = [];
    for (const b of neighbors) {
      align(b[start]);
      align(b[start] + b[size]);
      align(b[start] + b[size] / 2);
      if (b[other] >= box[other] + box[crossSize] || b[other] + b[crossSize] <= box[other]) continue;
      if (b[start] + b[size] <= a) left.push(b);
      if (b[start] >= end) right.push(b);
    }
    const edge = (b: Box) => b[start] + b[size];
    left.sort((u, v) => edge(v) - edge(u));
    right.sort((u, v) => u[start] - v[start]);
    const [l, l2] = left,
      [r, r2] = right;
    if (l && r && r[start] - edge(l) >= length) offer((edge(l) + r[start] - length) / 2 - a);
    if (l2 && edge(l2) <= l[start]) offer(edge(l) + l[start] - edge(l2) - a);
    if (r2 && edge(r) <= r2[start]) offer(r[start] - (r2[start] - edge(r)) - end);
    const delta = Number.isFinite(best) ? best : 0,
      gaps: Gap[] = [];
    function gap(from: number, to: number) {
      if (to - from >= 0.5) gaps.push({ from, to, cross });
    }
    if (l) {
      gap(edge(l), a + delta);
      if (l2 && Math.abs(l[start] - edge(l2) - (a + delta - edge(l))) < 0.5) gap(edge(l2), l[start]);
    }
    if (r) {
      gap(end + delta, r[start]);
      if (r2 && Math.abs(r2[start] - edge(r) - (r[start] - end - delta)) < 0.5) gap(edge(r), r2[start]);
    }
    return { delta, line, gaps };
  }
  return { x: axis('x'), y: axis('y') };
}

export function drawGuides(
  ctx: CanvasRenderingContext2D,
  vt: number[],
  w: number,
  h: number,
  guides: Guide[],
  rulers: boolean,
  snap?: Alignment,
) {
  const [z, , , , tx, ty] = vt;
  ctx.save();
  ctx.lineWidth = 1;
  ctx.font = '11px system-ui';
  ctx.textBaseline = 'middle';
  for (const axis of ['x', 'y'] as const) {
    const x = axis === 'x',
      offset = x ? tx : ty,
      span = x ? w : h;
    function line(at: number, color: string) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      ctx.moveTo(x ? at : 0, x ? 0 : at);
      ctx.lineTo(x ? at : w, x ? h : at);
      ctx.stroke();
    }
    for (const g of guides) if (g.axis === axis) line(g.value * z + offset, '#19aece');
    const result = snap?.[axis];
    if (result?.line !== undefined) line(result.line * z + offset, '#fc5246');
    for (const gap of result?.gaps ?? []) {
      const a = gap.from * z + offset,
        b = gap.to * z + offset,
        c = gap.cross * z + (x ? ty : tx);
      ctx.strokeStyle = '#ce358c';
      ctx.beginPath();
      ctx.moveTo(x ? a : c, x ? c : a);
      ctx.lineTo(x ? b : c, x ? c : b);
      ctx.stroke();
      const label = Math.round(gap.to - gap.from) + ' px',
        width = ctx.measureText(label).width + 10;
      const left = (x ? (a + b) / 2 : c) - width / 2,
        top = (x ? c : (a + b) / 2) - 9;
      ctx.fillStyle = '#b82577';
      ctx.fillRect(left, top, width, 18);
      ctx.fillStyle = 'white';
      ctx.fillText(label, left + 5, top + 9);
    }
    if (!rulers) continue;
    ctx.save();
    if (!x) ctx.transform(0, 1, 1, 0, 0, 0);
    ctx.fillStyle = '#272a30ec';
    ctx.fillRect(0, 0, span, 19);
    ctx.fillStyle = '#f1f4f9';
    const base = 10 ** Math.floor(Math.log10(55 / z)),
      step = base * ([1, 2, 5, 10].find((n) => n * base * z >= 55) ?? 10);
    for (let i = Math.ceil(-offset / (step * z)); i * step * z + offset <= span; i++) {
      const p = i * step * z + offset;
      ctx.fillRect(p, 12, 1, 7);
      for (let j = 1; j < 5; j++) ctx.fillRect(p + (j * step * z) / 5, 16, 1, 3);
      if (x) ctx.fillText(String(i * step), p + 3, 8);
      else {
        ctx.save();
        ctx.translate(p - 2, 9);
        ctx.scale(-1, 1);
        ctx.fillText(String(i * step), 0, 0);
        ctx.restore();
      }
    }
    ctx.restore();
  }
  ctx.restore();
}

// Only the edges under the pointer can snap. The opposite anchor stays fixed.
export function snapResize(box:Box, neighbors:Box[], d:DesignDocument, zoom:number,
  corner:string, proportional:boolean) {
  const axes = (horizontal:boolean) => {
    const low = corner.includes(horizontal?'l':'t'), high=corner.includes(horizontal?'r':'b');
    if (!low && !high) return;
    const axis = horizontal?'x':'y', pos = horizontal?'left':'top', size=horizontal?'width':'height';
    const value=box[pos]+(high?box[size]:0);
    const candidates=[0,d.canvas[size]/2,d.canvas[size],
      ...(d.guides??[]).filter(g=>g.axis===axis).map(g=>g.value),
      ...neighbors.flatMap(b=>[b[pos],b[pos]+b[size]/2,b[pos]+b[size]])];
    const line=candidates.reduce((a,b)=>Math.abs(a-value)<=Math.abs(b-value)?a:b);
    const delta=line-value, ratio=1+(low?-delta:delta)/box[size];
    if (Math.abs(delta)*zoom<=6 && ratio>0 && Number.isFinite(ratio))
      return {delta,line,ratio};
  };
  let x=axes(true),y=axes(false);
  if (proportional && x && y && x.ratio!==y.ratio) {
    if (Math.abs(x.ratio-1)<=Math.abs(y.ratio-1)) y=undefined;
    else x=undefined;
  }
  const both = proportional ? x?.ratio ?? y?.ratio : undefined;
  const sx=both??x?.ratio??1, sy=both??y?.ratio??1;
  return {sx,sy, dx:corner.includes('l')?box.width*(1-sx):0,dy:corner.includes('t')?box.height*(1-sy):0,
    guides:{x:{delta:x?.delta??0,line:x?.line,gaps:[]},y:{delta:y?.delta??0,line:y?.line,gaps:[]}}};
}
