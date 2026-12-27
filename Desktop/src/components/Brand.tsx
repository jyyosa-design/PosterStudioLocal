import { Link } from 'react-router-dom';
import { APP_VERSION } from '../version';

export function Brand() {
  return (
    <Link to="/" className="studio-brand" aria-label="Poster Studio 首页">
      <img src="/mark.svg" width="38" height="38" alt="" />
      <span>Poster Studio</span>
      <small className="version-badge" title={`本地版 0.4.0 · 编辑器版本 v${APP_VERSION}`}>
        v{APP_VERSION}
      </small>
    </Link>
  );
}
