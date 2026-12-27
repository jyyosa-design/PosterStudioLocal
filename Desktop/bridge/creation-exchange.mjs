// Exchange workspace for local creation. Supports both per-review scratch filenames
// and zero-copy localPath staging with SHA-256 deduplication and a JSON-only index manifest.
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const chunkSize = 512 * 1024;
const limit = 200_000_000;
const imageTypes = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
const digest = (data) => createHash('sha256').update(data).digest('hex');
const same = (a, b) => a.dev === b.dev && a.ino === b.ino;
const safe = (s) =>
  typeof s === 'string' &&
  /^[^\/\\:\x00-\x1f]{1,112}\.(png|jpe?g|webp)$/iu.test(s) &&
  !/^(?:\.|con\.|prn\.|aux\.|nul\.|com\d\.|lpt\d\.)/i.test(s);
const validImageExt = /\.(png|jpe?g|webp)$/iu;

function indexDirPath() {
  return process.env.POSTER_BRIDGE_INDEX_DIR
    ? resolve(process.env.POSTER_BRIDGE_INDEX_DIR)
    : join(tmpdir(), 'poster-bridge');
}

function indexFilePath() {
  return join(indexDirPath(), 'assets.json');
}

async function readIndexManifest() {
  try {
    const raw = await readFile(indexFilePath(), 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object' && parsed.entries && typeof parsed.entries === 'object') {
      return parsed.entries;
    }
  } catch {}
  return {};
}

