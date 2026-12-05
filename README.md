# SkyRadar — Website Accessibility, Security & Performance Checker

## Project Description

**SkyRadar** is a full-stack static code audit web application built with **Angular 19** and **Node.js** that inspects web repositories across five quality bands: **Performance**, **Accessibility**, **Best Practices**, **SEO**, and **Web Application Security**. Instead of executing untrusted build scripts, installing third-party dependencies, or booting target dev servers, SkyRadar performs strictly read-only source inspection across templates, stylesheets, routing, document head metadata, HTTP header middleware, and client storage patterns. Findings are synthesized into atomic, self-contained Git commits with unified diffs, standard `git format-patch` bundles, and 1-click terminal commands (`git am` + `gh pr create`) ready for local verification.

The workflow spans two complementary audit passes plus a built-in interactive demo:
- **Run 1 — Static Code Audit (`Full audit` or `Security check`):** Choose a full 5-band sweep (22 atomic commits) or a focused **Security check** (6 OWASP commits) from Step 1. Findings are grouped by category alongside an interactive **Web Application Security Check** matrix.
- **Web Application Security Check (OWASP Top 10 Matrix):** Verifies 6 controls across both Run 1 and Run 2—DOM XSS & template sanitization (`CWE-79`), client secrets & token storage (`CWE-798`), open redirect validation (`CWE-601`), anchor URL scheme allowlisting (`CWE-79`), HTTP security headers & CSP (`CWE-693`), and session cookie flags & CSRF protection (`CWE-614`/`CWE-352`)—with one-click **Inspect fix** diff scrolling.
- **Run 2 — Audit Result JSON Correlation:** Upload or paste a SkyRadar Audit Result (`.json`) report to map failing `audits`, `metricSavings` (`LCP`, `FCP`, `CLS`, `TBT`), and DOM selectors directly back to repository source files across all five pillars (10 targeted commits).
- **3-Minute Voice-Guided Demo Mode:** Launches a 12-chapter (180s) automated walkthrough against an isolated sandbox (`skyradar-sandbox/lumina-web-app`) using Web Speech API (`speechSynthesis`) narration, live captions, timeline scrubbing, and direct entry into the full tour or Security Check chapter.

---

## Technical Details

### Architecture & Tech Stack
- **Frontend (`src/app/`):** Built with **Angular 19.2** (`standalone: true`, `ChangeDetectionStrategy.OnPush`, `@defer` diff rendering, `FormsModule`, `HttpClient`). Reactive state uses `signal`, `computed`, and `linkedSignal` in `AuditService`, while `DemoTourService` coordinates the 180s chapter scheduler and browser speech synthesis. Styling (`src/styles.scss`) implements Light/Dark themes with CSS custom properties, `Plus Jakarta Sans`, `JetBrains Mono` (`tabular-nums`), and `prefers-reduced-motion` support.
- **Backend (`server.ts` & `server/index.js`):** Pure Node.js HTTP server (`port 3000`, `0.0.0.0`) for Cloud Run and local development (`tsx server.ts` / `node server.ts`). Enforces `BoundedSessionMap` (200-session FIFO cap), per-browser isolation via `x-client-id` headers, strict GitHub URL normalization (SSRF mitigation), `Origin` allowlist validation on `POST` routes, and strict CSP/security headers (`X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy`).
- **Managed Agent & Synthesis Engine (`server/agent-client.js`, `agent/`):** Connects to Gemini Managed Agents (`/v1beta/interactions`, configured in `agent/agent.yaml` and `agent/AGENTS.md` via `GEMINI_API_KEY`) paired with a deterministic static/JSON analyzer, `git format-patch` generator, and pull request CLI bundler.
- **Build Pipeline (`scripts/build.mjs`):** Runs `ng build` into `dist/fresnel/browser`, packages `server/`, `agent/`, `public/`, `server.ts`, and `metadata.json`, and emits `dist/fresnel/server/server.mjs`.

### REST API Endpoints
| Method | Endpoint | Purpose |
| --- | --- | --- |
| `GET` | `/api/config` | Returns app metadata, agent config, and sample `.json` report |
| `POST` | `/api/audit/start` | Starts Run 1 (`all` 5-band or `security`-only scope) |
| `POST` | `/api/audit/:id/lhr-start` | Starts Run 2 correlating an Audit Result `.json` report |
| `GET` | `/api/audit/:id/status` | Polls telemetry steps, commits, and `securityChecks` matrix |
| `POST` | `/api/audit/:id/fast-forward` | Completes active demo session for immediate report review |
| `POST` | `/api/audit/:id/patch` | Builds `git format-patch` bundle and local CLI commands |
| `GET` | `/api/audit/:id/patch.diff` | Downloads selected commits as a `.patch` file |
| `POST` | `/api/audit/:id/pr` | Generates inline or file-based `git am` + `gh pr create` CLI |

### Quick Start (Node.js >= 20)
```bash
cp .env.example .env      # Set GEMINI_API_KEY (never commit .env)
npm install               # Install Angular 19 & server dependencies
npm run dev               # Run dev server on http://localhost:3000
npm run build && npm start # Production build & server start
```
Demo Youtube:https://youtu.be/bsWl99uGFMM?si=vWBy_2-tf1sJLF3B
