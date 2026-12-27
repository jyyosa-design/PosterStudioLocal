// An inline image is a pending offer, never a path, a remote URL, or an automatic write.
export const maxOffer = 2 * 1024 * 1024;
export function offeredFile(a: Record<string,unknown>) {
  const {fileName,base64,mime} = a;
  if(typeof fileName!=='string'||!fileName.trim()||fileName.length>120||
    /[\\/\x00-\x1f]/.test(fileName)||typeof base64!=='string'||!base64.length||
    base64.length>4*Math.ceil(maxOffer/3)||typeof mime!=='string')
    throw Error('请选择不超过 2 MiB 的 PNG、JPEG 或 WebP 文件，不能传路径或链接');
  const data=atob(base64);
  const ok=mime==='image/png' ? data.startsWith('\x89PNG\r\n\x1a\n')
    : mime==='image/jpeg' ? data.startsWith('\xff\xd8\xff')
    : mime==='image/webp' && data.startsWith('RIFF') && data.slice(8,12)==='WEBP';
  if(!ok||data.length>maxOffer)throw Error('图片类型与内容不符或文件过大');
  return new File([Uint8Array.from(data,c=>c.charCodeAt(0))],fileName.trim(),{type:mime});
}
