export interface TextElement {
  type: 'text';
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fontFamily: 'Noto Sans SC' | 'Noto Serif SC' | 'Arial' | 'Georgia';
  fontSize: number;
  fontWeight: 400 | 700;
  fill: string;
  editable: true;
  role: 'product.title' | 'product.description';
  textAlign?: 'left' | 'center' | 'right';
  lineHeight?: number;
  letterSpacing?: number;
  rotation?: number;
  stroke?: string;
  strokeWidth?: number;
}

export interface DecorElement {
  type: 'rect' | 'line';
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  rotation?: number;
}

export type HeadlineElement = TextElement | DecorElement;

export interface HeadlineRecipe {
  id: string;
  name: string;
  category: '商品主标题';
  width: number;
  height: number;
  tags: string[];
  elements: HeadlineElement[];
}

/** 文本框宽度估算：中文按 1 字 = fontSize，英文按 0.7 * fontSize */
function textWidth(s: string, fontSize: number): number {
  let w = 0;
  for (const ch of s) {
    w += /[\u4e00-\u9fa5\u3000-\u303f\uff00-\uffef]/.test(ch) ? fontSize : fontSize * 0.7;
  }
  return Math.ceil(w * 1.05);
}

/** 文本框高度：至少 fontSize * 1.5 * lines */
function textHeight(fontSize: number, lines: number): number {
  return Math.ceil(fontSize * 1.5 * lines);
}

