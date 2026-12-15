// Preston Automotive Group — Full Browser-Native Standalone API & Persistence Engine
// Powers the GitHub-hosted Web App (https://sending2obi-888.github.io/preston-onboarding/)
// with 100% feature parity when running statically without a separate Node.js server.

import {
  PRESTON_LOCATIONS,
  PRESTON_ROLES,
  KB_CATEGORIES,
  normalizeKbCategories,
  formatKbDateLabel,
  formatFileSizeLabel,
  resolveKbDateIso,
  KNOWLEDGE_BASE_ARTICLES,
  getBuiltInKbAttachmentById,
  mergeKbArticles,
  SALES_TRAINING_MODULES,
  CAREER_PATHS,
  DEFAULT_BUILT_IN_GEMINI_KEY,
  parseAndAnswerQuestion
} from './knowledge_base.mjs?v=1.0.32';
import { ROLEPLAY_SCENARIOS, processRoleplayTurn } from './ai_roleplay.mjs?v=1.0.32';
import {
  mergeKbCloudPayloads,
  publishKbCloudDelta,
  pullKbCloudState,
  subscribeKbCloudSse,
  fetchAttachmentDataUrlFromCloudUrl,
  dataUrlToBytes,
  isCloudKbSyncDisabled
} from './cloud_kb_sync.mjs?v=1.0.32';
import {
  isCloudDirectorySyncDisabled,
  isCloudSyncableUser,
  sanitizeUserForCloudDirectory,
  resolveMergedRoleAndJob,
  buildUserDeletionTombstones,
  userDirectoryKeys,
  dirEmpNumbersMatch,
  publishDirectoryCloudDelta,
  pullDirectoryCloudState,
  subscribeDirectoryCloudSse
} from './cloud_directory_sync.mjs?v=1.0.32';

const STORAGE_KEY = 'pag_gh_webapp_db_v1';
const IDB_NAME = 'pag_kb_files_idb_v1';
const IDB_STORE = 'kb_attachment_blobs';
const DEFAULT_PUBLIC_WEB_APP_URL = 'https://sending2obi-888.github.io/preston-onboarding';

const DEFAULT_MENTORS_BY_LOCATION = {
  'Preston Hyundai of Millsboro': { name: 'Theresa Whalen', email: 'twhalen@prestonmotor.com' },
  'Boulevard Lincoln': { name: 'Liam O\'Connor', email: 'liam.oconnor@prestonmotor.com' },
  'Boulevard Ford of Millsboro': { name: 'Kayla Bennett', email: 'kayla.bennett@prestonmotor.com' },
  'Preston Ford (Autoplex)': { name: 'Brianna Hayes', email: 'brianna.hayes@prestonmotor.com' },
  'Preston Chrysler Dodge Jeep RAM': { name: 'Brianna Hayes', email: 'brianna.hayes@prestonmotor.com' },
  default: { name: 'Theresa Whalen', email: 'twhalen@prestonmotor.com' }
};

let memoryFallbackStore = null;
const memoryAttachmentBlobs = new Map();

