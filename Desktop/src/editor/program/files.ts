import { programSchema, type Program } from '@poster/design-schema';

export const maxToolBytes = 400000;
export function toolFile(input: Program) {
  const program = programSchema.parse(input);
  const json = JSON.stringify(program);
  const blob = new Blob([json], {type:'application/json;charset=utf-8'});
  if (blob.size > maxToolBytes) throw Error('定义超过工具文件大小限制，请缩短源码。');
  const stem = program.name.replace(/[<>:"/\\|?*\x00-\x1f]/g,'_').replace(/[. ]+$/,'') || 'Tool';
  // Prefix also prevents reserved device names (CON, AUX, COM1 etc.) on Windows.
  return {blob, name: 'Poster-' + stem + '.json'};
}
export function downloadTool(program: Program) {
  if (!confirm('文件包含脚本、参数和自定义面板。分享前请检查是否含有私人信息。继续下载？')) return;
  const {blob,name} = toolFile(program);
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name;
  try { link.click(); }
  finally { setTimeout(() => URL.revokeObjectURL(link.href), 10000); }
}