async function recordIndexEntry(entry) {
  if (!entry?.sha256 || !entry?.assetId) return;
  try {
    const dir = indexDirPath();
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const entries = await readIndexManifest();
    const prev = entries[entry.sha256] ?? {};
    entries[entry.sha256] = {
      sha256: entry.sha256,
      assetId: entry.assetId,
      fileName: entry.fileName ?? prev.fileName,
      ...(entry.localPath ? { localPath: entry.localPath } : prev.localPath ? { localPath: prev.localPath } : {}),
      width: entry.width ?? prev.width,
      height: entry.height ?? prev.height,
      mime: entry.mime ?? prev.mime,
      size: entry.size ?? prev.size,
      updatedAt: new Date().toISOString(),
    };
    const keys = Object.keys(entries);
    if (keys.length > 500) {
      keys
        .sort((a, b) => String(entries[a]?.updatedAt ?? '').localeCompare(String(entries[b]?.updatedAt ?? '')))
        .slice(0, keys.length - 500)
        .forEach((k) => delete entries[k]);
    }
    const target = indexFilePath();
    const tmp = `${target}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(tmp, JSON.stringify({ format: 1, note: 'Index only; no image binaries stored here.', entries }, null, 2) + '\n', {
      mode: 0o600,
    });
    await rename(tmp, target);
  } catch {
    // Non-fatal if temp index directory is read-only.
  }
}

async function computeHandleSha256(handle, size) {
  const hash = createHash('sha256');
  for (let offset = 0; offset < size; offset += chunkSize) {
    const block = Buffer.alloc(Math.min(chunkSize, size - offset));
    if ((await handle.read(block, 0, block.length, offset)).bytesRead !== block.length)
      throw Error('文件未写完');
    hash.update(block);
  }
  return hash.digest('hex');
}

export function createExchange(request) {
  let current,
    busy = false;
  let epoch = 0;
  function release(id) {
    if (id && id !== current?.id) return;
    epoch++;
    const old = current;
    current = undefined;
    if (old) void rm(old.path, { force: true, recursive: true, maxRetries: 3 }).catch(() => {});
  }
  async function call(name, input, signal) {
    if (busy) return { error: '正在交接作品，请稍后重试' };
    busy = true;
    const { reviewId, expectedVersion } = input;
    const meta = { reviewId, expectedVersion };
    let token = epoch;
    function active() {
      signal.throwIfAborted();
      if (token !== epoch) throw Error('创作任务已结束');
    }
    async function relay(action, params = {}) {
      active();
      const result = await request('creation_transfer', { ...meta, action, ...params }, signal);
      active();
      if (result.error || !result.ok) throw Error(result.error || '当前工作区不支持交换，请检查连接和网页版本');
      return result;
    }
    async function streamRegularFile(filePath, displayName, parentDirStat, parentDirPath, externalLocalPath) {
      const before = await lstat(filePath);
      if (
        !before.isFile() ||
        (!externalLocalPath && before.nlink !== 1) ||
        before.size < 12 ||
        before.size > limit
      )
        throw Error('只接收独立的普通图片文件，最大 200 MB');
      active();
      const handle = await open(
        filePath,
        constants.O_RDONLY | (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0),
      );
      const transfer = randomUUID();
      try {
        const stat = await handle.stat();
        if (
          !same(stat, before) ||
          stat.size !== before.size ||
          !stat.isFile() ||
          (!externalLocalPath && stat.nlink !== 1) ||
          (parentDirStat && parentDirPath && !same(parentDirStat, await lstat(parentDirPath)))
        )
          throw Error('文件已被替换，请重试');
        const preSha = await computeHandleSha256(handle, stat.size);
        const existing = await relay('lookup', { sha256: preSha }).catch(() => ({ found: false }));
        if (existing?.found && existing.assetId) {
          await recordIndexEntry({
            ...existing,
            sha256: preSha,
            fileName: displayName,
            localPath: externalLocalPath,
          });
          return existing;
        }
        const hash = createHash('sha256');
        await relay('begin', { transfer, fileName: displayName, size: stat.size });
        for (let offset = 0; offset < stat.size; offset += chunkSize) {
          const block = Buffer.alloc(Math.min(chunkSize, stat.size - offset));
          if ((await handle.read(block, 0, block.length, offset)).bytesRead !== block.length)
            throw Error('文件未写完');
          hash.update(block);
          await relay('part', { transfer, offset, data: block.toString('base64'), sha256: digest(block) });
        }
        const end = await handle.stat();
        if (stat.size !== end.size || stat.mtimeMs !== end.mtimeMs || stat.ctimeMs !== end.ctimeMs)
          throw Error('文件变更，请重试');
        const finalSha = hash.digest('hex');
        const staged = await relay('end', { transfer, sha256: finalSha });
        await recordIndexEntry({
          ...staged,
          sha256: finalSha,
          fileName: displayName,
          localPath: externalLocalPath,
        });
        return staged;
      } catch (e) {
        if (!signal.aborted) await relay('abort', { transfer }).catch(() => {});
        throw e;
      } finally {
        await handle.close();
      }
    }
    try {
      if (name === 'poster_deliver' && !input.fileName && !input.localPath) return await request(name, input, signal);
      if (name === 'poster_workspace' && input.action === 'discard')
        return await relay('discard', { trialKey: input.trialKey });
      if (name === 'poster_workspace' && input.action === 'list_assets') {
        const remote = await relay('list_assets');
        const entries = await readIndexManifest();
        return {
          ok: true,
          indexFile: indexFilePath(),
          indexedAssets: Object.values(entries),
          stagedAssets: remote.stagedAssets ?? [],
          libraryAssets: remote.libraryAssets ?? [],
          boardAssets: remote.boardAssets ?? [],
        };
      }
      if ((name === 'poster_workspace' && input.action === 'stage' && input.localPath !== undefined) ||
          (name === 'poster_deliver' && input.localPath !== undefined)) {
        if (input.fileName !== undefined) throw Error('fileName 与 localPath 请二选一，不要同时传入');
        const rawPath = String(input.localPath ?? '').trim();
        if (!rawPath || /^https?:\/\//i.test(rawPath) || /[\x00-\x1f]/.test(rawPath) || !validImageExt.test(rawPath))
          throw Error('localPath 需为本机已存在的 PNG、JPG 或 WebP 图片文件完整路径');
        const resolvedPath = resolve(rawPath);
        const displayName = basename(resolvedPath);
        await relay('open');
        const staged = await streamRegularFile(resolvedPath, displayName, undefined, undefined, resolvedPath);
        if (name === 'poster_workspace') return staged;
        const { localPath: _, ...params } = input;
        return await request(name, { ...params, assetId: staged.assetId }, signal);
      }
      const status = await relay('open');
      if (current?.id !== reviewId) {
        if (current) release();
        token = epoch;
        const root = await realpath(tmpdir());
        const path = await mkdtemp(join(root, 'poster-creation-'));
        if (token !== epoch || signal.aborted) {
          await rm(path, { recursive: true, force: true });
          active();
        }
        const stat = await lstat(path);
        if (token !== epoch || signal.aborted) {
          await rm(path, { recursive: true, force: true });
          active();
        }
        current = { id: reviewId, path, stat, sources: new Map() };
      }
      const room = current;
      const dir = await lstat(room.path);
      if (!dir.isDirectory() || !same(dir, room.stat)) throw Error('临时工作区已变更');
      if (name === 'poster_workspace' && input.action === 'open')
        return {
          directory: room.path,
          indexFile: indexFilePath(),
          original: status.original,
          canvas: status.canvas,
          maxBytes: limit,
          instruction:
            'Prefer referencing board/library assetIds directly or staging existing local files in-place via localPath (zero file copies). Only write new generated images into this directory when needed and pass fileName.',
        };
      if (name === 'poster_workspace' && ['source', 'export_render', 'export_mask'].includes(input.action)) {
        const render = input.action !== 'source';
        const { elementId, trialKey, proposalKey, region, transparent } = input;
        const origin = render
          ? (await relay(input.action, { elementId, trialKey, proposalKey, region, transparent })).render
          : status.original;
        if (render && (!origin || origin.mime !== 'image/png' || typeof origin.renderId !== 'string'))
          throw Error('需要支持渲染导出的新版网页');
        if (render && (trialKey || proposalKey) && origin.key !== (trialKey ?? proposalKey))
          throw Error('预览版本不匹配，拒绝使用其他画稿');
        if (!origin || origin.elementId !== elementId) throw Error('此原片未单独授权，不能读取');
        const cached = !render && room.sources.get(origin.elementId);
        if (cached) return cached;
        if (
          !Object.hasOwn(imageTypes, origin.mime) ||
          !Number.isSafeInteger(origin.size) ||
          origin.size <= 0 ||
          origin.size > limit
        )
          throw Error('原片格式或体积超限');
        const path = join(room.path, (render ? 'render-' : 'source-') + randomUUID() + '.' + imageTypes[origin.mime]);
        active();
        const handle = await open(path, 'wx', 0o600);
        const hash = createHash('sha256');
        try {
          for (let offset = 0; offset < origin.size; offset += chunkSize) {
            const part = await relay(render ? 'render_chunk' : 'source', {
              offset,
              elementId: render ? origin.renderId : origin.elementId,
            });
            const bytes = Buffer.from(part.data, 'base64');
            if (bytes.length !== Math.min(chunkSize, origin.size - offset) || digest(bytes) !== part.sha256)
              throw Error('原片传输校验失败');
            await handle.writeFile(bytes);
            hash.update(bytes);
          }
          await handle.chmod(0o400).catch(() => {});
        } catch (e) {
          await handle.close();
          await rm(path, { force: true }).catch(() => {});
          throw e;
        } finally {
          await handle.close();
        }
        active();
        const result = { ...origin, path, sha256: hash.digest('hex') };
        if (!render) room.sources.set(origin.elementId, result);
        return result;
      }
      const fileName = input.fileName;
      if (!safe(fileName)) throw Error('只接受任务目录内的图片文件名，不能传路径或 URL（已有本地文件请改传 localPath 参数原地引用）');
      const path = join(room.path, fileName);
      const staged = await streamRegularFile(path, fileName, dir, room.path, undefined);
      if (name === 'poster_workspace') return staged;
      const { fileName: _, ...params } = input;
      return await request(name, { ...params, assetId: staged.assetId }, signal);
    } catch (e) {
      return { error: e.code ? '未能访问指定的图片文件，请确认路径和文件已保存。' : e.message };
    } finally {
      busy = false;
    }
  }
  return { call, release };
}
