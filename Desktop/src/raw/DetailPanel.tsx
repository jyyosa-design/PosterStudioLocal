import { useState, useEffect } from 'react';
import type { RawParams } from '@poster/design-schema';
import { Slider } from '../editor/AppearanceControls';
import { labels } from './Develop';
import { installRawModel, rawModel } from './model';
export function DetailPanel({
  a,
  edit,
  reload,
  camera,
}: {
  a: RawParams;
  edit: (a: RawParams) => void;
  reload: () => void;
  camera: boolean;
}) {
  const [installed, set] = useState(false),
    [notice, report] = useState('');
  useEffect(() => {
    rawModel()
      .then((bytes) => set(!!bytes))
      .catch(() => report('本机模型存储不可用'));
  }, []);
  return (
    <details>
      <summary>细节 · 降噪与锐化</summary>
      <div className="raw-section">
        {(['denoise', 'colorNoise', 'sharpness', 'edgeMasking'] as const).map((k) => (
          <Slider key={k} label={labels[k]} value={a[k]} onChange={(v) => edit({ ...a, [k]: v })} />
        ))}
        <small>请在 100% 原尺寸下检查噪点与锐化边缘。</small>
        {camera && (
          <>
            {' '}
            <b>AI 降噪 · RawNIND</b>
            {installed || a.aiDenoise ? (
              <Slider
                label="AI 降噪"
                value={a.aiDenoise}
                onChange={(aiDenoise) => edit({ ...a, aiDenoise })}
              />
            ) : null}
            {installed ? (
              <>
                <small>已安装本机模型。首次全图推理较慢，仅支持彩色 RAW。XMP 不包含模型效果。</small>
                <button
                  onClick={async () => {
                    try {
                      await rawModel(null);
                      set(false);
                      edit({ ...a, aiDenoise: 0 });
                      report('已移除模型，其他照片的 AI 参数仍保留');
                    } catch {
                      report('移除失败');
                    }
                  }}
                >
                  移除本机模型
                </button>
              </>
            ) : (
              <>
                <small>
                  可选。载入本地 RawNIND 模型，保存在本机。
                </small>
                <input
                  type="file"
                  aria-label="载入降噪模型"
                  accept=".dtmodel,.onnx"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    try {
                      report('正在校验模型');
                      await installRawModel(file);
                      set(true);
                      if (a.aiDenoise) reload();
                      report('');
                    } catch (err) {
                      report(String(err));
                    }
                  }}
                />
              </>
            )}
            {notice && <small>{notice}</small>}
          </>
        )}
      </div>
    </details>
  );
}
