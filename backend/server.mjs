import './env.mjs';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { OnboardingDatabase, verifyPassword, hashPassword, validatePasswordPolicy } from './db.mjs';
import { seedInitialData } from './seed.mjs';
import {
  PRESTON_LOCATIONS,
  PRESTON_ROLES,
  KB_CATEGORIES,
  normalizeKbCategories,
  KNOWLEDGE_BASE_ARTICLES,
  getBuiltInKbAttachmentById,
  SALES_TRAINING_MODULES,
  CAREER_PATHS,
  DEFAULT_BUILT_IN_GEMINI_KEY,
  parseAndAnswerQuestion
} from './knowledge_base.mjs';
import { ROLEPLAY_SCENARIOS, processRoleplayTurn } from './ai_roleplay.mjs';
import {
  dispatchSms,
  dispatchEmail,
  buildWelcomePacketEmail,
  buildNewEmployeeRegistrationEmail,
  buildNewHirePasswordSetupEmail
} from './comms.mjs';
import {
  publishKbCloudDelta,
  pullKbCloudState,
  fetchAttachmentDataUrlFromCloudUrl
} from '../web_app/engine/cloud_kb_sync.mjs';
import {
  publishDirectoryCloudDelta,
  pullDirectoryCloudState,
  buildUserDeletionTombstones
} from '../web_app/engine/cloud_directory_sync.mjs';

function encodePortableToken(payloadObj) {
  return Buffer.from(JSON.stringify(payloadObj), 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function decodePortableToken(token) {
  if (!token) return null;
  try {
    const normalized = String(token).replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    return JSON.parse(Buffer.from(padded, 'base64').toString('utf8'));
  } catch {
    return null;
  }
}

function createPortableSha256PasswordHash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto.createHash('sha256').update(`${salt}:${String(password)}`, 'utf8').digest('hex');
  return `sha256:${salt}:${digest}`;
}

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const WEB_APP_DIR = path.resolve(__dirname, '../web_app');
const FLUTTER_WEB_DIR = path.resolve(__dirname, '../flutter_app/build/web');
const PORT = Number(process.env.PORT || 8080);

export const db = new OnboardingDatabase();
seedInitialData(db);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.pdf': 'application/pdf',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.wasm': 'application/wasm'
};

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS',
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

async function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 25 * 1024 * 1024) {
        reject(new Error('Request payload too large (25 MB limit).'));
      }
    });
    req.on('end', () => {
      if (!raw.trim()) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON payload.'));
      }
    });
    req.on('error', reject);
  });
}

function getAuthToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return '';
}

function getOptionalAuthUser(req) {
  const token = getAuthToken(req);
  if (!token) return null;
  const rawUser = db.getUserBySessionToken(token);
  return rawUser ? db.sanitizeUser(rawUser) : null;
}

const kbStreamClients = new Set();
let kbRevisionCounter = 1;
let serverCloudBootDone = false;
let serverCloudLastPullMs = 0;
let serverCloudLastEventTime = 0;
let serverCloudActivePull = null;

let serverDirBootDone = false;
let serverDirLastPullMs = 0;
let serverDirLastEventTime = 0;
let serverDirActivePull = null;

function notifySseClientsOnly(reason = 'kb_updated') {
  kbRevisionCounter += 1;
  const payload = JSON.stringify({
    type: 'kb_sync',
    reason,
    kbRevision: kbRevisionCounter,
    updatedAt: new Date().toISOString(),
    articles: db.getCombinedKbArticles()
  });
  for (const clientRes of kbStreamClients) {
    try {
      clientRes.write(`data: ${payload}\n\n`);
    } catch {
      kbStreamClients.delete(clientRes);
    }
  }
}

function notifyDirectorySseClients(reason = 'dir_updated') {
  const payload = JSON.stringify({
    type: 'dir_sync',
    reason,
    updatedAt: new Date().toISOString()
  });
  for (const clientRes of kbStreamClients) {
    try {
      clientRes.write(`data: ${payload}\n\n`);
    } catch {
      kbStreamClients.delete(clientRes);
    }
  }
}

async function syncBackendDirectoryFromCloud({ force = false, pushBackfill = false } = {}) {
  if (!globalThis.__PAG_ENABLE_CLOUD_DIR_SYNC_IN_NODE__) return false;
  const nowMs = Date.now();
  if (!force && serverDirBootDone && nowMs - serverDirLastPullMs < 3500) {
    return false;
  }
  if (serverDirActivePull) {
    const prev = await serverDirActivePull;
    if (!force) return prev;
  }

  serverDirActivePull = (async () => {
    try {
      const firstBoot = !serverDirBootDone;
      const pulled = await pullDirectoryCloudState({
        includeCheckpoint: firstBoot || force,
        sinceUnixSec: firstBoot || force ? 0 : serverDirLastEventTime,
        fullHistory: firstBoot || force
      });
      if (pulled.maxEventTime > serverDirLastEventTime) {
        serverDirLastEventTime = pulled.maxEventTime;
      }
      serverDirBootDone = true;
      serverDirLastPullMs = Date.now();
      let changed = false;
      if (pulled.ok) {
        changed = db.mergeDirectoryCloudPayload(pulled.state);
      }
      if (firstBoot || pushBackfill) {
        const localExport = db.exportDirectoryCloudPayload();
        if (localExport.users.length > 0 || Object.keys(localExport.deletedUserKeys || {}).length > 0) {
          await publishDirectoryCloudDelta(localExport);
        }
      }
      if (changed) {
        notifyDirectorySseClients('dir_cloud_pulled');
      }
      return changed;
    } catch {
      return false;
    } finally {
      serverDirActivePull = null;
    }
  })();
  return serverDirActivePull;
}

async function pushBackendDirectoryToCloud(delta = null, reason = 'dir_updated') {
  notifyDirectorySseClients(reason);
  if (!globalThis.__PAG_ENABLE_CLOUD_DIR_SYNC_IN_NODE__) return;
  try {
    const payload = delta || db.exportDirectoryCloudPayload();
    await publishDirectoryCloudDelta(payload);
  } catch {}
}

async function syncBackendKbFromCloud({ force = false } = {}) {
  if (!globalThis.__PAG_ENABLE_CLOUD_KB_SYNC_IN_NODE__) return false;
  const nowMs = Date.now();
  if (!force && serverCloudBootDone && nowMs - serverCloudLastPullMs < 4000) {
    return false;
  }
  if (serverCloudActivePull) return serverCloudActivePull;

  serverCloudActivePull = (async () => {
    try {
      const firstBoot = !serverCloudBootDone;
      const pulled = await pullKbCloudState({
        includeSnapshot: firstBoot || force,
        includeCheckpoint: firstBoot || force,
        sinceUnixSec: firstBoot ? 0 : serverCloudLastEventTime
      });
      if (pulled.maxEventTime > serverCloudLastEventTime) {
        serverCloudLastEventTime = pulled.maxEventTime;
      }
      serverCloudBootDone = true;
      serverCloudLastPullMs = Date.now();
      if (!pulled.ok) return false;
      const changed = db.mergeKbCloudPayload(pulled.state);
      if (changed) {
        notifySseClientsOnly('kb_cloud_pulled');
      }
      return changed;
    } catch {
      return false;
    } finally {
      serverCloudActivePull = null;
    }
  })();
  return serverCloudActivePull;
}

async function pushBackendKbToCloud() {
  if (!globalThis.__PAG_ENABLE_CLOUD_KB_SYNC_IN_NODE__) return;
  try {
    const exported = db.exportKbCloudPayload();
    const res = await publishKbCloudDelta(exported, {
      resolveAttachmentDataUrl: async (attId) =>
        db.getKbAttachmentById(attId, { includeDataUrl: true })?.dataUrl || ''
    });
    if (res?.ok && Array.isArray(res.kbAttachments)) {
      for (const att of res.kbAttachments) {
        if (att?.id && att.cloudUrl) {
          db.setSetting(`kb_att_cloud_url:${att.id}`, att.cloudUrl);
        }
      }
    }
  } catch {}
}

function broadcastKbSync(reason = 'kb_updated') {
  notifySseClientsOnly(reason);
  if (reason !== 'kb_cloud_pulled') {
    pushBackendKbToCloud();
  }
}

function requireAuth(req, res) {
  const token = getAuthToken(req);
  const rawUser = db.getUserBySessionToken(token);
  if (!rawUser) {
    sendJson(res, 401, { error: 'Authentication required. Please sign in.' });
    return null;
  }
  return db.sanitizeUser(rawUser);
}

function requireManagerOrAdmin(req, res) {
  const user = requireAuth(req, res);
  if (!user) return null;
  if (user.roleType !== 'admin' && user.roleType !== 'manager') {
    sendJson(res, 403, { error: 'Manager or Admin permissions required.' });
    return null;
  }
  return user;
}

function requireAdmin(req, res) {
  const user = requireAuth(req, res);
  if (!user) return null;
  if (user.roleType !== 'admin') {
    sendJson(res, 403, { error: 'Admin permissions required.' });
    return null;
  }
  return user;
}

function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 4) return 'Phone on file';
  return `(***) ***-${digits.slice(-4)}`;
}

function isLiveTwilioConfigured() {
  const sid = db.getSetting('twilio_account_sid') || process.env.TWILIO_ACCOUNT_SID || '';
  const tok = db.getSetting('twilio_auth_token') || process.env.TWILIO_AUTH_TOKEN || '';
  const from = db.getSetting('twilio_from_number') || process.env.TWILIO_FROM_NUMBER || '';
  return Boolean(sid && tok && from);
}

function parseCsvRecords(csvText) {
  const lines = String(csvText || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  return lines.slice(1).map((line) => {
    const cols = line.split(',').map((c) => c.trim().replace(/^"|"$/g, ''));
    const obj = {};
    headers.forEach((h, i) => { obj[h] = cols[i] ?? ''; });
    return obj;
  });
}

function serveStaticFile(res, baseDir, relPath) {
  const safeRel = relPath.replace(/^\/+/, '') || 'index.html';
  const resolved = path.resolve(baseDir, safeRel);
  if (!resolved.startsWith(baseDir)) {
    sendJson(res, 403, { error: 'Forbidden path' });
    return true;
  }
  let target = resolved;
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    target = path.join(target, 'index.html');
  }
  if (!fs.existsSync(target)) return false;

  const ext = path.extname(target).toLowerCase();
  res.writeHead(200, {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=300'
  });
  fs.createReadStream(target).pipe(res);
  return true;
}

