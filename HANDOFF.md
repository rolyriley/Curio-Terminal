# Curio Terminal v3.0 — Developer Handoff Playbook

## 1. Local Dev, Test & Deploy Commands

```bash
npm ci              # Install exact locked dependencies
npm run dev         # Start Vite dev server
npm test            # Run Node 22 built-in test runner (tests/*.test.mjs)
npm run build       # Production build to dist/ (base: './' for GitHub Pages)
npm run preview     # Preview built dist/ bundle locally
```

Deployment runs automatically via `.github/workflows/deploy.yml` whenever commits are pushed to `main`.

## 2. Adding a New Herta Tool (All 3 Providers Automatically)

1. Open `src/services/herta/tools.js`.
2. Add the JSON Schema tool declaration to `HERTA_INTERACTION_TOOLS` (`{ name, description, parameters }`).
3. Implement its handler inside `executeHertaTool(name, args, ctx)`.
4. **Safety rule:** Any external write (Calendar, MQTT, destructive state change) MUST return a proposal/confirmation object rather than executing directly.
5. `llmAdapter.js` translates `HERTA_INTERACTION_TOOLS` automatically via `toGeminiFunctionDeclarations`, `toOpenAiTools`, and `toAnthropicTools`.
6. Update the dynamic system prompt guidance in `src/services/herta/persona.js` if the tool needs behavioral instructions.
7. Run `npm test` — `checkToolSchemaParity()` (and `tests/v3Batch1.test.mjs` / `tests/v3Batch9.test.mjs`) will fail if any adapter drifts.
8. Verify `Settings → Health → Run Diagnostics` shows **3-Adapter LLM Tool Parity: PASS**.

## 3. Adding a New Workspace Tab / View

1. Create your view component under `src/components/<domain>/<MyView>.jsx`.
2. Register the tab in `src/components/layout/CenterStage.jsx`:
   - Add `{ id, label, icon }` to `OPS_TABS` or `COMMAND_TABS`.
   - Render it inside `renderModule(modId)` (this also makes it available automatically in Desktop Split-Screen panes).
   - Optionally add it to `SPLIT_OPTIONS`.
3. Add a tab entry in `src/components/modals/CommandPaletteModal.jsx` (`TAB_COMMANDS`).
4. Add a tile in `src/components/layout/MobileBottomNav.jsx` (`MORE_ITEMS`) so mobile users (<768px) can reach it cleanly.

## 4. PWA & GitHub Pages Base-Path Notes

- `vite.config.js` uses `base: './'` so assets resolve cleanly on both root domains and GitHub Pages subpaths (`/<repo>/`).
- Keep all paths in `public/manifest.webmanifest`, `public/manifest.json`, `index.html`, and `public/sw.js` **relative** (`./`, `./icon.svg`, `./sw.js`, `./?share_target=1`).
- Never add authenticated API origins (`googleapis.com`, `firebase`, `firestore`, `identitytoolkit`, `openai.com`, `anthropic.com`, `openrouter.ai`, `/oauth`) to the service worker cache list.
- If you modify static shell behavior, bump `CACHE_NAME` in `public/sw.js`.

## 5. Migrating to a Local Ubuntu / Tailscale Lab Server

Curio Terminal ships with 1-Click **Local Lab Mode** (`Settings → Local Lab`, TopBar button, or `Ctrl+K`):
1. Run Ollama (or any OpenAI-compatible server) bound to your Tailscale IP (`http://100.x.y.z:11434/v1`) with CORS allowing your GitHub Pages origin.
2. Run Mosquitto with WebSockets enabled (`ws://100.x.y.z:9001/mqtt`, or `wss://` behind Caddy/Tailscale Serve when browsing over HTTPS GitHub Pages to avoid mixed-content blocks).
3. Enter those endpoints in `Settings → Local Lab` and flip the TopBar toggle ON. Cloud endpoints restore automatically when toggled OFF.

## 6. Quick Troubleshooting

- **Calendar returns `401`:** Google OAuth tokens in `sessionStorage` expire after ~55 minutes (never persisted to Firestore). Click **Reconnect & Retry** inside the proposal card or reconnect in `Settings → Calendar`.
- **Web Serial banner says unsupported:** `navigator.serial` requires Chromium desktop (Chrome/Edge) over HTTPS or `localhost`. Use **Simulate Stream** to test the plotter elsewhere.
- **Mobile keyboard clips input:** All shell views use `100dvh` and `@media (max-width: 767px)` forces `font-size: 16px` on inputs to disable iOS/Android auto-zoom.
- **Soft-deleted items:** Check `Trash` (TopBar icon, `More` drawer on mobile, or `Ctrl+K`) to restore Curios, chats, parts, or Kanban cards.
- **Emergency stop:** `Shift+Esc` works globally (locked, cannot be remapped) and cancels any pending 1.2s trusted-macro grace toast.
- **Backup & Diagnostics:** Open `Settings → Health` for a live checkup, and `Settings → Backup` for a full secret-stripped JSON snapshot with dry-run diff preview.
