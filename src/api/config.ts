/* Runtime configuration for the React console.
 *
 * The Engine used to bake deployment facts (GitHub mode, installer origin,
 * verifier mode, ...) into the server-rendered shell. A standalone client must
 * obtain them at runtime. Precedence:
 *   1. window.__PROOFMESH_CONFIG__ (injected by a reverse proxy / HTML template)
 *   2. GET /api/web/bootstrap            (the contract documented in REPORT.md)
 *   3. endpoint probes                   (/auth/github/session, /api/health, ...)
 */

export interface InjectedConfig {
  /** Absolute Host base, e.g. "https://host.example/team". Defaults to same origin. */
  api_base?: string;
  /** Deployment prefix used by the console (usually '' or '/team'). */
  base_path?: string;
  /** Pre-resolved bootstrap payload (skips network probing). */
  bootstrap?: Partial<WebBootstrapShape>;
}

export interface WebBootstrapShape {
  github_enabled: boolean;
  github_username: string | null;
  github_bound: boolean;
  installer_origin: string | null;
  remote_verifier: boolean;
  tokenless_workbench: boolean;
  metacognition: boolean;
  admin_credential_configured: boolean;
  version?: string;
  /** Optional server-side model catalog, equivalent to GET /api/models/tiers. */
  model_catalog?: ModelCatalog | null;
}

declare global {
  interface Window {
    __PROOFMESH_CONFIG__?: InjectedConfig;
  }
}

function injected(): InjectedConfig {
  return (typeof window !== 'undefined' && window.__PROOFMESH_CONFIG__) || {};
}

/** Base for REST calls. Empty string means "same origin". */
export function apiBase(): string {
  return (injected().api_base || import.meta.env.VITE_API_BASE || '').replace(/\/$/, '');
}

/** Deployment prefix the console is served under (used for /static links). */
export function basePath(): string {
  return (injected().base_path || import.meta.env.BASE_URL || '/').replace(/\/$/, '');
}

export function hostUrl(path: string): string {
  return apiBase() + (path.startsWith('/') ? path : `/${path}`);
}

/** Stable localStorage key, mirroring the Engine's per-host scoping. */
export function tokenStorageKey(): string {
  const scope = apiBase() || (typeof location !== 'undefined' ? location.origin : 'proofmesh');
  return `proofmesh_token_${encodeURIComponent(scope)}`;
}

export const TOKEN_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;
export const POLL_INTERVAL_MS = 15_000;
export const GET_TIMEOUT_MS = 15_000;

export interface ModelCatalog {
  tiers: Record<string, { models?: string[]; label?: string; description?: string }>;
  sources?: string[];
  labels?: Record<string, string>;
  descriptions?: Record<string, string>;
}

/* Re-exported here so features only need one import for catalog typing. */
export type { WebBootstrapShape as WebBootstrap };
