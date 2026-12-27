import {directory} from '../services/directory';
import { useEffect, useState, type ComponentProps } from 'react';

import { isLocalImage, localBlob } from '../services/localWorkspace';

export function useAssetUrl(src?: string) {
  const [resolved, setResolved] = useState<{ src: string; url: string }>();
  useEffect(() => {
    if (!src || !isLocalImage(src)) return;
    let live = true,
      url = '';
    localBlob(src)
      .then((blob) => {
        if (!live) return;
        url = URL.createObjectURL(blob);
        setResolved({ src, url });
      })
      .catch(() => {
        if (live) setResolved(undefined);
      });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [src]);
  return src && isLocalImage(src) ? (resolved?.src === src ? resolved.url : undefined) : directory ? undefined : src;
}
export function AssetImage({ src, thumbnail, ...props }: ComponentProps<'img'> & { thumbnail?: boolean }) {
  const url = useAssetUrl(src);
  return <img src={url} {...props} />;
}
