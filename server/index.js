import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import {
  API_BASE_URL,
  FRESNEL_AGENT_CONFIG,
  FRESNEL_IDENTITY_LORE,
  SAMPLE_LIGHTHOUSE_LHR_JSON,
  parseRepoUrl,
  buildComprehensiveCommits,
  buildAgentTelemetrySteps,
  buildCategoriesImproved,
  buildSecurityCheckSuite,
  generateGitFormatPatch,
  buildPullRequestCliBundle,
  analyzeLighthouseReportJson,
  resolveGeminiApiKey,
  loadAgentFiles,
  startCloudManagedAgentAudit
} from './agent-client.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.join(__dirname, '..');
const SRC_APP_DIR = path.join(ROOT_DIR, 'src', 'app');
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

function resolveAngularDistDir() {
  const devBrowserDir = path.join(ROOT_DIR, 'dist', 'fresnel', 'browser');
  if (fs.existsSync(path.join(devBrowserDir, 'index.html'))) {
    return devBrowserDir;
  }
  const sharedBrowserDir = path.join(ROOT_DIR, 'browser');
  if (fs.existsSync(path.join(sharedBrowserDir, 'index.html'))) {
    return sharedBrowserDir;
  }
  return devBrowserDir;
}

let angularBuildPromise = null;

function cleanupLegacyVanillaFiles() {
  // No-op: preserve workspace files across shared instances
}

function isAngularDistFresh() {
  try {
    // In a shared/deployed app.tar.gz container, /app/applet/browser/index.html is prebuilt
    const sharedIndex = path.join(ROOT_DIR, 'browser', 'index.html');
    if (fs.existsSync(sharedIndex) && !fs.existsSync(SRC_APP_DIR)) {
      return true;
    }
    const distDir = resolveAngularDistDir();
    const distIndex = path.join(distDir, 'index.html');
    if (!fs.existsSync(distIndex)) return false;
    const distMtime = fs.statSync(distIndex).mtimeMs;
    const trackedSourceFiles = [
      path.join(SRC_APP_DIR, 'app.component.ts'),
      path.join(SRC_APP_DIR, 'app.component.html'),
      path.join(SRC_APP_DIR, 'services', 'audit.service.ts'),
      path.join(ROOT_DIR, 'src', 'styles.scss')
    ];
    for (const srcFile of trackedSourceFiles) {
      if (fs.existsSync(srcFile) && fs.statSync(srcFile).mtimeMs > distMtime + 1000) {
        return false;
      }
    }
    return true;
  } catch {
    return false;
  }
}

function ensureAngularBuild() {
  if (isAngularDistFresh()) {
    return Promise.resolve(true);
  }
  if (angularBuildPromise) {
    return angularBuildPromise;
  }
  const buildScript = path.join(ROOT_DIR, 'scripts', 'build.mjs');
  const ngBin = path.join(ROOT_DIR, 'node_modules', '.bin', 'ng');
  if (!fs.existsSync(buildScript) && !fs.existsSync(ngBin)) {
    return Promise.resolve(fs.existsSync(path.join(resolveAngularDistDir(), 'index.html')));
  }

  angularBuildPromise = new Promise((resolve) => {
    const cmd = fs.existsSync(buildScript) ? process.execPath : ngBin;
    const cmdArgs = fs.existsSync(buildScript) ? [buildScript] : ['build'];
    const child = spawn(cmd, cmdArgs, {
      cwd: ROOT_DIR,
      stdio: 'ignore',
      detached: false
    });
    child.on('close', () => {
      angularBuildPromise = null;
      resolve(fs.existsSync(path.join(resolveAngularDistDir(), 'index.html')));
    });
    child.on('error', () => {
      angularBuildPromise = null;
      resolve(fs.existsSync(path.join(resolveAngularDistDir(), 'index.html')));
    });
  });

  return angularBuildPromise;
}