function openAttachmentIdb() {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function putStandaloneAttachmentBlob(id, dataUrl) {
  memoryAttachmentBlobs.set(id, dataUrl);
  const idb = await openAttachmentIdb();
  if (!idb) return;
  await new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(dataUrl, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function getStandaloneAttachmentBlob(id, inlineFallback = '') {
  if (memoryAttachmentBlobs.has(id)) return memoryAttachmentBlobs.get(id);
  const idb = await openAttachmentIdb();
  if (idb) {
    const found = await new Promise((resolve) => {
      try {
        const tx = idb.transaction(IDB_STORE, 'readonly');
        const req = tx.objectStore(IDB_STORE).get(id);
        req.onsuccess = () => resolve(req.result || '');
        req.onerror = () => resolve('');
      } catch {
        resolve('');
      }
    });
    if (found) {
      memoryAttachmentBlobs.set(id, found);
      return found;
    }
  }
  return inlineFallback || '';
}

async function deleteStandaloneAttachmentBlob(id) {
  memoryAttachmentBlobs.delete(id);
  const idb = await openAttachmentIdb();
  if (!idb) return;
  await new Promise((resolve) => {
    try {
      const tx = idb.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

function randomHex(byteCount = 16) {
  const bytes = new Uint8Array(byteCount);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomUuid() {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `${randomHex(4)}-${randomHex(2)}-${randomHex(2)}-${randomHex(2)}-${randomHex(6)}`;
}

async function sha256Hex(input) {
  const data = new TextEncoder().encode(String(input));
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function hashPasswordWeb(password) {
  const salt = randomHex(16);
  const digest = await sha256Hex(`${salt}:${String(password)}`);
  return `sha256:${salt}:${digest}`;
}

export async function verifyPasswordWeb(password, storedHash) {
  if (!storedHash || !storedHash.startsWith('sha256:')) return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3) return false;
  const [, salt, expected] = parts;
  const actual = await sha256Hex(`${salt}:${String(password)}`);
  return actual === expected;
}

export const PASSWORD_POLICY_SUMMARY =
  'At least 8 characters total, including 1 capital letter, 1 number, and 1 special character';

export function validatePasswordPolicy(password, label = 'Password') {
  const pw = String(password ?? '');
  const missing = [];
  if (pw.length < 8) missing.push('at least 8 characters total');
  if (!/[A-Z]/.test(pw)) missing.push('1 capital letter');
  if (!/[0-9]/.test(pw)) missing.push('1 number');
  if (!/[^A-Za-z0-9]/.test(pw)) missing.push('1 special character');
  if (missing.length > 0) {
    return {
      ok: false,
      error: `${label} must contain at least 8 characters total, 1 capital letter, 1 number, and 1 special character (missing: ${missing.join(', ')}).`
    };
  }
  return { ok: true, error: '' };
}

export function encodeClaimToken(payloadObj) {
  const json = JSON.stringify(payloadObj);
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  const b64 = typeof btoa === 'function'
    ? btoa(binary)
    : Buffer.from(json, 'utf8').toString('base64');
  return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeClaimToken(token) {
  if (!token) return null;
  try {
    const normalized = String(token).replace(/-/g, '+').replace(/_/g, '/');
    const padded = normalized + '='.repeat((4 - (normalized.length % 4)) % 4);
    let json = '';
    if (typeof atob === 'function') {
      const binary = atob(padded);
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      json = new TextDecoder().decode(bytes);
    } else {
      json = Buffer.from(padded, 'base64').toString('utf8');
    }
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function normalizeEmployeeNumber(raw) {
  let s = String(raw || '').trim().toLowerCase();
  s = s.replace(/^(?:employee|emp)\b[\s.#:-]*/i, '');
  s = s.replace(/^(?:number|num|no|id)\b[\s.#:-]*/i, '');
  s = s.replace(/^[#:\s-]+/, '').replace(/\s+/g, '');
  return s;
}

export function employeeNumbersMatch(a, b) {
  const na = normalizeEmployeeNumber(a);
  const nb = normalizeEmployeeNumber(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  if (/^\d+$/.test(na) && /^\d+$/.test(nb)) {
    return (na.replace(/^0+/, '') || '0') === (nb.replace(/^0+/, '') || '0');
  }
  return false;
}

function compactAlnumWeb(val) {
  return String(val || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function matchesUserIdentifier(userObj, rawIdentifier) {
  const ident = String(rawIdentifier || '').trim().toLowerCase();
  if (!ident || !userObj) return false;
  const username = String(userObj.username || '').trim().toLowerCase();
  const email = String(userObj.email || '').trim().toLowerCase();
  const name = String(userObj.name || '').trim().toLowerCase();
  if ((username && username === ident) || email === ident || name === ident) return true;
  const identCompact = compactAlnumWeb(ident);
  if (username && identCompact.length >= 2 && compactAlnumWeb(username) === identCompact) return true;
  if (identCompact.length >= 2 && compactAlnumWeb(name) === identCompact) return true;
  if (!ident.includes('@') && email.includes('@')) {
    const localPart = email.split('@')[0];
    if (localPart === ident) return true;
    if (identCompact.length >= 2 && compactAlnumWeb(localPart) === identCompact) return true;
  }
  return false;
}

async function verifyCandidatePasswordWeb(rawPassword, storedHash) {
  if (!storedHash) return false;
  const exact = String(rawPassword ?? '');
  if (await verifyPasswordWeb(exact, storedHash)) return true;
  const trimmed = exact.trim();
  if (trimmed !== exact && trimmed.length >= 8) {
    return verifyPasswordWeb(trimmed, storedHash);
  }
  return false;
}

async function findAllUsersInStoreByIdentifier(store, rawIdentifier) {
  const clean = String(rawIdentifier || '').trim();
  if (!clean || !Array.isArray(store?.users)) return [];
  const lower = clean.toLowerCase();
  const compact = compactAlnumWeb(clean);
  const seenIds = new Set();
  const matches = [];
  const pushMatch = (u) => {
    if (u && u.id && !seenIds.has(u.id)) {
      seenIds.add(u.id);
      matches.push(u);
    }
  };

  for (const u of store.users) {
    if (String(u.email || '').trim().toLowerCase() === lower) pushMatch(u);
  }
  for (const u of store.users) {
    if (u.username && String(u.username).trim().toLowerCase() === lower) pushMatch(u);
  }
  if (lower.includes('@')) {
    const emailDigest = await sha256Hex(lower);
    for (const u of store.users) {
      if (Array.isArray(u.altEmailSha256) && u.altEmailSha256.includes(emailDigest)) {
        pushMatch(u);
      }
    }
  }
  for (const u of store.users) {
    if (String(u.name || '').trim().toLowerCase() === lower) pushMatch(u);
  }
  for (const u of store.users) {
    if (employeeNumbersMatch(u.employeeNumber, clean)) pushMatch(u);
  }
  if (compact.length >= 2) {
    for (const u of store.users) {
      if (u.username && compactAlnumWeb(u.username) === compact) pushMatch(u);
    }
    for (const u of store.users) {
      if (compactAlnumWeb(u.name) === compact) pushMatch(u);
    }
  }
  if (!lower.includes('@')) {
    for (const u of store.users) {
      const em = String(u.email || '').trim().toLowerCase();
      if (em.includes('@')) {
        const local = em.split('@')[0];
        if (local === lower || (compact.length >= 2 && compactAlnumWeb(local) === compact)) {
          pushMatch(u);
        }
      }
      const un = String(u.username || '').trim().toLowerCase();
      if (un.includes('@')) {
        const unLocal = un.split('@')[0];
        if (unLocal === lower || (compact.length >= 2 && compactAlnumWeb(unLocal) === compact)) {
          pushMatch(u);
        }
      }
    }
  }
  return matches;
}

async function findUserInStoreByIdentifier(store, rawIdentifier) {
  const candidates = await findAllUsersInStoreByIdentifier(store, rawIdentifier);
  return candidates[0] || null;
}

function findUserInStoreByIdentifierAndEmpNo(store, rawIdentifier, rawEmpNo) {
  const cleanIdent = String(rawIdentifier || '').trim();
  const cleanEmp = String(rawEmpNo || '').trim();
  if (!cleanIdent || !cleanEmp) return null;

  const exact = store.users.find(
    (u) =>
      String(u.email || '').trim().toLowerCase() === cleanIdent.toLowerCase() &&
      String(u.employeeNumber || '').trim().toLowerCase() === cleanEmp.toLowerCase()
  );
  if (exact) return exact;

  return (
    store.users.find(
      (u) =>
        matchesUserIdentifier(u, cleanIdent) &&
        employeeNumbersMatch(u.employeeNumber, cleanEmp)
    ) || null
  );
}

function addDaysIso(dateStr, days) {
  const base = dateStr ? new Date(`${dateStr}T12:00:00Z`) : new Date();
  const validBase = Number.isNaN(base.getTime()) ? new Date() : base;
  validBase.setUTCDate(validBase.getUTCDate() + days);
  return validBase.toISOString().slice(0, 10);
}

function daysAgoDateStr(daysAgo) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - daysAgo);
  return d.toISOString().slice(0, 10);
}

function daysBetween(startDateStr, endDate = new Date()) {
  if (!startDateStr) return 1;
  const d = new Date(`${startDateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return 1;
  return Math.max(1, Math.floor((endDate.getTime() - d.getTime()) / (1000 * 60 * 60 * 24)));
}

function maskPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length < 4) return 'Phone on file';
  return `(***) ***-${digits.slice(-4)}`;
}

function buildProvisionedSystems(empNo, email) {
  return {
    crm: {
      label: 'CDK Modern Retail CRM & VinSolutions',
      status: 'Provisioned',
      username: email,
      loginUrl: 'https://launch.cdkunify.com',
      provisionedAt: new Date().toISOString()
    },
    dms: {
      label: 'CDK Drive / Dealertrack / AutoFi',
      status: 'Provisioned',
      username: `PAG-${empNo}`,
      loginUrl: 'https://www.dealertrack.com',
      provisionedAt: new Date().toISOString()
    },
    dialer: {
      label: 'PAG Cloud Sales Dialer',
      status: 'Active',
      extension: `x${String(empNo).slice(-4).padStart(4, '4')}`,
      provisionedAt: new Date().toISOString()
    },
    callRecording: {
      label: 'Recorded-Line Quality Assurance',
      status: 'Active (MD/DE Two-Party Disclosure Enabled)',
      provisionedAt: new Date().toISOString()
    }
  };
}

function buildPendingSystems() {
  return {
    crm: { label: 'CDK Modern Retail CRM & VinSolutions', status: 'Pending Onboarding', loginUrl: 'https://launch.cdkunify.com' },
    dms: { label: 'CDK Drive / Dealertrack DMS', status: 'Pending Onboarding', loginUrl: 'https://www.dealertrack.com' },
    dialer: { label: 'PAG Cloud Sales Dialer', status: 'Pending Onboarding', loginUrl: 'internal://pag-dialer' },
    callRecording: { label: 'Recorded-Line QA Vault', status: 'Pending Onboarding', loginUrl: 'internal://pag-qa-vault' }
  };
}

function buildDefaultMetrics() {
  return {
    timeToFirstSaleDays: null,
    timeToFirstBilledHourDays: null,
    monthlyUnits: 0,
    callOffsLast30d: 0,
    shiftSwapsLast30d: 0,
    trainingVelocityDelta: 0,
    csiScore: null,
    certifications: [],
    exited: false,
    exitDate: null
  };
}

function buildWelcomePacketEmail({ name, employeeNumber, location, role, startDate, supervisorName, mentorName }) {
  const subject = `Welcome to Preston Automotive Group, ${name}! Your Day 1 Readiness Packet (${location})`;
  const body = `Welcome to the Preston Automotive Group family, ${name}!

We are thrilled to have you joining ${location} as a ${role} (Employee #${employeeNumber}) starting on ${startDate}.

============================================================
1. YOUR DAY 1 SCHEDULE
============================================================
• 8:30 AM — Arrive at ${location} Main Reception Desk
• 8:45 AM — Join Morning Store Huddle & Team Introduction
• 9:15 AM — HR I-9, Payroll Direct Deposit & 401(k) Orientation
• 10:30 AM — System Login Verification (CDK Unify SSO, VinSolutions, DMS, Dialer & Call Recording)
• 12:00 PM — Welcome Lunch with Your Assigned Culture Mentor (${mentorName})
• 1:15 PM — Showroom Tour, KeyTrak Orientation & 12-Step Deal Shadowing
• 4:00 PM — End-of-Day Debrief with ${supervisorName}

============================================================
2. WHO TO ASK FOR ON ARRIVAL
============================================================
• Direct Supervisor: ${supervisorName}
• Peer Buddy / Culture Mentor: ${mentorName}

============================================================
3. DRESS CODE & DAY 1 CHECKLIST
============================================================
[ ] Valid Driver's License (for lot, demo & insurance verification)
[ ] I-9 Identification & Direct Deposit Routing/Account Details
[ ] Smartphone (to access CDK Modern Retail CRM, CRM Video & Preston Onboarding Web App)

See you on Day 1!
— Preston Automotive Group People & AI Operations`;
  return { subject, body };
}

function buildNewEmployeeRegistrationEmail({
  name,
  email,
  employeeNumber,
  location,
  role,
  supervisorName,
  mentorName,
  webAppUrl,
  activationUrl
}) {
  const cleanWebUrl = String(webAppUrl || '').trim() || DEFAULT_PUBLIC_WEB_APP_URL;
  const directLink =
    String(activationUrl || '').trim() ||
    `${cleanWebUrl.replace(/\/+$/, '')}/?newEmployee=1&email=${encodeURIComponent(email)}&empNo=${encodeURIComponent(employeeNumber)}`;

  const subject = `Welcome to Preston Automotive Group! Your Onboarding Web App Link & Employee #${employeeNumber}`;
  const body = `Hello ${name},

Welcome to Preston Automotive Group! Your Administrator has registered your onboarding profile for ${location} (${role}).

============================================================
YOUR LOGIN DETAILS & WEB APP LINK
============================================================
• Web App Link: ${cleanWebUrl}
• Direct New-Employee Activation Link: ${directLink}
• Registered Email: ${email}
• Your Employee Number: ${employeeNumber}
• Assigned Culture Mentor: ${mentorName || 'Assigned Mentor'}
• Direct Supervisor: ${supervisorName || 'Store Leadership'}

============================================================
HOW TO ACTIVATE YOUR ACCOUNT
============================================================
1. Open the Preston Automotive Onboarding Web App:
   ${directLink}
2. Select "I am a New Employee" on the login screen.
3. Enter your Email (${email}) and Employee Number (${employeeNumber}).
4. Create your new password and verify your phone number to complete your 6-question onboarding setup.

We're excited to have you on the team!
— Preston Automotive Group People & AI Operations`;

  return { subject, body, webAppUrl: cleanWebUrl, activationUrl: directLink };
}

function buildNewHirePasswordSetupEmail({
  name,
  email,
  employeeNumber,
  location,
  role,
  supervisorName,
  mentorName,
  webAppUrl,
  passwordSetupUrl,
  source = 'web'
}) {
  const cleanWebUrl = String(webAppUrl || '').trim().replace(/\/+$/, '') || DEFAULT_PUBLIC_WEB_APP_URL;
  const setupLink =
    String(passwordSetupUrl || '').trim() ||
    `${cleanWebUrl}/?createPassword=1&source=${encodeURIComponent(source)}&email=${encodeURIComponent(email)}&empNo=${encodeURIComponent(employeeNumber)}`;

  const returnTargetText =
    source === 'mobile'
      ? 'the Preston Automotive Onboarding mobile app (or web app)'
      : 'the Preston Automotive Onboarding web app (or mobile app)';

  const subject = `Create Your Preston Automotive Onboarding Password (Employee #${employeeNumber})`;
  const body = `Hello ${name},

We verified your first-time New Hire login request for ${location || 'Preston Automotive Group'} (${role || 'Team Member'}).

============================================================
CREATE YOUR NEW PASSWORD (OPENS IN BROWSER)
============================================================
Click the secure link below to create your new password in your browser:
${setupLink}

• Username: ${name}
• Registered Email: ${email}
• Employee Number: #${employeeNumber}
• Assigned Culture Mentor: ${mentorName || 'Assigned Mentor'}
• Direct Supervisor: ${supervisorName || 'Store Leadership'}

============================================================
WHAT HAPPENS NEXT
============================================================
1. Open the link above in your browser and choose your new password (at least 8 characters total, including 1 capital letter, 1 number, and 1 special character).
2. As soon as you finish creating your password, the page will automatically direct you back to ${returnTargetText}.
3. Sign in with your Username ("${name}") or Email ("${email}") and your newly created password!

Welcome to the team!
— Preston Automotive Group People & AI Operations`;

  return { subject, body, webAppUrl: cleanWebUrl, passwordSetupUrl: setupLink };
}

function ensureMilestoneScheduleInStore(store, userId, employeeName, location, managerName, startDate) {
  if (store.checkIns.some((c) => c.userId === userId)) return;

  const milestones = [
    { type: 'week_1', label: 'Week 1 Mandatory 1-on-1 & System Readiness Check', offsetDays: 5 },
    { type: 'day_30', label: 'Day 30 Milestone Review & Ramp Check', offsetDays: 30 },
    { type: 'day_60', label: 'Day 60 Milestone + Guided Stay Interview', offsetDays: 60 },
    { type: 'day_90', label: 'Day 90 Retention Review, Stay Interview & Certification Gate', offsetDays: 90 },
    { type: 'day_120', label: 'Month 4 Bimonthly Career Path Touchpoint', offsetDays: 120 },
    { type: 'day_180', label: '6-Month Anniversary Recognition & Mid-Year Progression Review', offsetDays: 180 },
    { type: 'day_365', label: '1-Year PAG Anniversary Team Recognition & Senior Tier Review', offsetDays: 365 }
  ];

  const now = new Date().toISOString();
  const todayStr = now.slice(0, 10);

  for (const m of milestones) {
    const due = addDaysIso(startDate, m.offsetDays);
    const isOverdue = due < todayStr;
    const gmFlag = isOverdue && (m.type === 'day_30' || m.type === 'day_60');
    store.checkIns.push({
      id: randomUuid(),
      userId,
      employeeName,
      location,
      managerName,
      milestoneType: m.type,
      milestoneLabel: m.label,
      dueDate: due,
      status: isOverdue ? 'overdue' : 'scheduled',
      gmFlagged: gmFlag,
      notes: '',
      stayInterview: {},
      completedAt: '',
      createdAt: now
    });
  }
}

const ADMIN_8886_HASH_REV = 2;
// Salted Web Crypto SHA-256 one-way digest (zero plaintext passwords stored in repository)
const ADMIN_8886_PW_HASH =
  'sha256:bc2e8236793b6770b274bb656726e406:5e3d4257f53badbbbc3631009e114fa20336a5660182609cc87eb80d52230967';
const ADMIN_8886_ALT_EMAIL_SHA256 = [
  'dc22eb2ecd11e5c69f62cb5097e09f8bffde75512c2cb75d9806ed57704efd33',
  'd1adcea3db6fe86563f75062a19e71867e6b345165b9ae7b8645b25d8b69f9f0',
  '4198372378e05a803e5cddd94e2ef4425773bf239c4e4d902580ebf4173101a8'
];

function ensureAdmin8886InStore(store) {
  if (!store || !Array.isArray(store.users) || store.skipDefaultAdmin) return false;
  if (store.admin8886HashRev === ADMIN_8886_HASH_REV) return false;

  const now = new Date().toISOString();
  const existing = store.users.find(
    (u) =>
      employeeNumbersMatch(u.employeeNumber, '8886') ||
      String(u.name || '').trim().toLowerCase() === 'obi onyeador'
  );

  if (existing) {
    existing.name = 'Obi Onyeador';
    existing.employeeNumber = '8886';
    existing.passwordHash = ADMIN_8886_PW_HASH;
    existing.altEmailSha256 = ADMIN_8886_ALT_EMAIL_SHA256;
    existing.roleType = 'admin';
    existing.jobRole = existing.jobRole || 'Chief AI Officer & Platform Admin';
    existing.status = 'active';
    existing.onboardingCompleted = true;
    existing.updatedAt = now;
  } else {
    store.users.unshift({
      id: randomUuid(),
      name: 'Obi Onyeador',
      email: 'oonyeador@prestonmotor.com',
      altEmailSha256: ADMIN_8886_ALT_EMAIL_SHA256,
      employeeNumber: '8886',
      passwordHash: ADMIN_8886_PW_HASH,
      phone: '',
      twoFactorEnabled: true,
      roleType: 'admin',
      jobRole: 'Chief AI Officer & Platform Admin',
      location: 'Preston Hyundai of Millsboro',
      startDate: '2024-05-15',
      soldCarsBefore: true,
      soldWhere: 'Boulevard Lincoln & Preston Hyundai of Millsboro',
      soldAtPrestonBefore: true,
      supervisorName: 'PAG Executive Leadership',
      supervisorEmail: 'leadership@prestonmotor.com',
      assignedMentorName: 'Executive Peer Group',
      assignedMentorEmail: 'leadership@prestonmotor.com',
      managerWelcomeSent: true,
      status: 'active',
      onboardingCompleted: true,
      systemAccess: buildProvisionedSystems('8886', 'oonyeador@prestonmotor.com'),
      metrics: {
        ...buildDefaultMetrics(),
        certifications: ['Google AI Professional', 'Platform Administrator', 'Lincoln Luxury Specialist'],
        monthlyUnits: 18,
        exited: false
      },
      createdAt: now,
      updatedAt: now
    });
  }

  store.admin8886HashRev = ADMIN_8886_HASH_REV;
  return true;
}

async function createInitialSeedStore({ skipDefaultAdmin = false } = {}) {
  const now = new Date().toISOString();
  // Generate non-hardcoded random password hashes for seeded cohort users (no plaintext secrets in source!)
  const randomSeedHash = await hashPasswordWeb(randomHex(18));

  const store = {
    version: 1,
    skipDefaultAdmin: Boolean(skipDefaultAdmin),
    users: [],
    sessions: [],
    otpChallenges: [],
    biometricCredentials: [],
    biometricChallenges: [],
    adminInvites: [],
    searchLogs: [],
    coachingSessions: [],
    favorites: [],
    moduleProgress: {},
    checkIns: [],
    announcements: [],
    concernReports: [],
    customKbArticles: [],
    kbEditSuggestions: [],
    kbAttachments: [],
    deletedKbArticleIds: {},
    deletedKbAttachmentIds: {},
    outboxMessages: [],
    settings: {
      public_web_app_url: DEFAULT_PUBLIC_WEB_APP_URL,
      email_from: 'onboarding@prestonmotor.com',
      twilio_account_sid: '',
      twilio_auth_token: '',
      twilio_from_number: '',
      resend_api_key: '',
      email_webhook_url: '',
      gemini_api_key: ''
    }
  };

  if (!skipDefaultAdmin) {
    ensureAdmin8886InStore(store);
  }

  // 1. Store Manager: Theresa Whalen
  const theresaId = randomUuid();
  store.users.push({
    id: theresaId,
    name: 'Theresa Whalen',
    email: 'twhalen@prestonmotor.com',
    employeeNumber: '4102',
    passwordHash: randomSeedHash,
    phone: '(302) 555-4102',
    twoFactorEnabled: true,
    roleType: 'manager',
    jobRole: 'Sales Manager',
    location: 'Preston Hyundai of Millsboro',
    startDate: '2021-03-10',
    soldCarsBefore: true,
    soldWhere: 'Preston Automotive Group',
    soldAtPrestonBefore: true,
    supervisorName: 'PAG Executive Leadership',
    supervisorEmail: 'leadership@prestonmotor.com',
    assignedMentorName: 'PAG Executive Leadership',
    assignedMentorEmail: 'leadership@prestonmotor.com',
    managerWelcomeSent: true,
    status: 'active',
    onboardingCompleted: true,
    systemAccess: buildProvisionedSystems('4102', 'twhalen@prestonmotor.com'),
    metrics: { ...buildDefaultMetrics(), certifications: ['Hyundai Sales Leadership', 'CDK Unify Manager'], exited: false },
    createdAt: now,
    updatedAt: now
  });

  // 2. Two Pre-Registered New Employees ready for "I am a New Employee" claim flow
  const pendingNewHires = [
    {
      name: 'Alex Rivera',
      email: 'alex.rivera@prestonmotor.com',
      employeeNumber: '9201',
      phone: '(302) 555-9201',
      location: 'Preston Hyundai of Millsboro',
      jobRole: 'Sales Consultant',
      supervisorName: 'Theresa Whalen',
      supervisorEmail: 'twhalen@prestonmotor.com',
      assignedMentorName: 'Theresa Whalen',
      assignedMentorEmail: 'twhalen@prestonmotor.com'
    },
    {
      name: 'Morgan Blake',
      email: 'morgan.blake@prestonmotor.com',
      employeeNumber: '9202',
      phone: '(302) 555-9202',
      location: 'Boulevard Lincoln',
      jobRole: 'Luxury Specialist',
      supervisorName: 'Marcus Vance',
      supervisorEmail: 'mvance@prestonmotor.com',
      assignedMentorName: 'Theresa Whalen',
      assignedMentorEmail: 'twhalen@prestonmotor.com'
    }
  ];

  for (const nh of pendingNewHires) {
    store.users.push({
      id: randomUuid(),
      name: nh.name,
      email: nh.email,
      employeeNumber: nh.employeeNumber,
      passwordHash: '',
      phone: nh.phone,
      twoFactorEnabled: true,
      roleType: 'employee',
      jobRole: nh.jobRole,
      location: nh.location,
      startDate: '',
      soldCarsBefore: false,
      soldWhere: '',
      soldAtPrestonBefore: false,
      supervisorName: nh.supervisorName,
      supervisorEmail: nh.supervisorEmail,
      assignedMentorName: nh.assignedMentorName,
      assignedMentorEmail: nh.assignedMentorEmail,
      managerWelcomeSent: false,
      status: 'pending_claim',
      onboardingCompleted: false,
      systemAccess: buildPendingSystems(),
      metrics: buildDefaultMetrics(),
      createdAt: now,
      updatedAt: now
    });
  }

  // 3. Active Cohort Employees Across Lifecycle Milestones
  const activeSeeds = [
    {
      name: 'Kayla Bennett',
      email: 'kayla.bennett@prestonmotor.com',
      empNo: '9088',
      phone: '(302) 555-9088',
      role: 'Sales Consultant',
      location: 'Preston Hyundai of Millsboro',
      daysAgo: 68,
      soldBefore: false,
      soldWhere: '',
      prestonAlumni: false,
      supervisor: 'Theresa Whalen',
      supEmail: 'twhalen@prestonmotor.com',
      mentor: 'Theresa Whalen',
      mentorEmail: 'twhalen@prestonmotor.com',
      welcomeSent: true,
      metrics: {
        ...buildDefaultMetrics(),
        timeToFirstSaleDays: 7,
        monthlyUnits: 13,
        callOffsLast30d: 0,
        shiftSwapsLast30d: 1,
        trainingVelocityDelta: 12,
        certifications: ['Hyundai Brand Certified', 'CDK University 6560-6561'],
        exited: false
      },
      completedMods: ['mod-crm-training', 'mod-call-disclosures', 'mod-product-walkarounds', 'mod-deal-shadowing', 'mod-fi-referrals'],
      completeCheckIns: ['week_1', 'day_30']
    },
    {
      name: 'Devin Carter',
      email: 'devin.carter@prestonmotor.com',
      empNo: '9104',
      phone: '(302) 555-9104',
      role: 'Sales Consultant',
      location: 'Boulevard Ford of Millsboro',
      daysAgo: 38,
      soldBefore: true,
      soldWhere: 'Independent Used Auto (Dover, DE)',
      prestonAlumni: false,
      supervisor: 'David Wilson',
      supEmail: 'dwilson@prestonmotor.com',
      mentor: 'Kayla Bennett',
      mentorEmail: 'kayla.bennett@prestonmotor.com',
      welcomeSent: false,
      metrics: {
        ...buildDefaultMetrics(),
        timeToFirstSaleDays: 16,
        monthlyUnits: 4.5,
        callOffsLast30d: 2,
        shiftSwapsLast30d: 3,
        trainingVelocityDelta: -35,
        certifications: [],
        exited: false
      },
      completedMods: ['mod-crm-training'],
      completeCheckIns: ['week_1']
    },
    {
      name: 'Liam O\'Connor',
      email: 'liam.oconnor@prestonmotor.com',
      empNo: '9045',
      phone: '(302) 555-9045',
      role: 'Luxury Specialist',
      location: 'Boulevard Lincoln',
      daysAgo: 182,
      soldBefore: true,
      soldWhere: 'Preston Ford (Autoplex)',
      prestonAlumni: true,
      supervisor: 'Marcus Vance',
      supEmail: 'mvance@prestonmotor.com',
      mentor: 'Theresa Whalen',
      mentorEmail: 'twhalen@prestonmotor.com',
      welcomeSent: true,
      metrics: {
        ...buildDefaultMetrics(),
        timeToFirstSaleDays: 5,
        monthlyUnits: 16.5,
        callOffsLast30d: 0,
        shiftSwapsLast30d: 0,
        trainingVelocityDelta: 15,
        certifications: ['Lincoln Black Label Ambassador', 'BlueCruise Specialist', 'CDK CRM Video Certified'],
        exited: false
      },
      completedMods: ['mod-crm-training', 'mod-call-disclosures', 'mod-product-walkarounds', 'mod-deal-shadowing', 'mod-fi-referrals', 'mod-csi-expectations'],
      completeCheckIns: ['week_1', 'day_30', 'day_60', 'day_90', 'day_120']
    },
    {
      name: 'Brianna Hayes',
      email: 'brianna.hayes@prestonmotor.com',
      empNo: '8970',
      phone: '(410) 555-8970',
      role: 'Sales Consultant',
      location: 'Preston Ford (Autoplex)',
      daysAgo: 366,
      soldBefore: false,
      soldWhere: '',
      prestonAlumni: false,
      supervisor: 'Brian Summers',
      supEmail: 'bsummers@prestonmotor.com',
      mentor: 'Theresa Whalen',
      mentorEmail: 'twhalen@prestonmotor.com',
      welcomeSent: true,
      metrics: {
        ...buildDefaultMetrics(),
        timeToFirstSaleDays: 8,
        monthlyUnits: 18,
        callOffsLast30d: 0,
        shiftSwapsLast30d: 0,
        trainingVelocityDelta: 10,
        certifications: ['Ford Master Certified', 'PAG Certified Culture Mentor', 'AutoFi Desk Pro'],
        exited: false
      },
      completedMods: ['mod-crm-training', 'mod-call-disclosures', 'mod-product-walkarounds', 'mod-deal-shadowing', 'mod-fi-referrals', 'mod-csi-expectations'],
      completeCheckIns: ['week_1', 'day_30', 'day_60', 'day_90', 'day_120', 'day_180']
    },
    {
      name: 'Tyler Reed',
      email: 'tyler.reed@prestonmotor.com',
      empNo: '9130',
      phone: '(302) 555-9130',
      role: 'Technician / Apprentice',
      location: 'Preston Chrysler Dodge Jeep RAM',
      daysAgo: 66,
      soldBefore: false,
      soldWhere: '',
      prestonAlumni: false,
      supervisor: 'Ryan Keller',
      supEmail: 'rkeller@prestonmotor.com',
      mentor: 'Brianna Hayes',
      mentorEmail: 'brianna.hayes@prestonmotor.com',
      welcomeSent: true,
      metrics: {
        ...buildDefaultMetrics(),
        timeToFirstSaleDays: null,
        timeToFirstBilledHourDays: 9,
        monthlyUnits: 0,
        callOffsLast30d: 3,
        shiftSwapsLast30d: 4,
        trainingVelocityDelta: -42,
        certifications: ['Shop Lift Safety'],
        exited: false
      },
      completedMods: ['mod-crm-training'],
      completeCheckIns: ['week_1', 'day_30']
    },
    {
      name: 'Noah Alvarez (Exited)',
      email: 'noah.alvarez.alumni@prestonmotor.com',
      empNo: '9012',
      phone: '(302) 555-9012',
      role: 'Sales Consultant',
      location: 'Preston Chrysler Dodge Jeep RAM',
      daysAgo: 140,
      soldBefore: false,
      soldWhere: '',
      prestonAlumni: false,
      supervisor: 'Ryan Keller',
      supEmail: 'rkeller@prestonmotor.com',
      mentor: 'Brianna Hayes',
      mentorEmail: 'brianna.hayes@prestonmotor.com',
      welcomeSent: true,
      metrics: {
        ...buildDefaultMetrics(),
        exited: true,
        daysEmployedAtExit: 52,
        exitReason: 'Scheduling friction & missed 30-day check-in'
      },
      completedMods: [],
      completeCheckIns: []
    },
    {
      name: 'Chloe Summers (Exited)',
      email: 'chloe.summers.alumni@prestonmotor.com',
      empNo: '9029',
      phone: '(302) 555-9029',
      role: 'BDC Representative',
      location: 'Preston Chrysler Dodge Jeep RAM',
      daysAgo: 115,
      soldBefore: false,
      soldWhere: '',
      prestonAlumni: false,
      supervisor: 'Ryan Keller',
      supEmail: 'rkeller@prestonmotor.com',
      mentor: 'Brianna Hayes',
      mentorEmail: 'brianna.hayes@prestonmotor.com',
      welcomeSent: true,
      metrics: {
        ...buildDefaultMetrics(),
        exited: true,
        daysEmployedAtExit: 74,
        exitReason: 'Role confusion on BDC transfer rules'
      },
      completedMods: [],
      completeCheckIns: []
    }
  ];

  const empByNo = {};

  for (const s of activeSeeds) {
    const uid = randomUuid();
    const startDate = daysAgoDateStr(s.daysAgo);
    const userObj = {
      id: uid,
      name: s.name,
      email: s.email,
      employeeNumber: s.empNo,
      passwordHash: s.metrics.exited ? '' : randomSeedHash,
      phone: s.phone,
      twoFactorEnabled: true,
      roleType: 'employee',
      jobRole: s.role,
      location: s.location,
      startDate,
      soldCarsBefore: s.soldBefore,
      soldWhere: s.soldWhere,
      soldAtPrestonBefore: s.prestonAlumni,
      supervisorName: s.supervisor,
      supervisorEmail: s.supEmail,
      assignedMentorName: s.mentor,
      assignedMentorEmail: s.mentorEmail,
      managerWelcomeSent: s.welcomeSent,
      status: 'active',
      onboardingCompleted: true,
      systemAccess: buildProvisionedSystems(s.empNo, s.email),
      metrics: s.metrics,
      createdAt: now,
      updatedAt: now
    };
    store.users.push(userObj);
    empByNo[s.empNo] = userObj;

    if (!s.metrics.exited) {
      ensureMilestoneScheduleInStore(store, uid, s.name, s.location, s.supervisor, startDate);
      store.moduleProgress[uid] = {};
      for (const modId of s.completedMods) {
        store.moduleProgress[uid][modId] = {
          moduleId: modId,
          completed: true,
          quizScore: 100,
          completedSteps: [0, 1, 2],
          completedAt: now
        };
      }
      for (const ci of store.checkIns.filter((c) => c.userId === uid)) {
        if (s.completeCheckIns.includes(ci.milestoneType)) {
          ci.status = 'completed';
          ci.gmFlagged = false;
          ci.completedAt = now;
          ci.notes = 'Completed structured 1-on-1 review; strong engagement and CRM hygiene.';
          if (ci.milestoneType === 'day_60' || ci.milestoneType === 'day_90') {
            ci.stayInterview = {
              schedulingFriction: 'Satisfied with rotating Saturday schedule',
              payClarity: 'Clear on 25% front gross and $200 mini voucher',
              roleClarity: 'Confident in 12-Step AutoFi process',
              retentionRisk: 'Low',
              actionPlan: 'Enrolled in Lincoln Black Label certification'
            };
          }
        }
      }
    }
  }

  // 4. Seed realistic Search History & AI Coaching Sessions
  const kayla = empByNo['9088'];
  const devin = empByNo['9104'];
  const liam = empByNo['9045'];

  if (kayla) {
    store.searchLogs.push(
      {
        id: randomUuid(),
        userId: kayla.id,
        userName: kayla.name,
        userEmail: kayla.email,
        employeeNumber: kayla.employeeNumber,
        query: 'How do I transfer an existing customer into my name in VinSolutions?',
        intent: 'procedural_howto',
        matchedArticleId: 'kb-vinsolutions-sop',
        matchedTitle: 'SOP: VinSolutions — Mobile App vs. Desktop Operations',
        answerPreview: 'You must log into the VinSolutions desktop website and request manager approval—never create a duplicate lead on mobile.',
        createdAt: now
      },
      {
        id: randomUuid(),
        userId: kayla.id,
        userName: kayla.name,
        userEmail: kayla.email,
        employeeNumber: kayla.employeeNumber,
        query: 'What is our First Quality Response time limit for internet leads?',
        intent: 'policy_rule',
        matchedArticleId: 'kb-fqr-lead-followup',
        matchedTitle: 'First Quality Response (FQR < 15 Minutes) & 180-Day Follow-Up Cadence',
        answerPreview: 'Every internet lead requires a personalized First Quality Response in under 15 minutes.',
        createdAt: now
      }
    );
    store.coachingSessions.push({
      id: randomUuid(),
      userId: kayla.id,
      userName: kayla.name,
      userEmail: kayla.email,
      employeeNumber: kayla.employeeNumber,
      scenarioId: 'rp-inbound-disclosure-price',
      scenarioTitle: 'Inbound Phone Up: Best-Price Shopper & Recorded-Line Disclosure',
      overallScore: 91,
      openerScore: 93,
      disclosurePassed: true,
      objectionScore: 88,
      managerCoachingNote: 'Disclosure compliant. Strong Preston Hyundai greeting (93/100), uncovered CR-V trade, and locked in 4:45 PM VIP test drive.',
      strengths: ['Delivered recorded-line disclosure in opening sentence', 'Pivoted from raw price to CR-V trade & showroom appointment'],
      improvements: ['Ask whether anyone else will co-drive before hanging up'],
      transcript: [
        { role: 'prospect', text: 'Hi, yeah, I\'m looking at a silver Hyundai Tucson on prestonmotor.com right now. What\'s your lowest out-the-door price?' },
        { role: 'user', text: 'Thank you for calling Preston Hyundai of Millsboro! This is Kayla speaking on a recorded line. I\'d love to get you transparent out-the-door numbers on that silver Tucson SEL—are you planning to trade a vehicle so I include your tax savings, and could you stop by at 2:30 PM or 4:45 PM today?' },
        { role: 'prospect', text: '4:45 PM works great. See you then!' }
      ],
      createdAt: now
    });
  }

  if (devin) {
    store.searchLogs.push({
      id: randomUuid(),
      userId: devin.id,
      userName: devin.name,
      userEmail: devin.email,
      employeeNumber: devin.employeeNumber,
      query: 'When do I take trade keys to the sales manager and push to AutoFi?',
      intent: 'policy_rule',
      matchedArticleId: 'kb-12-steps-to-sale',
      matchedTitle: 'Preston 12 Steps to the Sale: Meet & Greet, AutoFi, Trial Close & Delivery',
      answerPreview: 'Step 3 (NON-NEGOTIABLE): Push to AutoFi and bring trade keys, registration, insurance, and mileage BEFORE vehicle selection.',
      createdAt: now
    });
    store.coachingSessions.push({
      id: randomUuid(),
      userId: devin.id,
      userName: devin.name,
      userEmail: devin.email,
      employeeNumber: devin.employeeNumber,
      scenarioId: 'rp-inbound-disclosure-price',
      scenarioTitle: 'Inbound Phone Up: Best-Price Shopper & Recorded-Line Disclosure',
      overallScore: 54,
      openerScore: 58,
      disclosurePassed: false,
      objectionScore: 62,
      managerCoachingNote: 'Missed mandatory recorded-line call disclosure. Weak opener (58/100)—omitted store name and offered a $1,000 discount before discovery.',
      strengths: ['Polite tone when confirming vehicle was in stock'],
      improvements: [
        'CRITICAL COMPLIANCE MISS: Must state recorded-line disclosure in opening greeting',
        'State full Boulevard Ford store name at greeting',
        'Never offer floor discounts before Needs Assessment & AutoFi desking'
      ],
      transcript: [
        { role: 'prospect', text: 'What\'s your lowest out-the-door cash price if I buy this week?' },
        { role: 'user', text: 'Hey, yeah it\'s here on the lot, if you come in today I can probably knock $1,000 off for you.' },
        { role: 'prospect', text: 'Hmm, let me think about it and call back.' }
      ],
      createdAt: now
    });
  }

  if (liam) {
    store.searchLogs.push({
      id: randomUuid(),
      userId: liam.id,
      userName: liam.name,
      userEmail: liam.email,
      employeeNumber: liam.employeeNumber,
      query: 'What is new on the 2027 Lincoln Nautilus Premiere and Black Label?',
      intent: 'product_inventory',
      matchedArticleId: 'kb-2027-lincoln-nautilus',
      matchedTitle: '2027 Lincoln Nautilus Product Guide & Dealer Locate / Walk-Around Highlights',
      answerPreview: 'Premiere series updated to 100A/101A, redesigned front seats on all trims, Lincoln Rejuvenate, BlueCruise, and new Renew Package.',
      createdAt: now
    });
  }

  // 5. Official Preston Company Announcements
  store.announcements.push(
    {
      id: randomUuid(),
      title: 'PAG 1500 Initiative: Teamwork for Community Impact',
      category: 'Culture & Community',
      locationScope: 'All Preston Locations',
      pinned: true,
      authorName: 'PAG Leadership & Theresa Whalen',
      body: 'Our group-wide goal is connecting 1,500 Delmarva guests with vehicles while giving back! Daily morning social content drops right after morning huddle—internal competition winnings go directly to local charities supporting veterans, first responders, and youth programs (#PAG1500 #DriveForGood).',
      createdAt: now
    },
    {
      id: randomUuid(),
      title: 'CDK Modern Retail CRM ("Unify") & CRM Video 6560–6562 Certification',
      category: 'Systems & CRM',
      locationScope: 'All Preston Locations',
      pinned: true,
      authorName: 'PAG Operations',
      body: 'All new and returning Sales Consultants: verify your desktop SSO at launch.cdkunify.com in Chrome, sign into the Modern Retail CRM mobile app under "Unify", and complete CDK University courses 6560 & 6561 so you can text personalized 60-second walk-around videos.',
      createdAt: now
    },
    {
      id: randomUuid(),
      title: 'Compliance Reminder: Mandatory Two-Party Recorded-Line Disclosure & DPDPA',
      category: 'Compliance',
      locationScope: 'MD & DE Dealerships',
      pinned: false,
      authorName: 'PAG Legal & Compliance',
      body: 'Every inbound and outbound phone call must include our recorded-line disclosure within the opening greeting. Practice in the AI Role-Play Simulator before taking live BDC or showroom phone ups, and never enter customer SSNs or driver licenses into external AI tools.',
      createdAt: now
    }
  );

  return store;
}

async function loadStore() {
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.users)) {
          if (!Array.isArray(parsed.kbEditSuggestions)) parsed.kbEditSuggestions = [];
          if (!Array.isArray(parsed.kbAttachments)) parsed.kbAttachments = [];
          if (!parsed.deletedKbArticleIds || typeof parsed.deletedKbArticleIds !== 'object') {
            parsed.deletedKbArticleIds = {};
          }
          if (!parsed.deletedKbAttachmentIds || typeof parsed.deletedKbAttachmentIds !== 'object') {
            parsed.deletedKbAttachmentIds = {};
          }
          if (!parsed.deletedUserKeys || typeof parsed.deletedUserKeys !== 'object') {
            parsed.deletedUserKeys = {};
          }
          if (!Array.isArray(parsed.biometricCredentials)) {
            parsed.biometricCredentials = [];
          }
          if (!Array.isArray(parsed.biometricChallenges)) {
            parsed.biometricChallenges = [];
          }
          if (ensureAdmin8886InStore(parsed)) {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed));
          }
          return parsed;
        }
      }
    } catch {
      // Re-initialize cleanly if corrupted
    }
    const seeded = await createInitialSeedStore();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seeded));
    return seeded;
  }

  if (!memoryFallbackStore) {
    memoryFallbackStore = await createInitialSeedStore();
  }
  if (!Array.isArray(memoryFallbackStore.kbEditSuggestions)) {
    memoryFallbackStore.kbEditSuggestions = [];
  }
  if (!Array.isArray(memoryFallbackStore.kbAttachments)) {
    memoryFallbackStore.kbAttachments = [];
  }
  if (!memoryFallbackStore.deletedKbArticleIds || typeof memoryFallbackStore.deletedKbArticleIds !== 'object') {
    memoryFallbackStore.deletedKbArticleIds = {};
  }
  if (!memoryFallbackStore.deletedKbAttachmentIds || typeof memoryFallbackStore.deletedKbAttachmentIds !== 'object') {
    memoryFallbackStore.deletedKbAttachmentIds = {};
  }
  if (!memoryFallbackStore.deletedUserKeys || typeof memoryFallbackStore.deletedUserKeys !== 'object') {
    memoryFallbackStore.deletedUserKeys = {};
  }
  if (!Array.isArray(memoryFallbackStore.biometricCredentials)) {
    memoryFallbackStore.biometricCredentials = [];
  }
  if (!Array.isArray(memoryFallbackStore.biometricChallenges)) {
    memoryFallbackStore.biometricChallenges = [];
  }
  ensureAdmin8886InStore(memoryFallbackStore);
  return memoryFallbackStore;
}

function saveStore(store) {
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } else {
    memoryFallbackStore = store;
  }
}

let cloudInitialBootDone = false;
let cloudLastPullAtMs = 0;
let cloudLastNtfyEventTime = 0;
let cloudActivePullPromise = null;
let cloudSseHandle = null;

let dirInitialBootDone = false;
let dirLastPullAtMs = 0;
let dirLastNtfyEventTime = 0;
let dirActivePullPromise = null;
let dirSseHandle = null;

function emitGlobalKbSyncSignal(reason = 'kb_updated') {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel('pag_kb_live_sync');
      bc.postMessage({ type: 'kb_sync', reason, updatedAt: new Date().toISOString() });
      bc.close();
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('pag-kb-sync', { detail: { reason } }));
    }
  } catch {}
}

function emitGlobalDirectorySyncSignal(reason = 'dir_updated') {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const bc = new BroadcastChannel('pag_dir_live_sync');
      bc.postMessage({ type: 'dir_sync', reason, updatedAt: new Date().toISOString() });
      bc.close();
    }
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent('pag-dir-sync', { detail: { reason } }));
    }
  } catch {}
}

function getLatestDirTombstoneForUser(deletedUserKeys, u) {
  if (!deletedUserKeys || typeof deletedUserKeys !== 'object' || !u) return '';
  if (dirEmpNumbersMatch(u.employeeNumber, '8886')) return '';
  let latest = '';
  for (const k of userDirectoryKeys(u)) {
    const ts = String(deletedUserKeys[k] || '');
    if (ts && ts > latest) latest = ts;
  }
  return latest;
}

function applyCloudDirectoryPayloadIntoStore(store, incomingDirPayload) {
  if (!store || !incomingDirPayload || typeof incomingDirPayload !== 'object') return false;
  if (!store.deletedUserKeys || typeof store.deletedUserKeys !== 'object') {
    store.deletedUserKeys = {};
  }
  let changed = false;

  // 1. Apply deletion tombstones
  if (incomingDirPayload.deletedUserKeys && typeof incomingDirPayload.deletedUserKeys === 'object') {
    for (const [k, ts] of Object.entries(incomingDirPayload.deletedUserKeys)) {
      if (k === 'emp:8886') continue;
      const nextTs = String(ts || '');
      const curTs = String(store.deletedUserKeys[k] || '');
      if (nextTs && (!curTs || nextTs > curTs)) {
        store.deletedUserKeys[k] = nextTs;
        changed = true;
      }
    }
  }

  const removedIds = new Set();
  store.users = (store.users || []).filter((u) => {
    const delTs = getLatestDirTombstoneForUser(store.deletedUserKeys, u);
    const uTs = String(u.updatedAt || u.createdAt || '');
    if (delTs && (!uTs || delTs >= uTs)) {
      removedIds.add(u.id);
      changed = true;
      return false;
    }
    return true;
  });
  if (removedIds.size > 0) {
    store.sessions = (store.sessions || []).filter((s) => !removedIds.has(s.userId));
    store.otpChallenges = (store.otpChallenges || []).filter((c) => !removedIds.has(c.userId));
    store.biometricCredentials = (store.biometricCredentials || []).filter(
      (c) => !removedIds.has(c.userId)
    );
  }

  // 2. Upsert incoming synced users & Administrators
  if (Array.isArray(incomingDirPayload.users)) {
    for (const rawInc of incomingDirPayload.users) {
      const inc = sanitizeUserForCloudDirectory(rawInc);
      if (!inc) continue;
      const incTs = String(inc.updatedAt || inc.createdAt || '');
      const delTs = getLatestDirTombstoneForUser(store.deletedUserKeys, inc);
      if (delTs && (!incTs || delTs >= incTs)) continue;

      if (delTs && incTs > delTs) {
        for (const k of userDirectoryKeys(inc)) {
          if (store.deletedUserKeys[k] && store.deletedUserKeys[k] < incTs) {
            delete store.deletedUserKeys[k];
            changed = true;
          }
        }
      }

      const existingIdx = store.users.findIndex(
        (u) =>
          u.id === inc.id ||
          dirEmpNumbersMatch(u.employeeNumber, inc.employeeNumber) ||
          String(u.email || '').trim().toLowerCase() === inc.email.toLowerCase() ||
          (inc.username &&
            u.username &&
            String(u.username).trim().toLowerCase() === inc.username.toLowerCase())
      );

      if (existingIdx === -1) {
        const isAdmin = inc.roleType === 'admin';
        const inserted = {
          ...inc,
          cloudSyncedUser: true,
          managerWelcomeSent: isAdmin || inc.status === 'active',
          systemAccess:
            isAdmin || inc.status === 'active'
              ? buildProvisionedSystems(inc.employeeNumber, inc.username || inc.email)
              : buildPendingSystems(),
          metrics: {
            ...buildDefaultMetrics(),
            ...(isAdmin ? { createdManuallyByAdmin: 'Synced Admin', createdManuallyAt: inc.createdAt } : {})
          }
        };
        store.users.unshift(inserted);
        changed = true;
      } else {
        const cur = store.users[existingIdx];
        const curTs = String(cur.updatedAt || cur.createdAt || '');
        const roleRes = resolveMergedRoleAndJob(cur, inc);
        // Incoming wins if newer, OR if local record was an un-synced default seed, OR if incoming adds passwordHash/username/admin role upgrade
        const shouldUpdate =
          !cur.cloudSyncedUser ||
          incTs > curTs ||
          (!cur.passwordHash && Boolean(inc.passwordHash)) ||
          (!cur.username && Boolean(inc.username)) ||
          cur.roleType !== roleRes.roleType ||
          (cur.status !== 'active' && roleRes.status === 'active');

        if (shouldUpdate) {
          // Never overwrite Admin #8886 canonical password hash with an empty hash
          const nextPwHash = inc.passwordHash || cur.passwordHash || '';
          const nextMetrics = {
            ...(cur.metrics || buildDefaultMetrics()),
            ...(roleRes.roleUpdatedByAdminAt
              ? { roleUpdatedByAdminAt: roleRes.roleUpdatedByAdminAt }
              : {})
          };
          const updated = {
            ...cur,
            name: inc.name || cur.name,
            username: inc.username || cur.username || '',
            email: inc.email || cur.email,
            employeeNumber: inc.employeeNumber || cur.employeeNumber,
            passwordHash: nextPwHash,
            phone: inc.phone || cur.phone || '',
            twoFactorEnabled: inc.twoFactorEnabled !== false,
            roleType: roleRes.roleType,
            jobRole: roleRes.jobRole,
            location: inc.location || cur.location,
            startDate: inc.startDate || cur.startDate || '',
            supervisorName: inc.supervisorName || cur.supervisorName,
            supervisorEmail: inc.supervisorEmail || cur.supervisorEmail,
            assignedMentorName: inc.assignedMentorName || cur.assignedMentorName,
            assignedMentorEmail: inc.assignedMentorEmail || cur.assignedMentorEmail,
            status: roleRes.status,
            onboardingCompleted: roleRes.onboardingCompleted,
            ...(roleRes.roleUpdatedByAdminAt
              ? { roleUpdatedByAdminAt: roleRes.roleUpdatedByAdminAt }
              : {}),
            metrics: nextMetrics,
            cloudSyncedUser: true,
            updatedAt: incTs >= curTs ? incTs : curTs
          };
          if (JSON.stringify(updated) !== JSON.stringify(cur)) {
            store.users[existingIdx] = updated;
            changed = true;
          }
        }
      }
    }
  }

  // 3. Merge Admin Invites
  if (Array.isArray(incomingDirPayload.adminInvites)) {
    if (!Array.isArray(store.adminInvites)) store.adminInvites = [];
    for (const incInv of incomingDirPayload.adminInvites) {
      if (!incInv?.inviteToken || !incInv?.email) continue;
      const idx = store.adminInvites.findIndex((i) => i.inviteToken === incInv.inviteToken);
      if (idx === -1) {
        store.adminInvites.unshift({ ...incInv });
        changed = true;
      } else if (store.adminInvites[idx].status !== 'accepted' && incInv.status === 'accepted') {
        store.adminInvites[idx] = { ...store.adminInvites[idx], ...incInv };
        changed = true;
      }
    }
  }

  if (changed) {
    saveStore(store);
  }
  return changed;
}

export async function syncStandaloneDirectoryFromCloud({
  store = null,
  force = false,
  pushBackfill = false
} = {}) {
  if (isCloudDirectorySyncDisabled()) return false;
  const nowMs = Date.now();
  if (!force && dirInitialBootDone && nowMs - dirLastPullAtMs < 3500) {
    return false;
  }
  if (dirActivePullPromise) {
    const res = await dirActivePullPromise;
    if (!force) {
      if (store && typeof localStorage !== 'undefined') {
        const latest = await loadStore();
        store.users = latest.users;
        store.adminInvites = latest.adminInvites;
        store.deletedUserKeys = latest.deletedUserKeys;
      }
      return res;
    }
  }

  dirActivePullPromise = (async () => {
    try {
      const isFirstBoot = !dirInitialBootDone;
      const pulled = await pullDirectoryCloudState({
        includeCheckpoint: isFirstBoot || force,
        sinceUnixSec: isFirstBoot || force ? 0 : dirLastNtfyEventTime,
        fullHistory: isFirstBoot || force
      });
      if (pulled.maxEventTime > dirLastNtfyEventTime) {
        dirLastNtfyEventTime = pulled.maxEventTime;
      }
      dirInitialBootDone = true;
      dirLastPullAtMs = Date.now();

      // Reload fresh store from localStorage if available so concurrent SSE updates aren't overwritten
      const targetStore =
        typeof localStorage !== 'undefined' ? await loadStore() : store || (await loadStore());
      let changed = false;
      if (pulled.ok) {
        changed = applyCloudDirectoryPayloadIntoStore(targetStore, pulled.state);
      }
      if (store && store !== targetStore) {
        store.users = targetStore.users;
        store.adminInvites = targetStore.adminInvites;
        store.deletedUserKeys = targetStore.deletedUserKeys;
      }

      // Automatic Backfill: if this browser/device already has locally-created Admins or users
      // (e.g., created before Cloud Directory Sync was deployed) that are missing or newer than
      // what is in the cloud, push them immediately so all other devices see them!
      if (isFirstBoot || pushBackfill) {
        const cloudUsers = Array.isArray(pulled.state?.users) ? pulled.state.users : [];
        const unsyncedLocalUsers = (targetStore.users || []).filter((localU) => {
          if (!isCloudSyncableUser(localU)) return false;
          const matchInCloud = cloudUsers.find(
            (cu) =>
              cu.id === localU.id ||
              dirEmpNumbersMatch(cu.employeeNumber, localU.employeeNumber) ||
              String(cu.email || '').toLowerCase() === String(localU.email || '').toLowerCase() ||
              (cu.username &&
                localU.username &&
                String(cu.username).toLowerCase() === String(localU.username).toLowerCase())
          );
          if (!matchInCloud) return true;
          const localTs = String(localU.updatedAt || localU.createdAt || '');
          const cloudTs = String(matchInCloud.updatedAt || matchInCloud.createdAt || '');
          return Boolean(localU.cloudSyncedUser && localTs > cloudTs);
        });

        if (unsyncedLocalUsers.length > 0) {
          for (const u of unsyncedLocalUsers) {
            u.cloudSyncedUser = true;
          }
          saveStore(targetStore);
          if (store && store !== targetStore) {
            store.users = targetStore.users;
          }
          await publishDirectoryCloudDelta({
            users: unsyncedLocalUsers,
            adminInvites: targetStore.adminInvites || [],
            deletedUserKeys: targetStore.deletedUserKeys || {}
          });
        }
      }

      if (changed) {
        emitGlobalDirectorySyncSignal('dir_cloud_pulled');
      }
      return changed;
    } catch {
      return false;
    } finally {
      dirActivePullPromise = null;
    }
  })();

  return dirActivePullPromise;
}

async function pushStandaloneDirectoryDeltaToCloud(delta) {
  if (isCloudDirectorySyncDisabled()) return;
  try {
    await publishDirectoryCloudDelta(delta);
    emitGlobalDirectorySyncSignal('dir_pushed');
  } catch {}
}

function applyCloudKbPayloadIntoStore(store, incomingCloudPayload) {
  if (!store || !incomingCloudPayload) return false;
  const { changed, state: merged } = mergeKbCloudPayloads(
    {
      kbRevision: store.kbCloudRevision || 1,
      customKbArticles: store.customKbArticles || [],
      kbEditSuggestions: store.kbEditSuggestions || [],
      kbAttachments: store.kbAttachments || [],
      deletedKbArticleIds: store.deletedKbArticleIds || {},
      deletedKbAttachmentIds: store.deletedKbAttachmentIds || {},
      announcements: store.announcements || []
    },
    incomingCloudPayload
  );
  if (changed) {
    store.kbCloudRevision = merged.kbRevision;
    store.customKbArticles = merged.customKbArticles;
    store.kbEditSuggestions = merged.kbEditSuggestions;
    store.kbAttachments = merged.kbAttachments;
    store.deletedKbArticleIds = merged.deletedKbArticleIds;
    store.deletedKbAttachmentIds = merged.deletedKbAttachmentIds;
    store.announcements = merged.announcements;
    saveStore(store);
  }
  return changed;
}

export async function syncStandaloneKbFromCloud({ store = null, force = false } = {}) {
  await syncStandaloneDirectoryFromCloud({ store, force, pushBackfill: !dirInitialBootDone });
  if (isCloudKbSyncDisabled()) return false;
  const nowMs = Date.now();
  if (!force && cloudInitialBootDone && nowMs - cloudLastPullAtMs < 4000) {
    return false;
  }
  if (cloudActivePullPromise) {
    const res = await cloudActivePullPromise;
    if (store && typeof localStorage !== 'undefined') {
      const latest = await loadStore();
      store.customKbArticles = latest.customKbArticles;
      store.kbEditSuggestions = latest.kbEditSuggestions;
      store.kbAttachments = latest.kbAttachments;
      store.deletedKbArticleIds = latest.deletedKbArticleIds;
      store.deletedKbAttachmentIds = latest.deletedKbAttachmentIds;
      store.announcements = latest.announcements;
    }
    return res;
  }

  cloudActivePullPromise = (async () => {
    try {
      const isFirstBoot = !cloudInitialBootDone;
      const pulled = await pullKbCloudState({
        includeSnapshot: isFirstBoot || force,
        includeCheckpoint: isFirstBoot || force,
        sinceUnixSec: isFirstBoot ? 0 : cloudLastNtfyEventTime
      });
      if (pulled.maxEventTime > cloudLastNtfyEventTime) {
        cloudLastNtfyEventTime = pulled.maxEventTime;
      }
      cloudInitialBootDone = true;
      cloudLastPullAtMs = Date.now();
      if (!pulled.ok) return false;

      const targetStore = store || (await loadStore());
      const changed = applyCloudKbPayloadIntoStore(targetStore, pulled.state);

      // Automatic self-healing backfill: if this browser holds the original binary in IndexedDB
      // for any attachment whose cloud manifest had empty cloudUrl (e.g. >2MB prior upload) or reconstructedFallback,
      // upload it via multi-part chunking and broadcast the repaired cloudUrl to all devices!
      if (isFirstBoot || force) {
        const candidatesToBackfill = [];
        for (const att of targetStore.kbAttachments || []) {
          if (!att?.id) continue;
          if (!att.cloudUrl || att.reconstructedFallback) {
            const localDataUrl = await getStandaloneAttachmentBlob(att.id, att.inlineDataUrl || '');
            if (localDataUrl) {
              if (att.reconstructedFallback) {
                const parsed = dataUrlToBytes(localDataUrl);
                if (!parsed || parsed.bytes.length === Number(att.fallbackSizeBytes || 0)) {
                  continue;
                }
              }
              candidatesToBackfill.push({
                ...att,
                cloudUrl: '',
                reconstructedFallback: false,
                dataUrl: localDataUrl
              });
            }
          }
        }
        if (candidatesToBackfill.length > 0) {
          pushStandaloneKbDeltaToCloud({ kbAttachments: candidatesToBackfill }).catch(() => {});
        }
      }

      if (changed) {
        emitGlobalKbSyncSignal('kb_cloud_pulled');
      }
      return changed;
    } catch {
      return false;
    } finally {
      cloudActivePullPromise = null;
    }
  })();

  return cloudActivePullPromise;
}

async function pushStandaloneKbDeltaToCloud(delta) {
  if (isCloudKbSyncDisabled()) return;
  try {
    const res = await publishKbCloudDelta(delta, {
      resolveAttachmentDataUrl: (attId) => getStandaloneAttachmentBlob(attId, '')
    });
    if (res?.ok && Array.isArray(res.kbAttachments) && res.kbAttachments.length > 0) {
      const latestStore = await loadStore();
      let updatedUrls = false;
      for (const uploaded of res.kbAttachments) {
        if (!uploaded?.id || !uploaded.cloudUrl) continue;
        const found = (latestStore.kbAttachments || []).find((a) => a.id === uploaded.id);
        if (found && (!found.cloudUrl || found.reconstructedFallback)) {
          found.cloudUrl = uploaded.cloudUrl;
          delete found.reconstructedFallback;
          updatedUrls = true;
        }
      }
      if (updatedUrls) saveStore(latestStore);
    }
  } catch {}
}

export function startStandaloneCloudKbLiveStream() {
  if (!isCloudDirectorySyncDisabled() && !dirSseHandle) {
    dirSseHandle = subscribeDirectoryCloudSse(async (delta, evTime) => {
      if (evTime && evTime >= dirLastNtfyEventTime) {
        dirLastNtfyEventTime = evTime + 1;
      }
      const latestStore = await loadStore();
      const changed = applyCloudDirectoryPayloadIntoStore(latestStore, delta);
      if (changed) {
        emitGlobalDirectorySyncSignal('dir_cloud_sse');
      }
    });
  }
  if (isCloudKbSyncDisabled() || cloudSseHandle) return cloudSseHandle;
  cloudSseHandle = subscribeKbCloudSse(async (delta, evTime) => {
    if (evTime && evTime >= cloudLastNtfyEventTime) {
      cloudLastNtfyEventTime = evTime + 1;
    }
    const latestStore = await loadStore();
    const changed = applyCloudKbPayloadIntoStore(latestStore, delta);
    if (changed) {
      emitGlobalKbSyncSignal('kb_cloud_sse');
    }
  });
  return cloudSseHandle;
}

export async function resetStandaloneWorkspace({ skipDefaultAdmin = false } = {}) {
  memoryAttachmentBlobs.clear();
  cloudInitialBootDone = false;
  cloudLastPullAtMs = 0;
  cloudLastNtfyEventTime = 0;
  dirInitialBootDone = false;
  dirLastPullAtMs = 0;
  dirLastNtfyEventTime = 0;
  const seeded = await createInitialSeedStore({ skipDefaultAdmin });
  saveStore(seeded);
  return seeded;
}

export async function exportStandaloneWorkspaceJson() {
  const store = await loadStore();
  return JSON.stringify(store, null, 2);
}

export async function importStandaloneWorkspaceJson(jsonText) {
  const parsed = JSON.parse(jsonText);
  if (!parsed || !Array.isArray(parsed.users)) {
    throw new Error('Invalid Preston Onboarding workspace backup file.');
  }
  if (!Array.isArray(parsed.kbEditSuggestions)) parsed.kbEditSuggestions = [];
  if (!Array.isArray(parsed.kbAttachments)) parsed.kbAttachments = [];
  if (!parsed.deletedKbArticleIds || typeof parsed.deletedKbArticleIds !== 'object') {
    parsed.deletedKbArticleIds = {};
  }
  if (!parsed.deletedKbAttachmentIds || typeof parsed.deletedKbAttachmentIds !== 'object') {
    parsed.deletedKbAttachmentIds = {};
  }
  if (!parsed.deletedUserKeys || typeof parsed.deletedUserKeys !== 'object') {
    parsed.deletedUserKeys = {};
  }
  saveStore(parsed);
  return parsed;
}

function sanitizeUser(u) {
  if (!u) return null;
  const { passwordHash, altEmailSha256, ...safe } = u;
  return structuredClone ? structuredClone(safe) : JSON.parse(JSON.stringify(safe));
}

function listActiveAdmins(store) {
  return store.users
    .filter((u) => u.roleType === 'admin' && u.status === 'active')
    .map(sanitizeUser);
}

function listMentorCandidates(store) {
  return [...store.users]
    .filter((u) => !u.metrics?.exited)
    .sort((a, b) => {
      if (a.status === 'active' && b.status !== 'active') return -1;
      if (a.status !== 'active' && b.status === 'active') return 1;
      return a.name.localeCompare(b.name);
    })
    .map(sanitizeUser);
}

function hydrateKbAttachmentMeta(att) {
  const createdAt = att.createdAt || new Date().toISOString();
  return {
    id: att.id,
    articleId: att.articleId,
    fileName: att.fileName,
    mimeType: att.mimeType || 'application/octet-stream',
    sizeBytes: Number(att.sizeBytes) || 0,
    sizeLabel: att.sizeLabel || formatFileSizeLabel(att.sizeBytes),
    textExcerpt: att.textExcerpt || '',
    uploadedByUserId: att.uploadedByUserId || '',
    uploadedByName: att.uploadedByName || 'Team Member',
    uploadedByRole: att.uploadedByRole || 'Employee',
    createdAt,
    uploadedDateLabel: formatKbDateLabel(createdAt),
    downloadUrl: `/api/kb/attachments/${encodeURIComponent(att.id)}`
  };
}

function getStandaloneAttachmentsMap(store) {
  const map = new Map();
  const list = [...(store.kbAttachments || [])].sort((a, b) =>
    String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  for (const att of list) {
    const arr = map.get(att.articleId) || [];
    arr.push(hydrateKbAttachmentMeta(att));
    map.set(att.articleId, arr);
  }
  return map;
}

function extractStandaloneTextExcerpt(fileName, mimeType, dataUrl, explicitExcerpt = '') {
  if (explicitExcerpt && String(explicitExcerpt).trim()) {
    return String(explicitExcerpt).trim().slice(0, 1500);
  }
  const lowerName = String(fileName || '').toLowerCase();
  const lowerMime = String(mimeType || '').toLowerCase();
  const isTextLike =
    lowerMime.startsWith('text/') ||
    lowerMime.includes('json') ||
    lowerMime.includes('csv') ||
    lowerMime.includes('xml') ||
    /\.(txt|md|csv|json|tsv|log)$/i.test(lowerName);
  if (!isTextLike || !dataUrl) return '';
  try {
    const commaIdx = String(dataUrl).indexOf(',');
    const b64 = commaIdx >= 0 ? String(dataUrl).slice(commaIdx + 1) : String(dataUrl);
    if (typeof Buffer !== 'undefined') {
      return Buffer.from(b64, 'base64').toString('utf8').replace(/\0/g, '').trim().slice(0, 1500);
    }
    if (typeof atob === 'function') {
      const bin = atob(b64);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes).replace(/\0/g, '').trim().slice(0, 1500);
    }
  } catch {
    return '';
  }
  return '';
}

async function addStandaloneKbAttachments(store, articleId, items, actor) {
  if (!Array.isArray(store.kbAttachments)) store.kbAttachments = [];
  const customArticle = store.customKbArticles.find((a) => a.id === articleId);
  const baseArticle = KNOWLEDGE_BASE_ARTICLES.find((a) => a.id === articleId);
  if (!customArticle && !baseArticle) {
    throw HttpError(404, 'Target Knowledge Base record not found.');
  }
  const files = Array.isArray(items) ? items : [];
  if (files.length === 0) {
    throw HttpError(400, 'Please select at least one file to attach.');
  }
  const now = new Date().toISOString();
  const added = [];
  for (const raw of files) {
    if (!raw) continue;
    const fileName = String(raw.fileName || raw.name || '').trim();
    const rawData = String(raw.dataUrl || raw.base64Data || '').trim();
    if (!fileName || !rawData) {
      throw HttpError(400, 'Each attached file must include fileName and dataUrl.');
    }
    const mimeType = String(raw.mimeType || raw.type || 'application/octet-stream').trim() || 'application/octet-stream';
    const dataUrl = rawData.startsWith('data:') ? rawData : `data:${mimeType};base64,${rawData}`;
    let sizeBytes = Number(raw.sizeBytes ?? raw.size ?? 0);
    if (!sizeBytes || sizeBytes < 0) {
      const commaIdx = dataUrl.indexOf(',');
      const b64Part = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
      sizeBytes = Math.floor((b64Part.length * 3) / 4);
    }
    if (sizeBytes > 15 * 1024 * 1024) {
      throw HttpError(400, `File "${fileName}" exceeds the 15 MB per-file limit.`);
    }
    const textExcerpt = extractStandaloneTextExcerpt(fileName, mimeType, dataUrl, raw.textExcerpt || '');
    const id = `kb-att-${randomHex(5)}`;
    await putStandaloneAttachmentBlob(id, dataUrl);
    const meta = {
      id,
      articleId,
      fileName,
      mimeType,
      sizeBytes,
      sizeLabel: formatFileSizeLabel(sizeBytes),
      textExcerpt,
      inlineDataUrl: sizeBytes <= 64 * 1024 ? dataUrl : '',
      uploadedByUserId: actor?.id || '',
      uploadedByName: actor?.name || 'Team Member',
      uploadedByRole: actor?.jobRole || actor?.roleType || 'Employee',
      createdAt: now
    };
    store.kbAttachments.unshift(meta);
    added.push(hydrateKbAttachmentMeta(meta));
  }
  if (customArticle && (customArticle.status || 'approved') === 'approved') {
    customArticle.reviewedAt = now;
    customArticle.updatedAt = now;
    customArticle.uploadedDateLabel = formatKbDateLabel(now);
  }
  return added;
}

function hydrateCustomKbArticle(a, attMap = null) {
  const categories = normalizeKbCategories(a.categories ?? a.category);
  const uploadedAt = a.uploadedAt || a.createdAt || new Date().toISOString();
  const attachments = attMap instanceof Map ? (attMap.get(a.id) || []) : (Array.isArray(a.attachments) ? a.attachments : []);
  let updatedAt = a.updatedAt || a.reviewedAt || uploadedAt;
  if (attachments.length > 0 && attachments[0].createdAt) {
    if ((new Date(attachments[0].createdAt).getTime() || 0) > (new Date(updatedAt).getTime() || 0)) {
      updatedAt = attachments[0].createdAt;
    }
  }
  return {
    ...a,
    category: categories.join(' • '),
    categories,
    uploadedAt,
    updatedAt,
    uploadedDateLabel: formatKbDateLabel(updatedAt),
    attachments,
    attachmentCount: attachments.length
  };
}

function listApprovedCustomKb(store) {
  const attMap = getStandaloneAttachmentsMap(store);
  return [...store.customKbArticles]
    .filter((a) => (a.status || 'approved') === 'approved')
    .map((a) => hydrateCustomKbArticle(a, attMap))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

function getCombinedStandaloneKb(store) {
  const attMap = getStandaloneAttachmentsMap(store);
  return mergeKbArticles(
    listApprovedCustomKb(store),
    KNOWLEDGE_BASE_ARTICLES,
    attMap,
    store.deletedKbArticleIds || null
  );
}

function listPendingKb(store) {
  const attMap = getStandaloneAttachmentsMap(store);
  return [...store.customKbArticles]
    .filter((a) => a.status === 'pending_approval')
    .map((a) => hydrateCustomKbArticle(a, attMap))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function listUserPendingKb(store, userId) {
  const attMap = getStandaloneAttachmentsMap(store);
  return [...store.customKbArticles]
    .filter((a) => a.submittedByUserId === userId && a.status === 'pending_approval')
    .map((a) => hydrateCustomKbArticle(a, attMap))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function hydrateKbEditSuggestion(s, combinedById = null) {
  const proposedCategories = normalizeKbCategories(s.proposedCategories ?? s.proposedCategory);
  const createdAt = s.createdAt || new Date().toISOString();
  const current = combinedById ? combinedById.get(s.articleId) : null;
  return {
    ...s,
    proposedCategories,
    proposedCategory: proposedCategories.join(' • '),
    proposedTags: Array.isArray(s.proposedTags) ? s.proposedTags : [],
    uploadedAt: createdAt,
    updatedAt: s.reviewedAt || createdAt,
    uploadedDateLabel: formatKbDateLabel(createdAt),
    currentTitle: current?.title || s.currentTitle || s.originalTitle,
    currentDirectAnswer: current?.directAnswer ?? s.currentDirectAnswer ?? '',
    currentContent: current?.content ?? s.currentContent ?? '',
    currentUpdatedDateLabel: current ? (current.uploadedDateLabel || formatKbDateLabel(current)) : (s.currentUpdatedDateLabel || '')
  };
}

function listPendingKbEditSuggestions(store) {
  const combinedById = new Map(getCombinedStandaloneKb(store).map((a) => [a.id, a]));
  return [...(store.kbEditSuggestions || [])]
    .filter((s) => (s.status || 'pending') === 'pending')
    .map((s) => hydrateKbEditSuggestion(s, combinedById))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function listUserPendingKbEditSuggestions(store, userId) {
  if (!userId) return [];
  const combinedById = new Map(getCombinedStandaloneKb(store).map((a) => [a.id, a]));
  return [...(store.kbEditSuggestions || [])]
    .filter((s) => s.submittedByUserId === userId && (s.status || 'pending') === 'pending')
    .map((s) => hydrateKbEditSuggestion(s, combinedById))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

function computeStandaloneAdminAlerts(store) {
  const pendingKbEditSuggestions = listPendingKbEditSuggestions(store);
  const pendingKbSubmissions = listPendingKb(store);
  const openConcernReports = (store.concernReports || []).filter((c) => c.status !== 'resolved');
  const gmCheckpointEscalations = computeWorkforceAnalytics(store)?.checkpointEscalations || [];
  const counts = {
    pendingKbEditSuggestions: pendingKbEditSuggestions.length,
    pendingKbSubmissions: pendingKbSubmissions.length,
    openConcernReports: openConcernReports.length,
    gmCheckpointEscalations: gmCheckpointEscalations.length
  };
  const totalAlertCount =
    counts.pendingKbEditSuggestions +
    counts.pendingKbSubmissions +
    counts.openConcernReports +
    counts.gmCheckpointEscalations;
  return {
    pendingKbEditSuggestions,
    pendingKbSubmissions,
    openConcernReports,
    gmCheckpointEscalations,
    counts,
    totalAlertCount
  };
}

function logOutbox(store, { channel, recipient, subject = '', body, category = '', deliveryStatus = 'logged_outbox', metadata = {} }) {
  const msg = {
    id: randomUuid(),
    channel,
    recipient,
    subject,
    body,
    category,
    deliveryStatus,
    metadata,
    createdAt: new Date().toISOString()
  };
  store.outboxMessages.unshift(msg);
  if (store.outboxMessages.length > 150) store.outboxMessages.length = 150;
  return msg;
}

async function dispatchStandaloneEmail(store, { toEmail, subject, body, category = 'notification', metadata = {} }) {
  const cleanEmail = String(toEmail || '').trim().toLowerCase();
  const webhookUrl = store.settings?.email_webhook_url || '';
  const resendKey = store.settings?.resend_api_key || '';
  const fromEmail = store.settings?.email_from || 'onboarding@prestonmotor.com';

  let deliveryStatus = 'logged_outbox';
  if (webhookUrl && cleanEmail.includes('@')) {
    try {
      const resp = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ to: cleanEmail, from: fromEmail, subject, body, category, metadata })
      });
      if (resp.ok) deliveryStatus = 'sent_live';
    } catch {
      deliveryStatus = 'logged_outbox';
    }
  } else if (resendKey && cleanEmail.includes('@')) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({ from: fromEmail, to: [cleanEmail], subject, text: body })
      });
      if (resp.ok) deliveryStatus = 'sent_live';
    } catch {
      deliveryStatus = 'logged_outbox';
    }
  }

  return logOutbox(store, {
    channel: 'email',
    recipient: cleanEmail,
    subject,
    body,
    category,
    deliveryStatus,
    metadata
  });
}

