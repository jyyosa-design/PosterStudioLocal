import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight } from 'lucide-react';
import { blankDesign, elementDefaults, type User, type Project } from '@poster/design-schema';
import { api, body, message } from '../services/api';
import { ImageLibrary, type Picture } from '../components/ImageLibrary';
import { AssetImage } from '../components/AssetImage';
import { Dialog, ErrorBox, Spinner } from '../components/ui';

export function Assets({ user }: { user: User }) {
  const [preview, setPreview] = useState<Picture | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const nav = useNavigate();
  async function create(image: Picture) {
    setBusy(true);
    try {
      const scale = Math.min(1, 4000 / Math.max(image.width, image.height));
      const width = Math.max(64, Math.round(image.width * scale)),
        height = Math.max(64, Math.round(image.height * scale));
      const design = blankDesign(width, height);
      design.elements.push(
        elementDefaults('image', {
          name: image.name,
          role: 'product.main',
          src: image.url,
          assetId: image.id,
          intrinsicWidth: image.width,
          intrinsicHeight: image.height,
          fit: 'contain',
          x: 0,
          y: 0,
          width,
          height,
        }),
      );
      const project = await api<Project>('/projects', {
        method: 'POST',
        body: body({
          name: image.name.replace(/\.[^.]+$/, '').slice(0, 200) || '图片海报',
          folder: '',
          design,
        }),
      });
      nav('/editor/' + project.id);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="wrap library">
      <ImageLibrary
        choose={(a) => {
          setError('');
          setPreview(a);
        }}
        removeOwn={user.id}
        admin={user.role === 'admin'}
      />
      {preview && (
        <Dialog title={preview.name} onClose={() => !busy && setPreview(null)} wide>
          <AssetImage className="image-preview" src={preview.url} alt={preview.name} />
          <ErrorBox error={error} />
          <footer>
            <button disabled={busy} onClick={() => setPreview(null)}>
              关闭
            </button>
            {user.role !== 'editor' && (
              <button disabled={busy} className="primary" onClick={() => void create(preview)}>
                用此图创作{busy ? <Spinner /> : <ArrowUpRight size={16} />}
              </button>
            )}
          </footer>
        </Dialog>
      )}
    </div>
  );
}