export const server = http.createServer(async (req, res) => {
  try {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, PUT, DELETE, OPTIONS'
      });
      return res.end();
    }

    const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = urlObj.pathname;

    // ---------------------------------------------------------
    // PUBLIC META & HEALTH
    // ---------------------------------------------------------
    if (pathname === '/api/health' && req.method === 'GET') {
      return sendJson(res, 200, {
        ok: true,
        service: 'preston-automotive-onboarding',
        timestamp: new Date().toISOString(),
        flutterWebBuilt: fs.existsSync(path.join(FLUTTER_WEB_DIR, 'index.html'))
      });
    }

    if (pathname === '/api/meta' && req.method === 'GET') {
      await syncBackendDirectoryFromCloud({ force: false });
      return sendJson(res, 200, {
        locations: PRESTON_LOCATIONS,
        roles: PRESTON_ROLES,
        kbCategories: KB_CATEGORIES,
        careerPaths: CAREER_PATHS,
        modules: SALES_TRAINING_MODULES,
        scenarios: ROLEPLAY_SCENARIOS
      });
    }

    // ---------------------------------------------------------
    // AUTHENTICATION, NEW EMPLOYEE CLAIM & PHONE 2FA
    // ---------------------------------------------------------
    if (pathname === '/api/auth/login' && req.method === 'POST') {
      const body = await readJsonBody(req);
      await syncBackendDirectoryFromCloud({ force: false });
      const loginIdent = body.identifier ?? body.username ?? body.email ?? '';
      const enteredPw = String(body.password ?? '');
      const checkPw = (pw, hash) => {
        if (!hash) return false;
        if (verifyPassword(pw, hash)) return true;
        const trimmed = pw.trim();
        return trimmed !== pw && trimmed.length >= 8 ? verifyPassword(trimmed, hash) : false;
      };

      let candidates = db.getAllUsersByIdentifier(loginIdent);
      if (candidates.length === 0) {
        await syncBackendDirectoryFromCloud({ force: true });
        candidates = db.getAllUsersByIdentifier(loginIdent);
      }
      if (candidates.length === 0) {
        return sendJson(res, 401, { error: 'Invalid username/email or password.' });
      }

      let rawUser = candidates.find(
        (c) => c.status !== 'pending_claim' && c.password_hash && checkPw(enteredPw, c.password_hash)
      );

      if (!rawUser) {
        await syncBackendDirectoryFromCloud({ force: true });
        candidates = db.getAllUsersByIdentifier(loginIdent);
        if (candidates.length === 0) {
          return sendJson(res, 401, { error: 'Invalid username/email or password.' });
        }
        rawUser = candidates.find(
          (c) => c.status !== 'pending_claim' && c.password_hash && checkPw(enteredPw, c.password_hash)
        );
      }

      if (!rawUser) {
        const anyHasPw = candidates.some((c) => c.status !== 'pending_claim' && Boolean(c.password_hash));
        if (!anyHasPw) {
          return sendJson(res, 403, {
            error: 'Your account has not created a password yet. Select "I am a New Employee" on the login screen and enter your Username (or Email) + Employee Number to receive your password setup email.'
          });
        }
        return sendJson(res, 401, { error: 'Invalid username/email or password.' });
      }

      if (rawUser.two_factor_enabled) {
        const liveSms = isLiveTwilioConfigured();
        const otp = db.createOtpChallenge(rawUser.id, rawUser.phone, 'login_2fa', liveSms);
        const smsDispatch = await dispatchSms(db, {
          toPhone: rawUser.phone || '(Phone Pending)',
          message: `Preston Automotive Onboarding: Your 2FA verification code is ${otp.code}. Expires in 10 minutes.`,
          category: '2fa_otp',
          metadata: { userId: rawUser.id, email: rawUser.email }
        });

        return sendJson(res, 200, {
          requires2fa: true,
          challengeId: otp.challengeId,
          maskedPhone: maskPhone(rawUser.phone),
          deliveryStatus: smsDispatch.deliveryStatus,
          outboxVerificationCode: smsDispatch.deliveryStatus === 'sent_live' ? undefined : otp.code
        });
      }

      const token = db.createSession(rawUser.id);
      return sendJson(res, 200, { requires2fa: false, token, user: db.sanitizeUser(rawUser) });
    }

    if (pathname === '/api/auth/verify-2fa' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const result = db.verifyOtpChallenge(body.challengeId, body.code);
      if (!result.ok) return sendJson(res, 400, { error: result.error });

      const rawUser = db.getUserById(result.userId);
      if (!rawUser) return sendJson(res, 404, { error: 'Account not found.' });
      const token = db.createSession(rawUser.id);
      return sendJson(res, 200, { token, user: db.sanitizeUser(rawUser) });
    }

    // ---------------------------------------------------------
    // BIOMETRIC AUTHENTICATION (WEBAUTHN / FINGERPRINT / FACE)
    // ---------------------------------------------------------
    if (pathname === '/api/auth/biometric/status' && req.method === 'GET') {
      const currentUser = getAuthUser(req);
      const allCreds = db.listBiometricCredentials();
      const myCreds = currentUser ? db.listBiometricCredentials(currentUser.id) : [];
      return sendJson(res, 200, {
        ok: true,
        enrolledOnDevice: allCreds.length > 0,
        deviceCredentials: allCreds,
        myCredentials: myCreds
      });
    }

    if (pathname === '/api/auth/biometric/challenge' && req.method === 'POST') {
      const body = await readJsonBody(req);
      await syncBackendDirectoryFromCloud({ force: false });
      const ch = db.createBiometricChallenge({
        purpose: body.purpose || 'authenticate',
        identifier: body.identifier || ''
      });
      return sendJson(res, 200, ch);
    }

    if (pathname === '/api/auth/biometric/register' && req.method === 'POST') {
      const currentUser = getAuthUser(req);
      if (!currentUser) return sendJson(res, 401, { error: 'Authentication required.' });
      const body = await readJsonBody(req);
      try {
        const reg = db.registerBiometricCredential(currentUser, body);
        return sendJson(res, 200, reg);
      } catch (err) {
        return sendJson(res, 400, { error: err.message });
      }
    }

    if (pathname === '/api/auth/biometric/verify' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const checked = db.verifyBiometricChallenge({
        challengeId: body.challengeId,
        credentialId: body.credentialId,
        clientDataJsonB64: body.clientDataJsonB64
      });
      if (!checked.ok) {
        return sendJson(res, checked.status || 401, { error: checked.error });
      }
      const cred = checked.credRow;
      let rawUser =
        db.getUserById(cred.user_id) ||
        db.getUserByIdentifier(cred.user_email) ||
        (cred.user_username ? db.getUserByIdentifier(cred.user_username) : null) ||
        (cred.user_emp_no ? db.getUserByIdentifier(cred.user_emp_no) : null);
      if (!rawUser) {
        await syncBackendDirectoryFromCloud({ force: true });
        rawUser =
          db.getUserById(cred.user_id) ||
          db.getUserByIdentifier(cred.user_email) ||
          (cred.user_username ? db.getUserByIdentifier(cred.user_username) : null) ||
          (cred.user_emp_no ? db.getUserByIdentifier(cred.user_emp_no) : null);
      }
      if (!rawUser || rawUser.status !== 'active') {
        return sendJson(res, 403, {
          error: 'The account linked to this biometric passkey is no longer active.'
        });
      }
      db.touchBiometricCredential(cred.credential_id, rawUser.id);
      const token = db.createSession(rawUser.id);
      return sendJson(res, 200, {
        ok: true,
        requires2fa: false,
        token,
        user: db.sanitizeUser(rawUser)
      });
    }

    if (pathname === '/api/auth/biometric/remove' && req.method === 'POST') {
      const currentUser = getAuthUser(req);
      const body = await readJsonBody(req);
      const removed = db.removeBiometricCredential(body.credentialId || '', currentUser);
      return sendJson(res, 200, removed);
    }

    if (pathname === '/api/auth/new-employee/verify' && req.method === 'POST') {
      const body = await readJsonBody(req);
      await syncBackendDirectoryFromCloud({ force: false });
      if (body.claim) {
        db.upsertClaimedEmployeeFromToken(decodePortableToken(body.claim));
      }
      const ident = body.identifier ?? body.username ?? body.email ?? '';
      let rawUser = db.getUserByEmailAndEmpNo(ident, body.employeeNumber);
      if (!rawUser) {
        await syncBackendDirectoryFromCloud({ force: true });
        rawUser = db.getUserByEmailAndEmpNo(ident, body.employeeNumber);
      }
      if (!rawUser) {
        return sendJson(res, 404, {
          error: 'No pre-registered employee record matched that Username/Email and Employee Number. Please confirm your details with an Admin.'
        });
      }
      if (rawUser.status === 'active' && rawUser.password_hash) {
        return sendJson(res, 400, {
          error: 'This employee account has already created a password. Please sign in using your username or email and password.'
        });
      }
      const user = db.sanitizeUser(rawUser);

      const configuredUrl = String(db.getSetting('public_web_app_url') || process.env.PUBLIC_WEB_APP_URL || '').trim().replace(/\/+$/, '');
      const providedUrl = body.webAppUrl ? String(body.webAppUrl).trim().replace(/\/+$/, '') : '';
      const webAppUrl = providedUrl || configuredUrl || 'https://sending2obi-888.github.io/preston-onboarding';
      const source = body.source === 'mobile' ? 'mobile' : 'web';
      const pwToken = crypto.randomBytes(12).toString('hex');

      const claimToken = encodePortableToken({
        t: 'emp',
        name: user.name,
        email: user.email,
        empNo: user.employeeNumber,
        phone: user.phone,
        loc: user.location,
        role: user.jobRole,
        mentorName: user.assignedMentorName,
        mentorEmail: user.assignedMentorEmail,
        supName: user.supervisorName,
        pwToken
      });

      const passwordSetupUrl =
        `${webAppUrl}/?createPassword=1&source=${encodeURIComponent(source)}` +
        `&email=${encodeURIComponent(user.email)}&empNo=${encodeURIComponent(user.employeeNumber)}` +
        `&pwToken=${encodeURIComponent(pwToken)}&claim=${encodeURIComponent(claimToken)}`;

      const setupEmail = buildNewHirePasswordSetupEmail({
        name: user.name,
        email: user.email,
        employeeNumber: user.employeeNumber,
        location: user.location,
        role: user.jobRole,
        supervisorName: user.supervisorName,
        mentorName: user.assignedMentorName,
        webAppUrl,
        passwordSetupUrl,
        source
      });

      let emailDeliveryStatus = 'skipped';
      const shouldSendEmail = body.sendPasswordEmail !== false;
      if (shouldSendEmail) {
        const emailDispatch = await dispatchEmail(db, {
          toEmail: user.email,
          subject: setupEmail.subject,
          body: setupEmail.body,
          category: 'new_hire_password_setup',
          metadata: {
            userId: user.id,
            employeeNumber: user.employeeNumber,
            source,
            passwordSetupUrl
          }
        });
        emailDeliveryStatus = emailDispatch.deliveryStatus;
      }

      const mailtoUrl = `mailto:${encodeURIComponent(user.email)}?subject=${encodeURIComponent(setupEmail.subject)}&body=${encodeURIComponent(setupEmail.body)}`;

      return sendJson(res, 200, {
        ok: true,
        passwordEmailSent: shouldSendEmail,
        emailDeliveryStatus,
        email: user.email,
        webAppUrl,
        passwordSetupUrl,
        mailtoUrl,
        emailSubject: setupEmail.subject,
        emailBody: setupEmail.body,
        matchedEmployee: {
          name: user.name,
          email: user.email,
          employeeNumber: user.employeeNumber,
          location: user.location,
          jobRole: user.jobRole,
          supervisorName: user.supervisorName,
          assignedMentorName: user.assignedMentorName,
          phone: user.phone
        }
      });
    }

    if (pathname === '/api/auth/new-employee/activate' && req.method === 'POST') {
      const body = await readJsonBody(req);
      await syncBackendDirectoryFromCloud({ force: false });
      if (body.claim) {
        db.upsertClaimedEmployeeFromToken(decodePortableToken(body.claim));
      }
      const activatedRaw = db.activateNewEmployeePassword({
        email: body.email,
        identifier: body.identifier ?? body.username ?? body.email,
        employeeNumber: body.employeeNumber,
        password: body.password,
        phone: body.phone,
        twoFactorEnabled: body.twoFactorEnabled !== false
      });
      const sanitizedUser = db.sanitizeUser(activatedRaw);
      const exportedUser = db.exportUserForCloudDirectory(activatedRaw.id);
      if (exportedUser) {
        await pushBackendDirectoryToCloud({ users: [exportedUser] }, 'employee_activated');
      }

      const portablePwHash = activatedRaw.password_hash?.startsWith('sha256:')
        ? activatedRaw.password_hash
        : createPortableSha256PasswordHash(body.password);
      const syncToken = encodePortableToken({
        t: 'pwd_ready',
        id: sanitizedUser.id,
        roleType: sanitizedUser.roleType,
        username: sanitizedUser.username,
        name: sanitizedUser.name,
        email: sanitizedUser.email,
        empNo: sanitizedUser.employeeNumber,
        phone: sanitizedUser.phone,
        loc: sanitizedUser.location,
        role: sanitizedUser.jobRole,
        mentorName: sanitizedUser.assignedMentorName,
        mentorEmail: sanitizedUser.assignedMentorEmail,
        supName: sanitizedUser.supervisorName,
        pwHash: portablePwHash
      });
      const mobileReturnUrl = `prestononboarding://login-ready?sync=${encodeURIComponent(syncToken)}`;

      if (body.returnToLogin) {
        return sendJson(res, 200, {
          ok: true,
          passwordCreated: true,
          returnToLogin: true,
          user: sanitizedUser,
          loginEmail: sanitizedUser.email,
          loginUsername: sanitizedUser.name,
          mobileReturnUrl,
          syncToken
        });
      }

      if (activatedRaw.two_factor_enabled) {
        const liveSms = isLiveTwilioConfigured();
        const otp = db.createOtpChallenge(activatedRaw.id, activatedRaw.phone, 'claim_verify', liveSms);
        const smsDispatch = await dispatchSms(db, {
          toPhone: activatedRaw.phone || '(Phone Pending)',
          message: `Welcome to Preston Automotive! Confirm your phone with 2FA code ${otp.code} to start your onboarding setup.`,
          category: '2fa_otp',
          metadata: { userId: activatedRaw.id, email: activatedRaw.email }
        });
        return sendJson(res, 200, {
          requires2fa: true,
          challengeId: otp.challengeId,
          maskedPhone: maskPhone(activatedRaw.phone),
          deliveryStatus: smsDispatch.deliveryStatus,
          outboxVerificationCode: smsDispatch.deliveryStatus === 'sent_live' ? undefined : otp.code,
          mobileReturnUrl,
          syncToken
        });
      }

      const token = db.createSession(activatedRaw.id);
      return sendJson(res, 200, {
        requires2fa: false,
        token,
        user: sanitizedUser,
        mobileReturnUrl,
        syncToken
      });
    }

    if (pathname === '/api/auth/admin-invite/accept' && req.method === 'POST') {
      const body = await readJsonBody(req);
      await syncBackendDirectoryFromCloud({ force: false });
      const adminUser = db.acceptAdminInvite({
        inviteToken: body.inviteToken,
        email: body.email,
        name: body.name,
        password: body.password,
        phone: body.phone,
        employeeNumber: body.employeeNumber
      });
      const exportedAdmin = db.exportUserForCloudDirectory(adminUser.id);
      const matchingInvites = db
        .listAdminInvites()
        .filter((i) => i.inviteToken === String(body.inviteToken || '').trim());
      await pushBackendDirectoryToCloud(
        {
          users: exportedAdmin ? [exportedAdmin] : [],
          adminInvites: matchingInvites
        },
        'admin_invite_accepted'
      );

      const liveSms = isLiveTwilioConfigured();
      const otp = db.createOtpChallenge(adminUser.id, adminUser.phone, 'admin_2fa', liveSms);
      const smsDispatch = await dispatchSms(db, {
        toPhone: adminUser.phone || '(Admin Phone)',
        message: `Preston Admin Security: Your 2FA code is ${otp.code}.`,
        category: '2fa_otp',
        metadata: { userId: adminUser.id }
      });

      return sendJson(res, 200, {
        requires2fa: true,
        challengeId: otp.challengeId,
        maskedPhone: maskPhone(adminUser.phone),
        deliveryStatus: smsDispatch.deliveryStatus,
        outboxVerificationCode: smsDispatch.deliveryStatus === 'sent_live' ? undefined : otp.code
      });
    }

    if (pathname === '/api/auth/password-reset/request' && req.method === 'POST') {
      const body = await readJsonBody(req);
      await syncBackendDirectoryFromCloud({ force: false });
      const cleanEmail = String(body.email || '').trim().toLowerCase();
      if (!cleanEmail || !cleanEmail.includes('@')) {
        return sendJson(res, 400, { error: 'Please enter your registered email address.' });
      }
      let rawUser = db.getUserByEmail(cleanEmail);
      if (!rawUser) {
        await syncBackendDirectoryFromCloud({ force: true });
        rawUser = db.getUserByEmail(cleanEmail);
      }
      if (!rawUser) {
        return sendJson(res, 404, { error: 'No account was found matching that email address.' });
      }
      if (rawUser.status === 'pending_claim' || !rawUser.password_hash) {
        return sendJson(res, 400, {
          error: 'This new employee account has not set an initial password yet. Select "I am a New Employee" and enter your Email + Employee Number.'
        });
      }

      const liveSms = isLiveTwilioConfigured();
      const otp = db.createOtpChallenge(rawUser.id, rawUser.phone, 'password_reset', liveSms);

      const smsDispatch = await dispatchSms(db, {
        toPhone: rawUser.phone || '(Phone on File)',
        message: `Preston Automotive Onboarding: Your password recovery code is ${otp.code}. Expires in 10 minutes.`,
        category: 'password_reset',
        metadata: { userId: rawUser.id, email: rawUser.email }
      });

      await dispatchEmail(db, {
        toEmail: rawUser.email,
        subject: 'Preston Automotive Onboarding: Password Recovery Code',
        body: `Hello ${rawUser.name},\n\nWe received a request to reset the password for your Preston Automotive Onboarding account (${rawUser.email}).\n\n• 6-Digit Recovery Code: ${otp.code}\n• Expires in: 10 minutes\n\nEnter this code on the Password Recovery screen to choose a new password. If you did not request this reset, you can safely ignore this message.\n\n— Preston Automotive Group Security`,
        category: 'password_reset',
        metadata: { userId: rawUser.id }
      });

      return sendJson(res, 200, {
        ok: true,
        challengeId: otp.challengeId,
        email: rawUser.email,
        maskedPhone: maskPhone(rawUser.phone),
        deliveryStatus: smsDispatch.deliveryStatus,
        outboxVerificationCode: smsDispatch.deliveryStatus === 'sent_live' ? undefined : otp.code
      });
    }

    if (pathname === '/api/auth/password-reset/confirm' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const pwCheck = validatePasswordPolicy(body.newPassword, 'New password');
      if (!pwCheck.ok) {
        return sendJson(res, 400, { error: pwCheck.error });
      }
      const verified = db.verifyOtpChallenge(body.challengeId, body.code, 'password_reset');
      if (!verified.ok) {
        return sendJson(res, 400, { error: verified.error });
      }
      const updatedUser = db.resetUserPassword(verified.userId, body.newPassword);
      const exportedUser = db.exportUserForCloudDirectory(updatedUser.id);
      if (exportedUser) {
        await pushBackendDirectoryToCloud({ users: [exportedUser] }, 'password_reset_confirmed');
      }
      const token = db.createSession(updatedUser.id);
      return sendJson(res, 200, { ok: true, token, user: updatedUser });
    }

    if (pathname === '/api/auth/logout' && req.method === 'POST') {
      db.deleteSession(getAuthToken(req));
      return sendJson(res, 200, { ok: true });
    }

    if (pathname === '/api/auth/me' && req.method === 'GET') {
      const user = requireAuth(req, res);
      if (!user) return;
      const isLeader = user.roleType === 'admin' || user.roleType === 'manager';
      const isAdmin = user.roleType === 'admin';
      return sendJson(res, 200, {
        user,
        favorites: db.listFavorites(user.id),
        moduleProgress: db.getModuleProgress(user.id),
        checkIns: db.getUserCheckIns(user.id),
        coachingHistory: db.getUserCoachingSessions(user.id),
        careerPath: CAREER_PATHS[user.jobRole] || CAREER_PATHS['Sales Consultant'],
        myPendingKbSubmissions: db.listUserPendingKbSubmissions(user.id),
        myPendingKbEditSuggestions: db.listUserPendingKbEditSuggestions(user.id),
        pendingKbApprovalCount: isLeader ? db.listPendingKbSubmissions().length : 0,
        adminAlertCount: isAdmin ? db.getAdminAlertsSummary().totalAlertCount : 0
      });
    }

    // ---------------------------------------------------------
    // ONBOARDING 6-QUESTION WIZARD & ACCOUNT SETTINGS
    // ---------------------------------------------------------
    if (pathname === '/api/onboarding/setup' && req.method === 'POST') {
      const user = requireAuth(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const updatedUser = db.completeOnboardingSetup(user.id, body);
      const exportedUser = db.exportUserForCloudDirectory(updatedUser.id);
      if (exportedUser) {
        await pushBackendDirectoryToCloud({ users: [exportedUser] }, 'onboarding_setup');
      }

      // 1. Send Welcome Packet Email
      const packet = buildWelcomePacketEmail({
        name: updatedUser.name,
        employeeNumber: updatedUser.employeeNumber,
        location: updatedUser.location,
        role: updatedUser.jobRole,
        startDate: updatedUser.startDate,
        supervisorName: updatedUser.supervisorName,
        mentorName: updatedUser.assignedMentorName
      });
      await dispatchEmail(db, {
        toEmail: updatedUser.email,
        subject: packet.subject,
        body: packet.body,
        category: 'welcome_packet',
        metadata: { userId: updatedUser.id, location: updatedUser.location }
      });

      // 2. Prompt Direct Manager to send a Personal Welcome Email
      await dispatchEmail(db, {
        toEmail: updatedUser.supervisorEmail || 'management@prestonmotor.com',
        subject: `Action Required: Send Personal Welcome to ${updatedUser.name} (${updatedUser.location})`,
        body: `Hi ${updatedUser.supervisorName},\n\nNew team member ${updatedUser.name} (Emp #${updatedUser.employeeNumber}, Role: ${updatedUser.jobRole}, Start Date: ${updatedUser.startDate}) just completed app setup and has been paired with Culture Mentor ${updatedUser.assignedMentorName}.\n\nOpen the Manager Workflow Hub in the Preston Onboarding App to send their personal welcome note and confirm their Week 1 1-on-1 check-in.`,
        category: 'manager_welcome_prompt',
        metadata: { userId: updatedUser.id, supervisorName: updatedUser.supervisorName }
      });

      return sendJson(res, 200, {
        user: updatedUser,
        welcomePacketSent: true,
        checkIns: db.getUserCheckIns(updatedUser.id),
        careerPath: CAREER_PATHS[updatedUser.jobRole] || CAREER_PATHS['Sales Consultant']
      });
    }

    if (pathname === '/api/account/preferences' && req.method === 'POST') {
      const user = requireAuth(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const raw = db.getUserById(user.id);

      if (body.newPassword) {
        if (!verifyPassword(body.currentPassword || '', raw.password_hash)) {
          return sendJson(res, 400, { error: 'Current password is incorrect.' });
        }
        const pwCheck = validatePasswordPolicy(body.newPassword, 'New password');
        if (!pwCheck.ok) {
          return sendJson(res, 400, { error: pwCheck.error });
        }
        db.db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
          .run(hashPassword(body.newPassword), new Date().toISOString(), user.id);
      }

      if (body.phone !== undefined || body.twoFactorEnabled !== undefined) {
        db.db.prepare('UPDATE users SET phone = ?, two_factor_enabled = ?, updated_at = ? WHERE id = ?')
          .run(
            body.phone !== undefined ? String(body.phone).trim() : raw.phone,
            body.twoFactorEnabled !== undefined ? (body.twoFactorEnabled ? 1 : 0) : raw.two_factor_enabled,
            new Date().toISOString(),
            user.id
          );
      }

      const exportedUser = db.exportUserForCloudDirectory(user.id);
      if (exportedUser) {
        await pushBackendDirectoryToCloud({ users: [exportedUser] }, 'account_preferences_updated');
      }

      return sendJson(res, 200, { user: db.sanitizeUser(db.getUserById(user.id)) });
    }

    // ---------------------------------------------------------
    // NATURAL LANGUAGE KNOWLEDGE BASE Q&A, ARTICLES, LIVE SYNC & EDIT SUGGESTIONS
    // ---------------------------------------------------------
    if (pathname === '/api/kb/stream' && req.method === 'GET') {
      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Connection: 'keep-alive',
        'Access-Control-Allow-Origin': '*'
      });
      const initialPayload = JSON.stringify({
        type: 'kb_sync',
        reason: 'initial',
        kbRevision: kbRevisionCounter,
        updatedAt: new Date().toISOString(),
        articles: db.getCombinedKbArticles()
      });
      res.write(`data: ${initialPayload}\n\n`);
      kbStreamClients.add(res);
      const heartbeat = setInterval(() => {
        try {
          res.write(': keepalive\n\n');
        } catch {
          clearInterval(heartbeat);
          kbStreamClients.delete(res);
        }
      }, 20000);
      req.on('close', () => {
        clearInterval(heartbeat);
        kbStreamClients.delete(res);
      });
      return;
    }

    if (pathname === '/api/kb/articles' && req.method === 'GET') {
      await syncBackendKbFromCloud({ force: url.searchParams.get('forceSync') === '1' });
      const user = getOptionalAuthUser(req);
      const articles = db.getCombinedKbArticles();
      const isLeader = Boolean(user && (user.roleType === 'admin' || user.roleType === 'manager'));
      const isAdmin = Boolean(user && user.roleType === 'admin');
      return sendJson(res, 200, {
        articles,
        kbRevision: kbRevisionCounter,
        isGuest: !user,
        myPendingKbSubmissions: user ? db.listUserPendingKbSubmissions(user.id) : [],
        myPendingKbEditSuggestions: user ? db.listUserPendingKbEditSuggestions(user.id) : [],
        pendingKbApprovalCount: isLeader ? db.listPendingKbSubmissions().length : 0,
        adminAlertCount: isAdmin ? db.getAdminAlertsSummary().totalAlertCount : 0
      });
    }

    if (pathname.startsWith('/api/kb/attachments/') && req.method === 'GET') {
      const attId = decodeURIComponent(pathname.slice('/api/kb/attachments/'.length));
      let att = db.getKbAttachmentById(attId, { includeDataUrl: true });
      if (!att) {
        await syncBackendKbFromCloud({ force: true });
        att = db.getKbAttachmentById(attId, { includeDataUrl: true });
      }
      if (att && !att.dataUrl) {
        const cloudUrl = db.getSetting(`kb_att_cloud_url:${att.id}`);
        if (cloudUrl) {
          const fetchedDataUrl = await fetchAttachmentDataUrlFromCloudUrl(cloudUrl, att.mimeType);
          if (fetchedDataUrl) {
            db.db.prepare('UPDATE kb_attachments SET data_url = ? WHERE id = ?').run(fetchedDataUrl, att.id);
            att.dataUrl = fetchedDataUrl;
          }
        }
      }
      let buf = null;

      if (!att) {
        const builtIn = getBuiltInKbAttachmentById(attId);
        if (builtIn && builtIn.staticPath) {
          const fullFilePath = path.resolve(WEB_APP_DIR, builtIn.staticPath);
          if (fullFilePath.startsWith(WEB_APP_DIR) && fs.existsSync(fullFilePath)) {
            buf = fs.readFileSync(fullFilePath);
            att = {
              ...builtIn,
              dataUrl: `data:${builtIn.mimeType || 'application/octet-stream'};base64,${buf.toString('base64')}`
            };
          }
        }
      }

      if (!att) {
        return sendJson(res, 404, { error: 'Knowledge Base attachment not found.' });
      }
      if (url.searchParams.get('format') === 'json') {
        return sendJson(res, 200, { ok: true, attachment: att });
      }
      if (!buf) {
        const rawData = String(att.dataUrl || '');
        const commaIdx = rawData.indexOf(',');
        const b64Part = commaIdx >= 0 ? rawData.slice(commaIdx + 1) : rawData;
        buf = Buffer.from(b64Part, 'base64');
      }
      const safeName = String(att.fileName || 'attachment').replace(/["\r\n]/g, '_');
      const dispType = url.searchParams.get('download') === '1' ? 'attachment' : 'inline';
      res.writeHead(200, {
        'Content-Type': att.mimeType || 'application/octet-stream',
        'Content-Length': buf.length,
        'Content-Disposition': `${dispType}; filename="${safeName}"`,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store'
      });
      res.end(buf);
      return;
    }

    if (
      pathname.startsWith('/api/kb/articles/') &&
      pathname.endsWith('/attachments') &&
      req.method === 'POST'
    ) {
      const user = getOptionalAuthUser(req);
      const body = await readJsonBody(req);
      const articleId = decodeURIComponent(
        pathname.slice('/api/kb/articles/'.length, -'/attachments'.length)
      );
      const actor = user || {
        id: '',
        name: String(body.guestName || 'Team Member (Guest)').trim() || 'Team Member (Guest)',
        email: '',
        employeeNumber: 'Guest',
        roleType: 'guest',
        jobRole: 'Guest (Skipped Login)',
        location: 'Preston Automotive Group'
      };
      const incoming = Array.isArray(body.attachments)
        ? body.attachments
        : body.file
          ? [body.file]
          : [];
      const result = db.addKbAttachments(articleId, incoming, actor, body.guestName || '');
      broadcastKbSync('kb_attachments_added');

      const isLeader = Boolean(user && (user.roleType === 'admin' || user.roleType === 'manager'));
      const isAdmin = Boolean(user && user.roleType === 'admin');
      return sendJson(res, 201, {
        ok: true,
        addedAttachments: result.addedAttachments,
        attachments: result.attachments,
        article: result.article,
        articles: db.getCombinedKbArticles(),
        kbRevision: kbRevisionCounter,
        myPendingKbSubmissions: user ? db.listUserPendingKbSubmissions(user.id) : [],
        pendingKbApprovalCount: isLeader ? db.listPendingKbSubmissions().length : 0,
        adminAlertCount: isAdmin ? db.getAdminAlertsSummary().totalAlertCount : 0
      });
    }

    if (
      pathname.startsWith('/api/kb/articles/') &&
      pathname.includes('/attachments/') &&
      req.method === 'DELETE'
    ) {
      const user = requireAuth(req, res);
      if (!user) return;
      const rest = pathname.slice('/api/kb/articles/'.length);
      const splitIdx = rest.indexOf('/attachments/');
      const articleId = decodeURIComponent(rest.slice(0, splitIdx));
      const attachmentId = decodeURIComponent(rest.slice(splitIdx + '/attachments/'.length));
      const existingAtt = db.getKbAttachmentById(attachmentId, { includeDataUrl: false });
      if (!existingAtt || existingAtt.articleId !== articleId) {
        return sendJson(res, 404, { error: 'Attachment not found on this Knowledge Base record.' });
      }
      if (user.roleType !== 'admin' && existingAtt.uploadedByUserId !== user.id) {
        return sendJson(res, 403, { error: 'Only an Administrator or the uploader can remove this file.' });
      }
      const result = db.deleteKbAttachment(articleId, attachmentId);
      broadcastKbSync('kb_attachment_deleted');
      return sendJson(res, 200, {
        ok: true,
        deletedId: result.deletedId,
        attachments: result.attachments,
        article: result.article,
        articles: db.getCombinedKbArticles(),
        kbRevision: kbRevisionCounter,
        myPendingKbSubmissions: db.listUserPendingKbSubmissions(user.id)
      });
    }

    if (
      ((pathname.startsWith('/api/kb/articles/') && !pathname.includes('/attachments/')) ||
        pathname.startsWith('/api/admin/kb/')) &&
      req.method === 'DELETE'
    ) {
      const adminUser = requireAdmin(req, res);
      if (!adminUser) return;
      const prefix = pathname.startsWith('/api/admin/kb/')
        ? '/api/admin/kb/'
        : '/api/kb/articles/';
      const articleId = decodeURIComponent(pathname.slice(prefix.length));
      const result = db.deleteKbArticleByAdmin(articleId);
      broadcastKbSync('kb_deleted');
      const adminAlerts = db.getAdminAlertsSummary();
      return sendJson(res, 200, {
        ok: true,
        deletedId: result.deletedId,
        deletedArticle: result.deletedArticle,
        articles: result.articles,
        kbRevision: kbRevisionCounter,
        pendingKbApprovalCount: db.listPendingKbSubmissions().length,
        adminAlerts,
        adminAlertCount: adminAlerts.totalAlertCount
      });
    }

    if (
      ((pathname.startsWith('/api/kb/articles/') && pathname.endsWith('/suggest-edit')) ||
        pathname === '/api/kb/edit-suggestions') &&
      req.method === 'POST'
    ) {
      const user = getOptionalAuthUser(req);
      const body = await readJsonBody(req);
      const articleId =
        pathname.startsWith('/api/kb/articles/') && pathname.endsWith('/suggest-edit')
          ? decodeURIComponent(pathname.slice('/api/kb/articles/'.length, -'/suggest-edit'.length))
          : String(body.articleId || '').trim();

      const actor = user || {
        id: '',
        name: String(body.guestName || 'Team Member (Guest)').trim() || 'Team Member (Guest)',
        email: '',
        employeeNumber: 'Guest',
        roleType: 'guest',
        jobRole: 'Guest (Skipped Login)',
        location: 'Preston Automotive Group'
      };

      const suggestion = db.createKbEditSuggestion({
        articleId,
        proposedTitle: body.proposedTitle ?? body.title,
        proposedCategories: body.proposedCategories ?? body.categories,
        proposedCategory: body.proposedCategory ?? body.category,
        proposedTags: body.proposedTags ?? body.tags,
        proposedDirectAnswer: body.proposedDirectAnswer ?? body.directAnswer,
        proposedContent: body.proposedContent ?? body.content,
        reason: body.reason ?? body.editSummary ?? '',
        submittedByUser: actor
      });

      if (Array.isArray(body.attachments) && body.attachments.length > 0) {
        db.addKbAttachments(articleId, body.attachments, actor, body.guestName || '');
      }

      const activeAdmins = db.listActiveAdmins();
      for (const adm of activeAdmins) {
        await dispatchEmail(db, {
          toEmail: adm.email,
          subject: `[Admin Alert] Suggested Edit to KB / SOP: "${suggestion.originalTitle}"`,
          body:
            `Hello ${adm.name},\n\n` +
            `${actor.name} (${actor.jobRole} • ${actor.location}) suggested an edit to a Knowledge Base / SOP entry:\n\n` +
            `• Target Entry: ${suggestion.originalTitle}\n` +
            `• Proposed Title: ${suggestion.proposedTitle}\n` +
            `• Categories: ${suggestion.proposedCategories.join(', ')}\n` +
            (suggestion.reason ? `• What Changed / Reason: ${suggestion.reason}\n` : '') +
            `• Proposed Direct Answer: ${suggestion.proposedDirectAnswer}\n\n` +
            `Open the Admin Back-End Portal (Admin Alerts & Action Center) to review and apply or decline this edit.\n\n` +
            `— Preston Automotive Onboarding`,
          category: 'kb_edit_suggestion',
          metadata: {
            suggestionId: suggestion.id,
            articleId: suggestion.articleId,
            submittedByUserId: actor.id,
            submittedByName: actor.name
          }
        });
      }

      broadcastKbSync('kb_edit_suggested');
      const isAdmin = Boolean(user && user.roleType === 'admin');
      return sendJson(res, 201, {
        ok: true,
        suggestion,
        articles: db.getCombinedKbArticles(),
        notifiedAdminCount: activeAdmins.length,
        myPendingKbEditSuggestions: user ? db.listUserPendingKbEditSuggestions(user.id) : [suggestion],
        adminAlerts: isAdmin ? db.getAdminAlertsSummary() : undefined,
        adminAlertCount: isAdmin ? db.getAdminAlertsSummary().totalAlertCount : 0
      });
    }

    if (pathname.startsWith('/api/kb/edit-suggestions/') && pathname.endsWith('/review') && req.method === 'POST') {
      const user = requireAdmin(req, res);
      if (!user) return;
      const sugId = decodeURIComponent(
        pathname.slice('/api/kb/edit-suggestions/'.length, -'/review'.length)
      );
      const body = await readJsonBody(req);
      const action = body.action === 'reject' ? 'reject' : 'approve';
      const { suggestion, updatedArticle } = db.reviewKbEditSuggestion(sugId, {
        action,
        adminUser: user
      });

      if (action === 'approve') {
        broadcastKbSync('kb_edit_approved');
      }

      if (action === 'approve' && suggestion.submittedByEmail) {
        await dispatchEmail(db, {
          toEmail: suggestion.submittedByEmail,
          subject: `Approved & Applied: Your Suggested Edit to "${suggestion.proposedTitle}"`,
          body:
            `Hi ${suggestion.submittedByName || 'Team Member'},\n\n` +
            `${user.name} approved and applied your suggested edit to "${suggestion.proposedTitle}" (${suggestion.proposedCategory}). The updated entry and new Updated Date are now live across Preston Automotive Group!\n\n` +
            `— Preston Automotive Onboarding`,
          category: 'kb_edit_suggestion_decision',
          metadata: {
            suggestionId: suggestion.id,
            articleId: suggestion.articleId,
            action: 'approve',
            reviewedBy: user.name
          }
        });
      }

      const adminAlerts = db.getAdminAlertsSummary();
      return sendJson(res, 200, {
        ok: true,
        suggestion,
        updatedArticle,
        articles: db.getCombinedKbArticles(),
        kbRevision: kbRevisionCounter,
        myPendingKbEditSuggestions: db.listUserPendingKbEditSuggestions(user.id),
        adminAlerts,
        kbEditSuggestions: adminAlerts.pendingKbEditSuggestions,
        adminAlertCount: adminAlerts.totalAlertCount
      });
    }

    if (pathname === '/api/kb/submit' && req.method === 'POST') {
      const user = getOptionalAuthUser(req);
      const body = await readJsonBody(req);
      if (!body.title || !String(body.title).trim() || !body.directAnswer || !String(body.directAnswer).trim()) {
        return sendJson(res, 400, { error: 'Title and Quick Answer / Summary are required.' });
      }

      const actor = user || {
        id: '',
        name: String(body.guestName || 'Team Member (Guest)').trim() || 'Team Member (Guest)',
        email: '',
        employeeNumber: 'Guest',
        roleType: 'guest',
        jobRole: 'Guest (Skipped Login)',
        location: 'Preston Automotive Group'
      };

      const tagsList = Array.isArray(body.tags)
        ? body.tags.map((t) => String(t).trim()).filter(Boolean)
        : String(body.tags || '').split(',').map((t) => t.trim()).filter(Boolean);

      const categories = normalizeKbCategories(body.categories ?? body.category);
      const section = categories.some((c) => /handbook|culture|conduct|compliance/i.test(c)) ? 'culture' : 'sales';

      const created = db.createCustomKbArticle({
        title: body.title,
        categories,
        category: categories.join(' • '),
        section,
        tags: tagsList,
        directAnswer: body.directAnswer,
        content: body.content || body.directAnswer,
        attachments: Array.isArray(body.attachments) ? body.attachments : [],
        submittedByUser: actor
      });

      const publishedImmediately = created.status === 'approved';
      let notifiedAdminCount = 0;

      if (publishedImmediately) {
        broadcastKbSync('kb_added');
      } else {
        const activeAdmins = db.listActiveAdmins();
        notifiedAdminCount = activeAdmins.length;
        const attCountNote = created.attachments?.length
          ? `\n• Attached Files (${created.attachments.length}): ${created.attachments.map((f) => f.fileName).join(', ')}`
          : '';
        for (const adm of activeAdmins) {
          await dispatchEmail(db, {
            toEmail: adm.email,
            subject: `KB Approval Requested: "${created.title}" submitted by ${actor.name}`,
            body: `Hello ${adm.name},\n\n${actor.name} (${actor.jobRole} • ${actor.location}) submitted a new Knowledge Base entry awaiting Administrator approval:\n\n• Title: ${created.title}\n• Categories: ${created.categories.join(', ')}\n• Summary / Direct Answer: ${created.directAnswer}${attCountNote}\n\nOpen the Manager Automation page or Admin Back-End Alerts to approve or decline this entry.\n\n— Preston Automotive Onboarding`,
            category: 'kb_approval_request',
            metadata: {
              articleId: created.id,
              submittedByUserId: actor.id,
              submittedByName: actor.name
            }
          });
        }
        broadcastKbSync('kb_pending_submitted');
      }

      const isLeader = Boolean(user && (user.roleType === 'admin' || user.roleType === 'manager'));
      const isAdmin = Boolean(user && user.roleType === 'admin');
      return sendJson(res, 201, {
        ok: true,
        article: created,
        status: created.status,
        publishedImmediately,
        notifiedAdminCount,
        articles: db.getCombinedKbArticles(),
        kbRevision: kbRevisionCounter,
        myPendingKbSubmissions: user ? db.listUserPendingKbSubmissions(user.id) : [created],
        pendingKbApprovalCount: isLeader ? db.listPendingKbSubmissions().length : 0,
        adminAlertCount: isAdmin ? db.getAdminAlertsSummary().totalAlertCount : 0
      });
    }

    if (pathname.startsWith('/api/kb/submissions/') && pathname.endsWith('/review') && req.method === 'POST') {
      const user = requireAdmin(req, res);
      if (!user) return;
      const subId = decodeURIComponent(
        pathname.slice('/api/kb/submissions/'.length, -'/review'.length)
      );
      const body = await readJsonBody(req);
      const action = body.action === 'reject' ? 'reject' : 'approve';
      const reviewed = db.reviewKbSubmission(subId, { action, adminUser: user });

      if (action === 'approve') {
        broadcastKbSync('kb_approved');
      }

      if (action === 'approve' && reviewed.submittedByEmail) {
        await dispatchEmail(db, {
          toEmail: reviewed.submittedByEmail,
          subject: `Approved & Live: Your Knowledge Base Entry "${reviewed.title}"`,
          body: `Hi ${reviewed.submittedByName || 'Team Member'},\n\n${user.name} approved your Knowledge Base contribution "${reviewed.title}" (${reviewed.category}). It is now live and searchable by all Preston Automotive Group users!\n\n— Preston Automotive Onboarding`,
          category: 'kb_approval_decision',
          metadata: { articleId: reviewed.id, action: 'approve', reviewedBy: user.name }
        });
      }

      const adminAlerts = db.getAdminAlertsSummary();
      return sendJson(res, 200, {
        ok: true,
        reviewed,
        hub: db.getManagerWorkflowHub(),
        articles: db.getCombinedKbArticles(),
        kbRevision: kbRevisionCounter,
        pendingKbApprovalCount: db.listPendingKbSubmissions().length,
        adminAlerts,
        adminAlertCount: adminAlerts.totalAlertCount
      });
    }

    if (pathname === '/api/kb/ask' && req.method === 'POST') {
      const user = getOptionalAuthUser(req);
      const body = await readJsonBody(req);
      if (!body.query || !String(body.query).trim()) {
        return sendJson(res, 400, { error: 'Please enter a question.' });
      }
      const combinedArticles = db.getCombinedKbArticles();
      const geminiKey = db.getSetting('gemini_api_key');
      const result = await parseAndAnswerQuestion(body.query, combinedArticles, geminiKey);

      if (user) {
        db.logSearch({
          user,
          query: result.query,
          intent: result.intent,
          matchedArticleId: result.primaryArticle.id,
          matchedTitle: result.primaryArticle.title,
          answerPreview: result.answer
        });
      }

      return sendJson(res, 200, result);
    }

    // ---------------------------------------------------------
    // FAVORITES
    // ---------------------------------------------------------
    if (pathname === '/api/favorites' && req.method === 'GET') {
      const user = requireAuth(req, res);
      if (!user) return;
      return sendJson(res, 200, { favorites: db.listFavorites(user.id) });
    }

    if (pathname === '/api/favorites/toggle' && req.method === 'POST') {
      const user = requireAuth(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const toggled = db.toggleFavorite(user.id, body);
      return sendJson(res, 200, { ...toggled, favorites: db.listFavorites(user.id) });
    }

    // ---------------------------------------------------------
    // CULTURE & COMPLIANCE HUB + SALES TRAINING + AI ROLE-PLAY
    // ---------------------------------------------------------
    if (pathname === '/api/culture/hub' && req.method === 'GET') {
      getOptionalAuthUser(req);
      const allArticles = db.getCombinedKbArticles();
      return sendJson(res, 200, {
        announcements: db.listAnnouncements(),
        cultureArticles: allArticles.filter((a) => {
          const cats = normalizeKbCategories(a.categories ?? a.category);
          return a.section === 'culture' || cats.some((c) => /handbook|culture|conduct|compliance/i.test(c));
        })
      });
    }

    if (pathname === '/api/culture/announcements' && req.method === 'POST') {
      const user = requireManagerOrAdmin(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      if (!body.title || !body.body) return sendJson(res, 400, { error: 'Title and message body required.' });
      const created = db.createAnnouncement({
        title: body.title,
        category: body.category || 'Company Update',
        locationScope: body.locationScope || 'All Preston Locations',
        body: body.body,
        pinned: Boolean(body.pinned),
        authorName: user.name
      });
      return sendJson(res, 201, { announcement: created, announcements: db.listAnnouncements() });
    }

    if (pathname === '/api/culture/concerns' && req.method === 'POST') {
      const user = requireAuth(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      if (!body.description || String(body.description).trim().length < 10) {
        return sendJson(res, 400, { error: 'Please provide details of your concern (at least 10 characters).' });
      }
      const report = db.submitConcernReport({
        user,
        isAnonymous: Boolean(body.isAnonymous),
        location: body.location || user.location,
        category: body.category || 'Workplace Conduct & Ethics',
        severity: body.severity || 'Standard',
        description: String(body.description).trim()
      });
      return sendJson(res, 201, { report });
    }

    if (pathname === '/api/sales/modules/progress' && req.method === 'POST') {
      const user = requireAuth(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const moduleProgress = db.updateModuleProgress(user.id, body);
      return sendJson(res, 200, { moduleProgress });
    }

    if (pathname === '/api/roleplay/turn' && req.method === 'POST') {
      const user = requireAuth(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const geminiKey = db.getSetting('gemini_api_key');
      const result = await processRoleplayTurn({
        scenarioId: body.scenarioId,
        messages: Array.isArray(body.messages) ? body.messages : [],
        userMessage: body.userMessage || '',
        completeNow: Boolean(body.completeNow),
        geminiApiKey: geminiKey
      });

      let savedSessionId = null;
      if (result.completed && result.turnCount > 0) {
        savedSessionId = db.saveCoachingSession({
          user,
          scenario: result.scenario,
          evaluation: result.evaluation,
          transcript: result.messages
        });
      }

      return sendJson(res, 200, {
        ...result,
        savedSessionId,
        coachingHistory: result.completed ? db.getUserCoachingSessions(user.id) : undefined
      });
    }

    if (pathname === '/api/roleplay/history' && req.method === 'GET') {
      const user = requireAuth(req, res);
      if (!user) return;
      return sendJson(res, 200, { coachingHistory: db.getUserCoachingSessions(user.id) });
    }

    // ---------------------------------------------------------
    // MANAGER WORKFLOW AUTOMATION & RETENTION HUB
    // ---------------------------------------------------------
    if (pathname === '/api/manager/hub' && req.method === 'GET') {
      const user = requireManagerOrAdmin(req, res);
      if (!user) return;
      const locFilter = urlObj.searchParams.get('location') || '';
      return sendJson(res, 200, db.getManagerWorkflowHub(locFilter));
    }

    if (pathname === '/api/manager/check-ins/complete' && req.method === 'POST') {
      const user = requireManagerOrAdmin(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      db.completeCheckIn(body.checkInId, {
        notes: body.notes || `Completed by ${user.name}`,
        stayInterview: body.stayInterview || null
      });
      return sendJson(res, 200, db.getManagerWorkflowHub());
    }

    if (pathname === '/api/manager/send-welcome' && req.method === 'POST') {
      const user = requireManagerOrAdmin(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const targetRaw = db.getUserById(body.userId);
      if (!targetRaw) return sendJson(res, 404, { error: 'Employee not found.' });
      const target = db.sanitizeUser(targetRaw);

      await dispatchEmail(db, {
        toEmail: target.email,
        subject: `Personal Welcome to ${target.location} from ${user.name}!`,
        body: body.personalMessage || `Hi ${target.name},\n\nWelcome aboard to ${target.location}! I'm thrilled to have you on our team. Your mentor ${target.assignedMentorName} and I have your workspace and Week 1 shadowing lined up. Looking forward to greeting you at 8:30 AM!\n\nBest,\n${user.name}`,
        category: 'manager_personal_welcome',
        metadata: { managerId: user.id, employeeId: target.id }
      });
      db.markManagerWelcomeSent(target.id);
      return sendJson(res, 200, { ok: true, hub: db.getManagerWorkflowHub() });
    }

    if (pathname === '/api/manager/recognize-anniversary' && req.method === 'POST') {
      const user = requireManagerOrAdmin(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const targetRaw = db.getUserById(body.userId);
      if (!targetRaw) return sendJson(res, 404, { error: 'Employee not found.' });
      const target = db.sanitizeUser(targetRaw);

      const announcement = db.createAnnouncement({
        title: `Celebrating ${target.name}'s ${body.milestone || 'PAG Milestone'} at ${target.location}!`,
        category: 'Team Recognition',
        locationScope: target.location,
        pinned: true,
        authorName: user.name,
        body: body.message || `Join us in congratulating ${target.name} (${target.jobRole}) on reaching their ${body.milestone} with Preston Automotive Group! Thank you for living our guest-first values every day.`
      });

      await dispatchEmail(db, {
        toEmail: target.email,
        subject: `Congratulations on Your ${body.milestone}, ${target.name}!`,
        body: announcement.body,
        category: 'anniversary_recognition',
        metadata: { employeeId: target.id }
      });

      return sendJson(res, 200, { ok: true, announcement });
    }

    // ---------------------------------------------------------
    // PREDICTIVE WORKFORCE ANALYTICS
    // ---------------------------------------------------------
    if (pathname === '/api/analytics/workforce' && req.method === 'GET') {
      const user = requireManagerOrAdmin(req, res);
      if (!user) return;
      return sendJson(res, 200, db.computeWorkforceAnalytics());
    }

    if (pathname === '/api/analytics/import' && req.method === 'POST') {
      const user = requireManagerOrAdmin(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const records = Array.isArray(body.records)
        ? body.records
        : parseCsvRecords(body.csvText || '');
      const summary = db.importWorkforceRecords(records);
      if (summary.totalProcessed > 0) {
        await pushBackendDirectoryToCloud(null, 'analytics_imported');
      }
      return sendJson(res, 200, { importSummary: summary, analytics: db.computeWorkforceAnalytics() });
    }

    if (pathname === '/api/analytics/export.csv' && req.method === 'GET') {
      const user = requireManagerOrAdmin(req, res);
      if (!user) return;
      const analytics = db.computeWorkforceAnalytics();
      const header = 'Employee Number,Name,Location,Role,Direct Manager,Mentor,Tenure Days,Training %,Risk Score,Risk Band,Signals';
      const rows = analytics.employeeRiskRows.map((r) => [
        r.employeeNumber,
        `"${r.name.replace(/"/g, '""')}"`,
        `"${r.location}"`,
        `"${r.jobRole}"`,
        `"${r.directManager}"`,
        `"${r.mentor}"`,
        r.tenureDays,
        r.trainingCompletionPct,
        r.riskScore,
        r.riskBand,
        `"${(r.riskSignals || []).join('; ').replace(/"/g, '""')}"`
      ].join(','));
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="preston_workforce_analytics.csv"',
        'Access-Control-Allow-Origin': '*'
      });
      return res.end([header, ...rows].join('\n'));
    }

    // ---------------------------------------------------------
    // BACK-END ADMIN PORTAL
    // ---------------------------------------------------------
    if (pathname === '/api/admin/overview' && req.method === 'GET') {
      const user = requireAdmin(req, res);
      if (!user) return;
      const forceSync = urlObj.searchParams.get('forceSync') === '1';
      await syncBackendDirectoryFromCloud({ force: forceSync, pushBackfill: true });
      await syncBackendKbFromCloud({ force: forceSync });
      const adminAlerts = db.getAdminAlertsSummary();
      return sendJson(res, 200, {
        users: db.listAllUsersForAdmin(),
        mentorCandidates: db.listMentorCandidates(),
        invites: db.listAdminInvites(),
        concernReports: db.listConcernReports(),
        kbEditSuggestions: adminAlerts.pendingKbEditSuggestions,
        pendingKbApprovals: adminAlerts.pendingKbSubmissions,
        adminAlerts,
        adminAlertCount: adminAlerts.totalAlertCount,
        outbox: db.listOutboxMessages(60),
        gatewaySettings: {
          twilioConfigured: isLiveTwilioConfigured(),
          twilioFromNumber: db.getSetting('twilio_from_number') || process.env.TWILIO_FROM_NUMBER || '',
          emailFrom: db.getSetting('email_from') || 'onboarding@prestonmotor.com',
          emailGatewayConfigured: Boolean(db.getSetting('resend_api_key') || db.getSetting('email_webhook_url')),
          geminiConfigured: Boolean(db.getSetting('gemini_api_key') || process.env.GEMINI_API_KEY || DEFAULT_BUILT_IN_GEMINI_KEY),
          publicWebAppUrl: db.getSetting('public_web_app_url') || process.env.PUBLIC_WEB_APP_URL || ''
        }
      });
    }

    if (pathname === '/api/admin/users' && req.method === 'POST') {
      const user = requireAdmin(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      await syncBackendDirectoryFromCloud({ force: false });
      const created = db.createPreRegisteredEmployee(body);
      const exportedCreated = db.exportUserForCloudDirectory(created.id);
      if (exportedCreated) {
        await pushBackendDirectoryToCloud({ users: [exportedCreated] }, 'employee_created');
      }

      const configuredWebUrl = (db.getSetting('public_web_app_url') || process.env.PUBLIC_WEB_APP_URL || '')
        .trim()
        .replace(/\/+$/, '');
      const reqOrigin = `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || `localhost:${PORT}`}`;
      const providedWebUrl = body.webAppUrl ? String(body.webAppUrl).trim().replace(/\/+$/, '') : '';
      const webAppUrl = configuredWebUrl || providedWebUrl || reqOrigin;
      const claimToken = Buffer.from(JSON.stringify({
        t: 'emp',
        name: created.name,
        email: created.email,
        empNo: created.employeeNumber,
        phone: created.phone,
        loc: created.location,
        role: created.jobRole,
        mentorName: created.assignedMentorName,
        mentorEmail: created.assignedMentorEmail,
        supName: created.supervisorName
      }), 'utf8').toString('base64url');
      const activationUrl = `${webAppUrl}/?newEmployee=1&email=${encodeURIComponent(created.email)}&empNo=${encodeURIComponent(created.employeeNumber)}&claim=${encodeURIComponent(claimToken)}`;

      const regEmail = buildNewEmployeeRegistrationEmail({
        name: created.name,
        email: created.email,
        employeeNumber: created.employeeNumber,
        location: created.location,
        role: created.jobRole,
        supervisorName: created.supervisorName,
        mentorName: created.assignedMentorName,
        webAppUrl,
        activationUrl
      });

      const emailRecord = await dispatchEmail(db, {
        toEmail: created.email,
        subject: regEmail.subject,
        body: regEmail.body,
        category: 'new_employee_registration',
        metadata: {
          userId: created.id,
          employeeNumber: created.employeeNumber,
          webAppUrl,
          activationUrl
        }
      });

      return sendJson(res, 201, {
        user: created,
        registrationEmailSent: true,
        emailDeliveryStatus: emailRecord.deliveryStatus,
        webAppUrl,
        activationUrl,
        users: db.listAllUsersForAdmin(),
        mentorCandidates: db.listMentorCandidates(),
        outbox: db.listOutboxMessages(60)
      });
    }

    if (pathname.startsWith('/api/admin/users/') && pathname.endsWith('/resend-welcome') && req.method === 'POST') {
      const adminUser = requireAdmin(req, res);
      if (!adminUser) return;
      const targetId = decodeURIComponent(
        pathname.slice('/api/admin/users/'.length, -'/resend-welcome'.length)
      );
      const rawTarget = db.getUserById(targetId);
      if (!rawTarget) return sendJson(res, 404, { error: 'User not found.' });
      const target = db.sanitizeUser(rawTarget);
      const body = await readJsonBody(req);

      const configuredWebUrl = (db.getSetting('public_web_app_url') || process.env.PUBLIC_WEB_APP_URL || '')
        .trim()
        .replace(/\/+$/, '');
      const reqOrigin = `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || `localhost:${PORT}`}`;
      const providedWebUrl = body.webAppUrl ? String(body.webAppUrl).trim().replace(/\/+$/, '') : '';
      const webAppUrl = configuredWebUrl || providedWebUrl || reqOrigin;

      let emailSubject = '';
      let emailBody = '';
      let targetLink = webAppUrl;
      let emailCategory = 'welcome_email_resend';

      if (target.status === 'pending_claim' || !target.onboardingCompleted) {
        const claimToken = Buffer.from(JSON.stringify({
          t: 'emp',
          name: target.name,
          email: target.email,
          empNo: target.employeeNumber,
          phone: target.phone,
          loc: target.location,
          role: target.jobRole,
          mentorName: target.assignedMentorName,
          mentorEmail: target.assignedMentorEmail,
          supName: target.supervisorName
        }), 'utf8').toString('base64url');
        targetLink = `${webAppUrl}/?newEmployee=1&email=${encodeURIComponent(target.email)}&empNo=${encodeURIComponent(target.employeeNumber)}&claim=${encodeURIComponent(claimToken)}`;
        const regEmail = buildNewEmployeeRegistrationEmail({
          name: target.name,
          email: target.email,
          employeeNumber: target.employeeNumber,
          location: target.location,
          role: target.jobRole,
          supervisorName: target.supervisorName,
          mentorName: target.assignedMentorName,
          webAppUrl,
          activationUrl: targetLink
        });
        emailSubject = regEmail.subject;
        emailBody = regEmail.body;
        emailCategory = 'new_employee_registration';
      } else {
        const packet = buildWelcomePacketEmail({
          name: target.name,
          employeeNumber: target.employeeNumber,
          location: target.location,
          role: target.jobRole,
          startDate: target.startDate || new Date().toISOString().slice(0, 10),
          supervisorName: target.supervisorName || 'Store Leadership',
          mentorName: target.assignedMentorName || 'Assigned Culture Mentor'
        });
        emailSubject = packet.subject;
        emailBody =
          `WEB APP LOGIN & EMPLOYEE DETAILS\n` +
          `• Onboarding Web App Link: ${webAppUrl}\n` +
          `• Registered Email: ${target.email}\n` +
          `• Employee Number: #${target.employeeNumber}\n\n` +
          packet.body;
        emailCategory = 'welcome_packet';
      }

      const emailRecord = await dispatchEmail(db, {
        toEmail: target.email,
        subject: emailSubject,
        body: emailBody,
        category: emailCategory,
        metadata: {
          userId: target.id,
          employeeNumber: target.employeeNumber,
          resentBy: adminUser.name,
          webAppUrl,
          activationUrl: targetLink
        }
      });

      const mailtoUrl = `mailto:${encodeURIComponent(target.email)}?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;

      return sendJson(res, 200, {
        ok: true,
        user: target,
        welcomeEmailResent: true,
        emailType: emailCategory,
        emailDeliveryStatus: emailRecord.deliveryStatus,
        emailSubject,
        emailBody,
        webAppUrl,
        activationUrl: targetLink,
        mailtoUrl,
        outbox: db.listOutboxMessages(60)
      });
    }

    if (pathname.startsWith('/api/admin/users/') && req.method === 'GET') {
      const user = requireAdmin(req, res);
      if (!user) return;
      const targetId = decodeURIComponent(pathname.slice('/api/admin/users/'.length));
      return sendJson(res, 200, db.getUserAdminInspector(targetId));
    }

    if (pathname.startsWith('/api/admin/users/') && req.method === 'PATCH') {
      const user = requireAdmin(req, res);
      if (!user) return;
      const targetId = decodeURIComponent(pathname.slice('/api/admin/users/'.length));
      const body = await readJsonBody(req);
      const updated = db.updateUserAdminFields(targetId, body, user);
      const exportedUpdated = db.exportUserForCloudDirectory(targetId);
      if (exportedUpdated) {
        await pushBackendDirectoryToCloud({ users: [exportedUpdated] }, 'user_updated');
      }
      return sendJson(res, 200, {
        ok: true,
        user: updated,
        users: db.listAllUsersForAdmin(),
        mentorCandidates: db.listMentorCandidates(),
        inspector: db.getUserAdminInspector(targetId)
      });
    }

    if (pathname.startsWith('/api/admin/users/') && req.method === 'DELETE') {
      const user = requireAdmin(req, res);
      if (!user) return;
      const targetId = decodeURIComponent(pathname.slice('/api/admin/users/'.length));
      const deletedUser = db.deleteUserByAdmin(targetId, user);
      const tombstones = buildUserDeletionTombstones(deletedUser, new Date().toISOString());
      await pushBackendDirectoryToCloud({ deletedUserKeys: tombstones }, 'user_deleted');
      const adminAlerts = db.getAdminAlertsSummary();
      return sendJson(res, 200, {
        ok: true,
        deletedUser,
        users: db.listAllUsersForAdmin(),
        mentorCandidates: db.listMentorCandidates(),
        managerHub: db.getManagerWorkflowHub(),
        analytics: db.computeWorkforceAnalytics(),
        pendingKbApprovalCount: db.listPendingKbSubmissions().length,
        adminAlerts,
        kbEditSuggestions: adminAlerts.pendingKbEditSuggestions,
        adminAlertCount: adminAlerts.totalAlertCount
      });
    }

    if (pathname === '/api/admin/admins' && req.method === 'POST') {
      const user = requireAdmin(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      await syncBackendDirectoryFromCloud({ force: false });
      const createdAdmin = db.createManualAdmin({
        username: body.username,
        password: body.password,
        name: body.name,
        email: body.email,
        employeeNumber: body.employeeNumber,
        phone: body.phone,
        location: body.location,
        jobRole: body.jobRole,
        createdByUser: user
      });
      const exportedAdmin = db.exportUserForCloudDirectory(createdAdmin.id);
      if (exportedAdmin) {
        await pushBackendDirectoryToCloud({ users: [exportedAdmin] }, 'admin_created');
      }

      const configuredWebUrl = (db.getSetting('public_web_app_url') || process.env.PUBLIC_WEB_APP_URL || '')
        .trim()
        .replace(/\/+$/, '');
      const providedWebUrl = body.webAppUrl ? String(body.webAppUrl).trim().replace(/\/+$/, '') : '';
      const appOrigin =
        configuredWebUrl ||
        providedWebUrl ||
        `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || `localhost:${PORT}`}`;

      const hasExplicitEmail = Boolean(body.email && String(body.email).trim());
      if (hasExplicitEmail) {
        await dispatchEmail(db, {
          toEmail: createdAdmin.email,
          subject: `Preston Automotive Onboarding: Your Administrator Account Has Been Created`,
          body:
            `Hello ${createdAdmin.name},\n\n` +
            `${user.name} has created an active Administrator account for you on the Preston Automotive Group Onboarding & Workforce Platform.\n\n` +
            `• Login Username: ${createdAdmin.username || createdAdmin.email}\n` +
            `• Employee #: #${createdAdmin.employeeNumber}\n` +
            `• Sign In URL: ${appOrigin}\n\n` +
            `Use the password provided by ${user.name} to sign in directly.\n\n` +
            `— Preston Automotive Group`,
          category: 'admin_manual_created',
          metadata: { userId: createdAdmin.id, username: createdAdmin.username, createdBy: user.name }
        });
      }

      const adminAlerts = db.getAdminAlertsSummary();
      return sendJson(res, 201, {
        ok: true,
        user: createdAdmin,
        signInUrl: appOrigin,
        users: db.listAllUsersForAdmin(),
        mentorCandidates: db.listMentorCandidates(),
        managerHub: db.getManagerWorkflowHub(),
        analytics: db.computeWorkforceAnalytics(),
        invites: db.listAdminInvites(),
        outbox: db.listOutboxMessages(60),
        adminAlerts,
        adminAlertCount: adminAlerts.totalAlertCount
      });
    }

    if (pathname === '/api/admin/invites' && req.method === 'POST') {
      const user = requireAdmin(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      await syncBackendDirectoryFromCloud({ force: false });
      const invite = db.createAdminInvite({ email: body.email, invitedByUser: user });
      await pushBackendDirectoryToCloud({ adminInvites: [invite] }, 'admin_invited');
      const configuredWebUrl = (db.getSetting('public_web_app_url') || process.env.PUBLIC_WEB_APP_URL || '')
        .trim()
        .replace(/\/+$/, '');
      const providedWebUrl = body.webAppUrl ? String(body.webAppUrl).trim().replace(/\/+$/, '') : '';
      const appOrigin = configuredWebUrl || providedWebUrl || `${req.headers['x-forwarded-proto'] || 'http'}://${req.headers.host || `localhost:${PORT}`}`;
      const inviteClaim = Buffer.from(JSON.stringify({
        t: 'adm',
        email: invite.email,
        inviteToken: invite.inviteToken,
        invitedByName: user.name
      }), 'utf8').toString('base64url');
      const inviteUrl = `${appOrigin}/?adminInvite=${encodeURIComponent(invite.inviteToken)}&email=${encodeURIComponent(invite.email)}&inviteClaim=${encodeURIComponent(inviteClaim)}`;

      await dispatchEmail(db, {
        toEmail: invite.email,
        subject: `Preston Automotive Onboarding: Admin Account Invitation from ${user.name}`,
        body: `Hello,\n\n${user.name} (${user.email}) has invited you to create an Administrator account on the Preston Automotive Group Onboarding & Workforce Platform.\n\n• Invite Code: ${invite.inviteToken}\n• Direct Activation Link: ${inviteUrl}\n\nOpen the link above (or select "Accept Admin Invite" on the app login screen) and enter your Invite Code to set up your password and phone 2FA.\n\n— Preston Automotive Group`,
        category: 'admin_invite',
        metadata: { inviteId: invite.id, inviteToken: invite.inviteToken, inviteUrl }
      });

      return sendJson(res, 201, { invite, inviteUrl, invites: db.listAdminInvites(), outbox: db.listOutboxMessages(60) });
    }

    if (pathname === '/api/admin/kb' && req.method === 'POST') {
      const user = requireAdmin(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      if (!body.title || !body.directAnswer) {
        return sendJson(res, 400, { error: 'Title and Direct Answer are required.' });
      }
      const categories = normalizeKbCategories(body.categories ?? body.category);
      const created = db.createCustomKbArticle({
        title: body.title,
        categories,
        category: categories.join(' • '),
        section: body.section || '',
        source: body.source || `Added by ${user.name}`,
        tags: String(body.tags || '').split(',').map((t) => t.trim()).filter(Boolean),
        directAnswer: body.directAnswer,
        content: body.content || body.directAnswer,
        attachments: Array.isArray(body.attachments) ? body.attachments : [],
        submittedByUser: user
      });
      broadcastKbSync('kb_admin_added');
      return sendJson(res, 201, { id: created.id, article: created, articles: db.getCombinedKbArticles(), kbRevision: kbRevisionCounter });
    }

    if (pathname.startsWith('/api/admin/concerns/') && req.method === 'PATCH') {
      const user = requireAdmin(req, res);
      if (!user) return;
      const reportId = decodeURIComponent(pathname.slice('/api/admin/concerns/'.length));
      const body = await readJsonBody(req);
      db.updateConcernReport(reportId, body);
      const adminAlerts = db.getAdminAlertsSummary();
      return sendJson(res, 200, {
        concernReports: db.listConcernReports(),
        adminAlerts,
        adminAlertCount: adminAlerts.totalAlertCount
      });
    }

    if (pathname === '/api/admin/settings' && req.method === 'POST') {
      const user = requireAdmin(req, res);
      if (!user) return;
      const body = await readJsonBody(req);
      const allowedKeys = [
        'twilio_account_sid',
        'twilio_auth_token',
        'twilio_from_number',
        'resend_api_key',
        'email_webhook_url',
        'email_from',
        'gemini_api_key',
        'public_web_app_url'
      ];
      for (const k of allowedKeys) {
        if (body[k] !== undefined) db.setSetting(k, body[k]);
      }
      return sendJson(res, 200, { ok: true });
    }

    // ---------------------------------------------------------
    // STATIC WEB HOSTING (Flutter Web at /flutter/* & Web App at /*)
    // ---------------------------------------------------------
    if (pathname.startsWith('/flutter')) {
      const rel = pathname.slice('/flutter'.length) || '/index.html';
      if (serveStaticFile(res, FLUTTER_WEB_DIR, rel)) return;
      if (serveStaticFile(res, FLUTTER_WEB_DIR, 'index.html')) return;
    }

    if (serveStaticFile(res, WEB_APP_DIR, pathname)) return;
    if (!pathname.startsWith('/api/') && serveStaticFile(res, WEB_APP_DIR, 'index.html')) return;

    return sendJson(res, 404, { error: `Route not found: ${pathname}` });
  } catch (err) {
    return sendJson(res, 400, { error: err?.message || 'Unexpected server error.' });
  }
});

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.env.NODE_ENV !== 'test' && process.env.DISABLE_CLOUD_KB_SYNC !== '1') {
    globalThis.__PAG_ENABLE_CLOUD_KB_SYNC_IN_NODE__ = true;
    globalThis.__PAG_ENABLE_CLOUD_DIR_SYNC_IN_NODE__ = true;
    syncBackendDirectoryFromCloud({ force: true, pushBackfill: true });
    syncBackendKbFromCloud({ force: true });
    setInterval(() => {
      syncBackendDirectoryFromCloud({ force: false });
      syncBackendKbFromCloud({ force: false });
    }, 10000).unref();
  }
  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Preston Automotive Onboarding Server listening on http://0.0.0.0:${PORT}`);
  });
}
