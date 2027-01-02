import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GCAL_SESSION_KEY,
  SCOPE_READONLY,
  SCOPE_EVENTS,
  getCalendarStatus,
  disconnectGoogleCalendar,
  listEvents,
  createEvent,
  validateCalendarProposal,
} from '../src/services/googleCalendar.js';
import { HERTA_INTERACTION_TOOLS, executeHertaTool } from '../src/services/herta/tools.js';
import { toGeminiTools, toOpenAiTools, toAnthropicTools } from '../src/services/llmAdapter.js';
import { buildHertaSystemPrompt } from '../src/services/herta/persona.js';
import { normalizeFocusSession, computeFocusStats, toLocalDateKey } from '../src/lib/focusStats.js';
import {
  DEFAULT_TRUSTED_MACROS,
  evaluateTrustedMacroExecution,
  isWatchdogGreen,
} from '../src/lib/trustedMacros.js';

function createMemStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    _map: m,
  };
}

test('Google Calendar listEvents expands recurring events and clears sessionStorage on 401', async () => {
  const ss = createMemStorage();
  const future = Date.now() + 30 * 60 * 1000;
  ss.setItem(GCAL_SESSION_KEY, JSON.stringify({
    accessToken: 'tok_abc',
    scope: SCOPE_EVENTS,
    readOnly: false,
    expiresAt: future,
  }));

  let capturedUrl = '';
  const resOk = await listEvents({
    timeMin: '2027-01-01T00:00:00Z',
    timeMax: '2027-01-02T23:59:59Z',
    query: 'Physics',
    sessionOverride: { accessToken: 'tok_abc', scope: SCOPE_EVENTS, readOnly: false, expiresAt: future },
    storageOverride: ss,
    fetchImpl: async (url) => {
      capturedUrl = url;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          items: [
            {
              id: 'ev_1',
              summary: 'IGCSE Physics Lab',
              start: { dateTime: '2027-01-01T09:00:00+08:00' },
              end: { dateTime: '2027-01-01T10:30:00+08:00' },
              location: 'Lab 2',
            },
          ],
        }),
      };
    },
  });

  assert.equal(resOk.ok, true);
  assert.match(capturedUrl, /singleEvents=true/);
  assert.match(capturedUrl, /orderBy=startTime/);
  assert.match(capturedUrl, /q=Physics/);
  assert.equal(resOk.events[0].summary, 'IGCSE Physics Lab');
  assert.equal(resOk.events[0].allDay, false);

  // 401 MUST clear sessionStorage token
  const res401 = await listEvents({
    sessionOverride: { accessToken: 'tok_abc', scope: SCOPE_EVENTS, readOnly: false, expiresAt: future },
    storageOverride: ss,
    fetchImpl: async () => ({
      ok: false,
      status: 401,
      json: async () => ({ error: { message: 'Invalid Credentials' } }),
    }),
  });
  assert.equal(res401.ok, false);
  assert.equal(res401.status, 'CALENDAR_TOKEN_EXPIRED');
  assert.equal(ss.getItem(GCAL_SESSION_KEY), null);
  assert.equal(getCalendarStatus(Date.now(), ss).connected, false);

  // 403 returns clean CALENDAR_SCOPE_OR_API_ERROR
  const res403 = await listEvents({
    sessionOverride: { accessToken: 'tok_xyz', scope: SCOPE_READONLY, readOnly: true, expiresAt: future },
    storageOverride: ss,
    fetchImpl: async () => ({
      ok: false,
      status: 403,
      json: async () => ({ error: { message: 'Calendar API disabled' } }),
    }),
  });
  assert.equal(res403.status, 'CALENDAR_SCOPE_OR_API_ERROR');
  disconnectGoogleCalendar(ss);
});