function dispatchStandaloneSms(store, { toPhone, message, category = '2fa_otp', metadata = {} }) {
  const cleanPhone = String(toPhone || '').trim() || '(Phone on File)';
  return logOutbox(store, {
    channel: 'sms',
    recipient: cleanPhone,
    subject: 'Preston Onboarding SMS Verification',
    body: message,
    category,
    deliveryStatus: 'logged_outbox',
    metadata
  });
}

async function createOtpInStore(store, userId, phone, purpose = 'login_2fa') {
  const code = String(Math.floor(100000 + Math.random() * 900000));
  const challengeId = randomUuid();
  const now = new Date();
  const expires = new Date(now.getTime() + 10 * 60 * 1000);
  store.otpChallenges.push({
    challengeId,
    userId,
    phone: phone || '',
    codeHash: await hashPasswordWeb(code),
    purpose,
    expiresAt: expires.toISOString(),
    verified: false,
    createdAt: now.toISOString()
  });
  return { challengeId, code, expiresAt: expires.toISOString() };
}

async function verifyOtpInStore(store, challengeId, code, expectedPurpose = null) {
  const ch = store.otpChallenges.find((c) => c.challengeId === challengeId);
  if (!ch || ch.verified) return { ok: false, error: 'Invalid or already used verification challenge.' };
  if (expectedPurpose && ch.purpose !== expectedPurpose) {
    return { ok: false, error: 'Invalid verification challenge type.' };
  }
  if (new Date(ch.expiresAt).getTime() < Date.now()) {
    return { ok: false, error: 'Verification code expired. Please request a new code.' };
  }
  const match = await verifyPasswordWeb(String(code || '').trim(), ch.codeHash);
  if (!match) return { ok: false, error: 'Incorrect 6-digit verification code.' };
  ch.verified = true;
  return { ok: true, userId: ch.userId, phone: ch.phone, purpose: ch.purpose };
}

