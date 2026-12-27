import { useEffect, useState } from 'react';
import type { Picture } from '../components/ImageLibrary';
import { api, body, message } from './api';

const changed = 'poster-image-favorites';
export function useFavoriteImages(enabled = true) {
  const [items, setItems] = useState<Picture[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    if (!enabled) return;
    let epoch = 0;
    function reload() {
      const n = ++epoch;
      api<Picture[]>('/assets/favorites')
        .then((data) => {
          if (n === epoch) {
            setItems(data);
            setError('');
          }
        })
        .catch((e) => {
          if (n === epoch) setError(message(e));
        });
    }
    reload();
    window.addEventListener(changed, reload);
    window.addEventListener('focus', reload);
    return () => {
      epoch++;
      window.removeEventListener(changed, reload);
      window.removeEventListener('focus', reload);
    };
  }, [enabled]);
  async function toggle(image: Pick<Picture, 'url' | 'name' | 'width' | 'height'>, favorite: boolean) {
    setBusy(image.url);
    setError('');
    try {
      await favoriteImage(image, favorite);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy('');
    }
  }
  return { items, error, busy, toggle, has: (src: string) => items.some((a) => a.url === src) };
}
export async function favoriteImage(
  image: Pick<Picture, 'url' | 'name' | 'width' | 'height'>,
  favorite: boolean,
) {
  await api('/assets/favorites', {
    method: 'PUT',
    body: body({
      src: image.url,
      name: image.name.slice(0, 200) || '未命名图片',
      width: Math.max(1, Math.round(image.width)),
      height: Math.max(1, Math.round(image.height)),
      favorite,
    }),
  });
  refreshFavorites();
}
export function refreshFavorites() {
  window.dispatchEvent(new Event(changed));
}
