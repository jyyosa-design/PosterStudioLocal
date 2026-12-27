export const APP_VERSION = '2.6.0';

export function compareVersions(a?: string, b = APP_VERSION): number {
  if (!a || !/^\d+\.\d+\.\d+$/.test(a) || !/^\d+\.\d+\.\d+$/.test(b)) return Number.NaN;
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if (pa[i] < pb[i]) return -1;
    if (pa[i] > pb[i]) return 1;
  }
  return 0;
}

export function bridgeVersionStatus(bridgeVersion?: string) {
  if (!bridgeVersion) {
    return {
      ok: false,
      outdated: true,
      ahead: false,
      label: '未识别版本',
      hint: `本机包未报告版本号（当前编辑器 v${APP_VERSION}），请点击「Skill」下载新版覆盖升级。`,
    };
  }
  const cmp = compareVersions(bridgeVersion, APP_VERSION);
  if (cmp < 0) {
    return {
      ok: false,
      outdated: true,
      ahead: false,
      label: `v${bridgeVersion}`,
      hint: `本机包 v${bridgeVersion} 低于当前编辑器 v${APP_VERSION}，请点击「更新 Skill」升级本地包并重载连接。`,
    };
  }
  if (cmp > 0) {
    return {
      ok: false,
      outdated: false,
      ahead: true,
      label: `v${bridgeVersion}`,
      hint: `本机包 v${bridgeVersion} 高于当前编辑器 v${APP_VERSION}，请重启应用获取最新版本。`,
    };
  }
  return {
    ok: true,
    outdated: false,
    ahead: false,
    label: `v${bridgeVersion}`,
  };
}
