import {
  experienceConflict,
  experienceDraft,
  experienceId,
  experienceRecord,
  type Experience,
  type ExperienceDraft,
  type ExperienceSummary,
  type User,
} from '@poster/design-schema';
import { currentAccount } from '../services/account';
import { directory, write } from '../services/directory';


type Index = { items: ExperienceSummary[]; warning?: string };
export interface ExperienceStore {
  location: string;
  list(): Promise<Index>;
  read(id: string): Promise<Experience>;
  save(draft: ExperienceDraft, base?: Experience): Promise<Experience>;
  remove(entry: Experience): Promise<void>;
  copy?(entry: Experience): Promise<Experience>;
}

function localArchive(user: User): ExperienceStore {
  const workspace = directory;
  const check = () => {
    if (
      !workspace ||
      workspace !== directory ||
      workspace.marker.account !== user.id ||
      currentAccount() !== user
    )
      throw Error('请重新打开自己的本地工作区。');
  };
  const run = <T>(fn: (dir: FileSystemDirectoryHandle) => Promise<T>) => {
    check();
    return workspace!.transaction(async () => {
      check();
      return fn(await workspace!.root.getDirectoryHandle('experiences', { create: true }));
    });
  };
  async function read(dir: FileSystemDirectoryHandle, id: string) {
    const file = await (await dir.getFileHandle(experienceId.parse(id) + '.json')).getFile();
    if (file.size > 2 * 1024 * 1024) throw Error('经验文件过大。');
    const entry = experienceRecord.parse(JSON.parse(await file.text()));
    if (entry.id !== id || entry.authorId !== user.id || entry.sources.length)
      throw Error('经验文件与工作区不匹配。');
    return entry;
  }
  async function verify(dir: FileSystemDirectoryHandle, base: Experience) {
    const latest = await read(dir, base.id);
    if (JSON.stringify(latest) !== JSON.stringify(base)) throw Error(experienceConflict);
  }
  return {
    location: (workspace?.root.name ?? '本地工作区') + '/experiences/',
    list: () =>
      run(async (dir) => {
        const items: ExperienceSummary[] = [];
        let skipped = 0;
        for await (const name of dir.keys()) {
          const id = name.slice(0, -5);
          if (!name.endsWith('.json') || !experienceId.safeParse(id).success) continue;
          try {
            const { notes, examples, sources, ...summary } = await read(dir, id);
            items.push(summary);
          } catch (e) {
            if (e instanceof DOMException) throw e;
            skipped++;
          }
        }
        items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        return {
          items,
          warning: skipped ? '已跳过 ' + skipped + ' 个损坏或不属于此工作区的文件，请检查经验目录。' : '',
        };
      }),
    read: (id) => run((dir) => read(dir, id)),
    save: (draft, base) =>
      run(async (dir) => {
        if (base) await verify(dir, base);
        const entry = experienceRecord.parse({
          ...experienceDraft.parse(draft),
          id: base?.id ?? crypto.randomUUID(),
          revision: (base?.revision ?? 0) + 1,
          author: user.name,
          authorId: user.id,
          updatedAt: new Date().toISOString(),
          sources: [],
        });
        check();
        await write(dir, entry.id + '.json', JSON.stringify(entry, null, 2));
        return entry;
      }),
    remove: (base) =>
      run(async (dir) => {
        await verify(dir, base);
        check();
        await dir.removeEntry(base.id + '.json');
      }),
  };
}

export function experienceStore(user: User): ExperienceStore {
  return localArchive(user);
}
