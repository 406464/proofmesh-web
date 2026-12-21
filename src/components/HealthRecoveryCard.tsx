/* Recoverable identity check failure card for role-gated pages.
 *
 * `/api/health` is a session probe: 401/403 intentionally does not clear the
 * stored credential automatically, so role-gated views must render this card
 * with retry and explicit credential cleanup instead of a permanent skeleton.
 */

import { ApiError, errorMessage } from '@/api/client';
import { useSession } from '@/core/session';

export function HealthRecoveryCard() {
  const session = useSession();
  const error = session.healthError;
  if (!error) return null;
  const status = error instanceof ApiError ? error.status : null;
  const isAuthError = status === 401 || status === 403;
  const heading =
    status === 401 ? '身份鉴权失效' : status === 403 ? '当前凭据无权访问' : '身份校验失败';

  return (
    <section className="card" role="alert">
      <div className="stack" data-gap="sm">
        <h2>{heading}</h2>
        <p className="hint">{errorMessage(error)}</p>
      </div>
      <div className="cluster">
        <button
          type="button"
          className="button button-small"
          disabled={session.healthLoading}
          onClick={() => session.refreshHealth()}
        >
          重试校验
        </button>
        {isAuthError && session.token ? (
          <button
            type="button"
            className="button button-small button-quiet"
            onClick={() => session.setToken('')}
          >
            清理令牌
          </button>
        ) : isAuthError && session.bootstrap.github_bound ? (
          <button
            type="button"
            className="button button-small button-quiet"
            onClick={() => void session.signOutGithub()}
          >
            退出登录
          </button>
        ) : null}
      </div>
    </section>
  );
}