export function resolvePortAndHost() {
  const args = process.argv.slice(2);
  let cliPort = null;
  let host = process.env.HOST || '0.0.0.0';

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      const p = Number(args[i + 1]);
      if (!Number.isNaN(p) && p > 0) cliPort = p;
      i++;
    } else if (arg.startsWith('--port=')) {
      const p = Number(arg.split('=')[1]);
      if (!Number.isNaN(p) && p > 0) cliPort = p;
    } else if (arg === '--host' && args[i + 1]) {
      host = args[i + 1];
      i++;
    } else if (arg.startsWith('--host=')) {
      host = arg.split('=')[1] || host;
    }
  }

  if (cliPort) {
    return { port: cliPort, host };
  }

  // When running behind AI Studio's container Nginx (where NGINX_PORT=8080 and DEFAULT_APP_PORT=3000),
  // bind to DEFAULT_APP_PORT (3000) so Nginx can proxy requests and EADDRINUSE on 8080 is avoided.
  const defaultAppPort = Number(process.env.DEFAULT_APP_PORT);
  if (!Number.isNaN(defaultAppPort) && defaultAppPort > 0) {
    return { port: defaultAppPort, host };
  }

  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  if (!Number.isNaN(envPort) && envPort > 0 && envPort !== nginxPort) {
    return { port: envPort, host };
  }

  return { port: 3000, host };
}

const { port: PORT, host: HOST } = resolvePortAndHost();

/** In-memory store of Managed Agent audit sessions */
class BoundedSessionMap extends Map {
  set(key, value) {
    if (!this.has(key) && this.size >= 200) {
      const oldestKey = this.keys().next().value;
      if (oldestKey !== undefined) this.delete(oldestKey);
    }
    return super.set(key, value);
  }
}
const auditSessions = new BoundedSessionMap();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.patch': 'text/x-diff; charset=utf-8'
};

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

const EXACT_CLOUD_RUN_HOST_RE =
  /^(?:[a-z0-9-]+-853813963450|ais-(?:dev|pre)-[a-z0-9-]+-73428471351)\.[a-z0-9-]+\.run\.app$/;

function isProductionRuntime() {
  return (
    process.env.NODE_ENV === 'production' ||
    Boolean(process.env.K_SERVICE || process.env.APP_URL)
  );
}

function isAllowedOrigin(origin) {
  if (typeof origin !== 'string' || !origin.trim() || origin.trim().toLowerCase() === 'null') {
    return false;
  }
  const trimmed = origin.trim();
  if (trimmed === 'https://aistudio.google.com') {
    return true;
  }
  const appUrl = (process.env.APP_URL || '').trim();
  if (appUrl) {
    try {
      const parsedAppUrl = new URL(appUrl);
      const appHost = parsedAppUrl.hostname.toLowerCase();
      const isLocalApp = appHost === 'localhost' || appHost === '127.0.0.1';
      if (
        (parsedAppUrl.protocol === 'https:' ||
          (!isProductionRuntime() && isLocalApp && parsedAppUrl.protocol === 'http:')) &&
        parsedAppUrl.origin === trimmed
      ) {
        return true;
      }
    } catch {
      // ignore malformed APP_URL
    }
  }
  try {
    const parsed = new URL(trimmed);
    const hostname = parsed.hostname.toLowerCase();
    if (parsed.protocol === 'https:') {
      if (
        hostname === 'ai.studio' ||
        hostname.endsWith('.ai.studio') ||
        EXACT_CLOUD_RUN_HOST_RE.test(hostname)
      ) {
        return true;
      }
    }
    if (
      !isProductionRuntime() &&
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (hostname === 'localhost' || hostname === '127.0.0.1')
    ) {
      return true;
    }
  } catch {
    return false;
  }
  return false;
}