export const headlineRecipes: HeadlineRecipe[] = [
  {
    id: 'typo-mimo-minimal-whitespace',
    name: '极简留白',
    category: '商品主标题',
    width: 800,
    height: 400,
    tags: ['极简', '留白', '呼吸感'],
    elements: [
      {
        type: 'text',
        name: '主标题',
        x: 120,
        y: 150,
        width: textWidth('轻盈质感，触手可及', 42),
        height: textHeight(42, 1),
        text: '轻盈质感，触手可及',
        fontFamily: 'Noto Sans SC',
        fontSize: 42,
        fontWeight: 400,
        fill: '#1A1A1A',
        editable: true,
        role: 'product.title',
        lineHeight: 1.5,
        letterSpacing: 4,
      },
      {
        type: 'text',
        name: '副描述',
        x: 120,
        y: 230,
        width: textWidth('Less is more. Designed for daily life.', 18),
        height: textHeight(18, 1),
        text: 'Less is more. Designed for daily life.',
        fontFamily: 'Arial',
        fontSize: 18,
        fontWeight: 400,
        fill: '#8A8A8A',
        editable: true,
        role: 'product.description',
        lineHeight: 1.5,
      },
    ],
  },
  {
    id: 'typo-mimo-two-line-bold',
    name: '两行粗体',
    category: '商品主标题',
    width: 800,
    height: 360,
    tags: ['粗体', '两行', '力量感'],
    elements: [
      {
        type: 'text',
        name: '第一行',
        x: 80,
        y: 80,
        width: textWidth('全新升级', 64),
        height: textHeight(64, 1),
        text: '全新升级',
        fontFamily: 'Noto Sans SC',
        fontSize: 64,
        fontWeight: 700,
        fill: '#111111',
        editable: true,
        role: 'product.title',
        lineHeight: 1.5,
      },
      {
        type: 'text',
        name: '第二行',
        x: 80,
        y: 190,
        width: textWidth('重新定义舒适', 64),
        height: textHeight(64, 1),
        text: '重新定义舒适',
        fontFamily: 'Noto Sans SC',
        fontSize: 64,
        fontWeight: 700,
        fill: '#111111',
        editable: true,
        role: 'product.title',
        lineHeight: 1.5,
      },
    ],
  },
  {
    id: 'typo-mimo-cn-en-mix',
    name: '中英混排',
    category: '商品主标题',
    width: 800,
    height: 420,
    tags: ['混排', '双语', '现代'],
    elements: [
      {
        type: 'rect',
        name: '背景色块',
        x: 0,
        y: 0,
        width: 800,
        height: 420,
        fill: '#F5F0E8',
      },
      {
        type: 'text',
        name: '英文大字',
        x: 80,
        y: 90,
        width: 520,
        height: textHeight(72, 1),
        text: 'CRAFTED',
        fontFamily: 'Georgia',
        fontSize: 72,
        fontWeight: 700,
        fill: '#2C2C2C',
        editable: true,
        role: 'product.title',
        lineHeight: 1.5,
        letterSpacing: 2,
      },
      {
        type: 'text',
        name: '中文说明',
        x: 80,
        y: 220,
        width: textWidth('匠心工艺，品质之选', 32),
        height: textHeight(32, 1),
        text: '匠心工艺，品质之选',
        fontFamily: 'Noto Serif SC',
        fontSize: 32,
        fontWeight: 400,
        fill: '#5A4A3A',
        editable: true,
        role: 'product.description',
        lineHeight: 1.5,
      },
    ],
  },
  {
    id: 'typo-mimo-big-number',
    name: '大数字',
    category: '商品主标题',
    width: 800,
    height: 480,
    tags: ['数字', '促销', '焦点'],
    elements: [
      {
        type: 'text',
        name: '超大数字',
        x: 60,
        y: 40,
        width: textWidth('50%', 160),
        height: textHeight(160, 1),
        text: '50%',
        fontFamily: 'Arial',
        fontSize: 160,
        fontWeight: 700,
        fill: '#E63946',
        editable: true,
        role: 'product.title',
        lineHeight: 1.5,
      },
      {
        type: 'text',
        name: '促销说明',
        x: 60,
        y: 280,
        width: textWidth('限时优惠 · 全场五折起', 36),
        height: textHeight(36, 1),
        text: '限时优惠 · 全场五折起',
        fontFamily: 'Noto Sans SC',
        fontSize: 36,
        fontWeight: 700,
        fill: '#1D1D1D',
        editable: true,
        role: 'product.description',
        lineHeight: 1.5,
      },
    ],
  },
  {
    id: 'typo-mimo-oversized-english',
    name: '超大英文',
    category: '商品主标题',
    width: 800,
    height: 320,
    tags: ['英文', '超大', '海报'],
    elements: [
      {
        type: 'text',
        name: '超大英文标题',
        x: 40,
        y: 70,
        width: textWidth('PREMIUM', 110),
        height: textHeight(110, 1),
        text: 'PREMIUM',
        fontFamily: 'Arial',
        fontSize: 110,
        fontWeight: 700,
        fill: '#0A0A0A',
        editable: true,
        role: 'product.title',
        lineHeight: 1.5,
        letterSpacing: 6,
      },
      {
        type: 'text',
        name: '小副标',
        x: 40,
        y: 230,
        width: textWidth('品质生活从这里开始', 22),
        height: textHeight(22, 1),
        text: '品质生活从这里开始',
        fontFamily: 'Noto Sans SC',
        fontSize: 22,
        fontWeight: 400,
        fill: '#666666',
        editable: true,
        role: 'product.description',
        lineHeight: 1.5,
      },
    ],
  },
  {
    id: 'typo-mimo-magazine-serif',
    name: '杂志衬线',
    category: '商品主标题',
    width: 800,
    height: 450,
    tags: ['杂志', '衬线', '优雅'],
    elements: [
      {
        type: 'rect',
        name: '顶部细线',
        x: 100,
        y: 80,
        width: 600,
        height: 1,
        fill: '#BBA47A',
      },
      {
        type: 'text',
        name: '杂志标题',
        x: 100,
        y: 120,
        width: textWidth('The Art of Living', 56),
        height: textHeight(56, 1),
        text: 'The Art of Living',
        fontFamily: 'Georgia',
        fontSize: 56,
        fontWeight: 400,
        fill: '#2B2B2B',
        editable: true,
        role: 'product.title',
        lineHeight: 1.5,
        letterSpacing: 1,
      },
      {
        type: 'text',
        name: '中文副题',
        x: 100,
        y: 230,
        width: textWidth('生活的艺术，藏于细节', 28),
        height: textHeight(28, 1),
        text: '生活的艺术，藏于细节',
        fontFamily: 'Noto Serif SC',
        fontSize: 28,
        fontWeight: 400,
        fill: '#6B5B45',
        editable: true,
        role: 'product.description',
        lineHeight: 1.5,
      },
      {
        type: 'rect',
        name: '底部细线',
        x: 100,
        y: 320,
        width: 600,
        height: 1,
        fill: '#BBA47A',
      },
    ],
  },
  {
    id: 'typo-mimo-left-rule',
    name: '左侧竖线',
    category: '商品主标题',
    width: 800,
    height: 380,
    tags: ['竖线', '结构', '简洁'],
    elements: [
      {
        type: 'rect',
        name: '左侧竖线',
        x: 80,
        y: 100,
        width: 6,
        height: 180,
        fill: '#2563EB',
      },
      {
        type: 'text',
        name: '主标题',
        x: 120,
        y: 110,
        width: textWidth('专注用户体验', 48),
        height: textHeight(48, 1),
        text: '专注用户体验',
        fontFamily: 'Noto Sans SC',
        fontSize: 48,
        fontWeight: 700,
        fill: '#111827',
        editable: true,
        role: 'product.title',
        lineHeight: 1.5,
      },
      {
        type: 'text',
        name: '描述文字',
        x: 120,
        y: 200,
        width: textWidth('让每一次交互都恰到好处', 24),
        height: textHeight(24, 1),
        text: '让每一次交互都恰到好处',
        fontFamily: 'Noto Sans SC',
        fontSize: 24,
        fontWeight: 400,
        fill: '#6B7280',
        editable: true,
        role: 'product.description',
        lineHeight: 1.5,
      },
    ],
  },
  {
    id: 'typo-mimo-top-bottom-split',
    name: '上下分割',
    category: '商品主标题',
    width: 800,
    height: 460,
    tags: ['分割', '对比', '结构'],
    elements: [
      {
        type: 'rect',
        name: '上半背景',
        x: 0,
        y: 0,
        width: 800,
        height: 230,
        fill: '#1E3A5F',
      },
      {
        type: 'rect',
        name: '下半背景',
        x: 0,
        y: 230,
        width: 800,
        height: 230,
        fill: '#F7F3EA',
      },
      {
        type: 'text',
        name: '上半标题',
        x: 100,
        y: 70,
        width: textWidth('秋冬新品系列', 52),
        height: textHeight(52, 1),
        text: '秋冬新品系列',
        fontFamily: 'Noto Sans SC',
        fontSize: 52,
        fontWeight: 700,
        fill: '#FFFFFF',
        editable: true,
        role: 'product.title',
        lineHeight: 1.5,
      },
      {
        type: 'text',
        name: '下半说明',
        x: 100,
        y: 300,
        width: textWidth('温暖每一刻，质感看得见', 30),
        height: textHeight(30, 1),
        text: '温暖每一刻，质感看得见',
        fontFamily: 'Noto Serif SC',
        fontSize: 30,
        fontWeight: 400,
        fill: '#3D2E1F',
        editable: true,
        role: 'product.description',
        lineHeight: 1.5,
      },
    ],
  },
];
