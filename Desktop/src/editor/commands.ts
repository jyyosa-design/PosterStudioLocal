import { cosPortrait, type DesignDocument, walkElements, type DesignOperation } from '@poster/design-schema';
// A local, deterministic subset. Unknown phrases must go to an MCP client explicitly.
export function parseInstruction(d: DesignDocument, ids: string[], text: string) {
  const ops: DesignOperation[] = [];
  const selected = walkElements(d.elements).filter((e) => ids.includes(e.id));
  for (const layer of selected) {
    const target = { elementId: layer.id };
    let { x, y } = layer;
    let moved = false;
    for (const part of text.trim().split(/[，,；;\n]+/)) {
      const phrase = part
        .trim()
        .replace(/^(请|把选中图层|将选中图层)/, '')
        .trim();
      const shift = phrase.match(/^(?:向|往)?([上下左右])(?:移动|移|挪)?\s*(\d+(?:\.\d+)?)\s*(?:像素|px)?$/i);
      const value = phrase.match(
        /^(字号|透明度|不透明度|旋转|色温|亮度|阴影|高光|饱和度|对比度|圆角)(?:调整为|调到|设为|改为|到)?\s*(-?\d+(?:\.\d+)?)\s*(%|度|°|px)?$/i,
      );
      const fill = phrase.match(
        /^(?:填色|填充|颜色|文字颜色|改成|改为)(?:设为|改为)?\s*(#[0-9a-f]{6}|红色|黑色|白色|蓝色)$/i,
      );
      const copy = phrase.match(/^(?:文字|文案|标题)(?:改成|改为|设为)\s*(.+)$/);
      const exposure=phrase.match(/^曝光(?:度)?(?:调整为|调到|设为|改为|到)?\s*([+-]?\d+(?:\.\d+)?)\s*(?:ev)?$/i);
      const curve=phrase.match(/^曲线\s*(\d+)\s*(?:到|→|->)\s*(\d+)$/);
      const levels=phrase.match(/^色阶\s*(\d+)\s+([\d.]+)\s+(\d+)$/);
      const balance=phrase.match(/^色彩平衡\s*(阴影|中间调|高光)\s*([+-]?\d+)\s+([+-]?\d+)\s+([+-]?\d+)$/);
      const retouch=phrase.match(/^(磨皮|保留纹理磨皮|局部光影均衡|均匀肤色|面部曝光|眼部细节|虹膜提亮|唇色)(?:调整为|调到|设为|改为|到)?\s*([+-]?\d+(?:\.\d+)?)\s*(?:%|ev)?$/i);
      if(retouch||/^cos\s*轻精修$/i.test(phrase)){
        if(!layer.portrait?.face)throw Error('请先在「人像」中识别或框选面部并应用到图层。');
        const keys:Record<string,string>={磨皮:'smooth',保留纹理磨皮:'smooth',局部光影均衡:'even',均匀肤色:'tone',面部曝光:'exposure',眼部细节:'eyes',虹膜提亮:'iris',唇色:'lips'};
        const portrait=retouch?{[keys[retouch[1]]]:+retouch[2]}:{...cosPortrait,protect:true};
        ops.push({type:'set_style',target,style:{portrait}});
      }else if(exposure||curve||levels||balance){
        if(layer.type!=='image'&&layer.type!=='group')throw Error('请选择图片或图层组');
        const id=crypto.randomUUID();
        const adjustment:import('@poster/design-schema').Adjustment=exposure?{id,name:'曝光',kind:'exposure',stops:+exposure[1]}:
          curve?{id,name:'曲线',kind:'curves',channel:'rgb',points:[[0,0],[+curve[1],+curve[2]],[255,255]]}:
          levels?{id,name:'色阶',kind:'levels',channel:'rgb',input:[+levels[1],+levels[3]],gamma:+levels[2],output:[0,255]}:
          {id,name:'色彩平衡',kind:'balance',shadows:[0,0,0],midtones:[0,0,0],highlights:[0,0,0],preserveLight:true};
        if(balance&&adjustment.kind==='balance'){
          const zone=balance[1]==='阴影'?'shadows':balance[1]==='高光'?'highlights':'midtones';
          adjustment[zone]=[+balance[2],+balance[3],+balance[4]];
        }
        ops.push({type:'set_style',target,style:{adjustment}});
      } else if (shift) {
        const n = +shift[2];
        if (shift[1] === '左') x -= n;
        if (shift[1] === '右') x += n;
        if (shift[1] === '上') y -= n;
        if (shift[1] === '下') y += n;
        moved = true;
      } else if (value) {
        const [, label, v] = value,
          n = Number(v);
        if (label === '旋转') ops.push({ type: 'set_rotation', target, value: n });
        else if (label === '字号' && layer.type === 'text')
          ops.push({ type: 'set_style', target, style: { fontSize: n } });
        else if (label === '透明度' || label === '不透明度')
          ops.push({ type: 'set_style', target, style: { opacity: n / 100 } });
        else if (label === '圆角' && ['image', 'rect'].includes(layer.type))
          ops.push({ type: 'set_style', target, style: { radius: n } });
        else {
          const key = (
            {
              色温: 'temperature',
              高光: 'highlights',
              阴影: 'shadows',
              饱和度: 'saturation',
              亮度: 'brightness',
              对比度: 'contrast',
            } as Record<string, string>
          )[label];
          if (layer.type !== 'image' || !key) throw Error('当前图层不支持' + label);
          ops.push({ type: 'set_style', target, style: { imageEffects: { [key]: n / 100 } } });
        }
      } else if (fill && !['image', 'group'].includes(layer.type)) {
        const color =
          ({ 红色: '#e43b30', 白色: '#ffffff', 黑色: '#000000', 蓝色: '#306bff' } as Record<string, string>)[
            fill[1]
          ] ?? fill[1];
        ops.push({ type: 'set_style', target, style: { fill: color } });
      } else if (copy && layer.type === 'text') ops.push({ type: 'update_text', target, value: copy[1] });
      else
        throw Error(
          '本地指令无法处理「' + phrase + '」。试试“右移 40px，透明度 80%”，复杂需求可交给工作室 MCP。',
        );
    }
    if (moved) ops.unshift({ type: 'set_position', target, x, y });
  }
  return ops;
}
