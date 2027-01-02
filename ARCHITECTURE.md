# Curio Terminal v3.0 — Architecture Reference

Curio Terminal (`Herta-OS`) is a local-first, offline-capable React 19 + Vite 8 + Tailwind CSS v4 command center for IGCSE exam preparation, robotics CAD/DFM inspection, ESP32/MQTT hardware telemetry, and multi-provider AI tutoring (`The Herta`).

## 1. Directory Map

```text
public/
  icon.svg                Relative PWA icon
  manifest.webmanifest    Installable PWA manifest + Android share_target (./?share_target=1)
  manifest.json           Kept identical to manifest.webmanifest for legacy test compatibility
  sw.js                   Static app-shell service worker (bypasses OAuth/Firebase/LLM/MQTT hosts)
src/
  main.jsx                React root + KaTeX CSS + service worker registration
  App.jsx                 Shell, global hotkeys (shortcutStore), themes, ?deck=1, ?showcase=1, ?share_target=1
  index.css               Tailwind v4 tokens, glass HUD styles, Amber/Daylight eye-care themes, mobile guardrails
  lib/                    Pure DOM-free modules tested directly by `node --test`
    sm2.js, schema.js, constants.js, safeMathParser.js, fuzzySearch.js, ...
    focusStats.js         Pomodoro / Exam Pace aggregation (todayMinutes, dailyStreak, rolling7DayHours)
    trustedMacros.js      Local allowlist & deterministic watchdog/profile bypass gate
    slashMacros.js        /slash prompt library + thread fork slicing
    sketchCanvas.js       Pro stylus smoothing, grids, under-ink image compositing, shape snap
    commandWordChecker.js Cambridge IGCSE command-word calibration heuristics
    clozeParser.js        {{keyword}} cloze segmentation + fallback masking
    dailyObjectives.js    Local YYYY-MM-DD auto-resetting 3 objectives
    periodicTableData.js  118-element dataset
    molarMass.js          Zero-eval recursive-descent chemical formula parser (hydrates + parens)
    starterFormulas.js    Physics/SI, Maths/Add Maths, Chemistry starter sheets
    scientificCalc.js     Zero-eval recursive-descent calculator (DEG/RAD, SI suffixes, BIN/DEC/HEX)
    logicGateParser.js    Zero-eval Boolean parser & truth table generator (<= 5 vars)
    pastPaperModel.js     Past paper normalization, grade boundary prediction, syllabus coverage
    activityAnalytics.js  Error breakdowns (subject/chapter/hour) & 16-week activity heatmap
    stlTopology.js        Watertight / open-edge / non-manifold triangle scanner
    dfmData.js            0.6 mm DFM print log schema, M2–M6 fastener & bearing charts
    serialParser.js       Web Serial plotter parser (JSON / key:val / key=val) & CSV exporter
    motionProfile.js      Gearbox metrics, trapezoidal vs S-curve profile & ESP32 C++ generator
    workshopMath.js       Filament spool MYR cost, ESP32 DevKit/S3-Zero GPIO maps, battery/AWG/E24 divider
    codeHighlight.js      Safe JS/C++ token highlighter (no dangerouslySetInnerHTML)
    ambientAudio.js       Zero-dep Web Audio synth (Brown, Pink, Soft Rain) + timer fade-out
    softDelete.js         Trash Bin push/pop helpers
    shortcuts.js          Keyboard shortcut registry & remapper (Shift+Escape locked)
    deckBridge.js         curio/deck/state payload builder & throttled/deduped publisher
    diagnostics.js        Self-diagnostic runner (never prints keys/tokens)
    fullSnapshot.js       Full workspace snapshot export/dry-run diff (strips secrets & base64)
  services/
    cloudSync.js          Firebase Auth + Firestore sync + generic offline replay queue
    collectionStorage.js  Reusable localStorage + Firestore collection adapter
    settings.js           localStorage settings store (API keys, failover, MQTT, theme, toggles)
    googleCalendar.js     On-demand OAuth scope upgrade + direct Calendar REST v3 (sessionStorage token)
    mqttClient.js         Browser MQTT WebSocket bridge + HALT + heartbeat + publishDeckState
    llmAdapter.js         Unified Gemini / OpenAI-Compatible / Anthropic adapter + auto-failover
    herta/                Persona prompt, tool declarations/executors, chatStorage, Gemini client
    sketchDraftStorage.js IndexedDB multi-page Scratchpad draft recovery
    modelStorage.js       IndexedDB .stl / .glb / .gltf binary storage
  store/                  Lightweight pub/sub stores (`createStore.js`)
  components/
    layout/               TopBar, LeftSidebar, CenterStage (with desktop Split-Screen), RightDock, MobileBottomNav
    deck/                 CurioDeckView (?deck=1) 4-tile 4:3/16:9 kiosk display
    analytics/            AnalyticsView, PastPapersPanel
    lab/                  HologramLabView, ThreeViewport, hologramMaterial (solid/clay/wire/holo), DfmSuiteDrawer
    telemetry/            TelemetryView (MQTT, USB Serial, Motion & Gearbox, Workshop Bench, Trusted Macros)
    workshop/             CodeScratchpadModal, KanbanView
    repair/, vault/, forge/, graph/, hub/, herta/, modals/, common/, showcase/
```

