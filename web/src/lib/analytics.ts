import { API_BASE_URL } from './api';
import { getAccessToken } from './supabaseAuth';

export type AnalyticsEventName =
  | 'page_view'
  | 'login_success'
  | 'login_failed'
  | 'signup_success'
  | 'logout'
  | 'tab_switch'
  | 'drill_opened'
  | 'drill_started'
  | 'drill_ended'
  | 'hint_used'
  | 'mic_toggled'
  | 'scorecard_viewed'
  | 'grades_viewed'
  | 'profile_viewed'
  | 'error_occurred';

interface AnalyticsEvent {
  event_name: AnalyticsEventName;
  device_id: string;
  tab_session_id: string;
  page_path: string;
  metadata: Record<string, unknown>;
  device_info: Record<string, unknown>;
}

const DEVICE_ID_KEY = 'vocl_device_id';
const TAB_SESSION_KEY = 'vocl_tab_session_id';

function randomId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch {
    /* fall through */
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function getDeviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = randomId();
      localStorage.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch {
    return 'unknown-device';
  }
}

function getTabSessionId(): string {
  try {
    let id = sessionStorage.getItem(TAB_SESSION_KEY);
    if (!id) {
      id = randomId();
      sessionStorage.setItem(TAB_SESSION_KEY, id);
    }
    return id;
  } catch {
    return 'unknown-session';
  }
}

function parseOs(ua: string): string {
  if (/Windows NT/i.test(ua)) return 'Windows';
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS';
  if (/Mac OS X/i.test(ua)) return 'macOS';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'unknown';
}

function parseBrowser(ua: string): string {
  if (/Edg\//i.test(ua)) return 'Edge';
  if (/OPR\/|Opera/i.test(ua)) return 'Opera';
  if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) return 'Chrome';
  if (/Firefox\//i.test(ua)) return 'Firefox';
  if (/Safari\//i.test(ua)) return 'Safari';
  return 'unknown';
}

function parseDeviceType(ua: string): string {
  if (/iPad|Tablet/i.test(ua)) return 'tablet';
  if (/Mobi|Android|iPhone|iPod/i.test(ua)) return 'mobile';
  return 'desktop';
}

let cachedDeviceInfo: Record<string, unknown> | null = null;

function getDeviceInfo(): Record<string, unknown> {
  if (cachedDeviceInfo) return cachedDeviceInfo;
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
  const nav = navigator as Navigator & {
    deviceMemory?: number;
    connection?: { effectiveType?: string; type?: string };
  };
  const params = new URLSearchParams(window.location.search);
  const utm: Record<string, string> = {};
  for (const key of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content']) {
    const v = params.get(key);
    if (v) utm[key] = v;
  }
  cachedDeviceInfo = {
    device_type: parseDeviceType(ua),
    os: parseOs(ua),
    browser: parseBrowser(ua),
    screen: typeof screen !== 'undefined' ? `${screen.width}x${screen.height}` : null,
    viewport:
      typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : null,
    dpr: typeof window !== 'undefined' ? window.devicePixelRatio : null,
    cores: typeof navigator !== 'undefined' ? navigator.hardwareConcurrency ?? null : null,
    memory_gb: nav.deviceMemory ?? null,
    network: nav.connection?.effectiveType ?? nav.connection?.type ?? null,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    language: typeof navigator !== 'undefined' ? navigator.language : null,
    touch: typeof navigator !== 'undefined' ? navigator.maxTouchPoints > 0 : null,
    referrer: typeof document !== 'undefined' ? document.referrer || null : null,
    utm,
    user_agent: ua,
  };
  return cachedDeviceInfo;
}

const queue: AnalyticsEvent[] = [];
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function buildEvent(
  eventName: AnalyticsEventName,
  metadata: Record<string, unknown>
): AnalyticsEvent {
  return {
    event_name: eventName,
    device_id: getDeviceId(),
    tab_session_id: getTabSessionId(),
    page_path: typeof window !== 'undefined' ? window.location.pathname : '',
    metadata,
    device_info: getDeviceInfo(),
  };
}

async function sendEvents(events: AnalyticsEvent[], useBeacon: boolean): Promise<void> {
  if (events.length === 0) return;
  const url = `${API_BASE_URL}/api/analytics/events`;
  const payload = JSON.stringify({ events });
  try {
    let token: string | null = null;
    try {
      token = getAccessToken();
    } catch {
      token = null;
    }
    if (useBeacon && !token && typeof navigator !== 'undefined' && navigator.sendBeacon) {
      navigator.sendBeacon(url, new Blob([payload], { type: 'application/json' }));
      return;
    }
    await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: payload,
      keepalive: true,
    });
  } catch {
    /* analytics must never break the app */
  }
}

export function trackEvent(
  eventName: AnalyticsEventName,
  metadata: Record<string, unknown> = {}
): void {
  try {
    queue.push(buildEvent(eventName, metadata));
    if (flushTimer) clearTimeout(flushTimer);
    flushTimer = setTimeout(() => void flush(), 1500);
  } catch {
    /* ignore */
  }
}

export function flush(): void {
  try {
    if (queue.length === 0) return;
    const events = queue.splice(0, queue.length);
    void sendEvents(events, true);
  } catch {
    /* ignore */
  }
}

let initialized = false;

export function initAnalytics(): void {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  try {
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
    window.addEventListener('error', (event) => {
      trackEvent('error_occurred', {
        error_message: event.message || 'unknown error',
        source: event.filename || null,
        line: event.lineno ?? null,
      });
    });
    window.addEventListener('unhandledrejection', (event) => {
      const reason = event.reason as { message?: string } | string | undefined;
      trackEvent('error_occurred', {
        error_message:
          typeof reason === 'string' ? reason : reason?.message || 'unhandled rejection',
      });
    });
  } catch {
    /* ignore */
  }
}