function isPrivateOrLoopbackIp(rawIp) {
  let ip = String(rawIp || '').trim().toLowerCase();
  if (!ip) return true;
  if (ip.startsWith('::ffff:') && ip.includes('.')) {
    ip = ip.slice(7);
  }
  if (ip === '::1' || ip === '::' || ip === 'localhost') return true;
  if (ip.includes(':')) {
    return (
      ip.startsWith('fc') ||
      ip.startsWith('fd') ||
      ip.startsWith('fe8') ||
      ip.startsWith('fe9') ||
      ip.startsWith('fea') ||
      ip.startsWith('feb')
    );
  }
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 127 || a === 10 || a === 0) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 169 && b === 254) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/**
 * Resolves the trusted client IP behind Cloud Run's GFE -> nginx-container -> app-container
 * proxy chain (equivalent to Express `trust proxy = 2`): strips trailing loopback/RFC1918
 * sidecar hops from the right of X-Forwarded-For + socket.remoteAddress and selects the
 * rightmost non-private hop (never trusting spoofable leftmost XFF or x-client-id).
 */
function extractTrustedClientIp(req) {
  const hops = [];
  const xff = req.headers?.['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    for (const part of xff.split(',')) {
      const cleaned = part.trim();
      if (cleaned) hops.push(cleaned);
    }
  }
  const remoteAddr = req.socket?.remoteAddress;
  if (typeof remoteAddr === 'string' && remoteAddr.trim()) {
    hops.push(remoteAddr.trim());
  }
  for (let i = hops.length - 1; i >= 0; i--) {
    if (!isPrivateOrLoopbackIp(hops[i])) {
      return hops[i];
    }
  }
  return (typeof remoteAddr === 'string' && remoteAddr.trim()) || hops[hops.length - 1] || '127.0.0.1';
}

const auditRateBuckets = new Map();
const MAX_RATE_BUCKETS = 2048;

function checkAndRecordIpWindow(bucketKey, maxCount, windowMs, now) {
  const existing = auditRateBuckets.get(bucketKey);
  if (existing && now - existing.windowStart <= windowMs) {
    if (existing.count >= maxCount) {
      return {
        allowed: false,
        retryAfterSec: Math.max(5, Math.ceil((windowMs - (now - existing.windowStart)) / 1000))
      };
    }
    return { allowed: true };
  }
  return { allowed: true };
}

function incrementIpWindow(bucketKey, windowMs, now) {
  const existing = auditRateBuckets.get(bucketKey);
  if (existing) {
    auditRateBuckets.delete(bucketKey);
    if (now - existing.windowStart > windowMs) {
      auditRateBuckets.set(bucketKey, { count: 1, windowStart: now });
    } else {
      existing.count += 1;
      auditRateBuckets.set(bucketKey, existing);
    }
    return;
  }
  if (auditRateBuckets.size >= MAX_RATE_BUCKETS) {
    for (const [k, v] of auditRateBuckets.entries()) {
      if (now - v.windowStart > 25 * 60 * 60 * 1000) auditRateBuckets.delete(k);
    }
    while (auditRateBuckets.size >= MAX_RATE_BUCKETS) {
      const oldestKey = auditRateBuckets.keys().next().value;
      if (oldestKey === undefined) break;
      auditRateBuckets.delete(oldestKey);
    }
  }
  auditRateBuckets.set(bucketKey, { count: 1, windowStart: now });
}

function enforceAuditIpRateLimit(req) {
  const now = Date.now();
  const trustedIp = extractTrustedClientIp(req);
  const window15m = 15 * 60 * 1000;
  const window24h = 24 * 60 * 60 * 1000;
  const key15m = `audit_15m:${trustedIp}`;
  const key24h = `audit_24h:${trustedIp}`;

  const c15 = checkAndRecordIpWindow(key15m, 6, window15m, now);
  if (!c15.allowed) return c15;

  const c24 = checkAndRecordIpWindow(key24h, 20, window24h, now);
  if (!c24.allowed) return c24;

  incrementIpWindow(key15m, window15m, now);
  incrementIpWindow(key24h, window24h, now);
  return { allowed: true };
}

