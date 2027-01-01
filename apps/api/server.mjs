import { createHmac } from 'node:crypto';
import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './src/config.mjs';
import { createDatabase, recordAudit } from './src/db/database.mjs';
import { createAuthService, AuthError } from './src/modules/auth/service.mjs';
import { createMarketplaceService } from './src/modules/marketplace/service.mjs';
import { createBookingService } from './src/modules/booking/service.mjs';
import { createAdminService } from './src/modules/admin/service.mjs';
import { createAttachmentService } from './src/modules/attachments/service.mjs';
import { createCallService, createPhoneVerificationService, createWebhookCallBridge } from './src/modules/calls/service.mjs';
import { createWorkerProtectionService } from './src/modules/worker-protection/service.mjs';
import { createTravelService } from './src/modules/travel/service.mjs';
import { createRevenueService } from './src/modules/revenue/service.mjs';
import { createPoolingService } from './src/modules/pooling/service.mjs';
import { createPlatformOperationsService } from './src/modules/platform-operations/service.mjs';
import { createContentRightsService } from './src/modules/content-rights/service.mjs';
import { createRegionalPreferencesService, getGlobalizationCapabilities, listSupportedCurrencies } from './src/modules/global-markets/regional-preferences.mjs';
import { AIServiceError, createAIService } from './src/modules/ai/assistant.mjs';
import { classifyNeed } from './src/modules/universal-needs/service.mjs';
import {
  createPersistentNeed,
  getNeedById,
  listCustomerNeeds,
  createPersistentCase,
  getCaseById,
  addPersistentAssignment,
  transitionPersistentCase,
  listAuditEvents,
} from './src/modules/universal-needs/repository.mjs';

const thisDir = path.dirname(fileURLToPath(import.meta.url));
const WEB_ROOT = path.resolve(thisDir, '../web/public');
const now = () => new Date().toISOString();
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon' };

function parseCookies(header = '') {
  return Object.fromEntries(header.split(';').map((part) => part.trim()).filter(Boolean).map((part) => {
    const index = part.indexOf('=');
    if (index < 0) return [part, ''];
    try { return [part.slice(0, index), decodeURIComponent(part.slice(index + 1))]; }
    catch { return [part.slice(0, index), '']; } // A malformed cookie is invalid, not a server error.
  }));
}

async function readJson(req, maxBytes = 1024 * 1024) {
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > maxBytes) throw new AuthError('Request body is too large.', 413);
    chunks.push(chunk);
  }
  if (!length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new AuthError('Request body must be valid JSON.'); }
}

async function readBinary(req, maxBytes) {
  const declared = Number(req.headers['content-length'] ?? 0);
  if (declared > maxBytes) throw new AuthError('File is larger than the allowed upload limit.', 413);
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > maxBytes) throw new AuthError('File is larger than the allowed upload limit.', 413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

function parseSingleByteRange(header, size) {
  if (!header) return null;
  const match = String(header).match(/^bytes=(\d*)-(\d*)$/);
  if (!match) return { invalid: true };
  let start; let end;
  if (match[1] === '') {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, size - suffix); end = size - 1;
  } else {
    start = Number(match[1]); end = match[2] === '' ? size - 1 : Number(match[2]);
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= size) return { invalid: true };
  return { start, end: Math.min(end, size - 1) };
}

function json(res, status, payload, headers = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
  res.end(JSON.stringify(payload));
}

