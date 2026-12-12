import { createClient, type Session } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Buffer } from 'buffer';

// Expo Router renders web routes on the server, where AsyncStorage cannot access
// `window`. Keep SSR stateless so a web request cannot crash the Metro process.
const serverStorage = {
  getItem: async (_key: string) => null,
  setItem: async (_key: string, _value: string) => {},
  removeItem: async (_key: string) => {},
};

const authStorage = typeof window === 'undefined' ? serverStorage : AsyncStorage;

export const SUPABASE_URL = 'https://pcamdhbgjbsnfwicyiqa.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_7JyR16-ZDFnkOPYMHZrczA_oE10ympy';
const expectedJwtIssuer = `${SUPABASE_URL}/auth/v1`;
const authStorageKey = 'sb-pcamdhbgjbsnfwicyiqa-auth-token';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    storage: authStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});


const isInvalidRefreshTokenError = (message: string | undefined) =>
  typeof message === 'string' && /invalid refresh token|refresh token not found/i.test(message);

const isTransientNetworkError = (message: string | undefined) =>
  typeof message === 'string' &&
  /network request failed|failed to fetch|networkerror|load failed/i.test(message);

const decodeJwtPayload = (token: string | undefined | null) => {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length < 2) return null;
  try {
    const normalized = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
    const json =
      globalThis.atob?.(padded) ??
      Buffer.from(padded, 'base64').toString('utf8');
    return JSON.parse(json) as { iss?: string; exp?: number };
  } catch {
    return null;
  }
};

const sessionMatchesCurrentProject = (session: { access_token?: string } | null | undefined) => {
  const payload = decodeJwtPayload(session?.access_token);
  const issuer = payload?.iss?.replace(/\/+$/, '') ?? null;
  return issuer === expectedJwtIssuer;
};

const rawGetSession = supabase.auth.getSession.bind(supabase.auth);
const rawGetUser = supabase.auth.getUser.bind(supabase.auth);
const rawSignOut = supabase.auth.signOut.bind(supabase.auth);
const rawRefreshSession = supabase.auth.refreshSession.bind(supabase.auth);

let invalidSessionRecoveryPromise: Promise<void> | null = null;
let lastKnownSession: Session | null = null;

const rememberSession = (session: Session | null | undefined) => {
  if (session === null) {
    lastKnownSession = null;
    return;
  }
  if (session && sessionMatchesCurrentProject(session)) {
    lastKnownSession = session;
  }
};

const readPersistedSession = async () => {
  if (lastKnownSession) return lastKnownSession;

  try {
    const stored = await authStorage.getItem(authStorageKey);
    if (!stored) return null;
    const session = JSON.parse(stored) as Session;
    if (!session?.access_token || !session?.refresh_token || !sessionMatchesCurrentProject(session)) {
      return null;
    }
    lastKnownSession = session;
    return session;
  } catch {
    return null;
  }
};

const recoverInvalidStoredSession = async () => {
  if (!invalidSessionRecoveryPromise) {
    invalidSessionRecoveryPromise = (async () => {
      lastKnownSession = null;
      try {
        await supabase.auth.stopAutoRefresh().catch(() => {});
        await rawSignOut({ scope: 'local' });
      } catch {
        // Ignore local cleanup failures and let the caller proceed signed out.
      }
    })().finally(() => {
      invalidSessionRecoveryPromise = null;
    });
  }

  await invalidSessionRecoveryPromise;
};

const emptySessionResult = {
  data: { session: null },
  error: null,
} as Awaited<ReturnType<typeof rawGetSession>>;

const emptyUserResult = {
  data: { user: null },
  error: null,
} as unknown as Awaited<ReturnType<typeof rawGetUser>>;

const emptyRefreshSessionResult = {
  data: { session: null, user: null },
  error: null,
} as Awaited<ReturnType<typeof rawRefreshSession>>;

const fallbackSessionResult = async () => {
  const session = await readPersistedSession();
  return {
    data: { session },
    error: null,
  } as Awaited<ReturnType<typeof rawGetSession>>;
};

const fallbackUserResult = async () => {
  const session = await readPersistedSession();
  return {
    data: { user: session?.user ?? null },
    error: null,
  } as Awaited<ReturnType<typeof rawGetUser>>;
};

const fallbackRefreshResult = async (currentSession?: { refresh_token: string } | null) => {
  const session =
    currentSession && 'access_token' in currentSession
      ? (currentSession as Session)
      : await readPersistedSession();
  rememberSession(session);
  return {
    data: { session, user: session?.user ?? null },
    error: null,
  } as Awaited<ReturnType<typeof rawRefreshSession>>;
};

