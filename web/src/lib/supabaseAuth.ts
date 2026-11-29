export interface AuthUser {
  email: string;
  userId: string;
}

export interface AuthResult {
  user: AuthUser | null;
  emailConfirmationRequired: boolean;
}

const AUTH_COOKIE_NAME = 'vocl_auth_session';
const AUTH_COOKIE_MAX_AGE_SEC = 2592000; // 30 days
const KEY_ACCESS_TOKEN = 'vocl_access_token';
const KEY_REFRESH_TOKEN = 'vocl_refresh_token';
const KEY_USER_EMAIL = 'vocl_user_email';
const KEY_USER_ID = 'vocl_user_id';
const KEY_EXPIRES_AT = 'vocl_token_expires_at';

interface StoredSessionPayload {
  access_token: string;
  refresh_token?: string;
  email: string;
  user_id?: string;
  expires_at?: number;
}

function supabaseUrl(): string {
  return (import.meta.env.VITE_SUPABASE_URL || '').trim().replace(/\/+$/, '');
}

function supabaseAnonKey(): string {
  return (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim();
}

export function isSupabaseConfigured(): boolean {
  return Boolean(supabaseUrl() && supabaseAnonKey());
}

function authHeaders(extra?: Record<string, string>): Record<string, string> {
  return {
    apikey: supabaseAnonKey(),
    'Content-Type': 'application/json',
    ...extra,
  };
}

function readSessionCookie(): StoredSessionPayload | null {
  try {
    if (typeof document === 'undefined' || !document.cookie) return null;
    const prefix = `${AUTH_COOKIE_NAME}=`;
    const parts = document.cookie.split(';');
    for (const rawPart of parts) {
      const part = rawPart.trim();
      if (part.startsWith(prefix)) {
        const raw = decodeURIComponent(part.slice(prefix.length));
        const parsed = JSON.parse(raw) as Partial<StoredSessionPayload>;
        if (parsed && typeof parsed.access_token === 'string' && parsed.access_token.trim()) {
          return {
            access_token: parsed.access_token.trim(),
            refresh_token: typeof parsed.refresh_token === 'string' ? parsed.refresh_token.trim() : undefined,
            email: typeof parsed.email === 'string' ? parsed.email.trim() : '',
            user_id: typeof parsed.user_id === 'string' ? parsed.user_id.trim() : '',
            expires_at: typeof parsed.expires_at === 'number' ? parsed.expires_at : undefined,
          };
        }
      }
    }
  } catch {
    // ignore malformed cookie
  }
  return null;
}

function writeSessionCookie(payload: StoredSessionPayload): void {
  try {
    if (typeof document === 'undefined') return;
    const encoded = encodeURIComponent(JSON.stringify(payload));
    const secure = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${AUTH_COOKIE_NAME}=${encoded}; Path=/; Max-Age=${AUTH_COOKIE_MAX_AGE_SEC}; SameSite=Lax${secure}`;
  } catch {
    // ignore cookie errors
  }
}

function clearSessionCookie(): void {
  try {
    if (typeof document === 'undefined') return;
    const secure = typeof window !== 'undefined' && window.location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `${AUTH_COOKIE_NAME}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
  } catch {
    // ignore
  }
}

function readLocalSession(): StoredSessionPayload | null {
  try {
    const token = localStorage.getItem(KEY_ACCESS_TOKEN)?.trim();
    if (!token) return null;
    const email = localStorage.getItem(KEY_USER_EMAIL)?.trim() || '';
    const refreshToken = localStorage.getItem(KEY_REFRESH_TOKEN)?.trim() || undefined;
    const userId = localStorage.getItem(KEY_USER_ID)?.trim() || '';
    const expiresAtRaw = Number(localStorage.getItem(KEY_EXPIRES_AT) || 0);
    return {
      access_token: token,
      refresh_token: refreshToken,
      email,
      user_id: userId,
      expires_at: expiresAtRaw > 0 ? expiresAtRaw : undefined,
    };
  } catch {
    return null;
  }
}

function readPersistedSession(): StoredSessionPayload | null {
  const fromCookie = readSessionCookie();
  if (fromCookie) return fromCookie;
  return readLocalSession();
}

function saveSession(params: {
  accessToken: string;
  refreshToken?: string;
  email?: string;
  userId?: string;
  expiresIn?: number;
}): void {
  const existing = readPersistedSession();
  const expiresAt =
    params.expiresIn && params.expiresIn > 0
      ? Date.now() + params.expiresIn * 1000
      : existing?.expires_at;
  const email = params.email?.trim() || existing?.email || '';
  const userId = params.userId?.trim() || existing?.user_id || '';
  const refreshToken = params.refreshToken?.trim() || existing?.refresh_token;

  writeSessionCookie({
    access_token: params.accessToken,
    refresh_token: refreshToken,
    email,
    user_id: userId,
    expires_at: expiresAt,
  });

  try {
    localStorage.setItem(KEY_ACCESS_TOKEN, params.accessToken);
    if (refreshToken) {
      localStorage.setItem(KEY_REFRESH_TOKEN, refreshToken);
    }
    if (email) {
      localStorage.setItem(KEY_USER_EMAIL, email);
    }
    if (userId) {
      localStorage.setItem(KEY_USER_ID, userId);
    }
    if (expiresAt && expiresAt > 0) {
      localStorage.setItem(KEY_EXPIRES_AT, String(expiresAt));
    }
  } catch {
    // ignore storage errors
  }
}

export function clearAuthSession(): void {
  clearSessionCookie();
  try {
    localStorage.removeItem(KEY_ACCESS_TOKEN);
    localStorage.removeItem(KEY_REFRESH_TOKEN);
    localStorage.removeItem(KEY_USER_EMAIL);
    localStorage.removeItem(KEY_USER_ID);
    localStorage.removeItem(KEY_EXPIRES_AT);
  } catch {
    // ignore
  }
}

export function getAccessToken(): string | null {
  const session = readPersistedSession();
  return session?.access_token || null;
}

export function getStoredAuthUser(): AuthUser | null {
  const session = readPersistedSession();
  if (!session || !session.access_token || !session.email) return null;
  return { email: session.email, userId: session.user_id || '' };
}

async function fetchUserProfile(accessToken: string): Promise<AuthUser> {
  const res = await fetch(`${supabaseUrl()}/auth/v1/user`, {
    method: 'GET',
    headers: authHeaders({ Authorization: `Bearer ${accessToken}` }),
  });
  if (!res.ok) {
    if (res.status === 401 || res.status === 403) {
      clearAuthSession();
    }
    throw new Error('Unable to load user profile.');
  }
  const data = (await res.json()) as { id?: string; email?: string };
  if (!data.email) {
    throw new Error('Supabase profile did not return an email.');
  }
  return { email: data.email, userId: data.id || '' };
}

function extractAuthError(bodyText: string, fallback: string): string {
  try {
    const parsed = JSON.parse(bodyText) as {
      msg?: string;
      error_description?: string;
      message?: string;
      error?: string;
    };
    return (
      parsed.error_description ||
      parsed.msg ||
      parsed.message ||
      parsed.error ||
      fallback
    );
  } catch {
    return fallback;
  }
}

export async function signInWithPassword(
  email: string,
  password: string
): Promise<AuthUser> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase Auth is not configured for this build.');
  }

  const res = await fetch(`${supabaseUrl()}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ email: email.trim(), password }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(extractAuthError(text, 'Invalid email or password.'));
  }

  const data = JSON.parse(text) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    user?: { id?: string; email?: string };
  };
  if (!data.access_token) {
    throw new Error('Sign in did not return an access token.');
  }

  const userEmail = data.user?.email || email.trim();
  const userId = data.user?.id || '';
  saveSession({
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    email: userEmail,
    userId,
    expiresIn: data.expires_in,
  });
  return { email: userEmail, userId };
}

export async function signUpWithPassword(
  email: string,
  password: string
): Promise<AuthResult> {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase Auth is not configured for this build.');
  }

  const res = await fetch(`${supabaseUrl()}/auth/v1/signup`, {
    method: 'POST',
    headers: authHeaders(),
    body: JSON.stringify({ email: email.trim(), password }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(extractAuthError(text, 'Unable to create account.'));
  }

  const data = JSON.parse(text) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    user?: { id?: string; email?: string };
  };

  if (!data.access_token) {
    return { user: null, emailConfirmationRequired: true };
  }

  const userEmail = data.user?.email || email.trim();
  const userId = data.user?.id || '';
  saveSession({
    accessToken: data.access_token,
    refreshToken: data.refresh_token,
    email: userEmail,
    userId,
    expiresIn: data.expires_in,
  });
  return {
    user: { email: userEmail, userId },
    emailConfirmationRequired: false,
  };
}

export function startGoogleOAuth(): void {
  if (!isSupabaseConfigured()) {
    throw new Error('Supabase Auth is not configured for this build.');
  }
  const redirectTo = encodeURIComponent(window.location.origin);
  window.location.assign(
    `${supabaseUrl()}/auth/v1/authorize?provider=google&redirect_to=${redirectTo}`
  );
}

/**
 * Parses `#access_token=...&refresh_token=...` after Google OAuth redirect,
 * persists the user session, and strips the hash cleanly with replaceState.
 */
export async function consumeOAuthHashFromUrl(): Promise<AuthUser | null> {
  const rawHash = window.location.hash;
  if (!rawHash || rawHash.length < 2) return null;

  const params = new URLSearchParams(rawHash.slice(1));
  const accessToken = params.get('access_token');
  const refreshToken = params.get('refresh_token') || undefined;
  const expiresIn = Number(params.get('expires_in') || 0) || undefined;
  const oauthError = params.get('error_description') || params.get('error');

  if (!accessToken && !oauthError) return null;

  window.history.replaceState(
    null,
    document.title,
    `${window.location.pathname}${window.location.search}`
  );

  if (oauthError) {
    throw new Error(oauthError);
  }
  if (!accessToken) return null;

  const user = await fetchUserProfile(accessToken);
  saveSession({
    accessToken,
    refreshToken,
    email: user.email,
    userId: user.userId,
    expiresIn,
  });
  return user;
}

export async function refreshSessionIfNeeded(): Promise<string | null> {
  const session = readPersistedSession();
  if (!session?.access_token) return null;
  const token = session.access_token;
  if (!isSupabaseConfigured()) return token;

  try {
    const expiresAt = session.expires_at ?? 0;
    if (expiresAt > 0 && Date.now() < expiresAt - 30_000) {
      return token;
    }
    const refreshToken = session.refresh_token;
    if (!refreshToken) return token;

    const res = await fetch(
      `${supabaseUrl()}/auth/v1/token?grant_type=refresh_token`,
      {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ refresh_token: refreshToken }),
      }
    );
    if (!res.ok) {
      if (res.status === 400 || res.status === 401) {
        clearAuthSession();
        return null;
      }
      return token;
    }

    const data = (await res.json()) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      user?: { id?: string; email?: string };
    };
    if (!data.access_token) return token;
    saveSession({
      accessToken: data.access_token,
      refreshToken: data.refresh_token || refreshToken,
      email: data.user?.email || session.email,
      userId: data.user?.id || session.user_id,
      expiresIn: data.expires_in,
    });
    return data.access_token;
  } catch {
    return token;
  }
}

export async function restoreSessionOnBoot(): Promise<AuthUser | null> {
  const oauthUser = await consumeOAuthHashFromUrl();
  if (oauthUser) return oauthUser;

  const refreshedToken = await refreshSessionIfNeeded();
  if (!refreshedToken) return null;

  const stored = getStoredAuthUser();
  if (stored) return stored;

  if (!isSupabaseConfigured()) return null;
  try {
    const profile = await fetchUserProfile(refreshedToken);
    saveSession({
      accessToken: refreshedToken,
      email: profile.email,
      userId: profile.userId,
    });
    return profile;
  } catch {
    return null;
  }
}

export async function signOut(): Promise<void> {
  const token = getAccessToken();
  clearAuthSession();
  if (!token || !isSupabaseConfigured()) return;
  try {
    await fetch(`${supabaseUrl()}/auth/v1/logout`, {
      method: 'POST',
      headers: authHeaders({ Authorization: `Bearer ${token}` }),
    });
  } catch {
    // best-effort server logout
  }
}
