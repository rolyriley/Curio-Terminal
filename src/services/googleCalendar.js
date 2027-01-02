/**
 * Google Calendar Bridge (Direct REST v3 + on-demand OAuth scope upgrade).
 *
 * SECURITY INVARIANT:
 *  - Access token lives STRICTLY in `sessionStorage` + module memory (~55 min TTL).
 *  - NEVER written to Firestore or localStorage.
 *  - Does NOT alter initial Firebase login.
 *  - Herta NEVER writes directly via `createEvent()` — only the interactive
 *    confirmation card in chat calls `createEvent()`.
 */
import { GoogleAuthProvider, reauthenticateWithPopup, signInWithPopup } from 'firebase/auth';
import { createStore } from '../store/createStore.js';
import { CloudSync } from './cloudSync.js';

export const GCAL_SESSION_KEY = 'curio.gcal.session.v1';
export const GCAL_API_BASE = 'https://www.googleapis.com/calendar/v3';
export const SCOPE_READONLY = 'https://www.googleapis.com/auth/calendar.readonly';
export const SCOPE_EVENTS = 'https://www.googleapis.com/auth/calendar.events';
export const GCAL_TTL_MS = 55 * 60 * 1000;

let memorySession = null;

function defaultSessionStorage() {
  try {
    return typeof window !== 'undefined' && window.sessionStorage ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

function readStoredSession(storageOverride) {
  const ss = storageOverride !== undefined ? storageOverride : defaultSessionStorage();
  if (memorySession && memorySession.accessToken) return memorySession;
  if (!ss) return null;
  try {
    const raw = ss.getItem(GCAL_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed.accessToken !== 'string' || !parsed.accessToken) return null;
    memorySession = {
      accessToken: parsed.accessToken,
      scope: String(parsed.scope || ''),
      readOnly: Boolean(parsed.readOnly),
      expiresAt: Number(parsed.expiresAt) || 0,
    };
    return memorySession;
  } catch {
    return null;
  }
}

function writeStoredSession(session, storageOverride) {
  memorySession = session || null;
  const ss = storageOverride !== undefined ? storageOverride : defaultSessionStorage();
  if (!ss) return;
  try {
    if (session) ss.setItem(GCAL_SESSION_KEY, JSON.stringify(session));
    else ss.removeItem(GCAL_SESSION_KEY);
  } catch { /* noop */ }
}

export function getCalendarStatus(now = Date.now(), storageOverride = undefined) {
  const session = readStoredSession(storageOverride);
  if (!session || !session.accessToken) {
    return { connected: false, expired: false, readOnly: false, minutesRemaining: 0, scope: '' };
  }
  const remainingMs = (Number(session.expiresAt) || 0) - now;
  const expired = remainingMs <= 0;
  return {
    connected: !expired,
    expired,
    readOnly: Boolean(session.readOnly),
    minutesRemaining: expired ? 0 : Math.max(1, Math.ceil(remainingMs / 60000)),
    scope: session.scope || '',
  };
}

export const gcalStore = createStore(getCalendarStatus());

function syncGcalStore(now = Date.now(), storageOverride = undefined) {
  const next = getCalendarStatus(now, storageOverride);
  gcalStore.setState(next);
  return next;
}

export function disconnectGoogleCalendar(storageOverride = undefined) {
  writeStoredSession(null, storageOverride);
  return syncGcalStore(Date.now(), storageOverride);
}

export async function connectGoogleCalendar({
  readOnly = false,
  authOverride = null,
  providerFactory = null,
  reauthFn = reauthenticateWithPopup,
  signInFn = signInWithPopup,
  credentialExtractor = (res) => GoogleAuthProvider.credentialFromResult(res)?.accessToken,
  storageOverride = undefined,
} = {}) {
  const auth = authOverride || CloudSync.getAuthInstance?.();
  if (!auth) {
    throw new Error('Firebase Auth is not initialized yet. Sign in or enable cloud sync first.');
  }
  const scope = readOnly ? SCOPE_READONLY : SCOPE_EVENTS;
  const provider = providerFactory ? providerFactory() : new GoogleAuthProvider();
  provider.addScope(scope);
  provider.setCustomParameters({ include_granted_scopes: 'true' });

  let result;
  if (auth.currentUser && !auth.currentUser.isAnonymous) {
    try {
      result = await reauthFn(auth.currentUser, provider);
    } catch {
      result = await signInFn(auth, provider);
    }
  } else {
    result = await signInFn(auth, provider);
  }

  const accessToken = credentialExtractor(result);
  if (!accessToken) {
    throw new Error('Google OAuth completed without returning a Calendar access token. Ensure Calendar API & consent screen are enabled.');
  }

  const session = {
    accessToken,
    scope,
    readOnly: Boolean(readOnly),
    expiresAt: Date.now() + GCAL_TTL_MS,
  };
  writeStoredSession(session, storageOverride);
  syncGcalStore(Date.now(), storageOverride);
  return getCalendarStatus(Date.now(), storageOverride);
}

export function normalizeCalendarEvent(raw) {
  const ev = raw && typeof raw === 'object' ? raw : {};
  const startRaw = ev.start?.dateTime || ev.start?.date || '';
  const endRaw = ev.end?.dateTime || ev.end?.date || '';
  const allDay = Boolean(ev.start?.date && !ev.start?.dateTime);
  return {
    id: String(ev.id || ''),
    summary: String(ev.summary || '(Untitled event)'),
    start: startRaw,
    end: endRaw,
    allDay,
    location: String(ev.location || ''),
    description: String(ev.description || ''),
    htmlLink: String(ev.htmlLink || ''),
  };
}

function resolveActiveSession({ now = Date.now(), sessionOverride = undefined, storageOverride = undefined } = {}) {
  if (sessionOverride !== undefined) {
    if (!sessionOverride || !sessionOverride.accessToken) return { error: { ok: false, status: 'NOT_CONNECTED', message: 'Google Calendar is not connected. Open Settings → Calendar to connect.' } };
    if ((Number(sessionOverride.expiresAt) || 0) <= now) {
      writeStoredSession(null, storageOverride);
      syncGcalStore(now, storageOverride);
      return { error: { ok: false, status: 'CALENDAR_TOKEN_EXPIRED', code: 401, message: 'Google Calendar token expired. Reconnect in Settings → Calendar.' } };
    }
    return { session: sessionOverride };
  }
  const session = readStoredSession(storageOverride);
  if (!session || !session.accessToken) {
    return { error: { ok: false, status: 'NOT_CONNECTED', message: 'Google Calendar is not connected. Open Settings → Calendar to connect.' } };
  }
  if ((Number(session.expiresAt) || 0) <= now) {
    writeStoredSession(null, storageOverride);
    syncGcalStore(now, storageOverride);
    return { error: { ok: false, status: 'CALENDAR_TOKEN_EXPIRED', code: 401, message: 'Google Calendar token expired. Reconnect in Settings → Calendar.' } };
  }
  return { session };
}

function handleHttpError(status, detail, storageOverride) {
  if (status === 401) {
    writeStoredSession(null, storageOverride);
    syncGcalStore(Date.now(), storageOverride);
    return {
      ok: false,
      status: 'CALENDAR_TOKEN_EXPIRED',
      code: 401,
      message: 'Google Calendar session expired (401). Please reconnect and retry.',
    };
  }
  if (status === 403) {
    return {
      ok: false,
      status: 'CALENDAR_SCOPE_OR_API_ERROR',
      code: 403,
      message: `Google Calendar access denied (403). Check OAuth scope (events vs readonly) and Google Calendar API enablement.${detail ? ` ${detail}` : ''}`,
    };
  }
  return {
    ok: false,
    status: 'CALENDAR_API_ERROR',
    code: status,
    message: `Google Calendar API error (${status})${detail ? `: ${detail}` : '.'}`,
  };
}

export async function listEvents({
  timeMin,
  timeMax,
  query,
  maxResults = 25,
  fetchImpl = globalThis.fetch,
  now = Date.now(),
  sessionOverride = undefined,
  storageOverride = undefined,
} = {}) {
  const { session, error } = resolveActiveSession({ now, sessionOverride, storageOverride });
  if (error) return error;

  const params = new URLSearchParams();
  params.set('singleEvents', 'true');
  params.set('orderBy', 'startTime');
  params.set('maxResults', String(Math.max(1, Math.min(100, Math.floor(Number(maxResults) || 25)))));
  if (timeMin) params.set('timeMin', String(timeMin));
  if (timeMax) params.set('timeMax', String(timeMax));
  if (query) params.set('q', String(query).trim());

  const url = `${GCAL_API_BASE}/calendars/primary/events?${params.toString()}`;
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: { Authorization: `Bearer ${session.accessToken}` },
  });

  if (!res.ok) {
    let detail = '';
    try {
      const json = await res.json();
      detail = json?.error?.message || '';
    } catch { /* noop */ }
    return handleHttpError(res.status, detail, storageOverride);
  }

  const data = await res.json();
  const events = (Array.isArray(data?.items) ? data.items : []).map(normalizeCalendarEvent);
  return { ok: true, status: 'OK', events, count: events.length };
}