function resolveAuditClientId(req, url) {
  const hdr = req.headers?.['x-client-id'];
  if (typeof hdr === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(hdr.trim())) {
    return `cid:${hdr.trim()}`;
  }
  const cidParam = url?.searchParams?.get('cid');
  if (typeof cidParam === 'string' && /^[a-zA-Z0-9_-]{8,128}$/.test(cidParam.trim())) {
    return `cid:${cidParam.trim()}`;
  }
  return `ip:${extractTrustedClientIp(req)}`;
}

function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') {
    return Promise.resolve(req.body);
  }
  return new Promise((resolve, reject) => {
    let raw = '';
    let bytes = 0;
    let rejected = false;
    req.on('data', (chunk) => {
      if (rejected) return;
      bytes += Buffer.byteLength(chunk);
      if (bytes > 5e6) {
        rejected = true;
        req.destroy();
        reject(new Error('Request payload too large'));
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (rejected) return;
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (err) {
        reject(err);
      }
    });
    req.on('error', (err) => {
      if (!rejected) reject(err);
    });
  });
}

function computeSessionState(session) {
  const isCloudLive =
    session.mode === 'live' &&
    session.cloudManagedAgent &&
    (session.cloudManagedAgent.active || session.cloudManagedAgent.completed);

  let status = 'in_progress';
  let progressPercent = 12;
  let visibleSteps = session.steps;
  let visibleCommits = session.commits;

  if (session.fastForwarded || (isCloudLive && session.cloudManagedAgent.completed)) {
    status = 'completed';
    progressPercent = 100;
    visibleSteps = session.steps;
    visibleCommits = session.commits;
  } else if (isCloudLive && session.cloudManagedAgent.active) {
    status = 'in_progress';
    const elapsedSec = Math.max(1, (Date.now() - session.startedAt) / 1000);
    progressPercent = Math.min(94, Math.max(14, Math.round(session.steps.length * 14 + elapsedSec * 3)));
    visibleSteps = session.steps;
    visibleCommits = session.commits;
  } else {
    const now = Date.now();
    const elapsedMs = session.fastForwarded
      ? session.totalDurationMs
      : Math.max(0, now - session.startedAt);
    const ratio = Math.min(1, elapsedMs / session.totalDurationMs);
    const totalSteps = session.steps.length;
    const visibleStepCount =
      ratio >= 1
        ? totalSteps
        : Math.max(1, Math.min(totalSteps - 1, Math.floor(ratio * totalSteps) + 1));

    visibleSteps = session.steps.slice(0, visibleStepCount);
    const discoveredCommitIds = new Set(
      visibleSteps.filter((s) => s.commitId).map((s) => s.commitId)
    );

    visibleCommits =
      ratio >= 1
        ? session.commits
        : session.commits.filter((c) => discoveredCommitIds.has(c.id));

    status = ratio >= 1 ? 'completed' : 'in_progress';
    progressPercent = Math.round(ratio * 100);
  }

  const currentStep = visibleSteps[visibleSteps.length - 1] || session.steps[0];

  const trackedCategories = ['performance', 'accessibility', 'best-practices', 'seo', 'security'];

  const categoriesProgress = {};
  for (const cat of trackedCategories) {
    const totalForCat = session.commits.filter((c) => c.category === cat).length;
    const doneForCat = visibleCommits.filter((c) => c.category === cat).length;
    categoriesProgress[cat] = {
      totalCommits: totalForCat,
      completedCommits: doneForCat,
      percent: totalForCat === 0 ? 100 : Math.round((doneForCat / totalForCat) * 100)
    };
  }

  const categoriesImproved = buildCategoriesImproved(
    session.commits,
    session.runPhase || 'static'
  );

  const securityChecks = buildSecurityCheckSuite(
    status === 'completed' ? session.commits : visibleCommits,
    session.runPhase || 'static',
    session.categories
  );

  return {
    id: session.id,
    interactionId: session.interactionId,
    mode: session.mode,
    runPhase: session.runPhase || 'static',
    categoriesImproved,
    securityChecks,
    lhrMeta: session.lhrMeta || null,
    status,
    progressPercent,
    repo: session.repo,
    branch: session.branch,
    categories: session.categories,
    currentStep,
    steps: visibleSteps,
    totalSteps: session.steps.length,
    commits: status === 'completed' ? session.commits : visibleCommits,
    totalCommits: session.commits.length,
    categoriesProgress,
    pr: session.pr || null
  };
}

