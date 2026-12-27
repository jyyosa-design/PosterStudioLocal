import { useEffect, useState } from 'react';
import type { DesignElement } from '@poster/design-schema';
import { fitTextBox } from '../canvas/textFit';
import { ensureFonts } from '../canvas/PosterCanvas';

export function TextFitHint({ element, apply }: { element: DesignElement; apply?: (size: number) => void }) {
  const [hint, setHint] = useState<{ signature: string; size?: number }>();
  const signature = JSON.stringify(element);
  const canResize = !!apply && !element.locked;
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      const e: DesignElement = JSON.parse(signature);
      if (!e.text || !e.visible) return;
      try {
        await ensureFonts({ elements: [e] });
        const size = e.fontSize ?? 48;
        const result = await fitTextBox(e, canResize ? Math.min(size, 8) : size, Infinity, controller.signal);
        if (!controller.signal.aborted)
          setHint(
            result.fits && result.size === size
              ? undefined
              : { signature, size: result.fits ? result.size : undefined },
          );
      } catch {
        /* The canvas reports errors such as a missing font. */
      }
    }, 320);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [signature, canResize]);
  if (hint?.signature !== signature) return null;
  return (
    <div role="status" className="fit-copy">
      <span>文字超出原框{hint.size ? '' : '，请缩短文案或调整文本框。'}</span>
      {canResize && hint.size && (
        <button title={'缩小至 ' + hint.size + ' px'} onClick={() => apply?.(hint.size!)}>
          适配字号
        </button>
      )}
    </div>
  );
}
