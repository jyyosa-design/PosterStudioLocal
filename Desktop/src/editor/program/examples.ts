import type { Program } from '@poster/design-schema';
export const contours: Program = {
  version: 1,
  name: '地形等高线',
  kind: 'draw',
  panel: 'sidebar',
  controls: [
    { group: '地形', type: 'slider', key: 'count', label: '线条数量', value: 46, min: 8, max: 110, step: 1 },
    {
      group: '地形',
      type: 'slider',
      key: 'rise',
      label: '地形起伏',
      value: 28,
      min: 0,
      max: 80,
      step: 1,
      unit: '%',
    },
    { group: '地形', type: 'point', key: 'origin', label: '山脊位置', value: [0.79, 0.42] },
    { group: '笔触', type: 'color', key: 'ink', label: '线条颜色', value: '#c8d7d9' },
    {
      group: '笔触',
      type: 'slider',
      key: 'alpha',
      label: '不透明度',
      value: 24,
      min: 0,
      max: 100,
      step: 1,
      unit: '%',
    },
    { group: '笔触', type: 'switch', key: 'gap', label: '中心留白', value: true },
  ],
  code: `const lines=[];
const [cx,cy]=p.origin;
for(let i=0;i<p.count;i++){
  const t=i/(p.count-1);
  const points=[];
  for(let k=0;k<=144;k++){
    const x=k/144, dx=x-cx, dy=t-cy;
    const ridge=Math.exp(-9*dx*dx-4*dy*dy);
    const y=.16+t*.88-x*.27+p.rise/100*
      (.21*Math.sin(7*x+4*t)+.07*Math.sin(16*x-3*t)-.74*ridge);
    if(p.gap && ((x-.5)/.27)**2+((y-.42)/.34)**2<1){
      if(points.length>=4)lines.push({points:points.slice(),color:p.ink,width:w/1150,alpha:p.alpha/100});
      points.length=0;
    }else points.push(Math.round(x*w),Math.round(y*h));
  }
  if(points.length>=4)lines.push({points,color:p.ink,width:w/1150,alpha:p.alpha/100});
}
return lines;`,
};
export const tone: Program = {
  version: 1,
  name: '明暗与冷暖',
  kind: 'edit',
  panel: 'floating',
  controls: [
    {
      type: 'curve',
      key: 'curve',
      label: '亮度曲线',
      value: [
        [0, 0],
        [64, 59],
        [154, 166],
        [255, 255],
      ],
    },
    { type: 'slider', key: 'ev', label: '曝光', min: -2, max: 2, step: 0.05, value: 0.25, unit: 'EV' },
    { type: 'slider', key: 'warm', label: '冷暖偏移', min: -50, max: 50, step: 1, value: 8 },
  ],
  code: `return [
 {type:'set_style',style:{adjustment:{id:'studio-curve',kind:'curves',name:'亮度曲线',channel:'rgb',points:p.curve}}},
 {type:'set_style',style:{adjustment:{id:'studio-ev',kind:'exposure',name:'曝光',stops:p.ev}}},
 {type:'set_style',style:{adjustment:{id:'studio-warm',kind:'balance',name:'中间调',shadows:[0,0,0],midtones:[p.warm,0,-p.warm],highlights:[0,0,0],preserveLight:true}}}
];`,
};
export const duotone: Program = {
  version: 1,
  name: '双色印刷',
  kind: 'pixels',
  panel: 'fullscreen',
  controls: [
    { type: 'color', key: 'dark', label: '暗部', value: '#121e30' },
    { type: 'color', key: 'light', label: '高光', value: '#f8df8d' },
    { type: 'slider', key: 'mix', label: '混合比例', min: 0, max: 100, step: 1, value: 76, unit: '%' },
  ],
  html: `<style>
  section{background:#20242d;border-radius:12px;padding:16px;color:#fff}div{display:flex;justify-content:space-between}
  input[type=range]{display:block;width:100%}input[type=color]{display:block;width:96px;height:46px;border:0;background:none}
  p{display:flex;justify-content:space-between;color:#ccd1da}
  </style><section><div><label>暗部<input type="color" data-key="dark"></label>
  <label>高光<input type="color" data-key="light"></label></div>
  <p>混合比例 <span><output data-key="mix"></output>%</span></p>
  <input type="range" aria-label="混合比例" min="0" max="100" data-key="mix"></section>`,
  wgsl: 'mix(rgb, mix(p_dark, p_light, dot(rgb, vec3f(0.2126, 0.7152, 0.0722))), p_mix / 100.0)',
  code: `const rgb=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));
const [r0,g0,b0]=rgb(p.dark), [r1,g1,b1]=rgb(p.light);
const dr=r1-r0, dg=g1-g0, db=b1-b0, mix=p.mix/100, keep=1-mix;
const data=pixels;
for(let i=0,n=data.length;i<n;i+=4){
  const r=data[i], g=data[i+1], b=data[i+2], l=(r*.2126+g*.7152+b*.0722)/255;
  data[i]=keep*r+mix*(r0+dr*l);
  data[i+1]=keep*g+mix*(g0+dg*l);
  data[i+2]=keep*b+mix*(b0+db*l);
}`,
};
