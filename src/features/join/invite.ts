/* Invite URL parsing, member_id validation, and role mapping for JoinPage. */

export type InviteScope = 'prover' | 'planner';

const INVITE_SESSION_KEY = 'proofmesh_github_invite';
const SCOPE_SESSION_KEY = 'proofmesh_github_invite_scope';

export function saveGithubInvite(code: string, scope: InviteScope | null): boolean {
  try {
    sessionStorage.setItem(INVITE_SESSION_KEY, code);
    sessionStorage.setItem(SCOPE_SESSION_KEY, scope ?? '');
    return true;
  } catch {
    clearGithubInvite();
    return false;
  }
}

export function readGithubInvite() {
  try {
    const code = sessionStorage.getItem(INVITE_SESSION_KEY) ?? '';
    return { code, scope: parseScope(sessionStorage.getItem(SCOPE_SESSION_KEY)) };
  } catch {
    return { code: '', scope: null };
  }
}

export function clearGithubInvite() {
  try {
    sessionStorage.removeItem(INVITE_SESSION_KEY);
    sessionStorage.removeItem(SCOPE_SESSION_KEY);
  } catch {
    /* Browsers can disable session storage. */
  }
}

export type RedeemRoleKey = 'prover' | 'planner' | 'verifier' | 'researcher';

export interface RedeemRoleSelection {
  prover: boolean;
  planner: boolean;
  verifier: boolean;
  researcher: boolean;
}

export interface ParsedInviteLocation {
  code: string;
  scope: InviteScope | null;
  shouldFocus: boolean;
}

/** Matches Engine `invites.member_identifier()`: 1–32 ASCII chars starting with alnum. */
export const MEMBER_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/;

export const MEMBER_ID_HINT =
  '1–32 位字母/数字/点/下划线/连字符，首字符须为字母或数字（建议使用小写字母与数字）';

export const MEMBER_ID_ERROR = `成员 ID 格式不正确：${MEMBER_ID_HINT}`;

export function isValidMemberId(value: string): boolean {
  return MEMBER_ID_PATTERN.test(value.trim());
}

function parseScope(raw: string | null): InviteScope | null {
  if (raw === 'planner' || raw === 'prover') return raw;
  return null;
}

/**
 * Extracts invite parameters from both query string (`?code=...&scope=...`)
 * and hash anchor (`#invite`, `#invite?code=...&scope=...`).
 */
export function parseInviteLocation(search: string, hash: string): ParsedInviteLocation {
  const searchParams = new URLSearchParams(search.startsWith('?') ? search.slice(1) : search);
  const rawHash = hash.startsWith('#') ? hash.slice(1) : hash;
  const [hashAnchor, hashQuery = ''] = rawHash.split('?');
  const hashParams = new URLSearchParams(hashQuery);

  const code = (searchParams.get('code') ?? hashParams.get('code') ?? '').trim();
  const scope = parseScope(searchParams.get('scope') ?? hashParams.get('scope'));
  const isInviteAnchor = hashAnchor === 'invite';

  return {
    code,
    scope,
    shouldFocus: isInviteAnchor || Boolean(code),
  };
}

/**
 * Maps UI role checkboxes into Host `POST /api/invites/redeem` roles.
 * Note: `researcher` uses `prover` permissions on the Host (`MEMBER_ROLES` has no
 * distinct `researcher` role), so selecting Researcher grants `prover` without duplicates.
 */
export function buildRedeemRoles(
  selection: RedeemRoleSelection,
  scope: InviteScope | null,
): string[] {
  const roles: string[] = [];
  if (scope !== 'prover' && selection.planner) roles.push('planner');
  if (selection.prover || selection.researcher) roles.push('prover');
  if (selection.verifier) roles.push('verifier');
  return roles;
}
