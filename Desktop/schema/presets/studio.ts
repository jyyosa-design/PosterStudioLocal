import type { PresetNode, PresetRecipe } from './recipe-types';

const ink = '#191816',
  cream = '#fff2d8',
  red = '#e83220',
  blue = '#153ff0',
  lime = '#ddff38';
const center = { textAlign: 'center' } as const,
  right = { textAlign: 'right' } as const;
const mono = { fontFamily: 'JetBrains Mono' } as const;
const narrow = { fontFamily: 'Anton', fontWeight: 400 } as const;
const serif = { fontFamily: 'Noto Serif SC' } as const;
const italic = { fontFamily: 'Playfair Display', fontStyle: 'italic', fontWeight: 400 } as const;
function copy(
  name: string,
  text: string,
  fontSize: number,
  x: number,
  y: number,
  width: number,
  fill: string,
  options: Partial<PresetNode> = {},
): PresetNode {
  return {
    type: 'text',
    name,
    text,
    x,
    y,
    width,
    height: Math.ceil(fontSize * 1.18 * text.split('\n').length),
    fontSize,
    lineHeight: 1,
    fill,
    role: 'product.description',
    ...options,
  };
}
function shape(
  name: string,
  x: number,
  y: number,
  width: number,
  height: number,
  fill: string,
  options: Partial<PresetNode> = {},
): PresetNode {
  return { type: 'rect', name, x, y, width, height, fill, ...options };
}
function headline(key: string, name: string, tags: string[], elements: PresetNode[]): PresetRecipe {
  return { id: 'typo-studio-' + key, name, tags, category: '展演与生活', width: 840, height: 340, elements };
}
function badge(
  key: string,
  name: string,
  tags: string[],
  width: number,
  height: number,
  elements: PresetNode[],
): PresetRecipe {
  return { id: 'component-studio-' + key, name, tags, category: '票券与标签', width, height, elements };
}

export const studioTypography: PresetRecipe[] = [
  headline(
    'live',
    '现场 · 演出主视觉',
    ['爵士', '音乐节', '演出', 'LIVE'],
    [
      copy('乐队名', 'B-SIDE', 211, 28, 12, 571, ink, { ...narrow, role: 'product.title', letterSpacing: -15 }),
      copy('演出日期', '07.\n26', 103, 593, 19, 204, blue, {
        ...narrow,
        ...right,
        lineHeight: 0.93,
        role: 'event.date',
      }),
      shape('分隔线', 36, 262, 761, 4, blue),
      copy('活动名称', '蓝 调 现 场', 33, 36, 277, 346, ink),
      copy('演出时间', 'LIVE SESSION   /   20:00', 27, 362, 280, 436, ink, { ...mono, ...right }),
    ],
  ),
  headline(
    'spring',
    '春日来信 · 双语展题',
    ['展览', '春日', '花艺', '法文'],
    [
      copy('系列', 'B O T A N I C A L     /     0 1', 23, 35, 12, 770, ink, { ...mono, ...center }),
      copy('展题', '春日来信', 170, 19, 52, 802, ink, {
        ...serif,
        ...center,
        role: 'product.title',
        letterSpacing: 38,
      }),
      copy('法文副题', 'Printemps', 94, 107, 201, 626, red, { ...italic, ...center, rotation: -4 }),
    ],
  ),
  headline(
    'mountains',
    '山水之间 · 朱印',
    ['山水', '古典', '国风', '东方', '旅行'],
    [
      copy('题字', '山水之间', 158, 55, 38, 677, ink, {
        fontFamily: 'Ma Shan Zheng',
        fontWeight: 400,
        role: 'product.title',
      }),
      shape('印章', 713, 70, 56, 104, red, { radius: 6 }),
      copy('印文', '云\n居', 36, 715, 79, 52, cream, { ...center, ...serif }),
      shape('题跋线', 75, 237, 692, 2, red),
      copy('题跋', '行 到 水 穷 处     ·     坐 看 云 起 时', 28, 43, 259, 754, ink, {
        ...serif,
        ...center,
        letterSpacing: 100,
      }),
    ],
  ),
  headline(
    'weekend',
    '周末特刊 · 杂志刊头',
    ['咖啡', '市集', '活动', 'Weekend'],
    [
      copy('刊头', 'Weekend', 171, 16, 34, 808, ink, {
        ...italic,
        ...center,
        role: 'product.title',
        letterSpacing: -46,
      }),
      shape('腰线', 64, 246, 712, 3, red),
      copy('中文刊名', '周末生活特刊', 31, 64, 265, 370, ink, { letterSpacing: 120 }),
      copy('期数', 'VOL. 08     /     MAY', 26, 370, 270, 406, red, { ...right, ...mono }),
    ],
  ),
];