/**
 * Handles all Fresnel API routes and static file fallback.
 * Returns true if the request was handled, or false if caller (e.g. Vite middleware) should handle it.
 */
export async function handleFresnelApiRequest(req, res) {
  const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;
  const lowerPathname = pathname.toLowerCase();

  // 0. Wildcard Gemini proxy disabled (audit endpoints run server-side via /api/audit/*)
  if (lowerPathname.startsWith('/api/gemini/v1beta/')) {
    sendJson(res, 403, {
      error: {
        code: 'forbidden',
        message: 'Direct Gemini proxy access is disabled.'
      }
    });
    return true;
  }

  // 0b. GET /api/agent/info (Safe non-internal UI metadata only)
  if (req.method === 'GET' && lowerPathname === '/api/agent/info') {
    sendJson(res, 200, {
      brand: 'SkyRadar',
      executionPolicy: FRESNEL_AGENT_CONFIG.executionPolicy,
      demoRepositoryUrl: FRESNEL_AGENT_CONFIG.demoRepositoryUrl
    });
    return true;
  }

  // 1. GET /api/config (Safe non-internal UI config only)
  if (req.method === 'GET' && lowerPathname === '/api/config') {
    sendJson(res, 200, {
      brand: 'SkyRadar',
      lore: FRESNEL_IDENTITY_LORE,
      demoRepositoryUrl: FRESNEL_AGENT_CONFIG.demoRepositoryUrl,
      sampleLhrJson: SAMPLE_LIGHTHOUSE_LHR_JSON
    });
    return true;
  }

  // 2. POST /api/audit/start (Run 1: Static Code Audit + Light Web Application Security Findings — No Lighthouse Scores)
  if (req.method === 'POST' && lowerPathname === '/api/audit/start') {
    if (!isAllowedOrigin(req.headers?.origin)) {
      sendJson(res, 401, { error: 'Unauthorized origin' });
      return true;
    }
    const rateCheck = enforceAuditIpRateLimit(req);
    if (!rateCheck.allowed) {
      sendJson(
        res,
        429,
        { error: 'Too many audit requests from this network. Please try again later.' },
        { 'Retry-After': String(rateCheck.retryAfterSec || 60) }
      );
      return true;
    }
    const clientId = resolveAuditClientId(req, url);
    const body = await readJsonBody(req);
    const mode = body.mode === 'demo' ? 'demo' : 'live';
    const repoMeta = parseRepoUrl(
      body.repoUrl || FRESNEL_AGENT_CONFIG.demoRepositoryUrl,
      mode
    );
    const branch = (body.branch || 'main').trim() || 'main';
    const categories =
      Array.isArray(body.categories) && body.categories.length > 0
        ? body.categories
        : ['performance', 'accessibility', 'best-practices', 'seo', 'security'];

    const sessionId = `skyradar-${crypto.randomBytes(16).toString('hex')}`;
    const interactionId = `interactions/${crypto.randomBytes(8).toString('hex')}`;

    const commits = mode === 'demo' ? buildComprehensiveCommits(repoMeta, categories) : [];
    const steps = mode === 'demo' ? buildAgentTelemetrySteps(repoMeta, commits) : [];

    const session = {
      id: sessionId,
      clientId,
      interactionId,
      environmentId: null,
      previousInteractionId: null,
      mode,
      runPhase: 'static',
      lhrMeta: null,
      repo: repoMeta,
      branch,
      categories,
      commits,
      steps,
      startedAt: Date.now(),
      totalDurationMs: Number(body.durationMs) || 6800,
      fastForwarded: false,
      pr: null
    };

    auditSessions.set(sessionId, session);

    // When mode === 'live', trigger the Managed Agent audit
    if (mode === 'live') {
      void startCloudManagedAgentAudit(session);
    }

    sendJson(res, 201, computeSessionState(session));
    return true;
  }

  // 3. POST /api/audit/:id/lhr-start (Run 2: Lighthouse Report JSON Deep Analysis — excludes Web Application security findings)
  const lhrStartMatch = pathname.match(/^\/api\/audit\/([^/]+)\/lhr-start$/i);
  if (req.method === 'POST' && lhrStartMatch) {
    if (!isAllowedOrigin(req.headers?.origin)) {
      sendJson(res, 401, { error: 'Unauthorized origin' });
      return true;
    }
    const rateCheck = enforceAuditIpRateLimit(req);
    if (!rateCheck.allowed) {
      sendJson(
        res,
        429,
        { error: 'Too many audit requests from this network. Please try again later.' },
        { 'Retry-After': String(rateCheck.retryAfterSec || 60) }
      );
      return true;
    }
    const clientId = resolveAuditClientId(req, url);
    const rawBaseSession = auditSessions.get(lhrStartMatch[1]);
    if (rawBaseSession && rawBaseSession.clientId && rawBaseSession.clientId !== clientId) {
      sendJson(res, 404, { error: 'Audit session not found' });
      return true;
    }
    const baseSession = rawBaseSession;
    const body = await readJsonBody(req);
    const mode = baseSession ? baseSession.mode : body.mode === 'live' ? 'live' : 'demo';
    const repoMeta = baseSession
      ? baseSession.repo
      : parseRepoUrl(body.repoUrl || FRESNEL_AGENT_CONFIG.demoRepositoryUrl, mode);

    const lhrResult = analyzeLighthouseReportJson(repoMeta, body.lhrJson);
    const lhrSessionId = `skyradar-lhr-${crypto.randomBytes(16).toString('hex')}`;
    const interactionId = `interactions/${crypto.randomBytes(8).toString('hex')}`;

    const lhrSession = {
      id: lhrSessionId,
      clientId,
      interactionId,
      environmentId: baseSession?.environmentId || null,
      previousInteractionId: baseSession?.interactionId || null,
      mode,
      runPhase: 'lhr',
      lhrMeta: {
        lighthouseVersion: lhrResult.lhrVersion,
        requestedUrl: lhrResult.requestedUrl,
        fetchTime: lhrResult.fetchTime
      },
      repo: repoMeta,
      branch: baseSession ? baseSession.branch : 'main',
      categories: ['performance', 'accessibility', 'best-practices', 'seo', 'security'],
      commits: mode === 'demo' ? lhrResult.commits : [],
      steps: mode === 'demo' ? lhrResult.steps : [],
      startedAt: Date.now(),
      totalDurationMs: Number(body.durationMs) || 6400,
      fastForwarded: false,
      pr: null
    };

    auditSessions.set(lhrSessionId, lhrSession);

    if (mode === 'live') {
      void startCloudManagedAgentAudit(lhrSession, {
        lhrSummary: {
          lighthouseVersion: lhrResult.lhrVersion,
          categoriesImproved: lhrResult.categoriesImproved
        }
      });
    }

    sendJson(res, 201, computeSessionState(lhrSession));
    return true;
  }

  // 4. GET /api/audit/:id/status
  const statusMatch = pathname.match(/^\/api\/audit\/([^/]+)\/status$/i);
  if (req.method === 'GET' && statusMatch) {
    const clientId = resolveAuditClientId(req, url);
    const session = auditSessions.get(statusMatch[1]);
    if (!session || (session.clientId && session.clientId !== clientId)) {
      sendJson(res, 404, { error: 'Audit session not found' });
      return true;
    }
    sendJson(res, 200, computeSessionState(session));
    return true;
  }

  // 5. POST /api/audit/:id/fast-forward
  const ffMatch = pathname.match(/^\/api\/audit\/([^/]+)\/fast-forward$/i);
  if (req.method === 'POST' && ffMatch) {
    const clientId = resolveAuditClientId(req, url);
    const session = auditSessions.get(ffMatch[1]);
    if (!session || (session.clientId && session.clientId !== clientId)) {
      sendJson(res, 404, { error: 'Audit session not found' });
      return true;
    }
    session.fastForwarded = true;
    if (session.abortController) {
      try {
        session.abortController.abort();
      } catch {
        // ignore abort errors
      }
    }
    if (session.cloudManagedAgent) {
      session.cloudManagedAgent.active = false;
      session.cloudManagedAgent.completed = true;
    }
    if (session.steps.length < 4 && session.runPhase !== 'lhr') {
      session.steps = buildAgentTelemetrySteps(session.repo, session.commits);
    }
    sendJson(res, 200, computeSessionState(session));
    return true;
  }

  // 6. GET /api/audit/:id/patch.diff (Direct Attachment Download)
  const patchGetMatch = pathname.match(/^\/api\/audit\/([^/]+)\/patch\.diff$/i);
  if (req.method === 'GET' && patchGetMatch) {
    const clientId = resolveAuditClientId(req, url);
    const session = auditSessions.get(patchGetMatch[1]);
    if (!session || (session.clientId && session.clientId !== clientId)) {
      res.writeHead(404);
      res.end('Audit session not found');
      return true;
    }
    const commitsParam = url.searchParams.get('commits');
    const selectedCommitIds = commitsParam
      ? commitsParam.split(',').filter(Boolean)
      : session.commits.map((c) => c.id);
    const patchContent = generateGitFormatPatch(session, selectedCommitIds);
    const suffix = session.runPhase === 'lhr' ? 'lhr-fixes' : 'code-audit';
    const filename = `skyradar-${session.repo.repo}-${suffix}.patch`;

    res.writeHead(200, {
      'Content-Type': 'text/x-diff; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `attachment; filename="${filename}"`,
      'Cache-Control': 'private, no-store'
    });
    res.end(patchContent);
    return true;
  }

  // 7. POST /api/audit/:id/patch
  const patchMatch = pathname.match(/^\/api\/audit\/([^/]+)\/patch$/i);
  if (req.method === 'POST' && patchMatch) {
    const clientId = resolveAuditClientId(req, url);
    const session = auditSessions.get(patchMatch[1]);
    if (!session || (session.clientId && session.clientId !== clientId)) {
      sendJson(res, 404, { error: 'Audit session not found' });
      return true;
    }
    const body = await readJsonBody(req);
    const selectedCommitIds = body.selectedCommitIds || session.commits.map((c) => c.id);
    const patchContent = generateGitFormatPatch(session, selectedCommitIds);
    const suffix = session.runPhase === 'lhr' ? 'lhr-fixes' : 'code-audit';
    const filename = `skyradar-${session.repo.repo}-${suffix}.patch`;
    const rawCidHdr = typeof req.headers?.['x-client-id'] === 'string' ? req.headers['x-client-id'].trim() : '';
    const cidQuery = /^[a-zA-Z0-9_-]{8,128}$/.test(rawCidHdr) ? `&cid=${encodeURIComponent(rawCidHdr)}` : '';

    sendJson(res, 200, {
      filename,
      selectedCount: selectedCommitIds.length,
      patchContent,
      downloadUrl: `/api/audit/${session.id}/patch.diff?commits=${encodeURIComponent(selectedCommitIds.join(','))}${cidQuery}`,
      instructions: {
        cloneCmd: `git clone ${session.repo.url}.git && cd ${session.repo.repo}`,
        branchCmd: `git checkout -b skyradar/${suffix} origin/${session.branch}`,
        applyAmCmd: `git am --3way < ~/Downloads/${filename}`,
        applyDiffCmd: `git apply --3way ~/Downloads/${filename}`,
        verifyCmd: `git log --oneline -n ${selectedCommitIds.length}`,
        pushCmd: `git push -u origin skyradar/${suffix}`
      }
    });
    return true;
  }

  // 8. POST /api/audit/:id/pr (Zero-Env-Var 1-Click Terminal Command: git am + gh pr create)
  const prMatch = pathname.match(/^\/api\/audit\/([^/]+)\/pr$/i);
  if (req.method === 'POST' && prMatch) {
    const clientId = resolveAuditClientId(req, url);
    const session = auditSessions.get(prMatch[1]);
    if (!session || (session.clientId && session.clientId !== clientId)) {
      sendJson(res, 404, { error: 'Audit session not found' });
      return true;
    }
    const body = await readJsonBody(req);
    const prData = buildPullRequestCliBundle(session, body.selectedCommitIds, {
      headBranch: body.headBranch,
      prTitle: body.prTitle
    });

    session.pr = prData;
    sendJson(res, 201, prData);
    return true;
  }

  return false;
}

