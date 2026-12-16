// TRIAD auth scaffold. Decision: docs/database-auth-decision.md
// Winner: Better Auth running in TRIAD's own server + Neon Postgres, so
// users, sessions, organizations and MFA live in our database with no
// per-user vendor bill. Guest research stays the default and needs no
// account. Auth activates only when fully configured; until then status
// says so plainly and no login UI may claim to be live.
//
// Activation (post-deadline, exact steps in the decision doc):
//   npm install better-auth @neondatabase/serverless
//   set DATABASE_URL, BETTER_AUTH_SECRET (>=32 chars), BETTER_AUTH_URL,
//   TRIAD_AUTH_ENABLED=1, plus an email sender for verification/reset.
// Then mount Better Auth's handler at /api/auth/* and pass its session
// resolver into resolvePrincipal() below. This module owns roles and
// authorization so route handlers never invent their own checks.

export const ROLES = ['guest', 'free', 'pro', 'advanced', 'team_member', 'team_admin', 'platform_admin'];

// Permission map: plan roles gate research depth, team roles gate shared
// workspaces, platform_admin gates operations. Entitlements from billing
// set plan role server-side; never trust a client-supplied role.
export const PERMISSIONS = {
  'research:read': ['guest', 'free', 'pro', 'advanced', 'team_member', 'team_admin', 'platform_admin'],
  'watchlist:sync': ['free', 'pro', 'advanced', 'team_member', 'team_admin', 'platform_admin'],
  'report:save': ['free', 'pro', 'advanced', 'team_member', 'team_admin', 'platform_admin'],
  'intelligence:advanced': ['pro', 'advanced', 'team_member', 'team_admin', 'platform_admin'],
  'export:full': ['advanced', 'team_admin', 'platform_admin'],
  'workspace:share': ['team_member', 'team_admin', 'platform_admin'],
  'workspace:admin': ['team_admin', 'platform_admin'],
  'platform:admin': ['platform_admin'],
};

export function parseAuthConfig(env = process.env) {
  const enabled = env?.TRIAD_AUTH_ENABLED === '1';
  const secret = env?.BETTER_AUTH_SECRET || '';
  const url = (env?.BETTER_AUTH_URL || '').trim();
  const database = Boolean((env?.DATABASE_URL || '').trim());
  const problems = [];
  if (enabled && secret.length < 32) problems.push('BETTER_AUTH_SECRET must be at least 32 characters');
  // Session cookies ride on this origin: HTTPS required, plain HTTP
  // only for local development.
  let urlOk = false;
  try {
    const parsed = new URL(url);
    urlOk = parsed.protocol === 'https:'
      || (parsed.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(parsed.hostname));
  } catch { urlOk = false; }
  if (enabled && !urlOk) problems.push('BETTER_AUTH_URL must be the public HTTPS app URL (HTTP only on localhost)');
  if (enabled && !database) problems.push('DATABASE_URL is required: Better Auth stores users in TRIAD Postgres');
  return { enabled, configured: enabled && problems.length === 0, problems,
    provider: 'better-auth', database: 'neon-postgres' };
}

export function authStatus(env = process.env) {
  const cfg = parseAuthConfig(env);
  return { ...cfg, guestDefault: true,
    note: cfg.configured
      ? 'Better Auth configured. Mount /api/auth/* to serve sign in.'
      : 'Guest research is live. Account sign in is not configured yet and is not faked.' };
}

export const GUEST = Object.freeze({ id: null, role: 'guest', organizationId: null, mfa: false });

export function can(principal, permission) {
  const roles = PERMISSIONS[permission];
  if (!roles) return false;
  // A principal can hold a plan role and a team role at once; either
  // may grant the permission. Unknown roles never grant.
  const held = Array.isArray(principal?.roles) && principal.roles.length
    ? principal.roles
    : [principal?.role || 'guest'];
  return held.some((role) => roles.includes(role));
}

// Route guard helper. Returns {ok} or an HTTP-shaped denial handlers send.
export function requirePermission(principal, permission) {
  if (can(principal, permission)) return { ok: true };
  const guest = !principal?.id;
  return { ok: false, status: guest ? 401 : 403,
    error: guest ? 'sign in required for this feature; guest research remains open'
                 : 'your plan or team role does not include this feature' };
}

// Admin accounts must have MFA before platform actions (master prompt).
export function requirePlatformAdmin(principal) {
  if (principal?.role !== 'platform_admin') return { ok: false, status: 403, error: 'platform admin role required' };
  if (!principal.mfa) return { ok: false, status: 403, error: 'MFA required for platform admin actions' };
  return { ok: true };
}

// Map a Better Auth session (once mounted) to a TRIAD principal. Unknown
// roles degrade to free, never upward. Org role owner/admin maps to
// team_admin, member to team_member, when no higher plan role applies.
export function principalFromSession(session) {
  if (!session?.user?.id) return GUEST;
  const plan = ['free', 'pro', 'advanced', 'platform_admin'].includes(session.user.role) ? session.user.role : 'free';
  const orgRole = session.organization?.role;
  const teamRole = orgRole === 'owner' || orgRole === 'admin' ? 'team_admin'
    : orgRole === 'member' ? 'team_member' : null;
  // Plan and team roles are independent: a pro team member keeps both
  // advanced research and workspace sharing. role stays the headline
  // role for display; can() checks the full roles list.
  const roles = [...new Set([plan, teamRole].filter(Boolean))];
  const role = plan === 'platform_admin' ? plan : teamRole === 'team_admin' ? teamRole : plan;
  return { id: session.user.id, role, roles, organizationId: session.organization?.id || null,
    mfa: Boolean(session.user.twoFactorEnabled || session.mfa) };
}

// Session resolution seam: pass Better Auth's getSession once installed.
// Without it every request is honestly a guest.
export async function resolvePrincipal(req, { getSession = null, env = process.env } = {}) {
  if (!parseAuthConfig(env).configured || !getSession) return GUEST;
  try { return principalFromSession(await getSession(req)); }
  catch { return GUEST; }
}
