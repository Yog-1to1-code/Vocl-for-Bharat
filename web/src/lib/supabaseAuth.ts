export interface AuthUser {
  email: string;
  userId: string;
}

export interface AuthResult {
  user: AuthUser | null;
  emailConfirmationRequired: boolean;
}

const KEY_ACCESS_TOKEN = 'vocl_access_token';
const KEY_REFRESH_TOKEN = 'vocl_refresh_token';
const KEY_USER_EMAIL = 'vocl_user_email';
const KEY_USER_ID = 'vocl_user_id';
const KEY_EXPIRES_AT = 'vocl_token_expires_at';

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

function saveSession(params: {
  accessToken: string;
  refreshToken?: string;
  email?: string;
  userId?: string;
  expiresIn?: number;
}): void {
  try {
    localStorage.setItem(KEY_ACCESS_TOKEN, params.accessToken);
    if (params.refreshToken) {
      localStorage.setItem(KEY_REFRESH_TOKEN, params.refreshToken);
    }
    if (params.email) {
      localStorage.setItem(KEY_USER_EMAIL, params.email);
    }
    if (params.userId) {
      localStorage.setItem(KEY_USER_ID, params.userId);
    }
    if (params.expiresIn && params.expiresIn > 0) {
      localStorage.setItem(
        KEY_EXPIRES_AT,
        String(Date.now() + params.expiresIn * 1000)
      );
    }
  } catch {
    // ignore storage errors
  }
}

export function clearAuthSession(): void {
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
  try {
    const token = localStorage.getItem(KEY_ACCESS_TOKEN)?.trim();
    return token || null;
  } catch {
    return null;
  }
}

export function getStoredAuthUser(): AuthUser | null {
  try {
    const token = localStorage.getItem(KEY_ACCESS_TOKEN)?.trim();
    const email = localStorage.getItem(KEY_USER_EMAIL)?.trim();
    const userId = localStorage.getItem(KEY_USER_ID)?.trim() || '';
    if (!token || !email) return null;
    return { email, userId };
  } catch {
    return null;
  }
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
  const token = getAccessToken();
  if (!token) return null;
  if (!isSupabaseConfigured()) return token;

  try {
    const expiresAt = Number(localStorage.getItem(KEY_EXPIRES_AT) || 0);
    if (expiresAt > 0 && Date.now() < expiresAt - 30_000) {
      return token;
    }
    const refreshToken = localStorage.getItem(KEY_REFRESH_TOKEN)?.trim();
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
      email: data.user?.email,
      userId: data.user?.id,
      expiresIn: data.expires_in,
    });
    return data.access_token;
  } catch {
    return token;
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