export function validateCalendarProposal({
  summary = '',
  start = '',
  end = '',
  description = '',
  location = '',
  readOnly = false,
  sandboxActive = false,
  timeZone = '',
} = {}) {
  if (sandboxActive) {
    return { ok: false, status: 'SANDBOX_BLOCKED', error: 'Zero-Trace Sandbox is active: calendar event proposals are disabled.' };
  }
  if (readOnly) {
    return { ok: false, status: 'CALENDAR_READ_ONLY', error: 'Google Calendar is in Read-Only mode. Disable Read-Only in Settings → Calendar to propose events.' };
  }
  const cleanSummary = String(summary || '').trim();
  if (!cleanSummary) {
    return { ok: false, status: 'INVALID_EVENT', error: 'Event summary/title is required.' };
  }
  const startMs = Date.parse(String(start || ''));
  const endMs = Date.parse(String(end || ''));
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return { ok: false, status: 'INVALID_TIME', error: 'Valid ISO start and end timestamps are required.' };
  }
  if (endMs <= startMs) {
    return { ok: false, status: 'INVALID_TIME_RANGE', error: 'Event end time must be after start time.' };
  }
  const tz = String(timeZone || '').trim()
    || (typeof Intl !== 'undefined' ? Intl.DateTimeFormat().resolvedOptions().timeZone : '')
    || 'UTC';
  return {
    ok: true,
    proposal: {
      summary: cleanSummary.slice(0, 160),
      start: String(start).trim(),
      end: String(end).trim(),
      description: String(description || '').trim().slice(0, 1000),
      location: String(location || '').trim().slice(0, 240),
      timeZone: tz,
    },
  };
}

