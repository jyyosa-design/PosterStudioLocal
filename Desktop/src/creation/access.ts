// Keep capability discovery and the write path in agreement.
export function creationBlocked(local: boolean, whole: boolean, mode: string, version?: string) {
  if (!local) return '请先打开本地工作区，或改用导入作品';
  if (!whole) return '当前仅共享选区，请先共享整张画板';
  if (mode !== 'all') return '当前仅共享部分属性，请先共享全部属性';
  const major = Number(version?.split('.')[0]);
  if (!version || !Number.isInteger(major)) return '未识别本机桥版本，请重新连接并检查 poster_get_capabilities';
  if (major < 2) return '当前本机桥版本为 ' + version + '，创作工作区需要 2.0 或更高版本';
}

export function checkCreationRound<T extends {read?: boolean; id: string; version: number}>(
  round: T | undefined | null, request: {reviewId?: unknown; expectedVersion?: unknown}, version: number,
): asserts round is T {
  const retry = '。请调用 poster_get_active_selection({})，使用同一次返回的 reviewId 和 expectedVersion';
  if (!round?.read) throw Error('尚未读取本轮画板' + retry);
  if (round.id !== request.reviewId) throw Error('reviewId 与当前任务不匹配' + retry);
  if (round.version !== request.expectedVersion || round.version !== version)
    throw Error('expectedVersion 与当前画板版本不匹配' + retry);
}