## 2. Persistence & Security Boundaries

### Firestore (strictly under `artifacts/{APP_ID}/users/{uid}/...`)
`APP_ID` defaults to `curio-terminal-web`. All v3 synced collections reuse `createCollectionStorage`:
- Core: `curios`, `sectors`, `queue`, `countdowns`, `meta/profile`, `meta/dailyObjectives`
- Herta: `chats`, `chats/{chatId}/messages`, `memories`
- Study / Tools: `inbox`, `diffs`, `inventory`, `focusSessions`, `slashMacros`, `formulas`, `pastPapers`, `syllabus`
- Engineering: `dfmLogs`, `spatialPins`, `spools`, `kanban`

**Hard Firestore Invariants (Spark Plan & Privacy):**
- NEVER write API keys, MQTT passwords, OAuth access tokens, raw `data:image/*` base64 images, `.stl`/`.glb` binaries, or `.csv` logs to Firestore.
- `cloudSync.stripSensitiveAndBase64` and per-collection `toFirestore*` mappers enforce this before writes and offline-queue enqueue.

### `localStorage`
- `curio.settings.v1` — LLM API keys, model choice, failover chain, MQTT broker credentials, Local Lab endpoints, Calendar `readOnly`, `herta.actionFirst`, `herta.voiceAutoSend`, `deck.mqttLedBridge`, `theme`.
- `curio.trustedMacros.v1` — User-authored Trusted Macros (never writable by LLM).
- `curio.gradeBoundaries.v1`, `curio.reviewLogs.v1`, `curio.nozzlePresets.v1`, `curio.gpioAllocations.v1`, `curio.codeScratchpad.v1`, `curio.trash.v1`, `curio.shortcuts.v1`, `curio.dailyObjectives.v1`, `curio.blitzHighScore.v1`.
- Offline caches mirrored by `createCollectionStorage` (`curio.focusSessions.v1`, `curio.formulas.v1`, `curio.pastPapers.v1`, `curio.syllabus.v1`, `curio.dfmLogs.v1`, `curio.spatialPins.v1`, `curio.spools.v1`, `curio.kanban.v1`, `curio.slashMacros.v1`).

### `sessionStorage`
- `curio.gcal.session.v1` — Google Calendar OAuth `{ accessToken, scope, expiresAt }` (55-minute TTL, cleared on `401` or Disconnect).

### `IndexedDB`
- 3D CAD meshes (`.stl`/`.glb`/`.gltf`) via `src/services/modelStorage.js`.
- Multi-page Scratchpad Pro drafts via `src/services/sketchDraftStorage.js` (`curio-terminal-sketch-drafts-v1`).
- Offline mutation queue (`offlineQueue.js`) and Scratch Inbox image thumbnails.

## 3. LLM Adapter Contract & `thoughtSignature`

`src/services/llmAdapter.js` normalizes `HERTA_INTERACTION_TOOLS` across:
1. **Google Gemini** (`toGeminiFunctionDeclarations` — clones parameter objects because `@google/genai` mutates schemas in place). Multi-turn tool rounds in `src/services/herta/client.js` **preserve `thoughtSignature`** fields on model `functionCall` parts verbatim.
2. **OpenAI / OpenAI-Compatible** (`toOpenAiTools` — works with OpenAI, OpenRouter, Ollama).
3. **Anthropic Claude** (`toAnthropicTools` — direct browser CORS Messages API).

Tool schema parity across all 3 adapters is verified by `checkToolSchemaParity()` inside `Settings → Health`.

## 4. Google Calendar On-Demand OAuth Flow
- Initial Firebase sign-in is unchanged (no Calendar scope requested at login).
- `connectGoogleCalendar({ readOnly })` performs `reauthenticateWithPopup` (fallback `signInWithPopup`) requesting `calendar.readonly` or `calendar.events` with `include_granted_scopes: 'true'`.
- `list_calendar_events` calls `GET /calendars/primary/events?singleEvents=true&orderBy=startTime` (read-only).
- `propose_calendar_event` **never** writes directly to Google Calendar; it renders an editable `[CONFIRM & ADD / DISMISS]` card in chat with inline `Reconnect & Retry` on `401`.

## 5. MQTT Safety Gate & Curio Deck LED Bridge
- Freeform commands and AI-proposed writes always pause behind the manual `[CONFIRM / ABORT]` `SafetyGateModal`.
- `run_trusted_macro({ macroId })` skips `[CONFIRM / ABORT]` **only** when: exact `macroId` matches local `trustedMacros`, safety profile is `bench` or `full_rig` (never `sim_only`), system is not halted, and ESP32 heartbeat watchdog is green — firing a cancelable 1.2s grace toast (`Shift+Esc` / `Esc` aborts immediately).
- When MQTT is connected and `deck.mqttLedBridge` is enabled, `CurioDeckView` publishes throttled, deduplicated read-only JSON on `curio/deck/state` (immediate publish on `halt` or mode transition).