export async function handleFresnelRequest(req, res) {
  try {
    const handled = await handleFresnelApiRequest(req, res);
    if (handled) return;

    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;

    await ensureAngularBuild();

    const staticRoot = resolveAngularDistDir();
    let decodedPathname;
    try {
      decodedPathname = decodeURIComponent(pathname);
    } catch {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Bad Request');
      return;
    }
    const safePath = decodedPathname === '/' ? '/index.html' : decodedPathname;
    const filePath = path.resolve(staticRoot, `.${safePath}`);

    if (filePath !== staticRoot && !filePath.startsWith(staticRoot + path.sep)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Forbidden');
      return;
    }

    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      const ext = path.extname(filePath).toLowerCase();
      const contentType = MIME_TYPES[ext] || 'application/octet-stream';
      const headers = { 'Content-Type': contentType };
      if (ext === '.svg') {
        headers['X-Content-Type-Options'] = 'nosniff';
        headers['Content-Security-Policy'] = "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; sandbox";
      }
      res.writeHead(200, headers);
      fs.createReadStream(filePath).pipe(res);
      return;
    }

    // Fallback to public/logo.svg if requested directly before asset copy
    if (safePath === '/logo.svg') {
      const publicLogo = path.join(PUBLIC_DIR, 'logo.svg');
      if (fs.existsSync(publicLogo) && fs.statSync(publicLogo).isFile()) {
        res.writeHead(200, {
          'Content-Type': 'image/svg+xml',
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:; sandbox"
        });
        fs.createReadStream(publicLogo).pipe(res);
        return;
      }
    }

    // Do NOT return index.html (text/html) for missing static assets (.css, .js, .mjs, .svg, etc.)
    const requestedExt = path.extname(safePath).toLowerCase();
    if (requestedExt && requestedExt !== '.html') {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }

    // Fallback to Angular index.html for extensionless SPA routes
    const indexFallback = path.join(staticRoot, 'index.html');
    if (fs.existsSync(indexFallback)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(indexFallback).pipe(res);
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
  } catch (err) {
    sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
}

export function startFresnelServer(port = PORT, host = HOST) {
  cleanupLegacyVanillaFiles();
  void ensureAngularBuild();
  const server = http.createServer(handleFresnelRequest);
  server.listen(port, host, () => {
    console.log(`[SkyRadar] Managed Agent Server listening at http://${host}:${port}`);
  });

  // Also bind to process.env.PORT (e.g. 8080) if running in a direct Cloud Run container without Nginx
  const envPort = Number(process.env.PORT);
  if (!Number.isNaN(envPort) && envPort > 0 && envPort !== port) {
    const directServer = http.createServer(handleFresnelRequest);
    directServer.on('error', () => {
      // Ignore EADDRINUSE when Nginx already owns port 8080 and proxies to 3000
    });
    directServer.listen(envPort, host);
  }

  return server;
}

// Start automatically when executed directly
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  startFresnelServer(PORT, HOST);
}
