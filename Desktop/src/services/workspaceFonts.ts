import { workspaceFontFamilies } from '@poster/design-schema';
import { directory, folderChanged } from './directory';
export const workspaceFonts: { family: string; label: string; language: string }[] = [];
const pattern = /\.(otf|ttf|woff2?)$/i;
export async function registerFont(file: File, save = false) {
  if (!directory || !pattern.test(file.name) || file.size > 32_000_000)
    throw Error('请选择 32 MB 以内的 TTF、OTF、WOFF 或 WOFF2 字体');
  const bytes = await file.arrayBuffer();
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  const family = 'LocalFont-' + Array.from(digest, (x) => x.toString(16).padStart(2, '0')).join('');
  if (workspaceFontFamilies.has(family)) return family;
  const face = await new FontFace(family, bytes).load();
  if (save) {
    await directory.transaction(async () => {
    const fonts = await directory!.root.getDirectoryHandle('fonts');
    try {
      await fonts.getFileHandle(file.name);
      throw Error('同名字体已存在，请重命名后再导入。');
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'NotFoundError')) throw e;
    }
    const stream = await (await fonts.getFileHandle(file.name, { create: true })).createWritable();
    await stream.write(file);
    await stream.close();
    });
    folderChanged();
  }
  document.fonts.add(face);
  workspaceFontFamilies.add(family);
  workspaceFonts.push({ family, label: file.name.replace(pattern, ''), language: '本地' });
  return family;
}
export async function loadFonts() {
  const fonts = await directory!.root.getDirectoryHandle('fonts');
  const failed: string[] = [];
  for await (const handle of fonts.values()) {
    if (handle.kind === 'file' && pattern.test(handle.name)) {
      try {
        await registerFont(await (handle as FileSystemFileHandle).getFile());
      } catch {
        failed.push(handle.name);
      }
    }
  }
  if (failed.length) alert('以下工作区字体未能加载，请检查字体文件：' + failed.join('、'));
}