test('propose_calendar_event validates end > start, blocks Read-Only, and NEVER auto-writes', async () => {
  const bad = validateCalendarProposal({
    summary: 'Bad slot',
    start: '2027-01-02T11:00:00Z',
    end: '2027-01-02T10:00:00Z',
  });
  assert.equal(bad.ok, false);
  assert.equal(bad.status, 'INVALID_TIME_RANGE');

  const ro = await createEvent({
    summary: 'Blocked',
    start: '2027-01-02T10:00:00Z',
    end: '2027-01-02T11:00:00Z',
    sessionOverride: { accessToken: 'tok', readOnly: true, expiresAt: Date.now() + 60000 },
    fetchImpl: async () => { throw new Error('Should never fetch in read-only mode'); },
  });
  assert.equal(ro.ok, false);
  assert.equal(ro.status, 'CALENDAR_READ_ONLY');

  // Tool call returns PENDING_USER_CONFIRMATION instead of executing fetch
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('propose_calendar_event MUST NOT call fetch!'); };
  try {
    const out = await executeHertaTool(
      {
        name: 'propose_calendar_event',
        args: {
          summary: 'Mock Exam Review',
          start: '2027-01-03T14:00:00Z',
          end: '2027-01-03T15:30:00Z',
        },
      },
      { getCalendarStatus: () => ({ connected: true, readOnly: false, minutesRemaining: 40 }) },
    );
    assert.equal(out.response.ok, true);
    assert.equal(out.response.status, 'PENDING_USER_CONFIRMATION');
    assert.equal(out.response.proposal.summary, 'Mock Exam Review');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Pomodoro focus stats aggregates today minutes, streak, rolling 7-day hours, completion %, and subjects', () => {
  const dayMs = 24 * 60 * 60 * 1000;
  const now = new Date('2027-01-02T15:00:00').getTime();
  const y1 = now - dayMs;
  const y2 = now - 2 * dayMs;
  const sessions = [
    normalizeFocusSession({ mode: 'pomodoro', subject: 'Physics', plannedMin: 25, actualMin: 25, completed: true, endedAt: now - 3600_000 }),
    normalizeFocusSession({ mode: 'pomodoro', subject: 'Add Maths', plannedMin: 25, actualMin: 15, completed: false, endedAt: now - 1800_000 }),
    normalizeFocusSession({ mode: 'exam', subject: 'Physics', plannedMin: 45, actualMin: 45, completed: true, endedAt: y1 }),
    normalizeFocusSession({ mode: 'pomodoro', subject: 'Chemistry', plannedMin: 35, actualMin: 35, completed: true, endedAt: y2 }),
    normalizeFocusSession({ mode: 'break', subject: 'General', plannedMin: 5, actualMin: 5, completed: true, endedAt: now - 500_000 }),
  ];

  const stats = computeFocusStats(sessions, now);
  assert.equal(stats.todayMinutes, 40);
  assert.equal(stats.completedPomodorosToday, 1);
  assert.equal(stats.dailyStreak, 3);
  assert.equal(stats.rolling7DayHours, 2);
  assert.equal(stats.completionRatePct, 75);
  assert.equal(stats.subjectBreakdown[0].subject, 'Physics');
  assert.equal(stats.subjectBreakdown[0].minutes, 70);
  assert.ok(stats.dailyMinutesByDate[toLocalDateKey(now)] === 40);
});

test('run_trusted_macro allows exact match under bench + green watchdog, blocks sim_only / tripped / unknown', () => {
  const greenWd = { enabled: true, locked: false, missedCount: 0, lastAckAt: Date.now() };
  assert.equal(isWatchdogGreen(greenWd), true);

  // Unknown ID falls back to manual gate
  const unknown = evaluateTrustedMacroExecution({
    macroId: 'CUSTOM_UNSAFE_90',
    allowlist: DEFAULT_TRUSTED_MACROS,
    safetyProfileId: 'bench',
    watchdogState: greenWd,
    halted: false,
  });
  assert.equal(unknown.bypass, false);
  assert.equal(unknown.fallbackToGate, true);

  // Sim Only blocks bypass
  const sim = evaluateTrustedMacroExecution({
    macroId: 'PARK',
    allowlist: DEFAULT_TRUSTED_MACROS,
    safetyProfileId: 'sim_only',
    watchdogState: greenWd,
    halted: false,
  });
  assert.equal(sim.bypass, false);
  assert.equal(sim.blocked, true);

  // Tripped watchdog blocks bypass
  const tripped = evaluateTrustedMacroExecution({
    macroId: 'PARK',
    allowlist: DEFAULT_TRUSTED_MACROS,
    safetyProfileId: 'bench',
    watchdogState: { ...greenWd, locked: true, missedCount: 2 },
    halted: false,
  });
  assert.equal(tripped.bypass, false);
  assert.equal(tripped.blocked, true);

  // Exact match PARK passes under bench + green watchdog with 1200ms grace
  const ok = evaluateTrustedMacroExecution({
    macroId: 'PARK',
    allowlist: DEFAULT_TRUSTED_MACROS,
    safetyProfileId: 'bench',
    watchdogState: greenWd,
    halted: false,
  });
  assert.equal(ok.bypass, true);
  assert.equal(ok.graceMs, 1200);
  assert.equal(ok.macro.id, 'PARK');
});

test('Batch 1 tools exist identically across all 3 LLM adapters and prompt injects live time + Action-First', () => {
  const required = ['list_calendar_events', 'propose_calendar_event', 'run_trusted_macro'];
  const gemNames = toGeminiTools(HERTA_INTERACTION_TOOLS).map((t) => t.name);
  const oaiNames = toOpenAiTools(HERTA_INTERACTION_TOOLS).map((t) => t.function.name);
  const antNames = toAnthropicTools(HERTA_INTERACTION_TOOLS).map((t) => t.name);
  for (const name of required) {
    assert.ok(gemNames.includes(name), `Gemini missing ${name}`);
    assert.ok(oaiNames.includes(name), `OpenAI missing ${name}`);
    assert.ok(antNames.includes(name), `Anthropic missing ${name}`);
  }

  const prompt = buildHertaSystemPrompt({
    sectors: [],
    curios: [],
    actionFirst: true,
    calendarStatus: { connected: true, readOnly: false, minutesRemaining: 50 },
    trustedMacros: DEFAULT_TRUSTED_MACROS,
    now: new Date('2027-01-02T10:30:00Z'),
  });
  assert.match(prompt, /LIVE TEMPORAL CONTEXT/);
  assert.match(prompt, /ACTION-FIRST MODE/);
  assert.match(prompt, /list_calendar_events/);
  assert.match(prompt, /propose_calendar_event/);
  assert.match(prompt, /PARK/);
});