const rays = Array.from({ length: 32 }, (_, i) => {
  const angle = (Math.PI * i) / 16,
    radius = i % 2 === 0 ? 0.5 : 0.44;
  return { x: 0.5 + Math.cos(angle) * radius, y: 0.5 + Math.sin(angle) * radius };
});
export const studioComponents: PresetRecipe[] = [
  badge('ticket', '音乐节入场券', ['音乐', '门票', '演出', '日期'], 820, 290, [
    shape('票面', 12, 12, 796, 266, '#ffcd48', { radius: 22 }),
    shape('票根', 610, 12, 198, 266, ink, { radius: 20 }),
    shape('票根接缝', 610, 12, 22, 266, ink),
    ...Array.from({ length: 11 }, (_, i) => shape('撕票线', 593, 29 + i * 22, 3, 11, ink)),
    copy('票种', 'LIVE PASS', 103, 41, 71, 539, ink, { ...narrow, role: 'event.title' }),
    copy('场次', 'SUMMER CLUB     /     19:30', 24, 47, 33, 522, ink, mono),
    copy('场地', '夏夜音乐节    ·    滨海公园', 30, 47, 212, 532, ink),
    copy('日期', '07\n26', 97, 633, 31, 152, cream, {
      ...center,
      ...narrow,
      lineHeight: 0.92,
      role: 'event.date',
    }),
  ]),
  badge('sale', '放射形折扣贴', ['价格', '促销', '折扣', '贴纸'], 420, 420, [
    shape('放射形贴纸', 10, 10, 400, 400, red, { points: rays }),
    copy('促销信息', '限 时 优 惠', 27, 72, 94, 276, cream, center),
    copy('折扣', '20%', 109, 55, 128, 310, cream, { ...narrow, ...center, role: 'promotion.label' }),
    copy('英文说明', 'SPECIAL OFFER', 21, 90, 277, 240, cream, { ...center, ...mono }),
  ]),
  badge('menu', '咖啡馆双行价目表', ['饮品', '咖啡', '价格', '菜单'], 780, 312, [
    shape('菜单底色', 10, 10, 760, 292, '#482418', { radius: 20 }),
    copy('栏目', 'Coffee Menu', 62, 47, 23, 490, cream, italic),
    copy('店名', '日常咖啡馆', 27, 503, 55, 221, '#ffc467', { ...right, letterSpacing: 70 }),
    shape('菜单分隔线', 49, 119, 675, 2, '#ffc467'),
    copy('品名一', '澳白   /   Flat White', 34, 49, 145, 470, cream),
    copy('单价一', '¥ 28', 35, 552, 145, 172, cream, { ...mono, ...right, role: 'product.price' }),
    copy('品名二', '拿铁   /   Latte', 34, 49, 216, 470, cream),
    copy('单价二', '¥ 32', 35, 552, 216, 172, cream, { ...mono, ...right, role: 'product.price' }),
  ]),
  badge('route', '夜跑集合标识', ['运动', '路跑', '集合地点', '路线'], 812, 240, [
    shape('指示牌', 10, 10, 792, 220, ink, { radius: 12 }),
    copy('里程', '5K', 128, 37, 42, 198, lime, { ...narrow, role: 'event.title' }),
    shape('竖线', 214, 44, 3, 152, lime),
    copy('集合地点', '城市公园南门', 51, 254, 50, 367, '#ffffff', { fontWeight: 900 }),
    copy('出发时间', 'FRI     /     19:30', 28, 256, 141, 356, lime, mono),
    ...[0, 1].map((i) =>
      shape('方向箭头', 625 + i * 68, 65, 78, 110, lime, {
        points: [
          { x: 0, y: 0 },
          { x: 0.45, y: 0 },
          { x: 1, y: 0.5 },
          { x: 0.45, y: 1 },
          { x: 0, y: 1 },
          { x: 0.55, y: 0.5 },
        ],
      }),
    ),
  ]),
];