supabase.auth.getSession = (async () => {
  try {
    const result = await rawGetSession();
    if (isInvalidRefreshTokenError(result.error?.message)) {
      await recoverInvalidStoredSession();
      return emptySessionResult;
    }
    if (result.data.session && !sessionMatchesCurrentProject(result.data.session)) {
      await recoverInvalidStoredSession();
      return emptySessionResult;
    }
    if (isTransientNetworkError(result.error?.message)) {
      return fallbackSessionResult();
    }
    rememberSession(result.data.session);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isInvalidRefreshTokenError(message)) {
      await recoverInvalidStoredSession();
      return emptySessionResult;
    }
    if (isTransientNetworkError(message)) {
      return fallbackSessionResult();
    }
    throw error;
  }
}) as typeof supabase.auth.getSession;

supabase.auth.getUser = (async (jwt?: string) => {
  try {
    const result = await rawGetUser(jwt);
    if (isInvalidRefreshTokenError(result.error?.message)) {
      await recoverInvalidStoredSession();
      return emptyUserResult;
    }
    if (result.data.user && jwt && !sessionMatchesCurrentProject({ access_token: jwt })) {
      await recoverInvalidStoredSession();
      return emptyUserResult;
    }
    if (isTransientNetworkError(result.error?.message)) {
      return fallbackUserResult();
    }
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isInvalidRefreshTokenError(message)) {
      await recoverInvalidStoredSession();
      return emptyUserResult;
    }
    if (isTransientNetworkError(message)) {
      return fallbackUserResult();
    }
    throw error;
  }
}) as typeof supabase.auth.getUser;

supabase.auth.refreshSession = (async (currentSession) => {
  try {
    const result = await rawRefreshSession(currentSession);
    if (isInvalidRefreshTokenError(result.error?.message)) {
      await recoverInvalidStoredSession();
      return emptyRefreshSessionResult;
    }
    if (isTransientNetworkError(result.error?.message)) {
      return fallbackRefreshResult(currentSession);
    }
    rememberSession(result.data.session);
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isInvalidRefreshTokenError(message)) {
      await recoverInvalidStoredSession();
      return emptyRefreshSessionResult;
    }
    if (isTransientNetworkError(message)) {
      return fallbackRefreshResult(currentSession);
    }
    throw error;
  }
}) as typeof supabase.auth.refreshSession;

supabase.auth.signOut = (async (options) => {
  const result = await rawSignOut(options);
  if (!result.error) {
    lastKnownSession = null;
  }
  return result;
}) as typeof supabase.auth.signOut;

export async function clearInvalidStoredSession() {
  try {
    const { error } = await rawGetSession();
    if (error && isInvalidRefreshTokenError(error.message)) {
      await recoverInvalidStoredSession();
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isInvalidRefreshTokenError(message)) {
      await recoverInvalidStoredSession();
    }
  }
}

let autoRefreshStarted = false;

export async function getCurrentAuthUser() {
  const { data } = await supabase.auth.getSession();
  const sessionUser = data.session?.user ?? null;
  if (sessionUser) {
    return sessionUser;
  }

  try {
    const userResult = await supabase.auth.getUser();
    return userResult.data.user ?? null;
  } catch {
    return null;
  }
}

const runWarmSupabaseSession = async () => {
  const sessionResult = await supabase.auth.getSession();
  const session = sessionResult.data.session;
  if (!session?.refresh_token) {
    return session;
  }

  // Supabase auto-refresh already keeps healthy sessions current. Forcing a
  // refresh every time the camera returns the app to the foreground can rotate
  // the same refresh token concurrently and incorrectly sign the user out.
  const expiresAt = session.expires_at ?? decodeJwtPayload(session.access_token)?.exp ?? 0;
  if (expiresAt > Math.floor(Date.now() / 1000) + 60) {
    return session;
  }

  try {
    const refreshResult = await rawRefreshSession({
      refresh_token: session.refresh_token,
    });
    if (isInvalidRefreshTokenError(refreshResult.error?.message)) {
      await recoverInvalidStoredSession();
      return null;
    }
    return refreshResult.data.session ?? session;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (isInvalidRefreshTokenError(message)) {
      await recoverInvalidStoredSession();
      return null;
    }
    return session;
  }
};

let warmSessionPromise: ReturnType<typeof runWarmSupabaseSession> | null = null;

export async function warmSupabaseSession() {
  if (!warmSessionPromise) {
    warmSessionPromise = runWarmSupabaseSession().finally(() => {
      warmSessionPromise = null;
    });
  }
  return warmSessionPromise;
}

export async function startSupabaseAutoRefresh() {
  if (autoRefreshStarted) return;
  autoRefreshStarted = true;
  try {
    await supabase.auth.startAutoRefresh();
  } catch {
    autoRefreshStarted = false;
  }
}

export async function stopSupabaseAutoRefresh() {
  if (!autoRefreshStarted) return;
  autoRefreshStarted = false;
  try {
    await supabase.auth.stopAutoRefresh();
  } catch {
    // Ignore stop errors during app state transitions.
  }
}