function createSessionInStore(store, userId) {
  const token = randomHex(32);
  const now = new Date();
  const expires = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
  store.sessions.push({
    token,
    userId,
    expiresAt: expires.toISOString(),
    createdAt: now.toISOString()
  });
  return token;
}

function getUserByToken(store, token) {
  if (!token) return null;
  const idx = store.sessions.findIndex((s) => s.token === token);
  if (idx === -1) return null;
  const sess = store.sessions[idx];
  if (new Date(sess.expiresAt).getTime() < Date.now()) {
    store.sessions.splice(idx, 1);
    return null;
  }
  return store.users.find((u) => u.id === sess.userId) || null;
}

function computeManagerWorkflowHub(store, locationFilter = '') {
  const directoryUserIds = new Set(store.users.map((u) => u.id));
  const allEmployees = store.users
    .filter((u) => u.roleType === 'employee' && directoryUserIds.has(u.id) && !u.metrics?.exited)
    .filter((u) => !locationFilter || u.location === locationFilter)
    .sort((a, b) => (b.startDate || '').localeCompare(a.startDate || ''));

  const activeEmployeeIds = new Set(allEmployees.map((u) => u.id));

  const allCheckIns = store.checkIns
    .filter((c) => directoryUserIds.has(c.userId) && activeEmployeeIds.has(c.userId))
    .filter((c) => !locationFilter || c.location === locationFilter)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));

  const coachingDigest = [];
  const stayInterviewPrompts = [];
  const anniversaryTriggers = [];
  const pendingWelcomePrompts = [];

  for (const emp of allEmployees) {
    const tenureDays = daysBetween(emp.startDate);
    const progress = store.moduleProgress[emp.id] || {};
    const sessions = store.coachingSessions
      .filter((s) => s.userId === emp.id)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    if (emp.onboardingCompleted && !emp.managerWelcomeSent) {
      pendingWelcomePrompts.push({
        userId: emp.id,
        employeeName: emp.name,
        email: emp.email,
        location: emp.location,
        jobRole: emp.jobRole,
        startDate: emp.startDate,
        supervisorName: emp.supervisorName,
        assignedMentorName: emp.assignedMentorName
      });
    }

    const overdueModules = SALES_TRAINING_MODULES.filter(
      (m) => tenureDays > m.dueDay && !progress[m.id]?.completed
    );
    const missedDisclosureSessions = sessions.filter((s) => !s.disclosurePassed);
    const weakOpenerSessions = sessions.filter((s) => s.openerScore < 74);

    const moments = [];
    if (overdueModules.length > 0) {
      moments.push({
        type: 'overdue_modules',
        severity: 'high',
        headline: `${overdueModules.length} Overdue Training Module${overdueModules.length > 1 ? 's' : ''}`,
        detail: `Past Day-${overdueModules[0].dueDay} target: ${overdueModules.map((m) => m.pillar).join(', ')}`
      });
    }
    if (missedDisclosureSessions.length > 0) {
      moments.push({
        type: 'missed_disclosure',
        severity: 'critical',
        headline: `Missed Call Disclosure (${missedDisclosureSessions.length}x in AI Role-Play)`,
        detail: `Latest in "${missedDisclosureSessions[0].scenarioTitle}": ${missedDisclosureSessions[0].managerCoachingNote}`
      });
    }
    if (weakOpenerSessions.length > 0) {
      moments.push({
        type: 'weak_opener',
        severity: 'medium',
        headline: `Weak Call/Showroom Opener (Score ${weakOpenerSessions[0].openerScore}/100)`,
        detail: 'Needs coaching on warm store branding + crisp authority in first 15 seconds.'
      });
    }
    if ((emp.metrics?.callOffsLast30d || 0) >= 2 || (emp.metrics?.trainingVelocityDelta || 0) <= -30) {
      moments.push({
        type: 'drift_warning',
        severity: 'high',
        headline: 'Attendance / Training Velocity Drift',
        detail: `${emp.metrics.callOffsLast30d || 0} last-minute call-offs & ${emp.metrics.shiftSwapsLast30d || 0} shift swaps in last 30d.`
      });
    }

    if (moments.length > 0) {
      coachingDigest.push({
        userId: emp.id,
        employeeName: emp.name,
        employeeNumber: emp.employeeNumber,
        location: emp.location,
        jobRole: emp.jobRole,
        supervisorName: emp.supervisorName,
        assignedMentorName: emp.assignedMentorName,
        tenureDays,
        moments
      });
    }

    const stayCheckIn = allCheckIns.find(
      (c) => c.userId === emp.id && (c.milestoneType === 'day_60' || c.milestoneType === 'day_90') && c.status !== 'completed'
    );
    if ((tenureDays >= 50 && tenureDays <= 110) || stayCheckIn) {
      if (stayCheckIn && (tenureDays >= 45 || stayCheckIn.status === 'overdue')) {
        stayInterviewPrompts.push({
          checkInId: stayCheckIn.id,
          userId: emp.id,
          employeeName: emp.name,
          location: emp.location,
          supervisorName: emp.supervisorName,
          tenureDays,
          milestoneLabel: stayCheckIn.milestoneLabel,
          dueDate: stayCheckIn.dueDate,
          status: stayCheckIn.status
        });
      }
    }

    if ((tenureDays >= 165 && tenureDays <= 205) || (tenureDays >= 350 && tenureDays <= 400)) {
      anniversaryTriggers.push({
        userId: emp.id,
        employeeName: emp.name,
        location: emp.location,
        jobRole: emp.jobRole,
        tenureDays,
        milestone: tenureDays >= 340 ? '1-Year PAG Anniversary' : '6-Month Milestone Anniversary',
        certifications: emp.metrics?.certifications || []
      });
    }
  }

  return {
    pendingKbApprovals: listPendingKb(store).filter(
      (p) => !p.submittedByUserId || directoryUserIds.has(p.submittedByUserId)
    ),
    checkIns: allCheckIns,
    coachingDigest,
    stayInterviewPrompts,
    anniversaryTriggers,
    pendingWelcomePrompts
  };
}

function computeWorkforceAnalytics(store) {
  const rawEmployees = store.users.filter((u) => u.roleType === 'employee').map(sanitizeUser);
  const allCheckIns = store.checkIns;

  const salesCohortAvgFirstSaleDays = 9.5;
  const salesCohortAvgMonthlyUnits = 11.2;
  const serviceCohortAvgFirstBilledDays = 4.2;

  const checkpointEscalations = [];
  const rampVelocityAlerts = [];
  const absenceDriftAlerts = [];
  const employeeRiskRows = [];
  const managerMap = new Map();

  for (const emp of rawEmployees) {
    const mgr = emp.supervisorName || 'Unassigned Manager';
    if (!managerMap.has(mgr)) {
      managerMap.set(mgr, {
        managerName: mgr,
        primaryLocation: emp.location,
        totalManaged: 0,
        activeCount: 0,
        exitedCount: 0,
        exitedBeforeDay90: 0,
        highRiskActiveCount: 0,
        overdueCheckpoints: 0,
        completedStayInterviews: 0
      });
    }
    const mStats = managerMap.get(mgr);
    mStats.totalManaged += 1;

    const tenureDays = emp.metrics?.exited
      ? (emp.metrics.daysEmployedAtExit || 45)
      : daysBetween(emp.startDate);

    if (emp.metrics?.exited) {
      mStats.exitedCount += 1;
      if (tenureDays < 90) mStats.exitedBeforeDay90 += 1;
      continue;
    }

    mStats.activeCount += 1;
    const empCheckIns = allCheckIns.filter((c) => c.userId === emp.id);
    const completedStay = empCheckIns.filter(
      (c) => c.status === 'completed' && c.stayInterview && Object.keys(c.stayInterview).length > 0
    ).length;
    mStats.completedStayInterviews += completedStay;

    const progress = store.moduleProgress[emp.id] || {};
    const completedModCount = Object.values(progress).filter((p) => p.completed).length;
    const completionPct = Math.round((completedModCount / SALES_TRAINING_MODULES.length) * 100);

    let riskScore = 12;
    const riskSignals = [];

    const missing30or60 = empCheckIns.filter(
      (c) =>
        (c.milestoneType === 'day_30' || c.milestoneType === 'day_60') &&
        (c.status === 'overdue' || (tenureDays > (c.milestoneType === 'day_30' ? 32 : 62) && c.status !== 'completed'))
    );

    if (missing30or60.length > 0) {
      const locObj = PRESTON_LOCATIONS.find((l) => l.name === emp.location) || PRESTON_LOCATIONS[0];
      riskScore += 26;
      mStats.overdueCheckpoints += missing30or60.length;
      riskSignals.push(`Missing ${missing30or60.map((x) => x.milestoneType.replace('_', ' ').toUpperCase()).join(' & ')} check-in`);
      checkpointEscalations.push({
        userId: emp.id,
        employeeName: emp.name,
        employeeNumber: emp.employeeNumber,
        location: emp.location,
        generalManager: locObj.gm,
        directManager: mgr,
        tenureDays,
        missingMilestones: missing30or60.map((x) => x.milestoneLabel),
        dueDate: missing30or60[0].dueDate
      });
    }

    const isFixedOps = /service|tech|apprentice/i.test(emp.jobRole);
    if (!isFixedOps && tenureDays >= 14) {
      const firstSale = emp.metrics?.timeToFirstSaleDays ?? null;
      const units = emp.metrics?.monthlyUnits ?? 0;
      if (firstSale === null || firstSale > salesCohortAvgFirstSaleDays * 1.45 || (tenureDays >= 35 && units < 6)) {
        riskScore += 24;
        const detail = firstSale === null
          ? `Day ${tenureDays} with 0 delivered sales (Store cohort avg: ${salesCohortAvgFirstSaleDays}d to 1st sale)`
          : `First sale took ${firstSale}d vs ${salesCohortAvgFirstSaleDays}d cohort avg • Current pace: ${units} units/mo (Cohort: ${salesCohortAvgMonthlyUnits})`;
        riskSignals.push('Behind cohort ramp velocity');
        rampVelocityAlerts.push({
          userId: emp.id,
          employeeName: emp.name,
          location: emp.location,
          jobRole: emp.jobRole,
          directManager: mgr,
          metricLabel: firstSale === null ? 'No First Sale Yet' : `${firstSale}d to 1st Sale`,
          cohortBenchmark: `${salesCohortAvgFirstSaleDays}d / ${salesCohortAvgMonthlyUnits} units`,
          monthlyUnits: units,
          detail
        });
      }
    } else if (isFixedOps && tenureDays >= 7) {
      const firstBilled = emp.metrics?.timeToFirstBilledHourDays ?? null;
      if (firstBilled === null || firstBilled > serviceCohortAvgFirstBilledDays * 1.6) {
        riskScore += 22;
        riskSignals.push('Slow time-to-first-billed-hour');
        rampVelocityAlerts.push({
          userId: emp.id,
          employeeName: emp.name,
          location: emp.location,
          jobRole: emp.jobRole,
          directManager: mgr,
          metricLabel: firstBilled === null ? '0 Billed Hours' : `${firstBilled}d to 1st Billed Hr`,
          cohortBenchmark: `${serviceCohortAvgFirstBilledDays}d cohort avg`,
          monthlyUnits: 0,
          detail: `Technician/Advisor ramp lagging fixed-ops cohort (${serviceCohortAvgFirstBilledDays}d benchmark).`
        });
      }
    }

    const callOffs = emp.metrics?.callOffsLast30d || 0;
    const swaps = emp.metrics?.shiftSwapsLast30d || 0;
    const velocityDelta = emp.metrics?.trainingVelocityDelta || 0;
    if (callOffs >= 2 || swaps >= 3 || velocityDelta <= -25) {
      const driftPoints = Math.min(36, callOffs * 9 + swaps * 4 + (velocityDelta <= -25 ? 14 : 0));
      riskScore += driftPoints;
      riskSignals.push(`${callOffs} call-offs, ${swaps} shift swaps, ${velocityDelta}% training velocity shift`);
      absenceDriftAlerts.push({
        userId: emp.id,
        employeeName: emp.name,
        location: emp.location,
        directManager: mgr,
        callOffsLast30d: callOffs,
        shiftSwapsLast30d: swaps,
        trainingCompletionPct: completionPct,
        trainingVelocityDelta: velocityDelta
      });
    }

    riskScore = Math.min(97, riskScore);
    const riskBand = riskScore >= 70 ? 'Critical' : riskScore >= 48 ? 'High' : riskScore >= 28 ? 'Moderate' : 'Low';
    if (riskScore >= 48) mStats.highRiskActiveCount += 1;

    employeeRiskRows.push({
      userId: emp.id,
      name: emp.name,
      employeeNumber: emp.employeeNumber,
      location: emp.location,
      jobRole: emp.jobRole,
      directManager: mgr,
      mentor: emp.assignedMentorName,
      tenureDays,
      trainingCompletionPct: completionPct,
      riskScore,
      riskBand,
      riskSignals
    });
  }

  employeeRiskRows.sort((a, b) => b.riskScore - a.riskScore);

  const managerRollups = Array.from(managerMap.values())
    .map((m) => {
      const retentionPct = m.totalManaged > 0
        ? Math.round(((m.totalManaged - m.exitedCount) / m.totalManaged) * 100)
        : 100;
      return {
        ...m,
        retentionRatePct: retentionPct,
        coachingPriority: m.exitedBeforeDay90 >= 2 || m.highRiskActiveCount >= 2 || m.overdueCheckpoints >= 2
          ? 'Target Coaching Recommended'
          : 'Healthy Retention'
      };
    })
    .sort((a, b) => a.retentionRatePct - b.retentionRatePct || b.highRiskActiveCount - a.highRiskActiveCount);

  return {
    summary: {
      activeEmployees: employeeRiskRows.length,
      criticalOrHighRiskCount: employeeRiskRows.filter((e) => e.riskScore >= 48).length,
      gmCheckpointEscalationsCount: checkpointEscalations.length,
      rampAlertsCount: rampVelocityAlerts.length,
      driftAlertsCount: absenceDriftAlerts.length,
      group90DayRetentionPct: rawEmployees.length
        ? Math.round(((rawEmployees.length - rawEmployees.filter((e) => e.metrics?.exited && (e.metrics.daysEmployedAtExit || 45) < 90).length) / rawEmployees.length) * 100)
        : 100,
      industryBenchmarkFirstYearTurnoverPct: 58,
      industryBenchmarkPre90DayTurnoverPct: 27.6
    },
    checkpointEscalations,
    rampVelocityAlerts,
    absenceDriftAlerts,
    managerRollups,
    employeeRiskRows
  };
}

function roleTierRank(roleType) {
  if (roleType === 'admin') return 0;
  if (roleType === 'manager') return 1;
  return 2;
}