function setSessionCookie(res, token, config) {
  const parts = [`useme_session=${encodeURIComponent(token)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${config.sessionDays * 86400}`];
  if (config.cookieSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(res, config) {
  const parts = ['useme_session=', 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=0'];
  if (config.cookieSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

function requireAuth(ctx) {
  if (!ctx.auth) throw new AuthError('Authentication is required.', 401);
  return ctx.auth;
}

function requireRole(ctx, role) {
  const auth = requireAuth(ctx);
  const exists = ctx.db.prepare('SELECT 1 FROM user_roles WHERE user_id = ? AND role = ?').get(auth.userId, role);
  if (!exists) throw new AuthError(`The ${role} capability is required.`, 403);
  return auth;
}

export function createApp(overrides = {}) {
  const config = loadConfig(overrides);
  if (config.nodeEnv === 'production' && (!config.sensitiveDataKey || config.sensitiveDataKey === 'DEVELOPMENT-ONLY-KEY-CHANGE-BEFORE-PRODUCTION')) throw new Error('SENSITIVE_DATA_KEY must be configured with a production secret before starting USEME in production.');
  const db = createDatabase(config.dbPath);
  const auth = createAuthService(db, config);
  const marketplace = createMarketplaceService(db);
  const bookings = createBookingService(db);
  const admin = createAdminService(db);
  const attachments = createAttachmentService(db, config.uploadDir, config);
  const callProvider = overrides.callProvider ?? createWebhookCallBridge(config, overrides.fetchImpl ?? globalThis.fetch);
  const calls = createCallService(db, callProvider, config);
  const phoneVerification = createPhoneVerificationService(db, callProvider);
  const workerProtection = createWorkerProtectionService(db, { sensitiveDataKey: config.sensitiveDataKey });
  const travel = createTravelService(db);
  const revenue = createRevenueService(db);
  const pooling = createPoolingService(db, { sensitiveDataKey: config.sensitiveDataKey });
  const platformOps = createPlatformOperationsService(db, { sensitiveDataKey: config.sensitiveDataKey });
  const contentRights = createContentRightsService(db, { sensitiveDataKey: config.sensitiveDataKey });
  const regionalPreferences = createRegionalPreferencesService(db);
  const aiAssistant = createAIService(config, overrides.aiFetchImpl ?? globalThis.fetch);
  auth.bootstrapAdmin();
  const loginAttempts = new Map();
  const contentRightsAttempts = new Map();
  const aiAttempts = new Map();

  function consumeAuthAttempt(key, limit, windowMs = 60_000) {
    const timestamp = Date.now();
    const bucket = loginAttempts.get(key) ?? { count: 0, reset: timestamp + windowMs };
    if (timestamp > bucket.reset) { bucket.count = 0; bucket.reset = timestamp + windowMs; }
    bucket.count += 1;
    loginAttempts.set(key, bucket);
    return bucket.count <= limit;
  }

  const server = http.createServer({ maxHeaderSize: 16 * 1024 }, async (req, res) => {
    const method = req.method ?? 'GET';
    const ip = req.socket.remoteAddress ?? 'unknown';
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self)');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    if (config.cookieSecure) res.setHeader('Strict-Transport-Security', 'max-age=63072000; includeSubDomains');
    res.setHeader('Content-Security-Policy', "default-src 'self'; img-src 'self' data: blob:; media-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'");

    let requestUrl;
    let pathname;
    try {
      const requestTarget = req.url ?? '/';
      // Accept origin-form targets only. Never use the untrusted Host header as a URL base.
      if (!requestTarget.startsWith('/') || requestTarget.startsWith('//')) throw new Error('Unsupported request target.');
      requestUrl = new URL(requestTarget, 'http://useme.invalid');
      if (requestUrl.origin !== 'http://useme.invalid') throw new Error('Invalid request origin.');
      pathname = decodeURIComponent(requestUrl.pathname);
      if (pathname.includes(String.fromCharCode(0)) || pathname.includes(String.fromCharCode(92))) throw new Error('Invalid request path.');
    } catch {
      return json(res, 400, { error: 'Invalid request target.' });
    }

    try {
      // Public probes expose only service status, not environment or database details.
      if (method === 'GET' && pathname === '/healthz') {
        return json(res, 200, { status: 'ok', service: 'useme-api', timestamp: now() });
      }
      if (method === 'GET' && (pathname === '/readyz' || pathname === '/api/health')) {
        try {
          db.prepare('SELECT 1 AS ready').get();
          return json(res, 200, { status: 'ok', service: 'useme-api', timestamp: now() });
        } catch {
          return json(res, 503, { status: 'unavailable', service: 'useme-api' });
        }
      }
      if (pathname.startsWith('/api/')) {
        if (method === 'POST' && pathname === '/api/webhooks/telephony') {
          const rawBody = await readBinary(req, 64 * 1024);
          return json(res, 200, calls.applyProviderEvent(rawBody, req.headers['x-useme-signature']));
        }
        const nativeAuthRoute = method === 'POST' && [
          '/api/auth/native/register', '/api/auth/native/login', '/api/auth/native/refresh'
        ].includes(pathname);
        const bearerRequest = String(req.headers.authorization ?? '').startsWith('Bearer ');
        if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
          && req.headers['x-useme-client'] !== 'web'
          && !bearerRequest && !nativeAuthRoute) {
          throw new AuthError('Missing same-origin request token or native bearer credential.', 403);
        }
        if (method === 'POST' && pathname === '/api/content-rights/reports') {
          const bucket = contentRightsAttempts.get(ip) ?? { count: 0, resetAt: Date.now() + 60 * 60_000 };
          if (Date.now() > bucket.resetAt) { bucket.count = 0; bucket.resetAt = Date.now() + 60 * 60_000; }
          bucket.count += 1; contentRightsAttempts.set(ip, bucket);
          if (bucket.count > 5) throw new AuthError('Too many intellectual-property reports from this connection. Please contact support if this is urgent.', 429);
          const sourceIpHash = createHmac('sha256', config.sensitiveDataKey).update(ip).digest('hex');
          return json(res, 201, { report: contentRights.submitReport(await readJson(req, 16 * 1024), sourceIpHash) });
        }
        const token = parseCookies(req.headers.cookie).useme_session
          ?? (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.slice(7) : null);
        const session = auth.authenticate(token);
        const ctx = { db, auth: session, params: {}, query: requestUrl.searchParams };
        const route = async (status, handler) => {
          const payload = await handler();
          json(res, status, payload);
        };

        if (method === 'GET' && pathname === '/api/global-markets/capabilities') {
          return json(res, 200, { capabilities: { ...getGlobalizationCapabilities(), aiAssistant: aiAssistant.capabilities() } });
        }
        if (method === 'GET' && pathname === '/api/global-markets/currencies') {
          try {
            const locale = requestUrl.searchParams.get('locale') || 'en-IN';
            return json(res, 200, {
              locale,
              currencies: listSupportedCurrencies(locale),
              exchangeRates: { configured: false, provider: 'UNCONFIGURED' }
            });
          } catch (error) {
            throw new AuthError(error.message, 400);
          }
        }

        if (method === 'POST' && pathname === '/api/auth/native/register') {
          if (!consumeAuthAttempt(`native-register:${ip}`, 6, 60_000)) {
            throw new AuthError('Too many registration attempts. Try again shortly.', 429);
          }
          const result = auth.registerNative(await readJson(req, 16 * 1024), {
            userAgent: req.headers['user-agent'], ip
          });
          return json(res, 201, result);
        }
        if (method === 'POST' && pathname === '/api/auth/native/login') {
          if (!consumeAuthAttempt(`native-login:${ip}`, 10, 60_000)) {
            throw new AuthError('Too many sign-in attempts. Try again shortly.', 429);
          }
          const result = auth.loginNative(await readJson(req, 16 * 1024), {
            userAgent: req.headers['user-agent'], ip
          });
          return json(res, 200, result);
        }
        if (method === 'POST' && pathname === '/api/auth/native/refresh') {
          if (!consumeAuthAttempt(`native-refresh:${ip}`, 30, 5 * 60_000)) {
            throw new AuthError('Too many refresh attempts. Sign in again.', 429);
          }
          const body = await readJson(req, 8 * 1024);
          const tokens = auth.refreshNative(body.refreshToken, {
            userAgent: req.headers['user-agent'], ip
          });
          if (!tokens || tokens.replayDetected) {
            throw new AuthError('The mobile session is no longer valid. Sign in again.', 401);
          }
          return json(res, 200, { tokens });
        }

        if (method === 'POST' && pathname === '/api/auth/register') {
          const attempts = loginAttempts.get(`register:${ip}`) ?? { count: 0, reset: Date.now() + 60_000 };
          if (Date.now() > attempts.reset) { attempts.count = 0; attempts.reset = Date.now() + 60_000; }
          attempts.count += 1; loginAttempts.set(`register:${ip}`, attempts);
          if (attempts.count > 8) throw new AuthError('Too many registration attempts. Try again shortly.', 429);
          const body = await readJson(req);
          const result = auth.createAccount(body);
          setSessionCookie(res, result.token, config);
          return json(res, 201, { user: result.user });
        }
        if (method === 'POST' && pathname === '/api/auth/login') {
          const attempts = loginAttempts.get(`login:${ip}`) ?? { count: 0, reset: Date.now() + 60_000 };
          if (Date.now() > attempts.reset) { attempts.count = 0; attempts.reset = Date.now() + 60_000; }
          attempts.count += 1; loginAttempts.set(`login:${ip}`, attempts);
          if (attempts.count > 12) throw new AuthError('Too many sign-in attempts. Try again shortly.', 429);
          const result = auth.login(await readJson(req), { userAgent: req.headers['user-agent'], ip });
          setSessionCookie(res, result.token, config);
          return json(res, 200, { user: result.user });
        }
        if (method === 'POST' && pathname === '/api/auth/native/logout') {
          const current = requireAuth(ctx);
          auth.logout(current.sessionId);
          return json(res, 200, { success: true });
        }
        if (method === 'POST' && pathname === '/api/auth/logout') {
          auth.logout(session?.sessionId);
          clearSessionCookie(res, config);
          return json(res, 200, { success: true });
        }
        if (method === 'POST' && pathname === '/api/ai/assist') {
          const current = requireAuth(ctx);
          if (!aiAssistant.capabilities().configured) {
            throw new AuthError('USEME AI is not configured. No AI request was sent.', 503);
          }
          const bucket = aiAttempts.get(current.userId) ?? { count: 0, resetAt: Date.now() + 10 * 60_000 };
          if (Date.now() > bucket.resetAt) { bucket.count = 0; bucket.resetAt = Date.now() + 10 * 60_000; }
          bucket.count += 1;
          aiAttempts.set(current.userId, bucket);
          if (bucket.count > 10) throw new AuthError('AI assistance rate limit reached. Try again later.', 429);
          const body = await readJson(req, 16 * 1024);
          if (body.aiProcessingConsent !== true) {
            throw new AuthError('Explicit AI-processing consent is required for each request.', 400);
          }
          const task = String(body.task ?? '').toUpperCase();
          // Append the user's explicit, per-request consent before sending text to the provider.
          platformOps.setConsent(current.userId, 'AI_ASSISTANCE', {
            granted: true,
            noticeVersion: '2027-01'
          });
          let assistance;
          try {
            assistance = await aiAssistant.assist({
              task,
              text: body.text,
              targetLanguage: body.targetLanguage,
              consent: true
            });
          } catch (error) {
            if (error instanceof AIServiceError) throw new AuthError(error.message, error.status);
            throw error;
          }
          recordAudit(db, {
            actorUserId: current.userId,
            action: 'AI_ASSISTANCE_COMPLETED',
            resourceType: 'ai_assistance',
            resourceId: assistance.responseId,
            metadata: { task: assistance.task, targetLanguage: assistance.targetLanguage, model: assistance.model, outputLength: assistance.outputText.length }
          });
          return json(res, 200, { assistance });
        }
        if (method === 'GET' && pathname === '/api/me') {
          const current = requireAuth(ctx);
          return json(res, 200, { user: auth.getPublicUser(current.userId) });
        }
        if (method === 'GET' && pathname === '/api/me/preferences') {
          const current = requireAuth(ctx);
          return json(res, 200, { preferences: regionalPreferences.getForUser(current.userId) });
        }
        if (method === 'PATCH' && pathname === '/api/me/preferences') {
          const current = requireAuth(ctx);
          let preferences;
          try {
            preferences = regionalPreferences.updateForUser(current.userId, await readJson(req, 16 * 1024));
          } catch (error) {
            if (error instanceof TypeError) throw new AuthError(error.message, 400);
            throw error;
          }
          recordAudit(db, {
            actorUserId: current.userId,
            action: 'REGIONAL_PREFERENCES_UPDATED',
            resourceType: 'user',
            resourceId: current.userId,
            metadata: { countryCode: preferences.countryCode, currency: preferences.currency, locale: preferences.locale, timeZone: preferences.timeZone }
          });
          return json(res, 200, { preferences });
        }

        const rightsStatusMatch = pathname.match(/^\/api\/content-rights\/reports\/([A-Z0-9-]+)$/i);
        if (method === 'GET' && rightsStatusMatch) return json(res, 200, { report: contentRights.publicStatus(rightsStatusMatch[1]) });
        if (method === 'POST' && pathname === '/api/me/phone-verification/start') {
          const current = requireAuth(ctx);
          const body = await readJson(req);
          return json(res, 202, { challenge: await phoneVerification.start(current.userId, body.phone) });
        }
        if (method === 'POST' && pathname === '/api/me/phone-verification/confirm') {
          const current = requireAuth(ctx);
          const body = await readJson(req);
          return json(res, 200, { phone: await phoneVerification.confirm(current.userId, String(body.challengeId ?? ''), body.code) });
        }
        if (method === 'POST' && pathname === '/api/me/roles') {
          const current = requireAuth(ctx);
          const body = await readJson(req);
          return json(res, 200, { user: auth.addRole(current.userId, String(body.role ?? ''), body) });
        }
        if (method === 'POST' && pathname === '/api/me/active-role') {
          const current = requireAuth(ctx);
          const body = await readJson(req);
          return json(res, 200, { user: auth.switchRole(current.userId, String(body.role ?? '')) });
        }
        if (method === 'GET' && pathname === '/api/worker-protection/options') {
          return json(res, 200, { options: workerProtection.listOptions() });
        }
        if (method === 'GET' && pathname === '/api/worker-protection/me') {
          const current = requireRole(ctx, 'worker');
          return json(res, 200, workerProtection.getForWorker(current.userId));
        }
        if (method === 'POST' && pathname === '/api/worker-protection/interests') {
          const current = requireRole(ctx, 'worker');
          return json(res, 202, { interest: workerProtection.expressInterest(current.userId, await readJson(req)) });
        }
        if (method === 'POST' && pathname === '/api/worker-protection/incidents') {
          const current = requireRole(ctx, 'worker');
          return json(res, 201, { incident: workerProtection.reportIncident(current.userId, await readJson(req)) });
        }
        let protectionMatch = pathname.match(/^\/api\/worker-protection\/incidents\/([a-f0-9-]+)\/claim-help$/i);
        if (method === 'POST' && protectionMatch) {
          const current = requireRole(ctx, 'worker');
          return json(res, 202, { supportCase: workerProtection.requestClaimSupport(current.userId, protectionMatch[1], await readJson(req)) });
        }
        // Cross-division trust, partners, support, safety, privacy, warranty and finance operations.
        if (method === 'GET' && pathname === '/api/partners') {
          return json(res, 200, { partners: platformOps.listPublicPartners({ division: requestUrl.searchParams.get('division'), regionCode: requestUrl.searchParams.get('region') }) });
        }
        if (method === 'POST' && pathname === '/api/partners/apply') {
          const current = requireRole(ctx, 'business');
          return json(res, 202, { partner: platformOps.applyPartner(current.userId, await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/partners/me') {
          const current = requireAuth(ctx);
          return json(res, 200, { partner: platformOps.getMyPartner(current.userId) });
        }
        if (method === 'POST' && pathname === '/api/trust/verifications') {
          const current = requireAuth(ctx);
          return json(res, 202, { verification: platformOps.requestVerification(current.userId, await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/trust/verifications/me') {
          const current = requireAuth(ctx);
          return json(res, 200, { verifications: platformOps.listMyVerifications(current.userId) });
        }
        if (method === 'POST' && pathname === '/api/support/cases') {
          const current = requireAuth(ctx);
          return json(res, 201, { supportCase: platformOps.createSupportCase(current.userId, await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/support/cases') {
          const current = requireAuth(ctx);
          return json(res, 200, { supportCases: platformOps.listMySupportCases(current.userId) });
        }
        let supportMessageMatch = pathname.match(/^\/api\/support\/cases\/([a-f0-9-]+)\/messages$/i);
        if (method === 'POST' && supportMessageMatch) {
          const current = requireAuth(ctx);
          return json(res, 201, { supportCase: platformOps.addSupportMessage(current.userId, supportMessageMatch[1], await readJson(req)) });
        }
        if (method === 'POST' && pathname === '/api/safety/incidents') {
          const current = requireAuth(ctx);
          return json(res, 201, { incident: platformOps.createSafetyIncident(current.userId, await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/safety/incidents') {
          const current = requireAuth(ctx);
          return json(res, 200, { incidents: platformOps.listMySafetyIncidents(current.userId) });
        }
        if (method === 'GET' && pathname === '/api/privacy/consents') {
          const current = requireAuth(ctx);
          return json(res, 200, { consents: platformOps.listConsents(current.userId) });
        }
        let consentMatch = pathname.match(/^\/api\/privacy\/consents\/([A-Z_]+)$/i);
        if (method === 'PUT' && consentMatch) {
          const current = requireAuth(ctx);
          return json(res, 200, { consent: platformOps.setConsent(current.userId, consentMatch[1], await readJson(req)) });
        }
        if (method === 'POST' && pathname === '/api/privacy/requests') {
          const current = requireAuth(ctx);
          return json(res, 202, { privacyRequest: platformOps.createPrivacyRequest(current.userId, await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/privacy/requests') {
          const current = requireAuth(ctx);
          return json(res, 200, { privacyRequests: platformOps.listMyPrivacyRequests(current.userId) });
        }
        if (method === 'GET' && pathname === '/api/privacy/export') {
          const current = requireAuth(ctx);
          recordAudit(db, { actorUserId: current.userId, action: 'PRIVACY_EXPORT_ACCESSED', resourceType: 'user', resourceId: current.userId });
          return json(res, 200, platformOps.getPrivacyExport(current.userId), { 'Content-Disposition': 'attachment; filename="useme-account-export.json"' });
        }
        if (method === 'GET' && pathname === '/api/warranties') {
          const current = requireAuth(ctx);
          return json(res, 200, { warranties: platformOps.listMyWarranties(current.userId) });
        }
        if (method === 'POST' && pathname === '/api/warranties') {
          const current = requireRole(ctx, 'worker');
          const body = await readJson(req);
          return json(res, 201, { warranty: platformOps.issueWarranty(current.userId, String(body.bookingId ?? ''), body) });
        }
        let warrantyClaimsMatch = pathname.match(/^\/api\/warranties\/([a-f0-9-]+)\/claims$/i);
        if (method === 'POST' && warrantyClaimsMatch) {
          const current = requireAuth(ctx);
          return json(res, 201, { claim: platformOps.createWarrantyClaim(current.userId, warrantyClaimsMatch[1], await readJson(req)) });
        }
        let warrantyResponseMatch = pathname.match(/^\/api\/warranty-claims\/([a-f0-9-]+)\/provider-response$/i);
        if (method === 'POST' && warrantyResponseMatch) {
          const current = requireRole(ctx, 'worker');
          return json(res, 200, { claim: platformOps.addWarrantyProviderResponse(current.userId, warrantyResponseMatch[1], await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/me/ledger') {
          const current = requireAuth(ctx);
          return json(res, 200, { entries: platformOps.getMyLedger(current.userId), informationalOnly: true, paymentProcessingEnabled: false });
        }
        if (method === 'GET' && pathname === '/api/travel/partners') {
          return json(res, 200, { partners: travel.listPartners() });
        }
        if (method === 'POST' && pathname === '/api/travel/requests') {
          const current = requireRole(ctx, 'customer');
          return json(res, 201, { request: travel.createRequest(current.userId, await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/travel/requests') {
          const current = requireRole(ctx, 'customer');
          return json(res, 200, { requests: travel.listForUser(current.userId) });
        }
        if (method === 'POST' && pathname === '/api/travel/agencies') {
          const current = requireRole(ctx, 'business');
          return json(res, 202, { agency: travel.registerAgency(current.userId, await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/travel/agent/requests') {
          const current = requireRole(ctx, 'business');
          return json(res, 200, { requests: travel.listAgentRequests(current.userId) });
        }
        let travelMatch = pathname.match(/^\/api\/travel\/requests\/([a-f0-9-]+)$/i);
        if (method === 'GET' && travelMatch) {
          const current = requireRole(ctx, 'customer');
          const request = travel.getRequestForUser(travelMatch[1], current.userId);
          if (!request) throw new AuthError('Travel request not found.', 404);
          return json(res, 200, { request });
        }
        travelMatch = pathname.match(/^\/api\/travel\/requests\/([a-f0-9-]+)\/offers$/i);
        if (method === 'POST' && travelMatch) {
          const current = requireRole(ctx, 'business');
          return json(res, 201, { offer: travel.submitOffer(current.userId, travelMatch[1], await readJson(req)) });
        }
        travelMatch = pathname.match(/^\/api\/travel\/requests\/([a-f0-9-]+)\/select-offer$/i);
        if (method === 'POST' && travelMatch) {
          const current = requireRole(ctx, 'customer');
          const body = await readJson(req);
          return json(res, 200, { request: travel.selectOffer(current.userId, travelMatch[1], String(body.offerId ?? '')) });
        }
        travelMatch = pathname.match(/^\/api\/travel\/requests\/([a-f0-9-]+)\/confirm-booking$/i);
        if (method === 'POST' && travelMatch) {
          const current = requireRole(ctx, 'business');
          return json(res, 200, { booking: travel.confirmExternalBooking(current.userId, travelMatch[1], await readJson(req)) });
        }
        travelMatch = pathname.match(/^\/api\/travel\/requests\/([a-f0-9-]+)\/support$/i);
        if (method === 'POST' && travelMatch) {
          const current = requireRole(ctx, 'customer');
          return json(res, 202, { supportCase: travel.openSupportCase(current.userId, travelMatch[1], await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/pool/rules') {
          return json(res, 200, { regionCode: requestUrl.searchParams.get('region') ?? 'IN-AP', rules: pooling.listRules(requestUrl.searchParams.get('region') ?? 'IN-AP') });
        }
        if (method === 'GET' && pathname === '/api/pool/trips') {
          return json(res, 200, { trips: pooling.listTrips({
            origin: requestUrl.searchParams.get('origin') ?? '',
            destination: requestUrl.searchParams.get('destination') ?? '',
            date: requestUrl.searchParams.get('date') ?? '',
            kind: requestUrl.searchParams.get('kind') ?? '',
            regionCode: requestUrl.searchParams.get('region') ?? 'IN-AP',
          }) });
        }
        if (method === 'POST' && pathname === '/api/pool/vehicles') {
          const current = requireRole(ctx, 'worker');
          return json(res, 201, { vehicle: pooling.createVehicle(current.userId, await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/pool/vehicles/me') {
          const current = requireRole(ctx, 'worker');
          return json(res, 200, { vehicles: pooling.listMyVehicles(current.userId) });
        }
        let poolMatch = pathname.match(/^\/api\/pool\/vehicles\/([a-f0-9-]+)\/documents$/i);
        if (method === 'POST' && poolMatch) {
          const current = requireRole(ctx, 'worker');
          return json(res, 202, { document: pooling.submitVehicleDocument(current.userId, poolMatch[1], await readJson(req)) });
        }
        if (method === 'POST' && pathname === '/api/pool/trips') {
          const current = requireRole(ctx, 'worker');
          return json(res, 201, { trip: pooling.createTrip(current.userId, await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/pool/trips/me') {
          const current = requireAuth(ctx);
          return json(res, 200, pooling.listMine(current.userId));
        }
        poolMatch = pathname.match(/^\/api\/pool\/trips\/([a-f0-9-]+)$/i);
        if (method === 'GET' && poolMatch) {
          const current = requireAuth(ctx);
          const trip = pooling.getTrip(poolMatch[1], current.userId, true);
          if (!trip || (trip.hostUserId !== current.userId && trip.status !== 'PUBLISHED')) throw new AuthError('Trip not found.', 404);
          return json(res, 200, { trip });
        }
        poolMatch = pathname.match(/^\/api\/pool\/trips\/([a-f0-9-]+)\/requests$/i);
        if (method === 'POST' && poolMatch) {
          const current = requireRole(ctx, 'customer');
          return json(res, 201, { request: pooling.requestJoin(current.userId, poolMatch[1], await readJson(req)) });
        }
        let poolRespondMatch = pathname.match(/^\/api\/pool\/trips\/([a-f0-9-]+)\/requests\/([a-f0-9-]+)\/respond$/i);
        if (method === 'POST' && poolRespondMatch) {
          const current = requireRole(ctx, 'worker');
          const body = await readJson(req);
          return json(res, 200, { trip: pooling.respond(current.userId, poolRespondMatch[1], poolRespondMatch[2], body.decision) });
        }
        poolMatch = pathname.match(/^\/api\/pool\/trips\/([a-f0-9-]+)\/cancel$/i);
        if (method === 'POST' && poolMatch) {
          const current = requireRole(ctx, 'worker');
          const body = await readJson(req);
          return json(res, 200, { trip: pooling.cancel(current.userId, poolMatch[1], body.reason) });
        }
        if (method === 'GET' && pathname === '/api/admin/pool/rules') {
          requireRole(ctx, 'admin');
          return json(res, 200, { rules: pooling.listAdminRules() });
        }
        let poolRuleMatch = pathname.match(/^\/api\/admin\/pool\/rules\/([A-Z]{2}-[A-Z0-9]{2,5})\/([A-Z]+)\/([A-Z_]+)$/i);
        if (method === 'PATCH' && poolRuleMatch) {
          const current = requireRole(ctx, 'admin');
          return json(res, 200, { rule: pooling.updateRule(current.userId, poolRuleMatch[1], poolRuleMatch[2], poolRuleMatch[3], await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/admin/pool/vehicles') {
          requireRole(ctx, 'admin');
          return json(res, 200, { vehicles: pooling.adminListVehicles() });
        }
        let poolDocsMatch = pathname.match(/^\/api\/admin\/pool\/vehicles\/([a-f0-9-]+)\/documents$/i);
        if (method === 'GET' && poolDocsMatch) {
          requireRole(ctx, 'admin');
          return json(res, 200, { documents: pooling.adminListDocuments(poolDocsMatch[1]) });
        }
        let poolDocReviewMatch = pathname.match(/^\/api\/admin\/pool\/vehicles\/([a-f0-9-]+)\/documents\/([a-f0-9-]+)$/i);
        if (method === 'PATCH' && poolDocReviewMatch) {
          const current = requireRole(ctx, 'admin');
          return json(res, 200, { document: pooling.reviewVehicleDocument(current.userId, poolDocReviewMatch[1], poolDocReviewMatch[2], await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/marketplace/categories') {
          return json(res, 200, { categories: marketplace.listCategories() });
        }
        if (method === 'POST' && pathname === '/api/marketplace/category-interest') {
          const current = requireRole(ctx, 'customer');
          return json(res, 201, { interest: marketplace.createCategoryInterest(current.userId, await readJson(req, 8 * 1024)) });
        }
        if (method === 'GET' && pathname === '/api/providers') {
          return json(res, 200, { providers: marketplace.listProviders(requestUrl.searchParams.get('categoryId')) });
        }
        if (method === 'GET' && pathname === '/api/worker/opportunities') {
          const current = requireRole(ctx, 'worker');
          return json(res, 200, { opportunities: marketplace.listOpportunities(current.userId) });
        }
        if (method === 'PUT' && pathname === '/api/worker/profile') {
          const current = requireRole(ctx, 'worker');
          return json(res, 200, { profile: marketplace.updateWorkerProfile(current.userId, await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/bookings') {
          const current = requireAuth(ctx);
          return json(res, 200, { bookings: bookings.listForUser(current.userId) });
        }
        if (method === 'POST' && pathname === '/api/bookings') {
          const current = requireRole(ctx, 'customer');
          return json(res, 201, { booking: bookings.createBooking(current.userId, await readJson(req)) });
        }
        let match = pathname.match(/^\/api\/bookings\/([a-f0-9-]+)\/calls$/i);
        if (method === 'POST' && match) {
          const current = requireAuth(ctx);
          return json(res, 202, { call: await calls.startMaskedCall(match[1], current.userId) });
        }
        match = pathname.match(/^\/api\/bookings\/([a-f0-9-]+)\/attachments$/i);
        if (method === 'GET' && match) {
          const current = requireAuth(ctx);
          return json(res, 200, { attachments: attachments.listForViewer(match[1], current.userId) });
        }
        if (method === 'POST' && match) {
          const current = requireAuth(ctx);
          attachments.assertUploadAllowed(match[1], current.userId);
          const bytes = await readBinary(req, 20 * 1024 * 1024);
          const attachment = await attachments.upload({
            bookingId: match[1], uploaderId: current.userId, bytes,
            originalFilename: requestUrl.searchParams.get('filename') ?? 'attachment',
            caption: requestUrl.searchParams.get('caption') ?? '',
            shareWithProviders: requestUrl.searchParams.get('shareWithProviders') === 'true',
          });
          return json(res, 201, { attachment });
        }
        match = pathname.match(/^\/api\/bookings\/([a-f0-9-]+)\/attachments\/([a-f0-9-]+)$/i);
        if (method === 'GET' && match) {
          const current = requireAuth(ctx);
          const file = await attachments.readForViewer(match[1], match[2], current.userId);
          const safeFilename = file.filename.replace(/[\r\n\"]/g, '_');
          const preview = requestUrl.searchParams.get('view') === '1';
          const range = parseSingleByteRange(req.headers.range, file.bytes.length);
          if (range?.invalid) {
            res.writeHead(416, { 'Content-Range': `bytes */${file.bytes.length}`, 'Cache-Control': 'private, no-store' });
            return res.end();
          }
          const start = range?.start ?? 0;
          const end = range?.end ?? file.bytes.length - 1;
          const body = file.bytes.subarray(start, end + 1);
          const headers = {
            'Content-Type': file.mediaType,
            'Content-Length': body.length,
            'Content-Disposition': `${preview ? 'inline' : 'attachment'}; filename=\"${safeFilename}\"`,
            'Cache-Control': 'private, no-store',
            'X-Content-Type-Options': 'nosniff',
            'Cross-Origin-Resource-Policy': 'same-origin',
            'Accept-Ranges': 'bytes',
          };
          if (range) headers['Content-Range'] = `bytes ${start}-${end}/${file.bytes.length}`;
          res.writeHead(range ? 206 : 200, headers);
          return res.end(body);
        }
        match = pathname.match(/^\/api\/bookings\/([a-f0-9-]+)$/i);
        if (method === 'GET' && match) {
          const current = requireAuth(ctx);
          const booking = bookings.getBooking(match[1], current.userId);
          if (!booking) throw new AuthError('Booking not found.', 404);
          booking.attachments = attachments.listForViewer(match[1], current.userId);
          return json(res, 200, { booking });
        }
        match = pathname.match(/^\/api\/bookings\/([a-f0-9-]+)\/offers$/i);
        if (method === 'POST' && match) {
          const current = requireRole(ctx, 'worker');
          return json(res, 201, { offer: bookings.submitOffer(current.userId, match[1], await readJson(req)) });
        }
        match = pathname.match(/^\/api\/bookings\/([a-f0-9-]+)\/select-offer$/i);
        if (method === 'POST' && match) {
          const current = requireRole(ctx, 'customer');
          const body = await readJson(req);
          return json(res, 200, { booking: bookings.selectOffer(current.userId, match[1], String(body.offerId ?? '')) });
        }
        match = pathname.match(/^\/api\/bookings\/([a-f0-9-]+)\/change-requests$/i);
        if (method === 'POST' && match) {
          const current = requireRole(ctx, 'worker');
          return json(res, 201, { changeRequest: bookings.submitChangeRequest(current.userId, match[1], await readJson(req)) });
        }
        match = pathname.match(/^\/api\/bookings\/([a-f0-9-]+)\/change-requests\/([a-f0-9-]+)\/respond$/i);
        if (method === 'POST' && match) {
          const current = requireRole(ctx, 'customer');
          const body = await readJson(req);
          return json(res, 200, { booking: bookings.respondChangeRequest(current.userId, match[1], match[2], body.decision) });
        }
        match = pathname.match(/^\/api\/bookings\/([a-f0-9-]+)\/reviews$/i);
        if (method === 'POST' && match) {
          const current = requireAuth(ctx);
          return json(res, 201, { review: bookings.submitReview(current.userId, match[1], await readJson(req)) });
        }
        match = pathname.match(/^\/api\/bookings\/([a-f0-9-]+)\/status$/i);
        if (method === 'POST' && match) {
          const current = requireAuth(ctx);
          const body = await readJson(req);
          return json(res, 200, { booking: bookings.transition(current.userId, match[1], String(body.status ?? ''), String(body.note ?? '')) });
        }
        if (method === 'GET' && pathname === '/api/admin/worker-incidents') {
          requireRole(ctx, 'admin');
          return json(res, 200, { incidents: workerProtection.adminListIncidents() });
        }
        let adminIncidentMatch = pathname.match(/^\/api\/admin\/worker-incidents\/([a-f0-9-]+)$/i);
        if (method === 'PATCH' && adminIncidentMatch) {
          const current = requireRole(ctx, 'admin');
          const body = await readJson(req);
          return json(res, 200, { incident: workerProtection.adminUpdateIncident(current.userId, adminIncidentMatch[1], String(body.status ?? '')) });
        }
        if (method === 'GET' && pathname === '/api/admin/travel/agencies') {
          requireRole(ctx, 'admin');
          return json(res, 200, { agencies: travel.adminListAgencies() });
        }
        if (method === 'GET' && pathname === '/api/admin/travel/partners') {
          requireRole(ctx, 'admin');
          return json(res, 200, { partners: travel.listPartners() });
        }
        let agencyMatch = pathname.match(/^\/api\/admin\/travel\/agencies\/([a-f0-9-]+)$/i);
        if (method === 'PATCH' && agencyMatch) {
          const current = requireRole(ctx, 'admin');
          const body = await readJson(req);
          return json(res, 200, { agency: travel.adminVerifyAgency(current.userId, agencyMatch[1], String(body.status ?? ''), String(body.verificationNote ?? '')) });
        }
        let partnerMatch = pathname.match(/^\/api\/admin\/travel\/partners\/([A-Z0-9_-]+)$/i);
        if (method === 'PATCH' && partnerMatch) {
          const current = requireRole(ctx, 'admin');
          return json(res, 200, { partner: travel.adminUpdatePartner(current.userId, partnerMatch[1], await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/admin/travel/support-cases') {
          requireRole(ctx, 'admin');
          return json(res, 200, { supportCases: travel.adminListSupportCases() });
        }
        let travelSupportMatch = pathname.match(/^\/api\/admin\/travel\/support-cases\/([a-f0-9-]+)$/i);
        if (method === 'PATCH' && travelSupportMatch) {
          const current = requireRole(ctx, 'admin');
          const body = await readJson(req);
          return json(res, 200, { supportCase: travel.adminUpdateSupportCase(current.userId, travelSupportMatch[1], String(body.status ?? ''), String(body.resolutionNote ?? '')) });
        }
        if (method === 'GET' && pathname === '/api/admin/worker-support-cases') {
          requireRole(ctx, 'admin');
          return json(res, 200, { supportCases: workerProtection.adminListSupportCases() });
        }
        let workerSupportMatch = pathname.match(/^\/api\/admin\/worker-support-cases\/([a-f0-9-]+)$/i);
        if (method === 'PATCH' && workerSupportMatch) {
          const current = requireRole(ctx, 'admin');
          const body = await readJson(req);
          return json(res, 200, { supportCase: workerProtection.adminUpdateSupportCase(current.userId, workerSupportMatch[1], String(body.status ?? ''), String(body.resolutionNote ?? '')) });
        }
        if (method === 'GET' && pathname === '/api/admin/revenue-rules') {
          requireRole(ctx, 'admin');
          return json(res, 200, { revenueRules: revenue.listAdmin() });
        }
        let revenueMatch = pathname.match(/^\/api\/admin\/revenue-rules\/([A-Z_]+)$/i);
        if (method === 'PATCH' && revenueMatch) {
          const current = requireRole(ctx, 'admin');
          return json(res, 200, { revenueRule: revenue.update(current.userId, revenueMatch[1], await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/revenue/disclosures') {
          return json(res, 200, { revenue: revenue.listPublic() });
        }
        if (method === 'GET' && pathname === '/api/admin/analytics') {
          requireRole(ctx, 'admin');
          return json(res, 200, platformOps.analytics());
        }
        if (method === 'GET' && pathname === '/api/admin/content-rights/reports') {
          const current = requireRole(ctx, 'admin');
          return json(res, 200, { reports: contentRights.adminListReports(current.userId) });
        }
        const adminRightsMatch = pathname.match(/^\/api\/admin\/content-rights\/reports\/([a-f0-9-]+)$/i);
        if (method === 'PATCH' && adminRightsMatch) {
          const current = requireRole(ctx, 'admin');
          return json(res, 200, { report: contentRights.adminUpdateReport(current.userId, adminRightsMatch[1], await readJson(req, 8 * 1024)) });
        }
        if (method === 'GET' && pathname === '/api/admin/partners') {
          requireRole(ctx, 'admin');
          return json(res, 200, { partners: platformOps.adminListPartners() });
        }
        let platformPartnerMatch = pathname.match(/^\/api\/admin\/partners\/([a-f0-9-]+)$/i);
        if (method === 'PATCH' && platformPartnerMatch) {
          const current = requireRole(ctx, 'admin');
          return json(res, 200, { partner: platformOps.adminReviewPartner(current.userId, platformPartnerMatch[1], await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/admin/verifications') {
          requireRole(ctx, 'admin');
          return json(res, 200, { verifications: platformOps.adminListVerifications() });
        }
        let verificationMatch = pathname.match(/^\/api\/admin\/verifications\/([a-f0-9-]+)$/i);
        if (method === 'PATCH' && verificationMatch) {
          const current = requireRole(ctx, 'admin');
          return json(res, 200, { verification: platformOps.adminReviewVerification(current.userId, verificationMatch[1], await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/admin/support/cases') {
          requireRole(ctx, 'admin');
          return json(res, 200, { supportCases: platformOps.adminListSupportCases() });
        }
        let adminSupportMatch = pathname.match(/^\/api\/admin\/support\/cases\/([a-f0-9-]+)$/i);
        if (method === 'PATCH' && adminSupportMatch) {
          const current = requireRole(ctx, 'admin');
          return json(res, 200, { supportCase: platformOps.adminUpdateSupportCase(current.userId, adminSupportMatch[1], await readJson(req)) });
        }
        let adminSupportMessageMatch = pathname.match(/^\/api\/admin\/support\/cases\/([a-f0-9-]+)\/messages$/i);
        if (method === 'POST' && adminSupportMessageMatch) {
          const current = requireRole(ctx, 'admin');
          return json(res, 201, { supportCase: platformOps.addSupportMessage(current.userId, adminSupportMessageMatch[1], await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/admin/safety/incidents') {
          requireRole(ctx, 'admin');
          return json(res, 200, { incidents: platformOps.adminListSafetyIncidents() });
        }
        let adminSafetyMatch = pathname.match(/^\/api\/admin\/safety\/incidents\/([a-f0-9-]+)$/i);
        if (method === 'GET' && adminSafetyMatch) {
          requireRole(ctx, 'admin');
          return json(res, 200, { incident: platformOps.adminGetSafetyIncident(adminSafetyMatch[1]) });
        }
        if (method === 'PATCH' && adminSafetyMatch) {
          const current = requireRole(ctx, 'admin');
          return json(res, 200, { incident: platformOps.adminUpdateSafetyIncident(current.userId, adminSafetyMatch[1], await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/admin/privacy/requests') {
          requireRole(ctx, 'admin');
          return json(res, 200, { privacyRequests: platformOps.adminListPrivacyRequests() });
        }
        let adminPrivacyMatch = pathname.match(/^\/api\/admin\/privacy\/requests\/([a-f0-9-]+)$/i);
        if (method === 'PATCH' && adminPrivacyMatch) {
          const current = requireRole(ctx, 'admin');
          return json(res, 200, { privacyRequest: platformOps.adminUpdatePrivacyRequest(current.userId, adminPrivacyMatch[1], await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/admin/warranty-claims') {
          requireRole(ctx, 'admin');
          return json(res, 200, { claims: platformOps.adminListWarrantyClaims() });
        }
        let adminWarrantyClaimMatch = pathname.match(/^\/api\/admin\/warranty-claims\/([a-f0-9-]+)$/i);
        if (method === 'PATCH' && adminWarrantyClaimMatch) {
          const current = requireRole(ctx, 'admin');
          return json(res, 200, { claim: platformOps.adminUpdateWarrantyClaim(current.userId, adminWarrantyClaimMatch[1], await readJson(req)) });
        }
        if (method === 'POST' && pathname === '/api/admin/ledger/journals') {
          const current = requireRole(ctx, 'admin');
          return json(res, 201, { journal: platformOps.createLedgerJournal(current.userId, await readJson(req)) });
        }
        if (method === 'GET' && pathname === '/api/admin/ledger/journals') {
          requireRole(ctx, 'admin');
          return json(res, 200, { journals: platformOps.adminListLedgerJournals(), accountingRecordOnly: true, paymentProcessingEnabled: false });
        }
        if (method === 'GET' && pathname === '/api/admin/overview') {
          requireRole(ctx, 'admin');
          return json(res, 200, admin.overview());
        }
        if (method === 'GET' && pathname === '/api/admin/users') {
          requireRole(ctx, 'admin');
          return json(res, 200, { users: admin.listUsers() });
        }
        if (method === 'GET' && pathname === '/api/admin/reviews') {
          requireRole(ctx, 'admin');
          return json(res, 200, { reviews: admin.listReviews() });
        }
        if (method === 'GET' && pathname === '/api/admin/categories') {
          requireRole(ctx, 'admin');
          return json(res, 200, { categories: admin.listCategories() });
        }
        if (method === 'GET' && pathname === '/api/admin/category-interests') {
          requireRole(ctx, 'admin');
          return json(res, 200, { interests: admin.listCategoryInterests() });
        }
        const categoryLaunchStatusMatch = pathname.match(/^\/api\/admin\/categories\/([a-f0-9-]+)\/launch-status$/i);
        if (method === 'PATCH' && categoryLaunchStatusMatch) {
          const current = requireRole(ctx, 'admin');
          return json(res, 200, { category: admin.setCategoryLaunchStatus(current.userId, categoryLaunchStatusMatch[1], await readJson(req, 8 * 1024)) });
        }
        const categoryInterestMatch = pathname.match(/^\/api\/admin\/category-interests\/([a-f0-9-]+)$/i);
        if (method === 'PATCH' && categoryInterestMatch) {
          const current = requireRole(ctx, 'admin');
          return json(res, 200, { interest: admin.updateCategoryInterest(current.userId, categoryInterestMatch[1], await readJson(req, 8 * 1024)) });
        }
        if (method === 'GET' && pathname === '/api/admin/bookings') {
          requireRole(ctx, 'admin');
          return json(res, 200, { bookings: admin.listBookings() });
        }
        if (method === 'POST' && pathname === '/api/admin/categories') {
          const current = requireRole(ctx, 'admin');
          return json(res, 201, { category: admin.createCategory(current.userId, await readJson(req)) });
        }
        match = pathname.match(/^\/api\/admin\/reviews\/([a-f0-9-]+)$/i);
        if (method === 'PATCH' && match) {
          const current = requireRole(ctx, 'admin');
          const body = await readJson(req);
          return json(res, 200, { review: admin.setReviewStatus(current.userId, match[1], String(body.status ?? '')) });
        }
        match = pathname.match(/^\/api\/admin\/categories\/([a-f0-9-]+)$/i);
        if (method === 'PATCH' && match) {
          const current = requireRole(ctx, 'admin');
          const body = await readJson(req);
          return json(res, 200, { category: admin.setCategoryActive(current.userId, match[1], body.active === true) });
        }

        // USEME_UNIVERSAL_NEEDS_ROUTES_V1
        // Customer-owned Universal Needs API.

        if (method === 'POST' && pathname === '/api/needs') {
          const current = requireRole(ctx, 'customer');
          const body = await readJson(req);

          if (!body || typeof body !== 'object' || Array.isArray(body)) {
            throw new AuthError('A JSON object is required.');
          }

          const classification = classifyNeed(body);
          const need = createPersistentNeed(db, {
            ...body,
            ...classification,
            customerId: current.userId,
          });

          return json(res, 201, { need });
        }

        if (method === 'GET' && pathname === '/api/needs') {
          const current = requireRole(ctx, 'customer');
          const limitValue = Number(requestUrl.searchParams.get('limit') ?? 50);
          const limit = Number.isInteger(limitValue)
            ? Math.max(1, Math.min(100, limitValue))
            : 50;

          return json(res, 200, {
            needs: listCustomerNeeds(db, current.userId, limit),
          });
        }

        const universalNeedMatch = pathname.match(/^\/api\/needs\/([a-f0-9-]+)$/i);
        if (method === 'GET' && universalNeedMatch) {
          const current = requireAuth(ctx);
          const need = getNeedById(db, universalNeedMatch[1]);

          if (!need) throw new AuthError('Need not found.', 404);

          const isAdmin = Boolean(
            db.prepare('SELECT 1 FROM user_roles WHERE user_id = ? AND role = ?')
              .get(current.userId, 'admin')
          );

          if (need.customerId !== current.userId && !isAdmin) {
            throw new AuthError('Need not found.', 404);
          }

          return json(res, 200, { need });
        }

        const needCaseMatch = pathname.match(/^\/api\/needs\/([a-f0-9-]+)\/cases$/i);
        if (method === 'POST' && needCaseMatch) {
          const current = requireRole(ctx, 'customer');
          const need = getNeedById(db, needCaseMatch[1]);

          if (!need || need.customerId !== current.userId) {
            throw new AuthError('Need not found.', 404);
          }

          const masterCase = createPersistentCase(db, {
            customerId: current.userId,
            needId: need.id,
          });

          return json(res, 201, { case: masterCase });
        }

        const universalCaseMatch = pathname.match(/^\/api\/cases\/([a-f0-9-]+)$/i);
        if (method === 'GET' && universalCaseMatch) {
          const current = requireAuth(ctx);
          const masterCase = getCaseById(db, universalCaseMatch[1]);

          if (!masterCase) throw new AuthError('Case not found.', 404);

          const isAdmin = Boolean(
            db.prepare('SELECT 1 FROM user_roles WHERE user_id = ? AND role = ?')
              .get(current.userId, 'admin')
          );

          const isCustomer = masterCase.customerId === current.userId;
          const isAssignedProvider = Array.isArray(masterCase.assignments)
            && masterCase.assignments.some(
              (assignment) => assignment.providerId === current.userId
            );

          if (!isAdmin && !isCustomer && !isAssignedProvider) {
            throw new AuthError('Case not found.', 404);
          }

          return json(res, 200, { case: masterCase });
        }

        const assignmentMatch = pathname.match(/^\/api\/cases\/([a-f0-9-]+)\/assignments$/i);
        if (method === 'POST' && assignmentMatch) {
          const current = requireRole(ctx, 'admin');
          const body = await readJson(req);

          if (!body || typeof body !== 'object' || Array.isArray(body)) {
            throw new AuthError('A JSON object is required.');
          }

          const masterCase = getCaseById(db, assignmentMatch[1]);
          if (!masterCase) throw new AuthError('Case not found.', 404);

          const assignment = addPersistentAssignment(db, {
            ...body,
            caseId: assignmentMatch[1],
            createdBy: current.userId,
          });

          return json(res, 201, { assignment });
        }

        const caseStatusMatch = pathname.match(/^\/api\/cases\/([a-f0-9-]+)\/status$/i);
        if (method === 'PATCH' && caseStatusMatch) {
          const current = requireRole(ctx, 'admin');
          const body = await readJson(req);
          const masterCase = getCaseById(db, caseStatusMatch[1]);

          if (!masterCase) throw new AuthError('Case not found.', 404);

          if (typeof body.status !== 'string' || !body.status.trim()) {
            throw new AuthError('A valid case status is required.');
          }

          const updatedCase = transitionPersistentCase(db, {
            caseId: caseStatusMatch[1],
            status: body.status.trim(),
            actorId: current.userId,
            expectedVersion: body.expectedVersion ?? masterCase.version,
          });

          return json(res, 200, { case: updatedCase });
        }

        const caseAuditMatch = pathname.match(/^\/api\/cases\/([a-f0-9-]+)\/audit$/i);
        if (method === 'GET' && caseAuditMatch) {
          requireRole(ctx, 'admin');
          const masterCase = getCaseById(db, caseAuditMatch[1]);

          if (!masterCase) throw new AuthError('Case not found.', 404);

          return json(res, 200, {
            events: listAuditEvents(db, 'MIDDLEManship_CASE', caseAuditMatch[1]),
          });
        }

        // END USEME_UNIVERSAL_NEEDS_ROUTES_V1

        return json(res, 404, { error: 'API route not found.' });
      }

      if (method !== 'GET' && method !== 'HEAD') {
        return json(res, 405, { error: 'Method not allowed.' });
      }
      const publicPages = { '/terms': 'terms.html', '/privacy': 'privacy.html', '/copyright': 'copyright.html', '/copyright/report': 'copyright-report.html', '/community': 'community.html', '/safety': 'safety.html' };
      let relative = pathname === '/' ? 'index.html' : pathname === '/admin' || pathname === '/admin/' ? 'admin.html' : pathname === '/travel' || pathname === '/travel/' ? 'travel.html' : pathname === '/protection' || pathname === '/protection/' ? 'protection.html' : pathname === '/pool' || pathname === '/pool/' ? 'pool.html' : publicPages[pathname] ?? pathname.slice(1);
      const resolved = path.resolve(WEB_ROOT, relative);
      if (!resolved.startsWith(`${WEB_ROOT}${path.sep}`)) throw new AuthError('Not found.', 404);
      let filePath = resolved;
      try {
        const fileStat = await stat(filePath);
        if (fileStat.isDirectory()) filePath = path.join(filePath, 'index.html');
      } catch { /* handled by readFile below */ }
      let contents = await readFile(filePath);
      if (path.extname(filePath) === '.html' && ['terms.html','privacy.html','copyright.html','community.html','safety.html','copyright-report.html'].includes(path.basename(filePath))) {
        const legalValues = {
          '{{LEGAL_ENTITY_NAME}}': config.legalEntityName || '[LEGAL ENTITY NAME]',
          '{{LEGAL_ENTITY_ADDRESS}}': config.legalEntityAddress || '[REGISTERED ADDRESS]',
          '{{GRIEVANCE_OFFICER_NAME}}': config.grievanceOfficerName || '[GRIEVANCE OFFICER NAME]',
          '{{GRIEVANCE_EMAIL}}': config.grievanceEmail || '[GRIEVANCE EMAIL]',
          '{{PRIVACY_EMAIL}}': config.privacyEmail || '[PRIVACY EMAIL]',
          '{{COPYRIGHT_CONTACT_EMAIL}}': config.copyrightContactEmail || '[COPYRIGHT CONTACT EMAIL]',
          '{{SAFETY_CONTACT_EMAIL}}': config.safetyContactEmail || '[SAFETY CONTACT EMAIL]',
          '{{LEGAL_REVIEW_STATUS}}': config.legalReviewApproved ? 'Approved policy version' : 'Draft for legal review',
          '{{LEGAL_REVIEW_BANNER_CLASS}}': config.legalReviewApproved ? 'hidden' : '',
          '{{LEGAL_REVIEW_BANNER_TITLE}}': config.legalReviewApproved ? '' : 'Launch blocker:',
          '{{LEGAL_REVIEW_BANNER_TEXT}}': config.legalReviewApproved ? '' : 'This document must be customized and approved by Indian counsel before public launch.',
        };
        let page = contents.toString('utf8');
        for (const [token, value] of Object.entries(legalValues)) page = page.replaceAll(token, String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'));
        contents = Buffer.from(page, 'utf8');
      }
      res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] ?? 'application/octet-stream', 'Cache-Control': filePath.endsWith('.html') ? 'no-cache' : 'public, max-age=3600' });
      if (method === 'HEAD') return res.end();
      return res.end(contents);
    } catch (error) {
      const status = error instanceof AuthError ? error.status : Number.isInteger(error.status) && error.status >= 400 && error.status < 500 ? error.status : error.code === 'ENOENT' ? 404 : 500;
      if (status >= 500) process.stderr.write(`[useme] ${error.stack ?? error.message}\n`);
      return json(res, status, { error: status >= 500 && config.nodeEnv === 'production' ? 'Internal server error.' : error.message });
    }
  });
  server.headersTimeout = 20_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 100;
  server.maxRequestsPerSocket = 1000;

  return { server, db, config };
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  const app = createApp();
  app.server.listen(app.config.port, app.config.host, () => {
    process.stdout.write(`USEME listening on http://${app.config.host}:${app.config.port}\n`);
    process.stdout.write(`Environment: ${app.config.nodeEnv}; database: ${app.config.dbPath}\n`);
  });
  const shutdown = () => { app.server.close(() => { app.db.close(); process.exit(0); }); };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
