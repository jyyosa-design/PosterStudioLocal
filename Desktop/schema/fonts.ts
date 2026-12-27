export interface FontCatalogEntry {
  family: SupportedFontFamily;
  label: string;
  language: '中文' | '英文';
  category: '黑体' | '宋体' | '标题展示' | '书法手写' | '高窄英文' | '优雅衬线' | '机能等宽' | '系统基础';
  weights: readonly number[];
  bundled: boolean;
  license: 'OFL-1.1' | 'System';
  recommendedFor: string;
  postscript: { regular: string; bold: string };
}

export const SUPPORTED_FONT_FAMILIES = [
  'Noto Sans SC',
  'Noto Serif SC',
  'ZCOOL QingKe HuangYou',
  'ZCOOL XiaoWei',
  'Ma Shan Zheng',
  'Zhi Mang Xing',
  'Bebas Neue',
  'Oswald',
  'Anton',
  'Cinzel',
  'Playfair Display',
  'JetBrains Mono',
  'Arial',
  'Georgia',
] as const;

export type SupportedFontFamily = (typeof SUPPORTED_FONT_FAMILIES)[number];

export const FONT_CATALOG: readonly FontCatalogEntry[] = [
  {
    family: 'Noto Sans SC',
    label: '思源黑体 · Noto Sans SC',
    language: '中文',
    category: '黑体',
    weights: [400, 700, 900],
    bundled: true,
    license: 'OFL-1.1',
    recommendedFor: '通用现代海报正文、副标题与特粗900大标题',
    postscript: { regular: 'NotoSansSC-Regular', bold: 'NotoSansSC-Bold' },
  },
  {
    family: 'Noto Serif SC',
    label: '思源宋体 · Noto Serif SC',
    language: '中文',
    category: '宋体',
    weights: [400, 700, 900],
    bundled: true,
    license: 'OFL-1.1',
    recommendedFor: '杂志感、国风、游戏主视觉与高级情感标题（支持900特粗）',
    postscript: { regular: 'NotoSerifSC-Regular', bold: 'NotoSerifSC-Bold' },
  },
  {
    family: 'ZCOOL QingKe HuangYou',
    label: '站酷庆科黄油体 · HuangYou',
    language: '中文',
    category: '标题展示',
    weights: [400],
    bundled: true,
    license: 'OFL-1.1',
    recommendedFor: '二次元、潮流、赛博与高辨识度几何粗黑海报主标题',
    postscript: { regular: 'ZCOOLQingKeHuangYou-Regular', bold: 'ZCOOLQingKeHuangYou-Regular' },
  },
  {
    family: 'ZCOOL XiaoWei',
    label: '站酷小薇LOGO体 · XiaoWei',
    language: '中文',
    category: '标题展示',
    weights: [400],
    bundled: true,
    license: 'OFL-1.1',
    recommendedFor: '精致品牌LOGO、角色名牌、时尚画报与优雅副标题',
    postscript: { regular: 'ZCOOLXiaoWei-Regular', bold: 'ZCOOLXiaoWei-Regular' },
  },
  {
    family: 'Ma Shan Zheng',
    label: '马善政毛笔楷书 · Ma Shan Zheng',
    language: '中文',
    category: '书法手写',
    weights: [400],
    bundled: true,
    license: 'OFL-1.1',
    recommendedFor: '国风、日系暗黑/病娇、武侠与高张力手写主标题',
    postscript: { regular: 'MaShanZheng-Regular', bold: 'MaShanZheng-Regular' },
  },
  {
    family: 'Zhi Mang Xing',
    label: '钟齐志莽行书 · Zhi Mang Xing',
    language: '中文',
    category: '书法手写',
    weights: [400],
    bundled: true,
    license: 'OFL-1.1',
    recommendedFor: '狂草氛围标题、角色语录与竖排书法装饰字',
    postscript: { regular: 'ZhiMangXing-Regular', bold: 'ZhiMangXing-Regular' },
  },
  {
    family: 'Bebas Neue',
    label: 'Bebas Neue · 电影高窄标题',
    language: '英文',
    category: '高窄英文',
    weights: [400],
    bundled: true,
    license: 'OFL-1.1',
    recommendedFor: '电影/PV/潮牌海报全大写英文主视觉与穿插大背景字',
    postscript: { regular: 'BebasNeue-Regular', bold: 'BebasNeue-Regular' },
  },
  {
    family: 'Oswald',
    label: 'Oswald · 杂志高窄无衬线',
    language: '英文',
    category: '高窄英文',
    weights: [400, 700],
    bundled: true,
    license: 'OFL-1.1',
    recommendedFor: '活动日程、人物英文名、双语副标题与窄版排版',
    postscript: { regular: 'Oswald-Regular', bold: 'Oswald-Bold' },
  },
  {
    family: 'Anton',
    label: 'Anton · 超粗冲击展示体',
    language: '英文',
    category: '高窄英文',
    weights: [400],
    bundled: true,
    license: 'OFL-1.1',
    recommendedFor: '极强视觉冲击力的巨型背景英文标语与贴纸字',
    postscript: { regular: 'Anton-Regular', bold: 'Anton-Regular' },
  },
  {
    family: 'Cinzel',
    label: 'Cinzel · 哥特史诗衬线',
    language: '英文',
    category: '优雅衬线',
    weights: [400, 700, 900],
    bundled: true,
    license: 'OFL-1.1',
    recommendedFor: '暗黑哥特、奇幻游戏、奢华典雅英文标题与徽章铭文',
    postscript: { regular: 'Cinzel-Regular', bold: 'Cinzel-Bold' },
  },
  {
    family: 'Playfair Display',
    label: 'Playfair Display · 时尚画报衬线',
    language: '英文',
    category: '优雅衬线',
    weights: [400, 700],
    bundled: true,
    license: 'OFL-1.1',
    recommendedFor: '高级时尚杂志、人像写真封面与文艺英文衬线标题',
    postscript: { regular: 'PlayfairDisplay-Regular', bold: 'PlayfairDisplay-Bold' },
  },
  {
    family: 'JetBrains Mono',
    label: 'JetBrains Mono · 机能等宽',
    language: '英文',
    category: '机能等宽',
    weights: [400, 700],
    bundled: true,
    license: 'OFL-1.1',
    recommendedFor: '赛博/游戏UI参数条、时间坐标、编号标签与摄影署名栏',
    postscript: { regular: 'JetBrainsMono-Regular', bold: 'JetBrainsMono-Bold' },
  },
  {
    family: 'Arial',
    label: 'Arial',
    language: '英文',
    category: '系统基础',
    weights: [400, 700],
    bundled: false,
    license: 'System',
    recommendedFor: '系统基础无衬线回退字体',
    postscript: { regular: 'ArialMT', bold: 'Arial-BoldMT' },
  },
  {
    family: 'Georgia',
    label: 'Georgia',
    language: '英文',
    category: '系统基础',
    weights: [400, 700],
    bundled: false,
    license: 'System',
    recommendedFor: '系统基础衬线回退字体',
    postscript: { regular: 'Georgia', bold: 'Georgia-Bold' },
  },
] as const;

export const BUNDLED_FONT_FAMILIES: ReadonlySet<string> = new Set(
  FONT_CATALOG.filter((f) => f.bundled).map((f) => f.family),
);

export function resolveSupportedFontFamily(postscriptOrName: string): SupportedFontFamily | undefined {
  const s = postscriptOrName.trim();
  if (!s) return undefined;
  const normalized = s.toLowerCase().replace(/[\s_-]+/g, '');
  if (/notosans(?:cjksc|sc)/.test(normalized)) return 'Noto Sans SC';
  if (/notoserif(?:cjksc|sc)/.test(normalized)) return 'Noto Serif SC';
  for (const entry of FONT_CATALOG) {
    const fNorm = entry.family.toLowerCase().replace(/[\s_-]+/g, '');
    const psReg = entry.postscript.regular.toLowerCase().replace(/[\s_-]+/g, '');
    const psBold = entry.postscript.bold.toLowerCase().replace(/[\s_-]+/g, '');
    if (normalized === fNorm || normalized.startsWith(fNorm) || normalized === psReg || normalized === psBold) {
      return entry.family;
    }
  }
  return undefined;
}