function listAllUsersForAdmin(store) {
  return [...store.users]
    .sort((a, b) => {
      const rankDiff = roleTierRank(a.roleType) - roleTierRank(b.roleType);
      if (rankDiff !== 0) return rankDiff;
      return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
    })
    .map((u) => {
      const safe = sanitizeUser(u);
      const userSearches = store.searchLogs
        .filter((s) => s.userId === u.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      const userCoaching = store.coachingSessions.filter((c) => c.userId === u.id);
      const avgCoachingScore = userCoaching.length
        ? Math.round(userCoaching.reduce((sum, c) => sum + c.overallScore, 0) / userCoaching.length)
        : null;
      const missedDisclosuresCount = userCoaching.filter((c) => !c.disclosurePassed).length;
      const progress = store.moduleProgress[u.id] || {};
      const completedModulesCount = Object.values(progress).filter((p) => p.completed).length;

      return {
        ...safe,
        searchCount: userSearches.length,
        lastSearchQuery: userSearches[0]?.query || '',
        coachingSessionCount: userCoaching.length,
        avgCoachingScore,
        missedDisclosuresCount,
        completedModulesCount,
        totalModulesCount: SALES_TRAINING_MODULES.length
      };
    });
}

function createPreRegisteredUserInStore(store, payload) {
  const cleanEmail = String(payload.email || '').trim().toLowerCase();
  const cleanEmpNo = String(payload.employeeNumber || '').trim();
  const cleanName = String(payload.name || '').trim();
  if (!cleanName || !cleanEmail || !cleanEmpNo) {
    throw new Error('Name, Email Address, and Employee Number are required.');
  }
  if (store.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
    throw new Error(`A user with email ${cleanEmail} already exists.`);
  }
  if (store.users.some((u) => u.employeeNumber.toLowerCase() === cleanEmpNo.toLowerCase())) {
    throw new Error(`Employee Number ${cleanEmpNo} is already assigned.`);
  }

  let mentorName = String(payload.assignedMentorName || '').trim();
  let mentorEmail = String(payload.assignedMentorEmail || '').trim();
  const location = String(payload.location || 'Preston Hyundai of Millsboro').trim();

  if (payload.assignedMentorUserId) {
    const mentorUser = store.users.find((u) => u.id === String(payload.assignedMentorUserId).trim());
    if (!mentorUser || mentorUser.metrics?.exited) {
      throw new Error('Selected mentor must be an existing active employee in the system.');
    }
    mentorName = mentorUser.name;
    mentorEmail = mentorUser.email;
  } else if (mentorName) {
    const matched = store.users.find((u) => u.name.toLowerCase() === mentorName.toLowerCase());
    if (matched) {
      mentorName = matched.name;
      mentorEmail = mentorEmail || matched.email;
    }
  } else {
    const candidates = listMentorCandidates(store);
    const sameLoc = candidates.find((c) => c.location === location) || candidates[0];
    if (sameLoc) {
      mentorName = sameLoc.name;
      mentorEmail = sameLoc.email;
    } else {
      const fb = DEFAULT_MENTORS_BY_LOCATION[location] || DEFAULT_MENTORS_BY_LOCATION.default;
      mentorName = fb.name;
      mentorEmail = fb.email;
    }
  }

  const now = new Date().toISOString();
  const newUser = {
    id: randomUuid(),
    name: cleanName,
    email: cleanEmail,
    employeeNumber: cleanEmpNo,
    passwordHash: '',
    phone: String(payload.phone || '').trim(),
    twoFactorEnabled: true,
    roleType: payload.roleType || 'employee',
    jobRole: payload.jobRole || 'Sales Consultant',
    location,
    startDate: '',
    soldCarsBefore: false,
    soldWhere: '',
    soldAtPrestonBefore: false,
    supervisorName: payload.supervisorName || 'Theresa Whalen',
    supervisorEmail: payload.supervisorEmail || 'twhalen@prestonmotor.com',
    assignedMentorName: mentorName,
    assignedMentorEmail: mentorEmail,
    managerWelcomeSent: false,
    status: 'pending_claim',
    onboardingCompleted: false,
    systemAccess: buildPendingSystems(),
    metrics: buildDefaultMetrics(),
    createdAt: now,
    updatedAt: now
  };
  store.users.push(newUser);
  return newUser;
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

function upsertClaimInStore(store, decoded) {
  if (!decoded || (decoded.t !== 'emp' && decoded.t !== 'pwd_ready') || !decoded.email || !decoded.empNo || !decoded.name) {
    return { changed: false, user: null };
  }
  const cleanUsername = String(decoded.username || '').trim();
  const isAdminAccount = decoded.roleType === 'admin';
  let existing = store.users.find(
    (u) =>
      String(u.email || '').toLowerCase() === String(decoded.email).trim().toLowerCase() ||
      (cleanUsername && u.username && String(u.username).trim().toLowerCase() === cleanUsername.toLowerCase()) ||
      employeeNumbersMatch(u.employeeNumber, decoded.empNo)
  );
  let changed = false;
  const now = new Date().toISOString();

  if (!existing) {
    existing = {
      id: randomUuid(),
      name: String(decoded.name).trim(),
      username: cleanUsername,
      email: String(decoded.email).trim().toLowerCase(),
      employeeNumber: String(decoded.empNo).trim(),
      passwordHash: decoded.t === 'pwd_ready' && decoded.pwHash ? String(decoded.pwHash) : '',
      phone: String(decoded.phone || '').trim(),
      twoFactorEnabled: true,
      roleType: isAdminAccount ? 'admin' : 'employee',
      jobRole: decoded.role || (isAdminAccount ? 'Platform Administrator' : 'Sales Consultant'),
      location: decoded.loc || (isAdminAccount ? 'PAG Corporate & Central BDC' : 'Preston Hyundai of Millsboro'),
      startDate: isAdminAccount ? now.slice(0, 10) : '',
      soldCarsBefore: false,
      soldWhere: '',
      soldAtPrestonBefore: false,
      supervisorName: decoded.supName || 'Theresa Whalen',
      supervisorEmail: 'twhalen@prestonmotor.com',
      assignedMentorName: decoded.mentorName || 'Theresa Whalen',
      assignedMentorEmail: decoded.mentorEmail || 'twhalen@prestonmotor.com',
      managerWelcomeSent: false,
      status: decoded.t === 'pwd_ready' && decoded.pwHash ? 'active' : 'pending_claim',
      onboardingCompleted: isAdminAccount ? true : false,
      systemAccess: isAdminAccount
        ? buildProvisionedSystems(String(decoded.empNo).trim(), cleanUsername || String(decoded.email).trim().toLowerCase())
        : buildPendingSystems(),
      metrics: buildDefaultMetrics(),
      createdAt: now,
      updatedAt: now
    };
    store.users.push(existing);
    changed = true;
  } else if (decoded.t === 'pwd_ready' && decoded.pwHash) {
    if (existing.passwordHash !== decoded.pwHash) {
      existing.passwordHash = String(decoded.pwHash);
      changed = true;
    }
    if (cleanUsername && existing.username !== cleanUsername) {
      existing.username = cleanUsername;
      changed = true;
    }
    if (isAdminAccount && existing.roleType !== 'admin') {
      existing.roleType = 'admin';
      existing.onboardingCompleted = true;
      changed = true;
    }
    if (decoded.phone) existing.phone = String(decoded.phone).trim();
    if (existing.status !== 'active') {
      existing.status = 'active';
      changed = true;
    }
    if (changed) existing.updatedAt = now;
  }

  return { changed, user: existing };
}

// Automatically imports cross-device URL claim tokens (?claim=..., ?sync=..., or ?inviteClaim=...)
export async function importUrlClaimFromSearch(searchString = '') {
  if (!searchString) return { imported: false };
  const params = new URLSearchParams(searchString.startsWith('?') ? searchString : `?${searchString}`);
  const empClaim = params.get('claim');
  const syncClaim = params.get('sync');
  const invClaim = params.get('inviteClaim');
  if (!empClaim && !syncClaim && !invClaim) return { imported: false };

  const store = await loadStore();
  let changed = false;
  let claimedUser = null;

  if (empClaim) {
    const res = upsertClaimInStore(store, decodeClaimToken(empClaim));
    if (res.changed) changed = true;
    if (res.user) claimedUser = res.user;
  }

  if (syncClaim) {
    const res = upsertClaimInStore(store, decodeClaimToken(syncClaim));
    if (res.changed) changed = true;
    if (res.user) claimedUser = res.user;
  }

  if (invClaim) {
    const decoded = decodeClaimToken(invClaim);
    if (decoded && decoded.t === 'adm' && decoded.email && decoded.inviteToken) {
      const exists = store.adminInvites.some((i) => i.inviteToken === decoded.inviteToken);
      if (!exists) {
        store.adminInvites.unshift({
          id: randomUuid(),
          email: String(decoded.email).trim().toLowerCase(),
          inviteToken: String(decoded.inviteToken).trim(),
          invitedByName: decoded.invitedByName || 'Platform Administrator',
          status: 'pending',
          createdAt: new Date().toISOString(),
          acceptedAt: ''
        });
        changed = true;
      }
    }
  }

  if (changed) {
    if (claimedUser) claimedUser.cloudSyncedUser = true;
    saveStore(store);
    await pushStandaloneDirectoryDeltaToCloud({
      users: claimedUser ? [claimedUser] : [],
      adminInvites: store.adminInvites || []
    });
  }
  return {
    imported: changed,
    user: claimedUser ? sanitizeUser(claimedUser) : null
  };
}

export async function buildStandaloneAnalyticsCsv(token = '') {
  const store = await loadStore();
  const user = getUserByToken(store, token);
  if (!user || (user.roleType !== 'admin' && user.roleType !== 'manager')) {
    throw new Error('Manager or Admin permissions required.');
  }
  const analytics = computeWorkforceAnalytics(store);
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
  return [header, ...rows].join('\n');
}

function HttpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

export async function standaloneApiRequest(rawPath, options = {}, token = '') {
  const store = await loadStore();
  const method = String(options.method || 'GET').toUpperCase();
  const urlObj = new URL(rawPath, 'https://sending2obi-888.github.io');
  const pathname = urlObj.pathname;
  const body = options.body
    ? (typeof options.body === 'string' ? JSON.parse(options.body) : options.body)
    : {};

  const requireAuth = () => {
    const rawUser = getUserByToken(store, token);
    if (!rawUser) throw HttpError(401, 'Authentication required. Please sign in.');
    return rawUser;
  };

  const requireLeader = () => {
    const rawUser = requireAuth();
    if (rawUser.roleType !== 'admin' && rawUser.roleType !== 'manager') {
      throw HttpError(403, 'Manager or Admin permissions required.');
    }
    return rawUser;
  };

  const requireAdmin = () => {
    const rawUser = requireAuth();
    if (rawUser.roleType !== 'admin') {
      throw HttpError(403, 'Admin permissions required.');
    }
    return rawUser;
  };

  // ---------------------------------------------------------
  // PUBLIC META & HEALTH
  // ---------------------------------------------------------
  if (pathname === '/api/health' && method === 'GET') {
    return {
      ok: true,
      service: 'preston-automotive-onboarding-standalone',
      hostingMode: 'github-pages',
      timestamp: new Date().toISOString()
    };
  }

  if (pathname === '/api/meta' && method === 'GET') {
    await syncStandaloneDirectoryFromCloud({ store, force: false, pushBackfill: !dirInitialBootDone });
    const activeAdmins = listActiveAdmins(store);
    return {
      hostingMode: 'github-pages',
      needsAdminSetup: activeAdmins.length === 0,
      locations: PRESTON_LOCATIONS,
      roles: PRESTON_ROLES,
      kbCategories: KB_CATEGORIES,
      careerPaths: CAREER_PATHS,
      modules: SALES_TRAINING_MODULES,
      scenarios: ROLEPLAY_SCENARIOS
    };
  }

  // ---------------------------------------------------------
  // FIRST-TIME GITHUB PAGES ADMIN WORKSPACE SETUP (ZERO SECRETS IN REPO)
  // ---------------------------------------------------------
  if (pathname === '/api/auth/bootstrap-admin' && method === 'POST') {
    await syncStandaloneDirectoryFromCloud({ store, force: false });
    const activeAdmins = listActiveAdmins(store);
    if (activeAdmins.length > 0) {
      throw HttpError(400, 'An Administrator account is already configured in this workspace. Please Sign In or use Forgot Password.');
    }
    const cleanName = String(body.name || '').trim();
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    const cleanEmpNo = String(body.employeeNumber || '1000').trim() || '1000';
    const cleanPhone = String(body.phone || '').trim();
    const cleanLocation = String(body.location || 'Preston Hyundai of Millsboro').trim();
    const password = String(body.password || '');

    if (!cleanName || cleanName.length < 2) throw HttpError(400, 'Please enter your full name.');
    if (!cleanEmail || !cleanEmail.includes('@')) throw HttpError(400, 'Please enter a valid email address.');
    const adminPwCheck = validatePasswordPolicy(password, 'Admin password');
    if (!adminPwCheck.ok) throw HttpError(400, adminPwCheck.error);
    if (store.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
      throw HttpError(400, `Email ${cleanEmail} is already assigned to a cohort record. Choose another email.`);
    }
    if (store.users.some((u) => u.employeeNumber.toLowerCase() === cleanEmpNo.toLowerCase())) {
      throw HttpError(400, `Employee #${cleanEmpNo} is already assigned. Choose a unique Employee Number.`);
    }

    const now = new Date().toISOString();
    const adminUser = {
      id: randomUuid(),
      name: cleanName,
      email: cleanEmail,
      employeeNumber: cleanEmpNo,
      passwordHash: await hashPasswordWeb(password),
      phone: cleanPhone,
      twoFactorEnabled: true,
      roleType: 'admin',
      jobRole: 'Chief AI Officer & Platform Admin',
      location: cleanLocation,
      startDate: now.slice(0, 10),
      soldCarsBefore: true,
      soldWhere: 'Preston Automotive Group',
      soldAtPrestonBefore: true,
      supervisorName: 'PAG Executive Leadership',
      supervisorEmail: 'leadership@prestonmotor.com',
      assignedMentorName: 'Theresa Whalen',
      assignedMentorEmail: 'twhalen@prestonmotor.com',
      managerWelcomeSent: true,
      status: 'active',
      onboardingCompleted: true,
      cloudSyncedUser: true,
      systemAccess: buildProvisionedSystems(cleanEmpNo, cleanEmail),
      metrics: {
        ...buildDefaultMetrics(),
        certifications: ['Platform Administrator', 'PAG Certified Culture Mentor'],
        monthlyUnits: 18,
        exited: false
      },
      createdAt: now,
      updatedAt: now
    };
    store.users.unshift(adminUser);
    const sessionToken = createSessionInStore(store, adminUser.id);
    saveStore(store);
    await pushStandaloneDirectoryDeltaToCloud({ users: [adminUser] });

    return {
      ok: true,
      requires2fa: false,
      token: sessionToken,
      user: sanitizeUser(adminUser)
    };
  }

  // ---------------------------------------------------------
  // AUTHENTICATION, 2FA, PASSWORD RESET & NEW EMPLOYEE CLAIM
  // ---------------------------------------------------------
  if (pathname === '/api/auth/login' && method === 'POST') {
    const loginIdent = body.identifier ?? body.username ?? body.email ?? '';
    const enteredPw = body.password || '';

    let candidates = await findAllUsersInStoreByIdentifier(store, loginIdent);
    if (candidates.length === 0) {
      await syncStandaloneDirectoryFromCloud({ store, force: true });
      const latest = await loadStore();
      store.users = latest.users;
      candidates = await findAllUsersInStoreByIdentifier(store, loginIdent);
    }
    if (candidates.length === 0) {
      const hasAdmin = listActiveAdmins(store).length > 0;
      throw HttpError(
        401,
        hasAdmin
          ? 'Invalid username/email or password.'
          : 'No Administrator has been initialized in this browser yet. Click "First-Time Admin Setup" above to create your Admin login.'
      );
    }

    // Check if any candidate is active and matches the password right now
    let matchedUser = null;
    for (const cand of candidates) {
      if (cand.status !== 'pending_claim' && cand.passwordHash) {
        if (await verifyCandidatePasswordWeb(enteredPw, cand.passwordHash)) {
          matchedUser = cand;
          break;
        }
      }
    }

    // If no local candidate matched (or only pending_claim existed), pull latest Cloud Directory
    // unconditionally and re-check against the freshly merged store!
    if (!matchedUser) {
      await syncStandaloneDirectoryFromCloud({ store, force: true });
      const latest = await loadStore();
      store.users = latest.users;
      store.adminInvites = latest.adminInvites;
      store.deletedUserKeys = latest.deletedUserKeys;
      candidates = await findAllUsersInStoreByIdentifier(store, loginIdent);

      if (candidates.length === 0) {
        throw HttpError(401, 'Invalid username/email or password.');
      }

      for (const cand of candidates) {
        if (cand.status !== 'pending_claim' && cand.passwordHash) {
          if (await verifyCandidatePasswordWeb(enteredPw, cand.passwordHash)) {
            matchedUser = cand;
            break;
          }
        }
      }
    }

    if (!matchedUser) {
      const hasActiveWithPw = candidates.some(
        (c) => c.status !== 'pending_claim' && Boolean(c.passwordHash)
      );
      if (!hasActiveWithPw) {
        throw HttpError(
          403,
          'Your account has not created a password yet. Select "I am a New Employee" on the login screen and enter your Username (or Email) + Employee Number to receive your password setup email.'
        );
      }
      throw HttpError(
        401,
        'Invalid username/email or password. (Tip: Use "Forgot Password?" to set a new password via instant recovery code.)'
      );
    }

    const rawUser = matchedUser;
    if (rawUser.twoFactorEnabled) {
      const otp = await createOtpInStore(store, rawUser.id, rawUser.phone, 'login_2fa');
      dispatchStandaloneSms(store, {
        toPhone: rawUser.phone || '(Phone Pending)',
        message: `Preston Automotive Onboarding: Your 2FA verification code is ${otp.code}. Expires in 10 minutes.`,
        category: '2fa_otp',
        metadata: { userId: rawUser.id, email: rawUser.email }
      });
      saveStore(store);
      return {
        requires2fa: true,
        challengeId: otp.challengeId,
        maskedPhone: maskPhone(rawUser.phone),
        deliveryStatus: 'logged_outbox',
        outboxVerificationCode: otp.code
      };
    }

    const sessionToken = createSessionInStore(store, rawUser.id);
    saveStore(store);
    return { requires2fa: false, token: sessionToken, user: sanitizeUser(rawUser) };
  }

  if (pathname === '/api/auth/verify-2fa' && method === 'POST') {
    const verified = await verifyOtpInStore(store, body.challengeId, body.code);
    if (!verified.ok) throw HttpError(400, verified.error);
    const rawUser = store.users.find((u) => u.id === verified.userId);
    if (!rawUser) throw HttpError(404, 'Account not found.');
    const sessionToken = createSessionInStore(store, rawUser.id);
    saveStore(store);
    return { token: sessionToken, user: sanitizeUser(rawUser) };
  }

  // ---------------------------------------------------------
  // BIOMETRIC AUTHENTICATION (WEBAUTHN / FINGERPRINT / FACE)
  // ---------------------------------------------------------
  if (pathname === '/api/auth/biometric/status' && method === 'GET') {
    if (!Array.isArray(store.biometricCredentials)) store.biometricCredentials = [];
    const optUser = getUserByToken(store, token);
    const safeCreds = store.biometricCredentials.map((c) => ({
      credentialId: c.credentialId,
      userId: c.userId,
      userName: c.userName,
      userEmail: c.userEmail,
      userUsername: c.userUsername || '',
      roleType: c.roleType || 'employee',
      deviceLabel: c.deviceLabel || 'This Device (Fingerprint / Face)',
      createdAt: c.createdAt,
      lastUsedAt: c.lastUsedAt || c.createdAt
    }));
    const myCreds = optUser
      ? safeCreds.filter((c) => c.userId === optUser.id || c.userEmail === optUser.email)
      : [];
    return {
      ok: true,
      enrolledOnDevice: safeCreds.length > 0,
      deviceCredentials: safeCreds,
      myCredentials: myCreds
    };
  }

  if (pathname === '/api/auth/biometric/challenge' && method === 'POST') {
    if (!Array.isArray(store.biometricCredentials)) store.biometricCredentials = [];
    if (!Array.isArray(store.biometricChallenges)) store.biometricChallenges = [];
    const nowMs = Date.now();
    store.biometricChallenges = store.biometricChallenges.filter(
      (c) => Number(c.expiresAtMs || 0) > nowMs
    );

    const randBytes = new Uint8Array(32);
    globalThis.crypto.getRandomValues(randBytes);
    let bin = '';
    for (let i = 0; i < randBytes.length; i++) bin += String.fromCharCode(randBytes[i]);
    const b64 = typeof Buffer !== 'undefined' ? Buffer.from(randBytes).toString('base64') : btoa(bin);
    const challenge = b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
    const challengeId = randomUuid();

    store.biometricChallenges.push({
      id: challengeId,
      challenge,
      purpose: String(body?.purpose || 'authenticate'),
      expiresAtMs: nowMs + 5 * 60 * 1000
    });
    saveStore(store);

    const rawIdent = String(body?.identifier || '').trim();
    let allowCreds = store.biometricCredentials;
    if (rawIdent) {
      const matchedUsers = await findAllUsersInStoreByIdentifier(store, rawIdent);
      const matchedIds = new Set(matchedUsers.map((u) => u.id));
      const matchedEmails = new Set(matchedUsers.map((u) => String(u.email || '').toLowerCase()));
      const filtered = store.biometricCredentials.filter(
        (c) =>
          matchedIds.has(c.userId) ||
          matchedEmails.has(String(c.userEmail || '').toLowerCase()) ||
          String(c.userUsername || '').toLowerCase() === rawIdent.toLowerCase()
      );
      if (filtered.length > 0) {
        allowCreds = filtered;
      }
    }

    return {
      ok: true,
      challengeId,
      challenge,
      allowCredentials: allowCreds.map((c) => ({
        credentialId: c.credentialId,
        transports: Array.isArray(c.transports) ? c.transports : ['internal'],
        userName: c.userName,
        userEmail: c.userEmail
      }))
    };
  }

  if (pathname === '/api/auth/biometric/register' && method === 'POST') {
    const authedUser = requireAuth();
    const cleanCredId = String(body?.credentialId || '').trim();
    if (!cleanCredId || cleanCredId.length < 8) {
      throw HttpError(400, 'Invalid biometric credential identifier.');
    }
    if (!Array.isArray(store.biometricCredentials)) store.biometricCredentials = [];
    const nowIso = new Date().toISOString();
    const record = {
      credentialId: cleanCredId,
      publicKeyB64: String(body?.publicKeyB64 || '').trim(),
      transports: Array.isArray(body?.transports) ? body.transports : ['internal'],
      userId: authedUser.id,
      userName: authedUser.name,
      userEmail: authedUser.email,
      userUsername: authedUser.username || '',
      userEmpNo: authedUser.employeeNumber,
      roleType: authedUser.roleType,
      deviceLabel: String(body?.deviceLabel || 'This Device (Fingerprint / Face)').trim(),
      createdAt: nowIso,
      lastUsedAt: nowIso
    };
    const existingIdx = store.biometricCredentials.findIndex(
      (c) => c.credentialId === cleanCredId
    );
    if (existingIdx >= 0) {
      store.biometricCredentials[existingIdx] = record;
    } else {
      store.biometricCredentials.unshift(record);
    }
    saveStore(store);
    return {
      ok: true,
      credential: record,
      myCredentials: store.biometricCredentials.filter((c) => c.userId === authedUser.id)
    };
  }

  if (pathname === '/api/auth/biometric/verify' && method === 'POST') {
    if (!Array.isArray(store.biometricCredentials)) store.biometricCredentials = [];
    if (!Array.isArray(store.biometricChallenges)) store.biometricChallenges = [];
    const nowMs = Date.now();
    const challengeId = String(body?.challengeId || '').trim();
    const cleanCredId = String(body?.credentialId || '').trim();
    if (!challengeId || !cleanCredId) {
      throw HttpError(400, 'Missing biometric challenge or credential ID.');
    }
    const chIdx = store.biometricChallenges.findIndex(
      (c) => c.id === challengeId && Number(c.expiresAtMs || 0) > nowMs
    );
    if (chIdx === -1) {
      throw HttpError(401, 'Biometric challenge expired. Please tap Sign In with Fingerprint / Face again.');
    }
    const ch = store.biometricChallenges[chIdx];
    store.biometricChallenges.splice(chIdx, 1);

    if (body?.clientDataJsonB64) {
      try {
        const stdB64 = String(body.clientDataJsonB64).replace(/-/g, '+').replace(/_/g, '/');
        const jsonStr =
          typeof Buffer !== 'undefined'
            ? Buffer.from(stdB64, 'base64').toString('utf8')
            : atob(stdB64);
        const clientData = JSON.parse(jsonStr);
        if (clientData.type && clientData.type !== 'webauthn.get') {
          throw new Error('Unexpected WebAuthn ceremony type.');
        }
        if (clientData.challenge && clientData.challenge !== ch.challenge) {
          throw new Error('WebAuthn challenge mismatch.');
        }
      } catch (err) {
        saveStore(store);
        throw HttpError(401, `Biometric verification failed: ${err.message || 'invalid assertion'}`);
      }
    }

    const cred = store.biometricCredentials.find((c) => c.credentialId === cleanCredId);
    if (!cred) {
      saveStore(store);
      throw HttpError(
        404,
        'This Fingerprint / Face passkey is not linked to an account on this browser yet. Sign in once with your password and check "Enable Fingerprint / Face Sign-In" to link it.'
      );
    }

    const resolveBiometricUser = (st) =>
      st.users.find((u) => u.id === cred.userId) ||
      st.users.find(
        (u) =>
          (cred.userEmail && String(u.email || '').toLowerCase() === String(cred.userEmail).toLowerCase()) ||
          (cred.userUsername &&
            u.username &&
            String(u.username).toLowerCase() === String(cred.userUsername).toLowerCase()) ||
          (cred.userEmpNo && employeeNumbersMatch(u.employeeNumber, cred.userEmpNo))
      );

    let rawUser = resolveBiometricUser(store);
    if (!rawUser) {
      await syncStandaloneDirectoryFromCloud({ store, force: true });
      const latest = await loadStore();
      store.users = latest.users;
      store.deletedUserKeys = latest.deletedUserKeys;
      rawUser = resolveBiometricUser(store);
    }
    if (!rawUser || rawUser.metrics?.exited || rawUser.status !== 'active') {
      saveStore(store);
      throw HttpError(403, 'The account linked to this biometric passkey is no longer active.');
    }

    cred.userId = rawUser.id;
    cred.lastUsedAt = new Date().toISOString();
    const sessionToken = createSessionInStore(store, rawUser.id);
    saveStore(store);
    return {
      ok: true,
      requires2fa: false,
      token: sessionToken,
      user: sanitizeUser(rawUser)
    };
  }

  if (pathname === '/api/auth/biometric/remove' && method === 'POST') {
    if (!Array.isArray(store.biometricCredentials)) store.biometricCredentials = [];
    const optUser = getUserByToken(store, token);
    const cleanCredId = String(body?.credentialId || '').trim();
    if (cleanCredId) {
      store.biometricCredentials = store.biometricCredentials.filter((c) => {
        if (c.credentialId !== cleanCredId) return true;
        if (optUser && c.userId !== optUser.id && optUser.roleType !== 'admin') {
          return true;
        }
        return false;
      });
    } else if (optUser) {
      store.biometricCredentials = store.biometricCredentials.filter(
        (c) => c.userId !== optUser.id
      );
    }
    saveStore(store);
    return {
      ok: true,
      deviceCredentials: store.biometricCredentials,
      myCredentials: optUser
        ? store.biometricCredentials.filter((c) => c.userId === optUser.id)
        : []
    };
  }

  if (pathname === '/api/auth/password-reset/request' && method === 'POST') {
    await syncStandaloneDirectoryFromCloud({ store, force: false });
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      throw HttpError(400, 'Please enter your registered email address.');
    }
    let rawUser = await findUserInStoreByIdentifier(store, cleanEmail);
    if (!rawUser) {
      await syncStandaloneDirectoryFromCloud({ store, force: true });
      rawUser = await findUserInStoreByIdentifier(store, cleanEmail);
    }
    if (!rawUser) {
      throw HttpError(404, 'No account was found matching that email address.');
    }
    if (rawUser.status === 'pending_claim' || !rawUser.passwordHash) {
      throw HttpError(
        400,
        'This new employee account has not set an initial password yet. Select "I am a New Employee" and enter your Username (or Email) + Employee Number.'
      );
    }

    const otp = await createOtpInStore(store, rawUser.id, rawUser.phone, 'password_reset');
    dispatchStandaloneSms(store, {
      toPhone: rawUser.phone || '(Phone on File)',
      message: `Preston Automotive Onboarding: Your password recovery code is ${otp.code}. Expires in 10 minutes.`,
      category: 'password_reset',
      metadata: { userId: rawUser.id, email: rawUser.email }
    });
    await dispatchStandaloneEmail(store, {
      toEmail: rawUser.email,
      subject: 'Preston Automotive Onboarding: Password Recovery Code',
      body: `Hello ${rawUser.name},\n\nYour 6-digit password recovery code is: ${otp.code} (expires in 10 minutes).\n\n— Preston Automotive Group Security`,
      category: 'password_reset',
      metadata: { userId: rawUser.id }
    });
    saveStore(store);

    return {
      ok: true,
      challengeId: otp.challengeId,
      email: rawUser.email,
      maskedPhone: maskPhone(rawUser.phone),
      deliveryStatus: 'logged_outbox',
      outboxVerificationCode: otp.code
    };
  }

  if (pathname === '/api/auth/password-reset/confirm' && method === 'POST') {
    const pwCheck = validatePasswordPolicy(body.newPassword, 'New password');
    if (!pwCheck.ok) {
      throw HttpError(400, pwCheck.error);
    }
    const verified = await verifyOtpInStore(store, body.challengeId, body.code, 'password_reset');
    if (!verified.ok) throw HttpError(400, verified.error);
    const rawUser = store.users.find((u) => u.id === verified.userId);
    if (!rawUser) throw HttpError(404, 'Account not found.');
    rawUser.passwordHash = await hashPasswordWeb(body.newPassword);
    rawUser.cloudSyncedUser = true;
    rawUser.updatedAt = new Date().toISOString();
    store.sessions = store.sessions.filter((s) => s.userId !== rawUser.id);
    const sessionToken = createSessionInStore(store, rawUser.id);
    saveStore(store);
    await pushStandaloneDirectoryDeltaToCloud({ users: [rawUser] });
    return { ok: true, token: sessionToken, user: sanitizeUser(rawUser) };
  }

  if (pathname === '/api/auth/new-employee/verify' && method === 'POST') {
    if (body.claim) {
      const upserted = upsertClaimInStore(store, decodeClaimToken(body.claim));
      if (upserted.changed) saveStore(store);
    }
    const ident = body.identifier ?? body.username ?? body.email ?? '';
    let rawUser = findUserInStoreByIdentifierAndEmpNo(store, ident, body.employeeNumber);
    if (!rawUser) {
      await syncStandaloneDirectoryFromCloud({ store, force: true });
      rawUser = findUserInStoreByIdentifierAndEmpNo(store, ident, body.employeeNumber);
    }
    if (!rawUser) {
      throw HttpError(
        404,
        'No pre-registered employee record matched that Username/Email and Employee Number. Open the activation link from your registration email or confirm your details with an Admin.'
      );
    }
    if (rawUser.status === 'active' && rawUser.passwordHash) {
      throw HttpError(
        400,
        'This employee account has already created a password. Please sign in using your username or email and password.'
      );
    }

    const configuredUrl = String(store.settings.public_web_app_url || '').trim().replace(/\/+$/, '');
    const providedUrl = body.webAppUrl ? String(body.webAppUrl).trim().replace(/\/+$/, '') : '';
    const webAppUrl = providedUrl || configuredUrl || DEFAULT_PUBLIC_WEB_APP_URL;
    const source = body.source === 'mobile' ? 'mobile' : 'web';
    const pwToken = randomHex(12);

    const claimToken = encodeClaimToken({
      t: 'emp',
      name: rawUser.name,
      email: rawUser.email,
      empNo: rawUser.employeeNumber,
      phone: rawUser.phone,
      loc: rawUser.location,
      role: rawUser.jobRole,
      mentorName: rawUser.assignedMentorName,
      mentorEmail: rawUser.assignedMentorEmail,
      supName: rawUser.supervisorName,
      pwToken
    });

    const passwordSetupUrl =
      `${webAppUrl}/?createPassword=1&source=${encodeURIComponent(source)}` +
      `&email=${encodeURIComponent(rawUser.email)}&empNo=${encodeURIComponent(rawUser.employeeNumber)}` +
      `&pwToken=${encodeURIComponent(pwToken)}&claim=${encodeURIComponent(claimToken)}`;

    const setupEmail = buildNewHirePasswordSetupEmail({
      name: rawUser.name,
      email: rawUser.email,
      employeeNumber: rawUser.employeeNumber,
      location: rawUser.location,
      role: rawUser.jobRole,
      supervisorName: rawUser.supervisorName,
      mentorName: rawUser.assignedMentorName,
      webAppUrl,
      passwordSetupUrl,
      source
    });

    let emailDeliveryStatus = 'skipped';
    const shouldSendEmail = body.sendPasswordEmail !== false;
    if (shouldSendEmail) {
      const emailRecord = await dispatchStandaloneEmail(store, {
        toEmail: rawUser.email,
        subject: setupEmail.subject,
        body: setupEmail.body,
        category: 'new_hire_password_setup',
        metadata: {
          userId: rawUser.id,
          employeeNumber: rawUser.employeeNumber,
          source,
          passwordSetupUrl
        }
      });
      emailDeliveryStatus = emailRecord.deliveryStatus;
      saveStore(store);
    }

    const mailtoUrl = `mailto:${encodeURIComponent(rawUser.email)}?subject=${encodeURIComponent(setupEmail.subject)}&body=${encodeURIComponent(setupEmail.body)}`;

    return {
      ok: true,
      passwordEmailSent: shouldSendEmail,
      emailDeliveryStatus,
      email: rawUser.email,
      webAppUrl,
      passwordSetupUrl,
      mailtoUrl,
      emailSubject: setupEmail.subject,
      emailBody: setupEmail.body,
      matchedEmployee: {
        name: rawUser.name,
        email: rawUser.email,
        employeeNumber: rawUser.employeeNumber,
        location: rawUser.location,
        jobRole: rawUser.jobRole,
        supervisorName: rawUser.supervisorName,
        assignedMentorName: rawUser.assignedMentorName,
        phone: rawUser.phone
      }
    };
  }

  if (pathname === '/api/auth/new-employee/activate' && method === 'POST') {
    if (body.claim) {
      upsertClaimInStore(store, decodeClaimToken(body.claim));
    }
    const ident = body.identifier ?? body.username ?? body.email ?? '';
    let rawUser = findUserInStoreByIdentifierAndEmpNo(store, ident, body.employeeNumber);
    if (!rawUser) {
      await syncStandaloneDirectoryFromCloud({ store, force: true });
      rawUser = findUserInStoreByIdentifierAndEmpNo(store, ident, body.employeeNumber);
    }
    if (!rawUser) throw HttpError(404, 'No pre-registered employee matched that Username/Email and Employee Number.');
    if (rawUser.status === 'active' && rawUser.passwordHash) {
      throw HttpError(400, 'This employee account has already been activated.');
    }
    const pwCheck = validatePasswordPolicy(body.password, 'Password');
    if (!pwCheck.ok) {
      throw HttpError(400, pwCheck.error);
    }

    rawUser.passwordHash = await hashPasswordWeb(body.password);
    rawUser.phone = String(body.phone || rawUser.phone || '').trim();
    rawUser.twoFactorEnabled = body.twoFactorEnabled !== false;
    rawUser.status = 'active';
    rawUser.cloudSyncedUser = true;
    rawUser.updatedAt = new Date().toISOString();

    const syncToken = encodeClaimToken({
      t: 'pwd_ready',
      id: rawUser.id,
      roleType: rawUser.roleType,
      username: rawUser.username || '',
      name: rawUser.name,
      email: rawUser.email,
      empNo: rawUser.employeeNumber,
      phone: rawUser.phone,
      loc: rawUser.location,
      role: rawUser.jobRole,
      mentorName: rawUser.assignedMentorName,
      mentorEmail: rawUser.assignedMentorEmail,
      supName: rawUser.supervisorName,
      pwHash: rawUser.passwordHash
    });
    const mobileReturnUrl = `prestononboarding://login-ready?sync=${encodeURIComponent(syncToken)}`;

    if (body.returnToLogin) {
      saveStore(store);
      await pushStandaloneDirectoryDeltaToCloud({ users: [rawUser] });
      return {
        ok: true,
        passwordCreated: true,
        returnToLogin: true,
        user: sanitizeUser(rawUser),
        loginEmail: rawUser.email,
        loginUsername: rawUser.name,
        mobileReturnUrl,
        syncToken
      };
    }

    if (rawUser.twoFactorEnabled) {
      const otp = await createOtpInStore(store, rawUser.id, rawUser.phone, 'claim_verify');
      dispatchStandaloneSms(store, {
        toPhone: rawUser.phone || '(Phone Pending)',
        message: `Welcome to Preston Automotive! Confirm your phone with 2FA code ${otp.code} to start your onboarding setup.`,
        category: '2fa_otp',
        metadata: { userId: rawUser.id, email: rawUser.email }
      });
      saveStore(store);
      await pushStandaloneDirectoryDeltaToCloud({ users: [rawUser] });
      return {
        requires2fa: true,
        challengeId: otp.challengeId,
        maskedPhone: maskPhone(rawUser.phone),
        deliveryStatus: 'logged_outbox',
        outboxVerificationCode: otp.code,
        mobileReturnUrl,
        syncToken
      };
    }

    const sessionToken = createSessionInStore(store, rawUser.id);
    saveStore(store);
    await pushStandaloneDirectoryDeltaToCloud({ users: [rawUser] });
    return {
      requires2fa: false,
      token: sessionToken,
      user: sanitizeUser(rawUser),
      mobileReturnUrl,
      syncToken
    };
  }

  if (pathname === '/api/auth/admin-invite/accept' && method === 'POST') {
    await syncStandaloneDirectoryFromCloud({ store, force: false });
    const cleanToken = String(body.inviteToken || '').trim();
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    let inv = store.adminInvites.find((i) => i.inviteToken === cleanToken && i.status === 'pending');
    if (!inv) {
      await syncStandaloneDirectoryFromCloud({ store, force: true });
      inv = store.adminInvites.find((i) => i.inviteToken === cleanToken && i.status === 'pending');
    }
    if (!inv) throw HttpError(400, 'Invalid or expired Admin Invite Code.');
    if (cleanEmail && inv.email.toLowerCase() !== cleanEmail) {
      throw HttpError(400, `This invite was issued specifically for ${inv.email}.`);
    }
    if (!body.name || String(body.name).trim().length < 2) throw HttpError(400, 'Please enter your full name.');
    const pwCheck = validatePasswordPolicy(body.password, 'Password');
    if (!pwCheck.ok) throw HttpError(400, pwCheck.error);

    const now = new Date().toISOString();
    let adminUser = store.users.find((u) => u.email.toLowerCase() === inv.email.toLowerCase());
    const pwHash = await hashPasswordWeb(body.password);

    if (adminUser) {
      adminUser.name = String(body.name).trim();
      adminUser.passwordHash = pwHash;
      adminUser.phone = String(body.phone || adminUser.phone || '').trim();
      adminUser.roleType = 'admin';
      adminUser.status = 'active';
      adminUser.onboardingCompleted = true;
      adminUser.cloudSyncedUser = true;
      adminUser.updatedAt = now;
    } else {
      const empNo = String(body.employeeNumber || '').trim() || `ADM-${Math.floor(1000 + Math.random() * 9000)}`;
      adminUser = {
        id: randomUuid(),
        name: String(body.name).trim(),
        email: inv.email,
        employeeNumber: empNo,
        passwordHash: pwHash,
        phone: String(body.phone || '').trim(),
        twoFactorEnabled: true,
        roleType: 'admin',
        jobRole: 'Platform Administrator',
        location: 'PAG Corporate & Central BDC',
        startDate: now.slice(0, 10),
        soldCarsBefore: false,
        soldWhere: '',
        soldAtPrestonBefore: false,
        supervisorName: 'PAG Executive Leadership',
        supervisorEmail: 'leadership@prestonmotor.com',
        assignedMentorName: 'Theresa Whalen',
        assignedMentorEmail: 'twhalen@prestonmotor.com',
        managerWelcomeSent: true,
        status: 'active',
        onboardingCompleted: true,
        cloudSyncedUser: true,
        systemAccess: buildProvisionedSystems(empNo, inv.email),
        metrics: buildDefaultMetrics(),
        createdAt: now,
        updatedAt: now
      };
      store.users.unshift(adminUser);
    }

    inv.status = 'accepted';
    inv.acceptedAt = now;

    const otp = await createOtpInStore(store, adminUser.id, adminUser.phone, 'admin_2fa');
    dispatchStandaloneSms(store, {
      toPhone: adminUser.phone || '(Admin Phone)',
      message: `Preston Admin Security: Your 2FA code is ${otp.code}.`,
      category: '2fa_otp',
      metadata: { userId: adminUser.id }
    });
    saveStore(store);
    await pushStandaloneDirectoryDeltaToCloud({
      users: [adminUser],
      adminInvites: [inv]
    });

    return {
      requires2fa: true,
      challengeId: otp.challengeId,
      maskedPhone: maskPhone(adminUser.phone),
      deliveryStatus: 'logged_outbox',
      outboxVerificationCode: otp.code
    };
  }

  if (pathname === '/api/auth/logout' && method === 'POST') {
    store.sessions = store.sessions.filter((s) => s.token !== token);
    saveStore(store);
    return { ok: true };
  }

  if (pathname === '/api/auth/me' && method === 'GET') {
    const rawUser = requireAuth();
    const user = sanitizeUser(rawUser);
    const isLeader = user.roleType === 'admin' || user.roleType === 'manager';
    const isAdmin = user.roleType === 'admin';
    return {
      user,
      favorites: store.favorites.filter((f) => f.userId === user.id),
      moduleProgress: store.moduleProgress[user.id] || {},
      checkIns: store.checkIns.filter((c) => c.userId === user.id).sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      coachingHistory: store.coachingSessions.filter((c) => c.userId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      careerPath: CAREER_PATHS[user.jobRole] || CAREER_PATHS['Sales Consultant'],
      myPendingKbSubmissions: listUserPendingKb(store, user.id),
      myPendingKbEditSuggestions: listUserPendingKbEditSuggestions(store, user.id),
      pendingKbApprovalCount: isLeader ? listPendingKb(store).length : 0,
      adminAlertCount: isAdmin ? computeStandaloneAdminAlerts(store).totalAlertCount : 0
    };
  }

  // ---------------------------------------------------------
  // ONBOARDING 6-QUESTION WIZARD & ACCOUNT SETTINGS
  // ---------------------------------------------------------
  if (pathname === '/api/onboarding/setup' && method === 'POST') {
    const rawUser = requireAuth();
    const location = String(body.location || rawUser.location || 'Preston Hyundai of Millsboro').trim();
    const startDate = String(body.startDate || new Date().toISOString().slice(0, 10)).trim();
    const soldCarsBefore = Boolean(body.soldCarsBefore);
    const soldAtPrestonBefore = soldCarsBefore && Boolean(body.soldAtPrestonBefore);
    let soldWhere = soldCarsBefore ? String(body.soldWhere || '').trim() : '';
    if (soldAtPrestonBefore && !/preston|boulevard/i.test(soldWhere)) {
      soldWhere = soldWhere ? `Preston Automotive Group (${soldWhere})` : 'Preston Automotive Group (Returning Alumni)';
    }
    const jobRole = String(body.jobRole || rawUser.jobRole || 'Sales Consultant').trim();
    const supervisorName = String(body.supervisorName || rawUser.supervisorName || 'Theresa Whalen').trim();
    const supervisorEmail = String(body.supervisorEmail || rawUser.supervisorEmail || 'management@prestonmotor.com').trim();
    const fbMentor = DEFAULT_MENTORS_BY_LOCATION[location] || DEFAULT_MENTORS_BY_LOCATION.default;

    rawUser.location = location;
    rawUser.startDate = startDate;
    rawUser.soldCarsBefore = soldCarsBefore;
    rawUser.soldWhere = soldWhere;
    rawUser.soldAtPrestonBefore = soldAtPrestonBefore;
    rawUser.jobRole = jobRole;
    rawUser.supervisorName = supervisorName;
    rawUser.supervisorEmail = supervisorEmail;
    rawUser.assignedMentorName = rawUser.assignedMentorName || fbMentor.name;
    rawUser.assignedMentorEmail = rawUser.assignedMentorEmail || fbMentor.email;
    rawUser.onboardingCompleted = true;
    rawUser.systemAccess = buildProvisionedSystems(rawUser.employeeNumber, rawUser.email);
    rawUser.updatedAt = new Date().toISOString();

    ensureMilestoneScheduleInStore(store, rawUser.id, rawUser.name, location, supervisorName, startDate);

    const packet = buildWelcomePacketEmail({
      name: rawUser.name,
      employeeNumber: rawUser.employeeNumber,
      location: rawUser.location,
      role: rawUser.jobRole,
      startDate: rawUser.startDate,
      supervisorName: rawUser.supervisorName,
      mentorName: rawUser.assignedMentorName
    });
    await dispatchStandaloneEmail(store, {
      toEmail: rawUser.email,
      subject: packet.subject,
      body: packet.body,
      category: 'welcome_packet',
      metadata: { userId: rawUser.id, location: rawUser.location }
    });
    await dispatchStandaloneEmail(store, {
      toEmail: rawUser.supervisorEmail || 'management@prestonmotor.com',
      subject: `Action Required: Send Personal Welcome to ${rawUser.name} (${rawUser.location})`,
      body: `Hi ${rawUser.supervisorName},\n\nNew team member ${rawUser.name} (Emp #${rawUser.employeeNumber}, Role: ${rawUser.jobRole}, Start Date: ${rawUser.startDate}) just completed app setup and has been paired with Culture Mentor ${rawUser.assignedMentorName}.`,
      category: 'manager_welcome_prompt',
      metadata: { userId: rawUser.id, supervisorName: rawUser.supervisorName }
    });

    rawUser.cloudSyncedUser = true;
    saveStore(store);
    await pushStandaloneDirectoryDeltaToCloud({ users: [rawUser] });
    const safeUser = sanitizeUser(rawUser);
    return {
      user: safeUser,
      welcomePacketSent: true,
      checkIns: store.checkIns.filter((c) => c.userId === rawUser.id).sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      careerPath: CAREER_PATHS[safeUser.jobRole] || CAREER_PATHS['Sales Consultant']
    };
  }

  if (pathname === '/api/account/preferences' && method === 'POST') {
    const rawUser = requireAuth();
    if (body.newPassword) {
      const ok = await verifyPasswordWeb(body.currentPassword || '', rawUser.passwordHash);
      if (!ok) throw HttpError(400, 'Current password is incorrect.');
      const pwCheck = validatePasswordPolicy(body.newPassword, 'New password');
      if (!pwCheck.ok) throw HttpError(400, pwCheck.error);
      rawUser.passwordHash = await hashPasswordWeb(body.newPassword);
    }
    if (body.phone !== undefined) rawUser.phone = String(body.phone).trim();
    if (body.twoFactorEnabled !== undefined) rawUser.twoFactorEnabled = Boolean(body.twoFactorEnabled);
    rawUser.cloudSyncedUser = true;
    rawUser.updatedAt = new Date().toISOString();
    saveStore(store);
    await pushStandaloneDirectoryDeltaToCloud({ users: [rawUser] });
    return { user: sanitizeUser(rawUser) };
  }

  // ---------------------------------------------------------
  // KNOWLEDGE BASE Q&A, LIVE SYNC, EDIT SUGGESTIONS & ADMIN APPROVAL
  // ---------------------------------------------------------
  const optionalUser = () => {
    const raw = token ? getUserByToken(store, token) : null;
    return raw ? sanitizeUser(raw) : null;
  };

  const broadcastStandaloneKbSync = (reason = 'kb_updated') => {
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        const bc = new BroadcastChannel('pag_kb_live_sync');
        bc.postMessage({ type: 'kb_sync', reason, updatedAt: new Date().toISOString() });
        bc.close();
      }
      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('pag-kb-sync', { detail: { reason } }));
      }
    } catch {
      // Ignore in headless Node tests
    }
  };

  if (pathname === '/api/kb/articles' && method === 'GET') {
    const forceCloud = urlObj.searchParams.get('forceSync') === '1';
    await syncStandaloneKbFromCloud({ store, force: forceCloud });
    const user = optionalUser();
    const isLeader = Boolean(user && (user.roleType === 'admin' || user.roleType === 'manager'));
    const isAdmin = Boolean(user && user.roleType === 'admin');
    return {
      kbRevision: store.kbCloudRevision || 1,
      articles: getCombinedStandaloneKb(store),
      isGuest: !user,
      myPendingKbSubmissions: user ? listUserPendingKb(store, user.id) : [],
      myPendingKbEditSuggestions: user ? listUserPendingKbEditSuggestions(store, user.id) : [],
      pendingKbApprovalCount: isLeader ? listPendingKb(store).length : 0,
      adminAlertCount: isAdmin ? computeStandaloneAdminAlerts(store).totalAlertCount : 0
    };
  }

  if (pathname.startsWith('/api/kb/attachments/') && method === 'GET') {
    const attId = decodeURIComponent(pathname.slice('/api/kb/attachments/'.length));
    let found = (store.kbAttachments || []).find((a) => a.id === attId);
    if (!found) {
      await syncStandaloneKbFromCloud({ store, force: true });
      found = (store.kbAttachments || []).find((a) => a.id === attId);
    }
    if (found) {
      let dataUrl = await getStandaloneAttachmentBlob(found.id, found.inlineDataUrl || '');
      if (!dataUrl && !found.cloudUrl && !found.externalUrl) {
        await syncStandaloneKbFromCloud({ store, force: true });
        found = (store.kbAttachments || []).find((a) => a.id === attId) || found;
      }
      if (!dataUrl && (found.cloudUrl || found.externalUrl)) {
        dataUrl = await fetchAttachmentDataUrlFromCloudUrl(
          found.cloudUrl || found.externalUrl,
          found.mimeType || 'application/octet-stream'
        );
        if (dataUrl) {
          await putStandaloneAttachmentBlob(found.id, dataUrl);
        }
      }
      return {
        ok: true,
        attachment: {
          ...hydrateKbAttachmentMeta(found),
          dataUrl
        }
      };
    }

    const builtIn = getBuiltInKbAttachmentById(attId);
    if (builtIn && builtIn.staticPath) {
      let dataUrl = memoryAttachmentBlobs.get(builtIn.id) || '';
      if (!dataUrl) {
        if (typeof window !== 'undefined' && typeof fetch === 'function') {
          const resp = await fetch(`./${builtIn.staticPath}`);
          if (!resp.ok) throw HttpError(404, `File "${builtIn.fileName}" could not be fetched.`);
          const ab = await resp.arrayBuffer();
          const bytes = new Uint8Array(ab);
          let binary = '';
          const chunkSize = 0x8000;
          for (let i = 0; i < bytes.length; i += chunkSize) {
            binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
          }
          dataUrl = `data:${builtIn.mimeType || 'application/octet-stream'};base64,${btoa(binary)}`;
        } else {
          const [{ default: fsMod }, { default: pathMod }, { fileURLToPath: f2p }] = await Promise.all([
            import('node:fs'),
            import('node:path'),
            import('node:url')
          ]);
          const engineDir = pathMod.dirname(f2p(import.meta.url));
          const diskPath = pathMod.resolve(engineDir, '..', builtIn.staticPath);
          const buf = fsMod.readFileSync(diskPath);
          dataUrl = `data:${builtIn.mimeType || 'application/octet-stream'};base64,${buf.toString('base64')}`;
        }
        memoryAttachmentBlobs.set(builtIn.id, dataUrl);
      }
      return {
        ok: true,
        attachment: {
          ...builtIn,
          dataUrl
        }
      };
    }

    throw HttpError(404, 'Knowledge Base attachment not found.');
  }

  if (pathname.startsWith('/api/kb/articles/') && pathname.endsWith('/attachments') && method === 'POST') {
    const user = optionalUser();
    const actor = user || {
      id: '',
      name: String(body.guestName || 'Team Member (Guest)').trim() || 'Team Member (Guest)',
      email: '',
      employeeNumber: 'Guest',
      roleType: 'guest',
      jobRole: 'Guest (Skipped Login)',
      location: 'Preston Automotive Group'
    };
    const articleId = decodeURIComponent(
      pathname.slice('/api/kb/articles/'.length, -'/attachments'.length)
    );
    const incoming = Array.isArray(body.attachments)
      ? body.attachments
      : body.file
        ? [body.file]
        : [];
    const addedAttachments = await addStandaloneKbAttachments(store, articleId, incoming, actor);
    saveStore(store);
    const updatedCustomArt = store.customKbArticles.find((a) => a.id === articleId);
    const createdRawAtts = (store.kbAttachments || []).filter((a) =>
      addedAttachments.some((ad) => ad.id === a.id)
    );
    await pushStandaloneKbDeltaToCloud({
      kbAttachments: createdRawAtts,
      customKbArticles: updatedCustomArt ? [updatedCustomArt] : []
    });
    broadcastStandaloneKbSync('kb_attachments_added');

    const attMap = getStandaloneAttachmentsMap(store);
    const articles = getCombinedStandaloneKb(store);
    const pendingCustom = store.customKbArticles.find((a) => a.id === articleId);
    const article =
      articles.find((a) => a.id === articleId) ||
      (pendingCustom ? hydrateCustomKbArticle(pendingCustom, attMap) : null);
    const isLeader = Boolean(user && (user.roleType === 'admin' || user.roleType === 'manager'));
    const isAdmin = Boolean(user && user.roleType === 'admin');
    return {
      ok: true,
      addedAttachments,
      attachments: attMap.get(articleId) || [],
      article,
      articles,
      myPendingKbSubmissions: user ? listUserPendingKb(store, user.id) : [],
      pendingKbApprovalCount: isLeader ? listPendingKb(store).length : 0,
      adminAlertCount: isAdmin ? computeStandaloneAdminAlerts(store).totalAlertCount : 0
    };
  }

  if (pathname.startsWith('/api/kb/articles/') && pathname.includes('/attachments/') && method === 'DELETE') {
    const user = sanitizeUser(requireAuth());
    const rest = pathname.slice('/api/kb/articles/'.length);
    const splitIdx = rest.indexOf('/attachments/');
    const articleId = decodeURIComponent(rest.slice(0, splitIdx));
    const attachmentId = decodeURIComponent(rest.slice(splitIdx + '/attachments/'.length));
    const idx = (store.kbAttachments || []).findIndex(
      (a) => a.id === attachmentId && a.articleId === articleId
    );
    if (idx < 0) throw HttpError(404, 'Attachment not found on this Knowledge Base record.');
    const existing = store.kbAttachments[idx];
    if (user.roleType !== 'admin' && existing.uploadedByUserId !== user.id) {
      throw HttpError(403, 'Only an Administrator or the uploader can remove this file.');
    }
    const delNow = new Date().toISOString();
    store.deletedKbAttachmentIds = store.deletedKbAttachmentIds || {};
    store.deletedKbAttachmentIds[attachmentId] = delNow;
    store.kbAttachments.splice(idx, 1);
    await deleteStandaloneAttachmentBlob(attachmentId);
    saveStore(store);
    await pushStandaloneKbDeltaToCloud({
      deletedKbAttachmentIds: { [attachmentId]: delNow }
    });
    broadcastStandaloneKbSync('kb_attachment_deleted');

    const attMap = getStandaloneAttachmentsMap(store);
    const articles = getCombinedStandaloneKb(store);
    const pendingCustom = store.customKbArticles.find((a) => a.id === articleId);
    const article =
      articles.find((a) => a.id === articleId) ||
      (pendingCustom ? hydrateCustomKbArticle(pendingCustom, attMap) : null);
    return {
      ok: true,
      deletedId: attachmentId,
      attachments: attMap.get(articleId) || [],
      article,
      articles,
      myPendingKbSubmissions: listUserPendingKb(store, user.id)
    };
  }

  if (
    ((pathname.startsWith('/api/kb/articles/') && !pathname.includes('/attachments/')) ||
      pathname.startsWith('/api/admin/kb/')) &&
    method === 'DELETE'
  ) {
    requireAdmin();
    const prefix = pathname.startsWith('/api/admin/kb/')
      ? '/api/admin/kb/'
      : '/api/kb/articles/';
    const articleId = decodeURIComponent(pathname.slice(prefix.length)).trim();
    if (!articleId) throw HttpError(400, 'Knowledge Base article ID is required.');

    const combined = getCombinedStandaloneKb(store);
    const existingCombined = combined.find((a) => a.id === articleId);
    const existingCustom = store.customKbArticles.find((a) => a.id === articleId);
    if (!existingCombined && !existingCustom) {
      throw HttpError(404, 'Knowledge Base entry not found.');
    }
    const deletedArticle =
      existingCombined || hydrateCustomKbArticle(existingCustom, getStandaloneAttachmentsMap(store));

    const delNow = new Date().toISOString();
    store.deletedKbArticleIds = store.deletedKbArticleIds || {};
    store.deletedKbArticleIds[articleId] = delNow;

    const attTombstones = {};
    const remainingAtts = [];
    for (const att of store.kbAttachments || []) {
      if (att.articleId === articleId) {
        attTombstones[att.id] = delNow;
        await deleteStandaloneAttachmentBlob(att.id);
      } else {
        remainingAtts.push(att);
      }
    }
    store.deletedKbAttachmentIds = {
      ...(store.deletedKbAttachmentIds || {}),
      ...attTombstones
    };
    store.kbAttachments = remainingAtts;
    store.customKbArticles = store.customKbArticles.filter((a) => a.id !== articleId);
    store.kbEditSuggestions = (store.kbEditSuggestions || []).filter(
      (s) => !(s.articleId === articleId && (s.status || 'pending') === 'pending')
    );
    store.favorites = (store.favorites || []).filter(
      (f) => !(f.itemType === 'kb_article' && f.itemId === articleId)
    );

    saveStore(store);
    await pushStandaloneKbDeltaToCloud({
      deletedKbArticleIds: { [articleId]: delNow },
      deletedKbAttachmentIds: attTombstones
    });
    broadcastStandaloneKbSync('kb_deleted');

    const adminAlerts = computeStandaloneAdminAlerts(store);
    return {
      ok: true,
      deletedId: articleId,
      deletedArticle,
      articles: getCombinedStandaloneKb(store),
      pendingKbApprovalCount: listPendingKb(store).length,
      adminAlerts,
      adminAlertCount: adminAlerts.totalAlertCount
    };
  }

  if (
    ((pathname.startsWith('/api/kb/articles/') && pathname.endsWith('/suggest-edit')) ||
      pathname === '/api/kb/edit-suggestions') &&
    method === 'POST'
  ) {
    const user = optionalUser();
    const actor = user || {
      id: '',
      name: String(body.guestName || 'Team Member (Guest)').trim() || 'Team Member (Guest)',
      email: '',
      employeeNumber: 'Guest',
      roleType: 'guest',
      jobRole: 'Guest (Skipped Login)',
      location: 'Preston Automotive Group'
    };
    const articleId =
      pathname.startsWith('/api/kb/articles/') && pathname.endsWith('/suggest-edit')
        ? decodeURIComponent(pathname.slice('/api/kb/articles/'.length, -'/suggest-edit'.length))
        : String(body.articleId || '').trim();

    const combined = getCombinedStandaloneKb(store);
    const target = combined.find((a) => a.id === articleId);
    if (!target) throw HttpError(404, 'Target Knowledge Base entry or SOP not found.');

    const proposedTitle = String(body.proposedTitle ?? body.title ?? target.title ?? '').trim();
    const proposedDirectAnswer = String(body.proposedDirectAnswer ?? body.directAnswer ?? target.directAnswer ?? '').trim();
    if (!proposedTitle || !proposedDirectAnswer) {
      throw HttpError(400, 'Proposed Title and Quick Direct Answer are required.');
    }

    const proposedCategories = normalizeKbCategories(
      body.proposedCategories ?? body.categories ?? body.proposedCategory ?? body.category ?? target.categories ?? target.category
    );
    const proposedTags =
      body.proposedTags === undefined && body.tags === undefined
        ? (Array.isArray(target.tags) ? target.tags : [])
        : Array.isArray(body.proposedTags ?? body.tags)
          ? (body.proposedTags ?? body.tags).map((t) => String(t).trim()).filter(Boolean)
          : String(body.proposedTags ?? body.tags ?? '').split(',').map((t) => t.trim()).filter(Boolean);

    const now = new Date().toISOString();
    const createdSug = {
      id: `kb-edit-${randomHex(4)}`,
      articleId: target.id,
      originalTitle: target.title,
      proposedTitle,
      proposedCategories,
      proposedCategory: proposedCategories.join(' • '),
      proposedTags,
      proposedDirectAnswer,
      proposedContent: String(body.proposedContent ?? body.content ?? target.content ?? proposedDirectAnswer).trim(),
      reason: String(body.reason ?? body.editSummary ?? '').trim(),
      status: 'pending',
      submittedByUserId: actor.id,
      submittedByName: actor.name,
      submittedByEmail: actor.email,
      submittedByRole: actor.jobRole || actor.roleType,
      submittedByLocation: actor.location || 'Preston Automotive Group',
      reviewedByName: '',
      reviewedAt: '',
      createdAt: now
    };
    store.kbEditSuggestions.unshift(createdSug);

    let suggestAddedAtts = [];
    if (Array.isArray(body.attachments) && body.attachments.length > 0) {
      const addedMeta = await addStandaloneKbAttachments(store, target.id, body.attachments, actor);
      suggestAddedAtts = (store.kbAttachments || []).filter((a) =>
        addedMeta.some((m) => m.id === a.id)
      );
    }

    const activeAdmins = listActiveAdmins(store);
    for (const adm of activeAdmins) {
      await dispatchStandaloneEmail(store, {
        toEmail: adm.email,
        subject: `[Admin Alert] Suggested Edit to KB / SOP: "${createdSug.originalTitle}"`,
        body:
          `Hello ${adm.name},\n\n` +
          `${actor.name} (${actor.jobRole} • ${actor.location}) suggested an edit to "${createdSug.originalTitle}":\n\n` +
          `• Proposed Title: ${createdSug.proposedTitle}\n` +
          `• Categories: ${createdSug.proposedCategories.join(', ')}\n` +
          (createdSug.reason ? `• What Changed / Reason: ${createdSug.reason}\n` : '') +
          `• Proposed Direct Answer: ${createdSug.proposedDirectAnswer}\n\n` +
          `Open the Admin Back-End Portal (Admin Alerts & Action Center) to review and apply or decline this edit.`,
        category: 'kb_edit_suggestion',
        metadata: { suggestionId: createdSug.id, articleId: createdSug.articleId, submittedByUserId: actor.id }
      });
    }

    saveStore(store);
    await pushStandaloneKbDeltaToCloud({
      kbEditSuggestions: [createdSug],
      kbAttachments: suggestAddedAtts
    });
    broadcastStandaloneKbSync('kb_edit_suggested');
    const isAdmin = Boolean(user && user.roleType === 'admin');
    const refreshedCombined = getCombinedStandaloneKb(store);
    const hydrated = hydrateKbEditSuggestion(createdSug, new Map(refreshedCombined.map((a) => [a.id, a])));
    const adminAlerts = isAdmin ? computeStandaloneAdminAlerts(store) : undefined;
    return {
      ok: true,
      suggestion: hydrated,
      articles: refreshedCombined,
      notifiedAdminCount: activeAdmins.length,
      myPendingKbEditSuggestions: user ? listUserPendingKbEditSuggestions(store, user.id) : [hydrated],
      adminAlerts,
      adminAlertCount: adminAlerts ? adminAlerts.totalAlertCount : 0
    };
  }

  if (pathname.startsWith('/api/kb/edit-suggestions/') && pathname.endsWith('/review') && method === 'POST') {
    const adminUser = sanitizeUser(requireAdmin());
    const sugId = decodeURIComponent(pathname.slice('/api/kb/edit-suggestions/'.length, -'/review'.length));
    const sug = (store.kbEditSuggestions || []).find((s) => s.id === sugId);
    if (!sug) throw HttpError(404, 'Knowledge Base edit suggestion not found.');

    const action = body.action === 'reject' ? 'reject' : 'approve';
    const now = new Date().toISOString();
    sug.status = action === 'approve' ? 'approved' : 'rejected';
    sug.reviewedByName = adminUser.name;
    sug.reviewedAt = now;

    let updatedArticle = null;
    let appliedRawObj = null;
    if (action === 'approve') {
      const combined = getCombinedStandaloneKb(store);
      const target = combined.find((a) => a.id === sug.articleId);
      const originalCreatedAt = target?.uploadedAt || target?.createdAt || now;
      const baseSource = String(target?.source || 'Preston Knowledge Base').replace(/\s*•\s*Updated.*$/i, '');
      const updatedSource = `${baseSource} • Updated by ${sug.submittedByName}`;
      const proposedCategories = normalizeKbCategories(sug.proposedCategories ?? sug.proposedCategory);
      const resolvedSection = proposedCategories.some((c) => /handbook|culture|conduct|compliance/i.test(c))
        ? 'culture'
        : (target?.section || 'sales');

      const nextObj = {
        id: sug.articleId,
        title: sug.proposedTitle,
        category: proposedCategories.join(' • '),
        categories: proposedCategories,
        section: resolvedSection,
        source: updatedSource,
        tags: Array.isArray(sug.proposedTags) ? sug.proposedTags : [],
        summary: String(sug.proposedDirectAnswer || '').slice(0, 180),
        directAnswer: sug.proposedDirectAnswer,
        content: sug.proposedContent || sug.proposedDirectAnswer,
        status: 'approved',
        submittedByUserId: sug.submittedByUserId,
        submittedByName: sug.submittedByName,
        submittedByEmail: sug.submittedByEmail,
        submittedByRole: sug.submittedByRole,
        submittedByLocation: sug.submittedByLocation,
        reviewedByName: adminUser.name,
        reviewedAt: now,
        createdAt: originalCreatedAt,
        uploadedAt: originalCreatedAt,
        updatedAt: now,
        uploadedDateLabel: formatKbDateLabel(now)
      };

      const existingIdx = store.customKbArticles.findIndex((a) => a.id === sug.articleId);
      if (existingIdx >= 0) {
        store.customKbArticles[existingIdx] = nextObj;
      } else {
        store.customKbArticles.unshift(nextObj);
      }
      appliedRawObj = nextObj;
      updatedArticle = hydrateCustomKbArticle(nextObj, getStandaloneAttachmentsMap(store));

      if (sug.submittedByEmail) {
        await dispatchStandaloneEmail(store, {
          toEmail: sug.submittedByEmail,
          subject: `Approved & Applied: Your Suggested Edit to "${sug.proposedTitle}"`,
          body: `Hi ${sug.submittedByName || 'Team Member'},\n\n${adminUser.name} approved and applied your suggested edit to "${sug.proposedTitle}" (${nextObj.category}). The updated entry and new Updated Date are now live across Preston Automotive Group!`,
          category: 'kb_edit_suggestion_decision',
          metadata: { suggestionId: sug.id, articleId: sug.articleId, action: 'approve', reviewedBy: adminUser.name }
        });
      }
    }

    saveStore(store);
    await pushStandaloneKbDeltaToCloud({
      kbEditSuggestions: [sug],
      customKbArticles: appliedRawObj ? [appliedRawObj] : []
    });
    broadcastStandaloneKbSync(action === 'approve' ? 'kb_edit_approved' : 'kb_edit_rejected');
    const adminAlerts = computeStandaloneAdminAlerts(store);
    return {
      ok: true,
      suggestion: hydrateKbEditSuggestion(sug),
      updatedArticle,
      articles: getCombinedStandaloneKb(store),
      myPendingKbEditSuggestions: listUserPendingKbEditSuggestions(store, adminUser.id),
      adminAlerts,
      kbEditSuggestions: adminAlerts.pendingKbEditSuggestions,
      adminAlertCount: adminAlerts.totalAlertCount
    };
  }

  if (pathname === '/api/kb/submit' && method === 'POST') {
    const user = optionalUser();
    const actor = user || {
      id: '',
      name: String(body.guestName || 'Team Member (Guest)').trim() || 'Team Member (Guest)',
      email: '',
      employeeNumber: 'Guest',
      roleType: 'guest',
      jobRole: 'Guest (Skipped Login)',
      location: 'Preston Automotive Group'
    };
    if (!body.title || !String(body.title).trim() || !body.directAnswer || !String(body.directAnswer).trim()) {
      throw HttpError(400, 'Title and Quick Answer / Summary are required.');
    }

    const tags = Array.isArray(body.tags)
      ? body.tags.map((t) => String(t).trim()).filter(Boolean)
      : String(body.tags || '').split(',').map((t) => t.trim()).filter(Boolean);
    const categories = normalizeKbCategories(body.categories ?? body.category);
    const category = categories.join(' • ');
    const section = categories.some((c) => /handbook|culture|conduct|compliance/i.test(c)) ? 'culture' : 'sales';
    const isAdmin = actor.roleType === 'admin';
    const now = new Date().toISOString();

    const created = {
      id: `kb-custom-${randomHex(4)}`,
      title: String(body.title).trim(),
      category,
      categories,
      section,
      source: isAdmin
        ? `PAG Admin Knowledge Base (${actor.name})`
        : `Team Contribution — ${actor.name} (${actor.location || 'PAG'})`,
      tags,
      summary: String(body.directAnswer).trim().slice(0, 180),
      directAnswer: String(body.directAnswer).trim(),
      content: String(body.content || body.directAnswer).trim(),
      status: isAdmin ? 'approved' : 'pending_approval',
      submittedByUserId: actor.id,
      submittedByName: actor.name,
      submittedByEmail: actor.email,
      submittedByRole: actor.jobRole || actor.roleType,
      submittedByLocation: actor.location || 'Preston Automotive Group',
      reviewedByName: isAdmin ? actor.name : '',
      reviewedAt: isAdmin ? now : '',
      createdAt: now,
      uploadedAt: now,
      updatedAt: now,
      uploadedDateLabel: formatKbDateLabel(now)
    };
    store.customKbArticles.unshift(created);

    let submitRawAtts = [];
    if (Array.isArray(body.attachments) && body.attachments.length > 0) {
      const addedMeta = await addStandaloneKbAttachments(store, created.id, body.attachments, actor);
      submitRawAtts = (store.kbAttachments || []).filter((a) =>
        addedMeta.some((m) => m.id === a.id)
      );
    }

    const attMap = getStandaloneAttachmentsMap(store);
    const hydratedCreated = hydrateCustomKbArticle(created, attMap);
    const publishedImmediately = created.status === 'approved';
    let notifiedAdminCount = 0;

    if (!publishedImmediately) {
      const activeAdmins = listActiveAdmins(store);
      notifiedAdminCount = activeAdmins.length;
      const attNote = hydratedCreated.attachments.length
        ? `\n• Attached Files (${hydratedCreated.attachments.length}): ${hydratedCreated.attachments.map((f) => f.fileName).join(', ')}`
        : '';
      for (const adm of activeAdmins) {
        await dispatchStandaloneEmail(store, {
          toEmail: adm.email,
          subject: `KB Approval Requested: "${created.title}" submitted by ${actor.name}`,
          body: `Hello ${adm.name},\n\n${actor.name} (${actor.jobRole} • ${actor.location}) submitted a new Knowledge Base entry awaiting Administrator approval:\n\n• Title: ${created.title}\n• Categories: ${created.categories.join(', ')}\n• Summary: ${created.directAnswer}${attNote}\n\nOpen the Manager Automation page or Admin Back-End Alerts to approve or decline this entry.`,
          category: 'kb_approval_request',
          metadata: { articleId: created.id, submittedByUserId: actor.id, submittedByName: actor.name }
        });
      }
    }

    saveStore(store);
    await pushStandaloneKbDeltaToCloud({
      customKbArticles: [created],
      kbAttachments: submitRawAtts
    });
    broadcastStandaloneKbSync(publishedImmediately ? 'kb_added' : 'kb_pending_submitted');
    const isLeader = Boolean(user && (user.roleType === 'admin' || user.roleType === 'manager'));
    return {
      ok: true,
      article: hydratedCreated,
      status: created.status,
      publishedImmediately,
      notifiedAdminCount,
      articles: getCombinedStandaloneKb(store),
      myPendingKbSubmissions: user ? listUserPendingKb(store, user.id) : [hydratedCreated],
      pendingKbApprovalCount: isLeader ? listPendingKb(store).length : 0,
      adminAlertCount: isAdmin ? computeStandaloneAdminAlerts(store).totalAlertCount : 0
    };
  }

  if (pathname.startsWith('/api/kb/submissions/') && pathname.endsWith('/review') && method === 'POST') {
    const adminUser = sanitizeUser(requireAdmin());
    const subId = decodeURIComponent(pathname.slice('/api/kb/submissions/'.length, -'/review'.length));
    const target = store.customKbArticles.find((a) => a.id === subId);
    if (!target) throw HttpError(404, 'Knowledge Base submission not found.');

    const action = body.action === 'reject' ? 'reject' : 'approve';
    const reviewedNow = new Date().toISOString();
    target.status = action === 'approve' ? 'approved' : 'rejected';
    target.reviewedByName = adminUser.name;
    target.reviewedAt = reviewedNow;
    target.updatedAt = reviewedNow;
    target.uploadedDateLabel = formatKbDateLabel(reviewedNow);

    if (action === 'approve' && target.submittedByEmail) {
      await dispatchStandaloneEmail(store, {
        toEmail: target.submittedByEmail,
        subject: `Approved & Live: Your Knowledge Base Entry "${target.title}"`,
        body: `Hi ${target.submittedByName || 'Team Member'},\n\n${adminUser.name} approved your Knowledge Base contribution "${target.title}" (${target.category}). It is now live and searchable by all Preston Automotive Group users!`,
        category: 'kb_approval_decision',
        metadata: { articleId: target.id, action: 'approve', reviewedBy: adminUser.name }
      });
    }

    saveStore(store);
    await pushStandaloneKbDeltaToCloud({
      customKbArticles: [target]
    });
    broadcastStandaloneKbSync(action === 'approve' ? 'kb_approved' : 'kb_rejected');
    const adminAlerts = computeStandaloneAdminAlerts(store);
    return {
      ok: true,
      reviewed: hydrateCustomKbArticle(target, getStandaloneAttachmentsMap(store)),
      hub: computeManagerWorkflowHub(store),
      articles: getCombinedStandaloneKb(store),
      pendingKbApprovalCount: listPendingKb(store).length,
      adminAlerts,
      adminAlertCount: adminAlerts.totalAlertCount
    };
  }

  if (pathname === '/api/kb/ask' && method === 'POST') {
    await syncStandaloneKbFromCloud({ store, force: false });
    const user = optionalUser();
    if (!body.query || !String(body.query).trim()) throw HttpError(400, 'Please enter a question.');
    const combinedArticles = getCombinedStandaloneKb(store);
    const geminiKey = store.settings?.gemini_api_key || '';
    const result = await parseAndAnswerQuestion(body.query, combinedArticles, geminiKey);

    if (user) {
      store.searchLogs.unshift({
        id: randomUuid(),
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        employeeNumber: user.employeeNumber,
        query: result.query,
        intent: result.intent || '',
        matchedArticleId: result.primaryArticle.id,
        matchedTitle: result.primaryArticle.title,
        answerPreview: String(result.answer || '').slice(0, 400),
        createdAt: new Date().toISOString()
      });
      saveStore(store);
    }
    return result;
  }

  // ---------------------------------------------------------
  // FAVORITES
  // ---------------------------------------------------------
  if (pathname === '/api/favorites' && method === 'GET') {
    const rawUser = requireAuth();
    return { favorites: store.favorites.filter((f) => f.userId === rawUser.id) };
  }

  if (pathname === '/api/favorites/toggle' && method === 'POST') {
    const rawUser = requireAuth();
    const idx = store.favorites.findIndex(
      (f) => f.userId === rawUser.id && f.itemType === body.itemType && f.itemId === body.itemId
    );
    let favorited = false;
    let id = '';
    if (idx >= 0) {
      id = store.favorites[idx].id;
      store.favorites.splice(idx, 1);
      favorited = false;
    } else {
      id = randomUuid();
      store.favorites.unshift({
        id,
        userId: rawUser.id,
        itemType: body.itemType,
        itemId: body.itemId,
        title: body.title,
        category: body.category || '',
        summary: body.summary || '',
        payload: body.payload || {},
        createdAt: new Date().toISOString()
      });
      favorited = true;
    }
    saveStore(store);
    return { favorited, id, favorites: store.favorites.filter((f) => f.userId === rawUser.id) };
  }

  // ---------------------------------------------------------
  // CULTURE HUB, SALES MODULES & AI ROLE-PLAY
  // ---------------------------------------------------------
  if (pathname === '/api/culture/hub' && method === 'GET') {
    await syncStandaloneKbFromCloud({ store, force: false });
    const allArticles = getCombinedStandaloneKb(store);
    const sortedAnnouncements = [...store.announcements].sort(
      (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.createdAt.localeCompare(a.createdAt)
    );
    return {
      announcements: sortedAnnouncements,
      cultureArticles: allArticles.filter((a) => {
        const cats = normalizeKbCategories(a.categories ?? a.category);
        return a.section === 'culture' || cats.some((c) => /handbook|culture|conduct|compliance/i.test(c));
      })
    };
  }

  if (pathname === '/api/culture/announcements' && method === 'POST') {
    const user = sanitizeUser(requireLeader());
    if (!body.title || !body.body) throw HttpError(400, 'Title and message body required.');
    const created = {
      id: randomUuid(),
      title: String(body.title).trim(),
      category: body.category || 'Company Update',
      locationScope: body.locationScope || 'All Preston Locations',
      body: String(body.body).trim(),
      pinned: Boolean(body.pinned),
      authorName: user.name,
      createdAt: new Date().toISOString()
    };
    store.announcements.unshift(created);
    saveStore(store);
    await pushStandaloneKbDeltaToCloud({ announcements: [created] });
    broadcastStandaloneKbSync('announcement_added');
    return {
      announcement: created,
      announcements: [...store.announcements].sort(
        (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)) || b.createdAt.localeCompare(a.createdAt)
      )
    };
  }

  if (pathname === '/api/culture/concerns' && method === 'POST') {
    const user = sanitizeUser(requireAuth());
    if (!body.description || String(body.description).trim().length < 10) {
      throw HttpError(400, 'Please provide details of your concern (at least 10 characters).');
    }
    const isAnon = Boolean(body.isAnonymous);
    const report = {
      id: randomUuid(),
      ticketCode: `PAG-ETH-${Math.floor(10000 + Math.random() * 90000)}`,
      isAnonymous: isAnon,
      reporterUserId: isAnon ? '' : user.id,
      reporterName: isAnon ? 'Anonymous Team Member' : user.name,
      location: body.location || user.location || 'Preston Automotive Group',
      category: body.category || 'Workplace Conduct & Ethics',
      severity: body.severity || 'Standard',
      description: String(body.description).trim(),
      status: 'open',
      adminNotes: '',
      createdAt: new Date().toISOString()
    };
    store.concernReports.unshift(report);
    saveStore(store);
    return { report };
  }

  if (pathname === '/api/sales/modules/progress' && method === 'POST') {
    const rawUser = requireAuth();
    if (!store.moduleProgress[rawUser.id]) store.moduleProgress[rawUser.id] = {};
    const prev = store.moduleProgress[rawUser.id][body.moduleId] || {};
    const completed = Boolean(body.completed);
    store.moduleProgress[rawUser.id][body.moduleId] = {
      moduleId: body.moduleId,
      completed,
      quizScore: body.quizScore ?? 100,
      completedSteps: Array.isArray(body.completedSteps) ? body.completedSteps : [],
      completedAt: completed ? (prev.completedAt || new Date().toISOString()) : ''
    };
    saveStore(store);
    return { moduleProgress: store.moduleProgress[rawUser.id] };
  }

  if (pathname === '/api/roleplay/turn' && method === 'POST') {
    const user = sanitizeUser(requireAuth());
    const geminiKey = store.settings?.gemini_api_key || '';
    const result = await processRoleplayTurn({
      scenarioId: body.scenarioId,
      messages: Array.isArray(body.messages) ? body.messages : [],
      userMessage: body.userMessage || '',
      completeNow: Boolean(body.completeNow),
      geminiApiKey: geminiKey
    });

    let savedSessionId = null;
    if (result.completed && result.turnCount > 0) {
      savedSessionId = randomUuid();
      store.coachingSessions.unshift({
        id: savedSessionId,
        userId: user.id,
        userName: user.name,
        userEmail: user.email,
        employeeNumber: user.employeeNumber,
        scenarioId: result.scenario.id,
        scenarioTitle: result.scenario.title,
        overallScore: result.evaluation.overallScore,
        openerScore: result.evaluation.openerScore,
        disclosurePassed: Boolean(result.evaluation.disclosurePassed),
        objectionScore: result.evaluation.objectionScore,
        managerCoachingNote: result.evaluation.managerCoachingNote,
        strengths: result.evaluation.strengths || [],
        improvements: result.evaluation.improvements || [],
        transcript: result.messages,
        createdAt: new Date().toISOString()
      });
      saveStore(store);
    }

    return {
      ...result,
      savedSessionId,
      coachingHistory: result.completed
        ? store.coachingSessions.filter((c) => c.userId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        : undefined
    };
  }

  if (pathname === '/api/roleplay/history' && method === 'GET') {
    const rawUser = requireAuth();
    return {
      coachingHistory: store.coachingSessions
        .filter((c) => c.userId === rawUser.id)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    };
  }

  // ---------------------------------------------------------
  // MANAGER WORKFLOW AUTOMATION
  // ---------------------------------------------------------
  if (pathname === '/api/manager/hub' && method === 'GET') {
    requireLeader();
    await syncStandaloneKbFromCloud({ store, force: false });
    const locFilter = urlObj.searchParams.get('location') || '';
    return computeManagerWorkflowHub(store, locFilter);
  }

  if (pathname === '/api/manager/check-ins/complete' && method === 'POST') {
    const leader = sanitizeUser(requireLeader());
    const ci = store.checkIns.find((c) => c.id === body.checkInId);
    if (!ci) throw HttpError(404, 'Check-in milestone not found.');
    ci.status = 'completed';
    ci.gmFlagged = false;
    ci.notes = body.notes || `Completed by ${leader.name}`;
    if (body.stayInterview) ci.stayInterview = body.stayInterview;
    ci.completedAt = new Date().toISOString();
    saveStore(store);
    return computeManagerWorkflowHub(store);
  }

  if (pathname === '/api/manager/send-welcome' && method === 'POST') {
    const leader = sanitizeUser(requireLeader());
    const target = store.users.find((u) => u.id === body.userId);
    if (!target) throw HttpError(404, 'Employee not found.');

    await dispatchStandaloneEmail(store, {
      toEmail: target.email,
      subject: `Personal Welcome to ${target.location} from ${leader.name}!`,
      body:
        body.personalMessage ||
        `Hi ${target.name},\n\nWelcome aboard to ${target.location}! I'm thrilled to have you on our team. Your mentor ${target.assignedMentorName} and I have your workspace and Week 1 shadowing lined up. Looking forward to greeting you at 8:30 AM!\n\nBest,\n${leader.name}`,
      category: 'manager_personal_welcome',
      metadata: { managerId: leader.id, employeeId: target.id }
    });
    target.managerWelcomeSent = true;
    target.updatedAt = new Date().toISOString();
    saveStore(store);
    return { ok: true, hub: computeManagerWorkflowHub(store) };
  }

  if (pathname === '/api/manager/recognize-anniversary' && method === 'POST') {
    const leader = sanitizeUser(requireLeader());
    const target = store.users.find((u) => u.id === body.userId);
    if (!target) throw HttpError(404, 'Employee not found.');

    const announcement = {
      id: randomUuid(),
      title: `Celebrating ${target.name}'s ${body.milestone || 'PAG Milestone'} at ${target.location}!`,
      category: 'Team Recognition',
      locationScope: target.location,
      pinned: true,
      authorName: leader.name,
      body:
        body.message ||
        `Join us in congratulating ${target.name} (${target.jobRole}) on reaching their ${body.milestone} with Preston Automotive Group! Thank you for living our guest-first values every day.`,
      createdAt: new Date().toISOString()
    };
    store.announcements.unshift(announcement);
    await dispatchStandaloneEmail(store, {
      toEmail: target.email,
      subject: `Congratulations on Your ${body.milestone}, ${target.name}!`,
      body: announcement.body,
      category: 'anniversary_recognition',
      metadata: { employeeId: target.id }
    });
    saveStore(store);
    return { ok: true, announcement };
  }

  // ---------------------------------------------------------
  // PREDICTIVE WORKFORCE ANALYTICS
  // ---------------------------------------------------------
  if (pathname === '/api/analytics/workforce' && method === 'GET') {
    requireLeader();
    return computeWorkforceAnalytics(store);
  }

  if (pathname === '/api/analytics/import' && method === 'POST') {
    requireLeader();
    const records = Array.isArray(body.records) ? body.records : parseCsvRecords(body.csvText || '');
    let updated = 0;
    let created = 0;
    const now = new Date().toISOString();
    const touchedUsers = [];

    for (const rec of records) {
      const empNo = String(rec.employeeNumber || rec.employee_number || '').trim();
      const email = String(rec.email || '').trim().toLowerCase();
      if (!empNo && !email) continue;

      let existing = empNo
        ? store.users.find((u) => u.employeeNumber.toLowerCase() === empNo.toLowerCase())
        : null;
      if (!existing && email) {
        existing = store.users.find((u) => u.email.toLowerCase() === email);
      }

      const incomingMetrics = {
        timeToFirstSaleDays: rec.timeToFirstSaleDays !== undefined && rec.timeToFirstSaleDays !== '' ? Number(rec.timeToFirstSaleDays) : null,
        timeToFirstBilledHourDays: rec.timeToFirstBilledHourDays !== undefined && rec.timeToFirstBilledHourDays !== '' ? Number(rec.timeToFirstBilledHourDays) : null,
        monthlyUnits: Number(rec.monthlyUnits || 0),
        callOffsLast30d: Number(rec.callOffsLast30d || 0),
        shiftSwapsLast30d: Number(rec.shiftSwapsLast30d || 0),
        trainingVelocityDelta: Number(rec.trainingVelocityDelta || 0),
        certifications: Array.isArray(rec.certifications)
          ? rec.certifications
          : String(rec.certifications || '').split(';').map((s) => s.trim()).filter(Boolean),
        exited: Boolean(rec.exited === true || rec.exited === 'true' || rec.exited === '1'),
        daysEmployedAtExit: rec.daysEmployedAtExit ? Number(rec.daysEmployedAtExit) : null
      };

      if (existing) {
        if (rec.location) existing.location = rec.location;
        if (rec.supervisorName) existing.supervisorName = rec.supervisorName;
        if (rec.jobRole) existing.jobRole = rec.jobRole;
        existing.metrics = { ...(existing.metrics || {}), ...incomingMetrics };
        existing.cloudSyncedUser = true;
        existing.updatedAt = now;
        touchedUsers.push(existing);
        updated += 1;
      } else if (rec.name && email && empNo) {
        const createdUser = createPreRegisteredUserInStore(store, {
          name: rec.name,
          email,
          employeeNumber: empNo,
          location: rec.location || 'Preston Hyundai of Millsboro',
          jobRole: rec.jobRole || 'Sales Consultant',
          supervisorName: rec.supervisorName || 'Theresa Whalen'
        });
        createdUser.startDate = rec.startDate || now.slice(0, 10);
        createdUser.metrics = { ...buildDefaultMetrics(), ...incomingMetrics };
        createdUser.cloudSyncedUser = true;
        touchedUsers.push(createdUser);
        created += 1;
      }
    }

    saveStore(store);
    if (touchedUsers.length > 0) {
      await pushStandaloneDirectoryDeltaToCloud({ users: touchedUsers });
    }
    return {
      importSummary: { updated, created, totalProcessed: updated + created },
      analytics: computeWorkforceAnalytics(store)
    };
  }

  // ---------------------------------------------------------
  // ADMIN BACK-END PORTAL
  // ---------------------------------------------------------
  if (pathname === '/api/admin/overview' && method === 'GET') {
    requireAdmin();
    const forceSync = urlObj.searchParams.get('forceSync') === '1';
    await syncStandaloneDirectoryFromCloud({ store, force: forceSync, pushBackfill: true });
    await syncStandaloneKbFromCloud({ store, force: forceSync });
    const adminAlerts = computeStandaloneAdminAlerts(store);
    return {
      users: listAllUsersForAdmin(store),
      mentorCandidates: listMentorCandidates(store),
      invites: store.adminInvites,
      concernReports: store.concernReports,
      kbEditSuggestions: adminAlerts.pendingKbEditSuggestions,
      pendingKbApprovals: adminAlerts.pendingKbSubmissions,
      adminAlerts,
      adminAlertCount: adminAlerts.totalAlertCount,
      outbox: store.outboxMessages.slice(0, 60),
      gatewaySettings: {
        twilioConfigured: Boolean(store.settings.twilio_account_sid && store.settings.twilio_auth_token && store.settings.twilio_from_number),
        twilioFromNumber: store.settings.twilio_from_number || '',
        emailFrom: store.settings.email_from || 'onboarding@prestonmotor.com',
        emailGatewayConfigured: Boolean(store.settings.resend_api_key || store.settings.email_webhook_url),
        geminiConfigured: Boolean(store.settings.gemini_api_key || DEFAULT_BUILT_IN_GEMINI_KEY),
        publicWebAppUrl: store.settings.public_web_app_url || DEFAULT_PUBLIC_WEB_APP_URL
      }
    };
  }

  if (pathname === '/api/admin/users' && method === 'POST') {
    requireAdmin();
    await syncStandaloneDirectoryFromCloud({ store, force: false });
    const createdRaw = createPreRegisteredUserInStore(store, body);
    createdRaw.cloudSyncedUser = true;
    if (store.deletedUserKeys && typeof store.deletedUserKeys === 'object') {
      for (const k of userDirectoryKeys(createdRaw)) {
        delete store.deletedUserKeys[k];
      }
    }
    const created = sanitizeUser(createdRaw);

    const configuredUrl = String(store.settings.public_web_app_url || '').trim().replace(/\/+$/, '');
    const providedUrl = body.webAppUrl ? String(body.webAppUrl).trim().replace(/\/+$/, '') : '';
    const webAppUrl = providedUrl || configuredUrl || DEFAULT_PUBLIC_WEB_APP_URL;

    // Encode cross-device claim token so the employee can open this link on ANY device/browser!
    const claimToken = encodeClaimToken({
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
    });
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

    const emailRecord = await dispatchStandaloneEmail(store, {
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

    const mailtoUrl = `mailto:${encodeURIComponent(created.email)}?subject=${encodeURIComponent(regEmail.subject)}&body=${encodeURIComponent(regEmail.body)}`;
    saveStore(store);
    await pushStandaloneDirectoryDeltaToCloud({ users: [createdRaw] });

    return {
      user: created,
      registrationEmailSent: true,
      emailDeliveryStatus: emailRecord.deliveryStatus,
      webAppUrl,
      activationUrl,
      mailtoUrl,
      emailSubject: regEmail.subject,
      users: listAllUsersForAdmin(store),
      mentorCandidates: listMentorCandidates(store),
      outbox: store.outboxMessages.slice(0, 60)
    };
  }

  if (pathname.startsWith('/api/admin/users/') && pathname.endsWith('/resend-welcome') && method === 'POST') {
    const adminUser = sanitizeUser(requireAdmin());
    const targetId = decodeURIComponent(
      pathname.slice('/api/admin/users/'.length, -'/resend-welcome'.length)
    );
    const rawTarget = store.users.find((u) => u.id === targetId);
    if (!rawTarget) throw HttpError(404, 'User not found.');
    const target = sanitizeUser(rawTarget);

    const configuredUrl = String(store.settings.public_web_app_url || '').trim().replace(/\/+$/, '');
    const providedUrl = body.webAppUrl ? String(body.webAppUrl).trim().replace(/\/+$/, '') : '';
    const webAppUrl = providedUrl || configuredUrl || DEFAULT_PUBLIC_WEB_APP_URL;

    let emailSubject = '';
    let emailBody = '';
    let targetLink = webAppUrl;
    let emailCategory = 'welcome_email_resend';

    if (target.status === 'pending_claim' || !target.onboardingCompleted) {
      const claimToken = encodeClaimToken({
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
      });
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

    const emailRecord = await dispatchStandaloneEmail(store, {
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
    saveStore(store);

    return {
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
      outbox: store.outboxMessages.slice(0, 60)
    };
  }

  if (pathname.startsWith('/api/admin/users/') && method === 'GET') {
    requireAdmin();
    const targetId = decodeURIComponent(pathname.slice('/api/admin/users/'.length));
    const raw = store.users.find((u) => u.id === targetId);
    if (!raw) throw HttpError(404, 'User not found.');
    const user = sanitizeUser(raw);
    return {
      user,
      searches: store.searchLogs.filter((s) => s.userId === targetId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      coachingSessions: store.coachingSessions.filter((c) => c.userId === targetId).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
      moduleProgress: store.moduleProgress[targetId] || {},
      checkIns: store.checkIns.filter((c) => c.userId === targetId).sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
      careerPath: CAREER_PATHS[user.jobRole] || CAREER_PATHS['Sales Consultant']
    };
  }

  if (pathname.startsWith('/api/admin/users/') && method === 'PATCH') {
    const actingAdmin = requireAdmin();
    const targetId = decodeURIComponent(pathname.slice('/api/admin/users/'.length));
    const raw = store.users.find((u) => u.id === targetId);
    if (!raw) throw HttpError(404, 'User not found.');

    const nowIso = new Date().toISOString();
    const prevEmail = String(raw.email || '').trim().toLowerCase();
    let emailChanged = false;

    if (body.username !== undefined && body.username !== null) {
      const cleanUsername = String(body.username).trim();
      if (cleanUsername) {
        if (cleanUsername.length < 2) {
          throw HttpError(400, 'Username must be at least 2 characters.');
        }
        const uConflict = store.users.find(
          (u) =>
            u.id !== targetId &&
            ((u.username && String(u.username).trim().toLowerCase() === cleanUsername.toLowerCase()) ||
              String(u.email || '').trim().toLowerCase() === cleanUsername.toLowerCase())
        );
        if (uConflict) {
          throw HttpError(400, `Username "${cleanUsername}" is already assigned to another account (${uConflict.name}).`);
        }
      }
      raw.username = cleanUsername;
    }

    if (body.email !== undefined && body.email !== null) {
      const cleanEmail = String(body.email).trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw HttpError(400, 'Please enter a valid email address.');
      }
      const conflict = store.users.find(
        (u) => u.id !== targetId && String(u.email || '').trim().toLowerCase() === cleanEmail
      );
      if (conflict) {
        throw HttpError(400, `Email "${cleanEmail}" is already assigned to another account (${conflict.name}).`);
      }
      if (cleanEmail !== prevEmail) {
        raw.email = cleanEmail;
        emailChanged = true;
      }
    }

    let passwordChanged = false;
    const rawNewPw =
      body.newPassword !== undefined && body.newPassword !== null && String(body.newPassword) !== ''
        ? String(body.newPassword)
        : body.password !== undefined && body.password !== null && String(body.password) !== ''
          ? String(body.password)
          : '';
    if (rawNewPw.length > 0) {
      const pwCheck = validatePasswordPolicy(rawNewPw, 'New password');
      if (!pwCheck.ok) {
        throw HttpError(400, pwCheck.error);
      }
      raw.passwordHash = await hashPasswordWeb(rawNewPw);
      raw.status = 'active';
      passwordChanged = true;
    }

    if (body.assignedMentorName !== undefined) raw.assignedMentorName = body.assignedMentorName;
    if (body.assignedMentorEmail !== undefined) raw.assignedMentorEmail = body.assignedMentorEmail;
    if (body.supervisorName !== undefined) raw.supervisorName = body.supervisorName;
    if (body.location !== undefined) raw.location = body.location;
    if (body.jobRole !== undefined) raw.jobRole = body.jobRole;

    let roleChanged = false;
    if (body.roleType !== undefined && body.roleType !== null && String(body.roleType).trim() !== '') {
      const nextRole = String(body.roleType).trim().toLowerCase();
      if (!['admin', 'manager', 'employee'].includes(nextRole)) {
        throw HttpError(400, 'Role type must be admin, manager, or employee.');
      }
      if (raw.roleType === 'admin' && nextRole !== 'admin') {
        if (dirEmpNumbersMatch(raw.employeeNumber, '8886')) {
          throw HttpError(400, 'Primary Administrator (#8886) cannot be demoted from Administrator.');
        }
        if (raw.status === 'active' && listActiveAdmins(store).length <= 1) {
          throw HttpError(400, 'Cannot remove Administrator privileges from the only active Administrator.');
        }
      }
      if (nextRole !== raw.roleType) {
        raw.roleType = nextRole;
        raw.roleUpdatedByAdminAt = nowIso;
        roleChanged = true;
        if (nextRole === 'admin') {
          raw.status = 'active';
          raw.onboardingCompleted = true;
          raw.managerWelcomeSent = true;
          if (body.jobRole === undefined && (!raw.jobRole || raw.jobRole === 'Sales Consultant')) {
            raw.jobRole = 'Platform Administrator';
          }
        }
      }
    }

    if (
      emailChanged &&
      raw.systemAccess?.crm?.username &&
      String(raw.systemAccess.crm.username).trim().toLowerCase() === prevEmail
    ) {
      raw.systemAccess = {
        ...raw.systemAccess,
        crm: { ...raw.systemAccess.crm, username: raw.email }
      };
    }
    if (body.systemKey) {
      raw.systemAccess = { ...(raw.systemAccess || {}) };
      raw.systemAccess[body.systemKey] = {
        ...(raw.systemAccess[body.systemKey] || { label: body.systemKey.toUpperCase() }),
        status: body.systemStatus || 'Provisioned'
      };
    }
    raw.metrics = { ...(raw.metrics || buildDefaultMetrics()) };
    if (roleChanged) {
      raw.metrics.roleUpdatedByAdminAt = nowIso;
    }
    if (body.addCertification) {
      const certs = Array.isArray(raw.metrics.certifications) ? [...raw.metrics.certifications] : [];
      if (!certs.includes(body.addCertification)) certs.push(body.addCertification);
      raw.metrics.certifications = certs;
    }
    if (emailChanged) {
      raw.metrics.lastAdminEmailUpdateAt = nowIso;
      if (prevEmail) {
        store.users.forEach((u) => {
          if (String(u.assignedMentorEmail || '').trim().toLowerCase() === prevEmail) {
            u.assignedMentorEmail = raw.email;
          }
        });
      }
    }
    if (passwordChanged) {
      raw.metrics.manualPasswordOverride = true;
      raw.metrics.lastAdminPasswordResetAt = nowIso;
      if (actingAdmin.id !== targetId) {
        store.sessions = store.sessions.filter((s) => s.userId !== targetId);
        store.otpChallenges = store.otpChallenges.filter((c) => c.userId !== targetId);
      }
    }

    raw.cloudSyncedUser = true;
    raw.updatedAt = nowIso;
    saveStore(store);
    await pushStandaloneDirectoryDeltaToCloud({ users: [raw] });

    const user = sanitizeUser(raw);
    return {
      ok: true,
      user,
      users: listAllUsersForAdmin(store),
      mentorCandidates: listMentorCandidates(store),
      inspector: {
        user,
        searches: store.searchLogs.filter((s) => s.userId === targetId),
        coachingSessions: store.coachingSessions.filter((c) => c.userId === targetId),
        moduleProgress: store.moduleProgress[targetId] || {},
        checkIns: store.checkIns.filter((c) => c.userId === targetId),
        careerPath: CAREER_PATHS[user.jobRole] || CAREER_PATHS['Sales Consultant']
      }
    };
  }

  if (pathname.startsWith('/api/admin/users/') && method === 'DELETE') {
    const actingAdmin = requireAdmin();
    const targetId = decodeURIComponent(pathname.slice('/api/admin/users/'.length));
    const idx = store.users.findIndex((u) => u.id === targetId);
    if (idx === -1) throw HttpError(404, 'Employee record not found.');
    const target = store.users[idx];
    if (target.id === actingAdmin.id) {
      throw HttpError(400, 'You cannot delete your own active Administrator account.');
    }
    if (target.roleType === 'admin' && target.status === 'active' && listActiveAdmins(store).length <= 1) {
      throw HttpError(400, 'Cannot delete the only active Administrator account.');
    }

    const delNow = new Date().toISOString();
    const tombstones = buildUserDeletionTombstones(target, delNow);
    store.deletedUserKeys = { ...(store.deletedUserKeys || {}), ...tombstones };

    const deletedUser = sanitizeUser(target);
    store.users.splice(idx, 1);
    store.sessions = store.sessions.filter((s) => s.userId !== targetId);
    store.otpChallenges = store.otpChallenges.filter((c) => c.userId !== targetId);
    store.biometricCredentials = (store.biometricCredentials || []).filter(
      (c) => c.userId !== targetId
    );
    store.searchLogs = store.searchLogs.filter((s) => s.userId !== targetId);
    store.coachingSessions = store.coachingSessions.filter((c) => c.userId !== targetId);
    store.favorites = store.favorites.filter((f) => f.userId !== targetId);
    delete store.moduleProgress[targetId];
    store.checkIns = store.checkIns.filter((c) => c.userId !== targetId);
    store.customKbArticles = store.customKbArticles.filter(
      (a) => !(a.submittedByUserId === targetId && a.status === 'pending_approval')
    );
    store.kbEditSuggestions = (store.kbEditSuggestions || []).filter(
      (s) => !(s.submittedByUserId === targetId && (s.status || 'pending') === 'pending')
    );
    saveStore(store);
    await pushStandaloneDirectoryDeltaToCloud({ deletedUserKeys: tombstones });

    const adminAlerts = computeStandaloneAdminAlerts(store);
    return {
      ok: true,
      deletedUser,
      users: listAllUsersForAdmin(store),
      mentorCandidates: listMentorCandidates(store),
      managerHub: computeManagerWorkflowHub(store),
      analytics: computeWorkforceAnalytics(store),
      pendingKbApprovalCount: listPendingKb(store).length,
      adminAlerts,
      kbEditSuggestions: adminAlerts.pendingKbEditSuggestions,
      adminAlertCount: adminAlerts.totalAlertCount
    };
  }

  if (pathname === '/api/admin/admins' && method === 'POST') {
    const adminUser = sanitizeUser(requireAdmin());
    await syncStandaloneDirectoryFromCloud({ store, force: false });
    const cleanUsername = String(body.username || '').trim();
    if (cleanUsername.length < 2) {
      throw HttpError(400, 'Please enter a username (at least 2 characters) for the new Administrator.');
    }
    const pwCheck = validatePasswordPolicy(body.password, 'Password');
    if (!pwCheck.ok) {
      throw HttpError(400, pwCheck.error);
    }

    const rawName = String(body.name || '').trim();
    const rawEmail = String(body.email || '').trim().toLowerCase();
    if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      throw HttpError(400, 'Please enter a valid email address or leave Email blank.');
    }
    const rawEmpNo = String(body.employeeNumber || '').trim();

    const usernameConflict = store.users.find(
      (u) =>
        (u.username && String(u.username).trim().toLowerCase() === cleanUsername.toLowerCase()) ||
        String(u.email || '').trim().toLowerCase() === cleanUsername.toLowerCase()
    );
    const emailConflict = rawEmail
      ? store.users.find(
          (u) =>
            String(u.email || '').trim().toLowerCase() === rawEmail ||
            (u.username && String(u.username).trim().toLowerCase() === rawEmail)
        )
      : null;
    const empConflict = rawEmpNo
      ? store.users.find((u) => employeeNumbersMatch(u.employeeNumber, rawEmpNo))
      : null;

    const matchedExistingMap = new Map();
    if (usernameConflict) matchedExistingMap.set(usernameConflict.id, usernameConflict);
    if (emailConflict) matchedExistingMap.set(emailConflict.id, emailConflict);
    if (empConflict) matchedExistingMap.set(empConflict.id, empConflict);

    // If identifiers match two different accounts, or match an already-active Administrator, surface a clear conflict error.
    // If they match a single non-admin account (e.g. a pre-registered or stale employee record like #0001), promote that record to Administrator in-place!
    let existingToPromote = null;
    if (matchedExistingMap.size > 1) {
      if (usernameConflict && (!empConflict || usernameConflict.id !== empConflict.id)) {
        throw HttpError(400, `Username "${cleanUsername}" is already assigned to ${usernameConflict.name}.`);
      }
      if (emailConflict && (!empConflict || emailConflict.id !== empConflict.id)) {
        throw HttpError(400, `Email "${rawEmail}" is already assigned to ${emailConflict.name}.`);
      }
      if (empConflict) {
        throw HttpError(400, `Employee Number "${rawEmpNo}" is already assigned to ${empConflict.name}.`);
      }
    } else if (matchedExistingMap.size === 1) {
      const matchedUser = Array.from(matchedExistingMap.values())[0];
      if (matchedUser.roleType === 'admin' || dirEmpNumbersMatch(matchedUser.employeeNumber, '8886')) {
        if (usernameConflict) {
          throw HttpError(400, `Username "${cleanUsername}" is already assigned to ${usernameConflict.name}.`);
        }
        if (emailConflict) {
          throw HttpError(400, `Email "${rawEmail}" is already assigned to ${emailConflict.name}.`);
        }
        throw HttpError(400, `Employee Number "${rawEmpNo}" is already assigned to ${empConflict.name}.`);
      }
      existingToPromote = matchedUser;
    }

    const cleanName = rawName || existingToPromote?.name || cleanUsername;
    let cleanEmail = '';
    if (rawEmail) {
      cleanEmail = rawEmail;
    } else if (existingToPromote?.email) {
      cleanEmail = existingToPromote.email;
    } else if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanUsername)) {
      cleanEmail = cleanUsername.toLowerCase();
    } else {
      const slug =
        cleanUsername
          .toLowerCase()
          .replace(/[^a-z0-9._-]+/g, '.')
          .replace(/^\.+|\.+$/g, '') || 'admin';
      let candidate = `${slug}@admin.prestonmotor.com`;
      let suffix = 2;
      while (store.users.some((u) => String(u.email || '').trim().toLowerCase() === candidate)) {
        candidate = `${slug}.${suffix}@admin.prestonmotor.com`;
        suffix += 1;
      }
      cleanEmail = candidate;
    }

    let cleanEmpNo = rawEmpNo || existingToPromote?.employeeNumber || '';
    if (!cleanEmpNo) {
      let generated = `ADM-${Math.floor(1000 + Math.random() * 9000)}`;
      while (store.users.some((u) => employeeNumbersMatch(u.employeeNumber, generated))) {
        generated = `ADM-${Math.floor(1000 + Math.random() * 9000)}`;
      }
      cleanEmpNo = generated;
    }

    const now = new Date().toISOString();
    const pwHash = await hashPasswordWeb(String(body.password));
    const cleanPhone = String(body.phone || '').trim() || existingToPromote?.phone || '';
    const cleanLoc =
      String(body.location || '').trim() ||
      existingToPromote?.location ||
      'PAG Corporate & Central BDC';
    const cleanJobRole = String(body.jobRole || '').trim() || 'Platform Administrator';

    let newAdmin;
    if (existingToPromote) {
      existingToPromote.name = cleanName;
      existingToPromote.username = cleanUsername;
      existingToPromote.email = cleanEmail;
      existingToPromote.employeeNumber = cleanEmpNo;
      existingToPromote.passwordHash = pwHash;
      existingToPromote.phone = cleanPhone;
      existingToPromote.twoFactorEnabled = true;
      existingToPromote.roleType = 'admin';
      existingToPromote.jobRole = cleanJobRole;
      existingToPromote.location = cleanLoc;
      existingToPromote.managerWelcomeSent = true;
      existingToPromote.status = 'active';
      existingToPromote.onboardingCompleted = true;
      existingToPromote.roleUpdatedByAdminAt = now;
      existingToPromote.cloudSyncedUser = true;
      existingToPromote.systemAccess = buildProvisionedSystems(cleanEmpNo, cleanUsername);
      existingToPromote.metrics = {
        ...(existingToPromote.metrics || buildDefaultMetrics()),
        createdManuallyByAdmin: adminUser.name,
        createdManuallyAt: now,
        roleUpdatedByAdminAt: now
      };
      existingToPromote.updatedAt = now;
      newAdmin = existingToPromote;
    } else {
      newAdmin = {
        id: randomUuid(),
        name: cleanName,
        username: cleanUsername,
        email: cleanEmail,
        employeeNumber: cleanEmpNo,
        passwordHash: pwHash,
        phone: cleanPhone,
        twoFactorEnabled: true,
        roleType: 'admin',
        jobRole: cleanJobRole,
        location: cleanLoc,
        startDate: now.slice(0, 10),
        soldCarsBefore: false,
        soldWhere: '',
        soldAtPrestonBefore: false,
        supervisorName: adminUser.name,
        supervisorEmail: adminUser.email,
        assignedMentorName: adminUser.name,
        assignedMentorEmail: adminUser.email,
        managerWelcomeSent: true,
        status: 'active',
        onboardingCompleted: true,
        roleUpdatedByAdminAt: now,
        cloudSyncedUser: true,
        systemAccess: buildProvisionedSystems(cleanEmpNo, cleanUsername),
        metrics: {
          ...buildDefaultMetrics(),
          createdManuallyByAdmin: adminUser.name,
          createdManuallyAt: now,
          roleUpdatedByAdminAt: now
        },
        createdAt: now,
        updatedAt: now
      };
      store.users.unshift(newAdmin);
    }
    if (store.deletedUserKeys && typeof store.deletedUserKeys === 'object') {
      for (const k of userDirectoryKeys(newAdmin)) {
        delete store.deletedUserKeys[k];
      }
    }

    const webAppUrl = String(body.webAppUrl || store.settings.public_web_app_url || DEFAULT_PUBLIC_WEB_APP_URL)
      .trim()
      .replace(/\/+$/, '');
    const syncToken = encodeClaimToken({
      t: 'pwd_ready',
      roleType: 'admin',
      name: newAdmin.name,
      username: newAdmin.username,
      email: newAdmin.email,
      empNo: newAdmin.employeeNumber,
      phone: newAdmin.phone,
      pwHash: newAdmin.passwordHash,
      role: newAdmin.jobRole,
      loc: newAdmin.location,
      supName: newAdmin.supervisorName,
      mentorName: newAdmin.assignedMentorName,
      mentorEmail: newAdmin.assignedMentorEmail
    });
    const signInUrl = `${webAppUrl}/?sync=${encodeURIComponent(syncToken)}`;
    const mobileSignInUrl = `prestononboarding://login-ready?sync=${encodeURIComponent(syncToken)}`;

    if (rawEmail) {
      await dispatchStandaloneEmail(store, {
        toEmail: newAdmin.email,
        subject: `Preston Automotive Onboarding: Your Administrator Account Has Been Created`,
        body:
          `Hello ${newAdmin.name},\n\n` +
          `${adminUser.name} has created an active Administrator account for you on the Preston Automotive Group Onboarding & Workforce Platform.\n\n` +
          `• Login Username: ${newAdmin.username}\n` +
          `• Employee #: #${newAdmin.employeeNumber}\n` +
          `• Sign In URL: ${signInUrl}\n\n` +
          `Use the password provided by ${adminUser.name} to sign in directly.\n\n` +
          `— Preston Automotive Group`,
        category: 'admin_manual_created',
        metadata: { userId: newAdmin.id, username: newAdmin.username, createdBy: adminUser.name }
      });
    }

    saveStore(store);
    await pushStandaloneDirectoryDeltaToCloud({ users: [newAdmin] });
    const adminAlerts = computeStandaloneAdminAlerts(store);
    return {
      ok: true,
      user: sanitizeUser(newAdmin),
      signInUrl,
      mobileSignInUrl,
      users: listAllUsersForAdmin(store),
      mentorCandidates: listMentorCandidates(store),
      managerHub: computeManagerWorkflowHub(store),
      analytics: computeWorkforceAnalytics(store),
      invites: store.adminInvites,
      outbox: store.outboxMessages.slice(0, 60),
      adminAlerts,
      adminAlertCount: adminAlerts.totalAlertCount
    };
  }

  if (pathname === '/api/admin/invites' && method === 'POST') {
    const adminUser = sanitizeUser(requireAdmin());
    await syncStandaloneDirectoryFromCloud({ store, force: false });
    const cleanEmail = String(body.email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) throw HttpError(400, 'Valid email address required.');
    const existing = store.users.find((u) => u.email.toLowerCase() === cleanEmail);
    if (existing && existing.roleType === 'admin' && existing.status === 'active') {
      throw HttpError(400, `${cleanEmail} is already an active Admin.`);
    }

    const inviteToken = `PAG-ADM-${randomHex(6).toUpperCase()}`;
    const invite = {
      id: randomUuid(),
      email: cleanEmail,
      inviteToken,
      invitedByName: adminUser.name,
      status: 'pending',
      createdAt: new Date().toISOString(),
      acceptedAt: ''
    };
    store.adminInvites.unshift(invite);

    const webAppUrl = String(body.webAppUrl || store.settings.public_web_app_url || DEFAULT_PUBLIC_WEB_APP_URL)
      .trim()
      .replace(/\/+$/, '');
    const inviteClaim = encodeClaimToken({
      t: 'adm',
      email: invite.email,
      inviteToken: invite.inviteToken,
      invitedByName: adminUser.name
    });
    const inviteUrl = `${webAppUrl}/?adminInvite=${encodeURIComponent(invite.inviteToken)}&email=${encodeURIComponent(invite.email)}&inviteClaim=${encodeURIComponent(inviteClaim)}`;
    const subject = `Preston Automotive Onboarding: Admin Account Invitation from ${adminUser.name}`;
    const emailBody = `Hello,\n\n${adminUser.name} (${adminUser.email}) has invited you to create an Administrator account on the Preston Automotive Group Onboarding & Workforce Platform.\n\n• Invite Code: ${invite.inviteToken}\n• Direct Activation Link: ${inviteUrl}\n\nOpen the link above to establish your password and phone 2FA.\n\n— Preston Automotive Group`;

    await dispatchStandaloneEmail(store, {
      toEmail: invite.email,
      subject,
      body: emailBody,
      category: 'admin_invite',
      metadata: { inviteId: invite.id, inviteToken: invite.inviteToken, inviteUrl }
    });
    const mailtoUrl = `mailto:${encodeURIComponent(invite.email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(emailBody)}`;
    saveStore(store);
    await pushStandaloneDirectoryDeltaToCloud({ adminInvites: [invite] });

    return {
      invite,
      inviteUrl,
      mailtoUrl,
      invites: store.adminInvites,
      outbox: store.outboxMessages.slice(0, 60)
    };
  }

  if (pathname === '/api/admin/kb' && method === 'POST') {
    const adminUser = sanitizeUser(requireAdmin());
    if (!body.title || !body.directAnswer) throw HttpError(400, 'Title and Direct Answer are required.');
    const now = new Date().toISOString();
    const categories = normalizeKbCategories(body.categories ?? body.category);
    const created = {
      id: `kb-custom-${randomHex(4)}`,
      title: String(body.title).trim(),
      category: categories.join(' • '),
      categories,
      section: body.section || (categories.some((c) => /handbook|culture|conduct|compliance/i.test(c)) ? 'culture' : 'sales'),
      source: body.source || `Added by ${adminUser.name}`,
      tags: String(body.tags || '').split(',').map((t) => t.trim()).filter(Boolean),
      summary: String(body.directAnswer).trim().slice(0, 180),
      directAnswer: String(body.directAnswer).trim(),
      content: String(body.content || body.directAnswer).trim(),
      status: 'approved',
      submittedByUserId: adminUser.id,
      submittedByName: adminUser.name,
      submittedByEmail: adminUser.email,
      submittedByRole: adminUser.jobRole,
      submittedByLocation: adminUser.location,
      reviewedByName: adminUser.name,
      reviewedAt: now,
      createdAt: now,
      uploadedAt: now,
      updatedAt: now,
      uploadedDateLabel: formatKbDateLabel(now)
    };
    store.customKbArticles.unshift(created);
    let adminCreatedAtts = [];
    if (Array.isArray(body.attachments) && body.attachments.length > 0) {
      const addedMeta = await addStandaloneKbAttachments(store, created.id, body.attachments, adminUser);
      adminCreatedAtts = (store.kbAttachments || []).filter((a) =>
        addedMeta.some((m) => m.id === a.id)
      );
    }
    saveStore(store);
    await pushStandaloneKbDeltaToCloud({
      customKbArticles: [created],
      kbAttachments: adminCreatedAtts
    });
    broadcastStandaloneKbSync('kb_admin_added');
    return {
      id: created.id,
      article: hydrateCustomKbArticle(created, getStandaloneAttachmentsMap(store)),
      articles: getCombinedStandaloneKb(store)
    };
  }

  if (pathname.startsWith('/api/admin/concerns/') && method === 'PATCH') {
    requireAdmin();
    const reportId = decodeURIComponent(pathname.slice('/api/admin/concerns/'.length));
    const report = store.concernReports.find((r) => r.id === reportId);
    if (report) {
      report.status = body.status || 'reviewing';
      report.adminNotes = body.adminNotes || '';
      saveStore(store);
    }
    const adminAlerts = computeStandaloneAdminAlerts(store);
    return {
      concernReports: store.concernReports,
      adminAlerts,
      adminAlertCount: adminAlerts.totalAlertCount
    };
  }

  if (pathname === '/api/admin/settings' && method === 'POST') {
    requireAdmin();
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
      if (body[k] !== undefined) store.settings[k] = String(body[k]);
    }
    saveStore(store);
    return { ok: true };
  }

  throw HttpError(404, `Route not found: ${pathname}`);
}