export async function createEvent({
  summary,
  start,
  end,
  description = '',
  location = '',
  timeZone,
  fetchImpl = globalThis.fetch,
  now = Date.now(),
  sessionOverride = undefined,
  storageOverride = undefined,
} = {}) {
  const { session, error } = resolveActiveSession({ now, sessionOverride, storageOverride });
  if (error) return error;

  const check = validateCalendarProposal({
    summary,
    start,
    end,
    description,
    location,
    readOnly: Boolean(session.readOnly),
    sandboxActive: false,
    timeZone,
  });
  if (!check.ok) {
    return { ok: false, status: check.status, message: check.error };
  }

  const p = check.proposal;
  const body = {
    summary: p.summary,
    start: { dateTime: new Date(p.start).toISOString(), timeZone: p.timeZone },
    end: { dateTime: new Date(p.end).toISOString(), timeZone: p.timeZone },
    ...(p.description ? { description: p.description } : {}),
    ...(p.location ? { location: p.location } : {}),
  };

  const res = await fetchImpl(`${GCAL_API_BASE}/calendars/primary/events`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${session.accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });

  if (!res.ok) {
    let detail = '';
    try {
      const json = await res.json();
      detail = json?.error?.message || '';
    } catch { /* noop */ }
    return handleHttpError(res.status, detail, storageOverride);
  }

  const created = await res.json();
  return { ok: true, status: 'CREATED', event: normalizeCalendarEvent(created) };
}
