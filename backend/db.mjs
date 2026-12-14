import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  PRESTON_LOCATIONS,
  KNOWLEDGE_BASE_ARTICLES,
  SALES_TRAINING_MODULES,
  CAREER_PATHS,
  normalizeKbCategories,
  formatKbDateLabel,
  formatFileSizeLabel,
  resolveKbDateIso,
  mergeKbArticles
} from './knowledge_base.mjs';
import {
  isCloudSyncableUser,
  sanitizeUserForCloudDirectory,
  resolveMergedRoleAndJob,
  buildUserDeletionTombstones,
  userDirectoryKeys,
  dirEmpNumbersMatch
} from '../web_app/engine/cloud_directory_sync.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_DB_DIR = path.join(__dirname, 'data');

const DEFAULT_MENTORS_BY_LOCATION = {
  'Preston Hyundai of Millsboro': { name: 'Marcus Dorsey', email: 'mdorsey@prestonmotor.com' },
  'Boulevard Lincoln': { name: 'Elena Rostova', email: 'erostova@prestonmotor.com' },
  'Boulevard Ford of Millsboro': { name: 'Caleb Vance', email: 'cvance@prestonmotor.com' },
  'Preston Ford (Autoplex)': { name: 'Devon Brooks', email: 'dbrooks@prestonmotor.com' },
  'Preston Chrysler Dodge Jeep RAM': { name: 'Hannah Mercer', email: 'hmercer@prestonmotor.com' },
  default: { name: 'Marcus Dorsey', email: 'mdorsey@prestonmotor.com' }
};

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const digest = crypto
    .createHash('sha256')
    .update(`${salt}:${String(password)}`, 'utf8')
    .digest('hex');
  return `sha256:${salt}:${digest}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash) return false;
  if (storedHash.startsWith('sha256:') || storedHash.startsWith('sha256$')) {
    const parts = storedHash.split(storedHash.startsWith('sha256:') ? ':' : '$');
    if (parts.length !== 3) return false;
    const [, salt, expectedHex] = parts;
    const actualBuf = Buffer.from(
      crypto.createHash('sha256').update(`${salt}:${String(password)}`, 'utf8').digest('hex'),
      'hex'
    );
    const expectedBuf = Buffer.from(String(expectedHex || '').toLowerCase(), 'hex');
    if (actualBuf.length === 0 || actualBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(actualBuf, expectedBuf);
  }
  if (!storedHash.includes(':')) return false;
  const [salt, keyHex] = storedHash.split(':');
  const derived = crypto.scryptSync(String(password), salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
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

function compactAlnum(val) {
  return String(val || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function matchesUserIdentifier(userRow, rawIdentifier) {
  const ident = String(rawIdentifier || '').trim().toLowerCase();
  if (!ident || !userRow) return false;
  const username = String(userRow.username || '').trim().toLowerCase();
  const email = String(userRow.email || '').trim().toLowerCase();
  const name = String(userRow.name || '').trim().toLowerCase();
  if ((username && username === ident) || email === ident || name === ident) return true;
  const identCompact = compactAlnum(ident);
  if (username && identCompact.length >= 2 && compactAlnum(username) === identCompact) return true;
  if (identCompact.length >= 2 && compactAlnum(name) === identCompact) return true;
  if (!ident.includes('@') && email.includes('@')) {
    const localPart = email.split('@')[0];
    if (localPart === ident) return true;
    if (identCompact.length >= 2 && compactAlnum(localPart) === identCompact) return true;
  }
  return false;
}

function addDaysIso(dateStr, days) {
  const base = dateStr ? new Date(`${dateStr}T12:00:00Z`) : new Date();
  const validBase = Number.isNaN(base.getTime()) ? new Date() : base;
  validBase.setUTCDate(validBase.getUTCDate() + days);
  return validBase.toISOString().slice(0, 10);
}

function daysBetween(startDateStr, endDate = new Date()) {
  if (!startDateStr) return 1;
  const d = new Date(`${startDateStr}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return 1;
  return Math.max(1, Math.floor((endDate.getTime() - d.getTime()) / (1000 * 60 * 60 * 24)));
}

export class OnboardingDatabase {
  constructor(dbPath = path.join(DEFAULT_DB_DIR, 'preston_onboarding.sqlite')) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    this.db = new DatabaseSync(dbPath);
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA foreign_keys = ON;');
    this.initSchema();
  }

  initSchema() {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        username TEXT DEFAULT '',
        email TEXT NOT NULL UNIQUE,
        employee_number TEXT NOT NULL UNIQUE,
        password_hash TEXT DEFAULT '',
        phone TEXT DEFAULT '',
        two_factor_enabled INTEGER DEFAULT 1,
        role_type TEXT NOT NULL DEFAULT 'employee',
        job_role TEXT DEFAULT 'Sales Consultant',
        location TEXT DEFAULT 'Preston Hyundai of Millsboro',
        start_date TEXT DEFAULT '',
        sold_cars_before INTEGER DEFAULT 0,
        sold_where TEXT DEFAULT '',
        sold_at_preston_before INTEGER DEFAULT 0,
        supervisor_name TEXT DEFAULT '',
        supervisor_email TEXT DEFAULT '',
        assigned_mentor_name TEXT DEFAULT '',
        assigned_mentor_email TEXT DEFAULT '',
        manager_welcome_sent INTEGER DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending_claim',
        onboarding_completed INTEGER DEFAULT 0,
        system_access_json TEXT DEFAULT '{}',
        metrics_json TEXT DEFAULT '{}',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sessions (
        token TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS otp_challenges (
        challenge_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        phone TEXT DEFAULT '',
        code_hash TEXT NOT NULL,
        demo_code_hint TEXT DEFAULT '',
        purpose TEXT NOT NULL DEFAULT 'login_2fa',
        expires_at TEXT NOT NULL,
        verified INTEGER DEFAULT 0,
        created_at TEXT NOT NULL,
        FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS admin_invites (
        id TEXT PRIMARY KEY,
        email TEXT NOT NULL,
        invite_token TEXT NOT NULL UNIQUE,
        invited_by_user_id TEXT DEFAULT '',
        invited_by_name TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        created_at TEXT NOT NULL,
        accepted_at TEXT DEFAULT ''
      );

      CREATE TABLE IF NOT EXISTS search_logs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_email TEXT NOT NULL,
        employee_number TEXT NOT NULL,
        query TEXT NOT NULL,
        intent TEXT DEFAULT '',
        matched_article_id TEXT DEFAULT '',
        matched_title TEXT DEFAULT '',
        answer_preview TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS coaching_sessions (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_email TEXT NOT NULL,
        employee_number TEXT NOT NULL,
        scenario_id TEXT NOT NULL,
        scenario_title TEXT NOT NULL,
        overall_score INTEGER NOT NULL,
        opener_score INTEGER NOT NULL,
        disclosure_passed INTEGER NOT NULL,
        objection_score INTEGER NOT NULL,
        manager_coaching_note TEXT NOT NULL,
        strengths_json TEXT DEFAULT '[]',
        improvements_json TEXT DEFAULT '[]',
        transcript_json TEXT DEFAULT '[]',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS favorites (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        item_type TEXT NOT NULL,
        item_id TEXT NOT NULL,
        title TEXT NOT NULL,
        category TEXT DEFAULT '',
        summary TEXT DEFAULT '',
        payload_json TEXT DEFAULT '{}',
        created_at TEXT NOT NULL,
        UNIQUE(user_id, item_type, item_id)
      );

      CREATE TABLE IF NOT EXISTS module_progress (
        user_id TEXT NOT NULL,
        module_id TEXT NOT NULL,
        completed INTEGER DEFAULT 0,
        quiz_score INTEGER DEFAULT 0,
        completed_steps_json TEXT DEFAULT '[]',
        completed_at TEXT DEFAULT '',
        PRIMARY KEY (user_id, module_id)
      );

      CREATE TABLE IF NOT EXISTS check_ins (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        employee_name TEXT NOT NULL,
        location TEXT NOT NULL,
        manager_name TEXT NOT NULL,
        milestone_type TEXT NOT NULL,
        milestone_label TEXT NOT NULL,
        due_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'scheduled',
        gm_flagged INTEGER DEFAULT 0,
        notes TEXT DEFAULT '',
        stay_interview_json TEXT DEFAULT '{}',
        completed_at TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS announcements (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        location_scope TEXT DEFAULT 'All Preston Locations',
        body TEXT NOT NULL,
        pinned INTEGER DEFAULT 0,
        author_name TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS concern_reports (
        id TEXT PRIMARY KEY,
        ticket_code TEXT NOT NULL UNIQUE,
        is_anonymous INTEGER DEFAULT 0,
        reporter_user_id TEXT DEFAULT '',
        reporter_name TEXT DEFAULT 'Anonymous Team Member',
        location TEXT DEFAULT '',
        category TEXT NOT NULL,
        severity TEXT DEFAULT 'Standard',
        description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        admin_notes TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS custom_kb_articles (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        category TEXT NOT NULL,
        categories_json TEXT DEFAULT '[]',
        section TEXT DEFAULT 'sales',
        source TEXT DEFAULT 'Admin Knowledge Base',
        tags_json TEXT DEFAULT '[]',
        summary TEXT DEFAULT '',
        direct_answer TEXT NOT NULL,
        content TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'approved',
        submitted_by_user_id TEXT DEFAULT '',
        submitted_by_name TEXT DEFAULT '',
        submitted_by_email TEXT DEFAULT '',
        submitted_by_role TEXT DEFAULT '',
        submitted_by_location TEXT DEFAULT '',
        reviewed_by_name TEXT DEFAULT '',
        reviewed_at TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS kb_edit_suggestions (
        id TEXT PRIMARY KEY,
        article_id TEXT NOT NULL,
        original_title TEXT NOT NULL,
        proposed_title TEXT NOT NULL,
        proposed_category TEXT NOT NULL,
        proposed_categories_json TEXT DEFAULT '[]',
        proposed_tags_json TEXT DEFAULT '[]',
        proposed_direct_answer TEXT NOT NULL,
        proposed_content TEXT NOT NULL,
        edit_reason TEXT DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        submitted_by_user_id TEXT DEFAULT '',
        submitted_by_name TEXT DEFAULT '',
        submitted_by_email TEXT DEFAULT '',
        submitted_by_role TEXT DEFAULT '',
        submitted_by_location TEXT DEFAULT '',
        reviewed_by_name TEXT DEFAULT '',
        reviewed_at TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS kb_attachments (
        id TEXT PRIMARY KEY,
        article_id TEXT NOT NULL,
        file_name TEXT NOT NULL,
        mime_type TEXT NOT NULL DEFAULT 'application/octet-stream',
        size_bytes INTEGER NOT NULL DEFAULT 0,
        data_url TEXT NOT NULL,
        text_excerpt TEXT DEFAULT '',
        uploaded_by_user_id TEXT DEFAULT '',
        uploaded_by_name TEXT DEFAULT '',
        uploaded_by_role TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS outbox_messages (
        id TEXT PRIMARY KEY,
        channel TEXT NOT NULL,
        recipient TEXT NOT NULL,
        subject TEXT DEFAULT '',
        body TEXT NOT NULL,
        category TEXT DEFAULT '',
        delivery_status TEXT DEFAULT 'logged_outbox',
        metadata_json TEXT DEFAULT '{}',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS biometric_credentials (
        credential_id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        user_name TEXT NOT NULL,
        user_email TEXT NOT NULL,
        user_username TEXT DEFAULT '',
        user_emp_no TEXT DEFAULT '',
        role_type TEXT DEFAULT 'employee',
        public_key_b64 TEXT DEFAULT '',
        transports_json TEXT DEFAULT '["internal"]',
        device_label TEXT DEFAULT 'This Device (Fingerprint / Face)',
        created_at TEXT NOT NULL,
        last_used_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS biometric_challenges (
        id TEXT PRIMARY KEY,
        challenge TEXT NOT NULL,
        purpose TEXT DEFAULT 'authenticate',
        expires_at_ms INTEGER NOT NULL
      );
    `);

    const userCols = new Set(
      this.db.prepare('PRAGMA table_info(users)').all().map((c) => c.name)
    );
    if (!userCols.has('username')) {
      this.db.exec("ALTER TABLE users ADD COLUMN username TEXT DEFAULT '';");
    }

    // Ensure existing SQLite databases gain approval & multi-category columns cleanly
    const kbCols = new Set(
      this.db.prepare('PRAGMA table_info(custom_kb_articles)').all().map((c) => c.name)
    );
    const addKbCol = (colDef, colName) => {
      if (!kbCols.has(colName)) {
        this.db.exec(`ALTER TABLE custom_kb_articles ADD COLUMN ${colDef};`);
      }
    };
    addKbCol("categories_json TEXT DEFAULT '[]'", 'categories_json');
    addKbCol("status TEXT NOT NULL DEFAULT 'approved'", 'status');
    addKbCol("submitted_by_user_id TEXT DEFAULT ''", 'submitted_by_user_id');
    addKbCol("submitted_by_name TEXT DEFAULT ''", 'submitted_by_name');
    addKbCol("submitted_by_email TEXT DEFAULT ''", 'submitted_by_email');
    addKbCol("submitted_by_role TEXT DEFAULT ''", 'submitted_by_role');
    addKbCol("submitted_by_location TEXT DEFAULT ''", 'submitted_by_location');
    addKbCol("reviewed_by_name TEXT DEFAULT ''", 'reviewed_by_name');
    addKbCol("reviewed_at TEXT DEFAULT ''", 'reviewed_at');
  }

  getSetting(key) {
    const row = this.db.prepare('SELECT value FROM app_settings WHERE key = ?').get(key);
    return row ? row.value : '';
  }

  setSetting(key, value) {
    this.db.prepare(`
      INSERT INTO app_settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `).run(key, String(value ?? ''));
  }

  sanitizeUser(row) {
    if (!row) return null;
    let systemAccess = {};
    let metrics = {};
    try { systemAccess = JSON.parse(row.system_access_json || '{}'); } catch { systemAccess = {}; }
    try { metrics = JSON.parse(row.metrics_json || '{}'); } catch { metrics = {}; }

    return {
      id: row.id,
      name: row.name,
      username: row.username || '',
      email: row.email,
      employeeNumber: row.employee_number,
      phone: row.phone || '',
      twoFactorEnabled: Boolean(row.two_factor_enabled),
      roleType: row.role_type,
      jobRole: row.job_role || 'Sales Consultant',
      location: row.location || '',
      startDate: row.start_date || '',
      soldCarsBefore: Boolean(row.sold_cars_before),
      soldWhere: row.sold_where || '',
      soldAtPrestonBefore: Boolean(row.sold_at_preston_before),
      supervisorName: row.supervisor_name || '',
      supervisorEmail: row.supervisor_email || '',
      assignedMentorName: row.assigned_mentor_name || '',
      assignedMentorEmail: row.assigned_mentor_email || '',
      managerWelcomeSent: Boolean(row.manager_welcome_sent),
      status: row.status,
      onboardingCompleted: Boolean(row.onboarding_completed),
      systemAccess,
      metrics,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  getUserByEmail(email) {
    return this.db.prepare('SELECT * FROM users WHERE lower(email) = lower(?)').get(String(email || '').trim());
  }

  getAllUsersByIdentifier(identifier) {
    const clean = String(identifier || '').trim();
    if (!clean) return [];
    const lower = clean.toLowerCase();
    const compact = compactAlnum(clean);
    const allRows = this.db.prepare('SELECT * FROM users').all();
    const seenIds = new Set();
    const matches = [];
    const pushMatch = (r) => {
      if (r && r.id && !seenIds.has(r.id)) {
        seenIds.add(r.id);
        matches.push(r);
      }
    };

    const byEmail = this.getUserByEmail(clean);
    if (byEmail) pushMatch(byEmail);

    for (const r of allRows) {
      if (r.username && String(r.username).trim().toLowerCase() === lower) pushMatch(r);
    }
    for (const r of allRows) {
      if (String(r.name || '').trim().toLowerCase() === lower) pushMatch(r);
    }
    for (const r of allRows) {
      if (employeeNumbersMatch(r.employee_number, clean)) pushMatch(r);
    }
    if (compact.length >= 2) {
      for (const r of allRows) {
        if (r.username && compactAlnum(r.username) === compact) pushMatch(r);
      }
      for (const r of allRows) {
        if (compactAlnum(r.name) === compact) pushMatch(r);
      }
    }
    if (!lower.includes('@')) {
      for (const r of allRows) {
        const em = String(r.email || '').trim().toLowerCase();
        if (em.includes('@')) {
          const local = em.split('@')[0];
          if (local === lower || (compact.length >= 2 && compactAlnum(local) === compact)) {
            pushMatch(r);
          }
        }
        const un = String(r.username || '').trim().toLowerCase();
        if (un.includes('@')) {
          const unLocal = un.split('@')[0];
          if (unLocal === lower || (compact.length >= 2 && compactAlnum(unLocal) === compact)) {
            pushMatch(r);
          }
        }
      }
    }
    return matches;
  }

  getUserByIdentifier(identifier) {
    return this.getAllUsersByIdentifier(identifier)[0] || null;
  }

  getUserById(id) {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id);
  }

  getUserByEmailAndEmpNo(identifierOrEmail, employeeNumber) {
    const cleanIdent = String(identifierOrEmail || '').trim();
    const cleanEmp = String(employeeNumber || '').trim();
    if (!cleanIdent || !cleanEmp) return null;

    const exactRow = this.db
      .prepare('SELECT * FROM users WHERE lower(email) = lower(?) AND lower(employee_number) = lower(?)')
      .get(cleanIdent, cleanEmp);
    if (exactRow) return exactRow;

    const allRows = this.db.prepare('SELECT * FROM users').all();
    return (
      allRows.find(
        (r) =>
          matchesUserIdentifier(r, cleanIdent) &&
          employeeNumbersMatch(r.employee_number, cleanEmp)
      ) || null
    );
  }

  createSession(userId) {
    const token = crypto.randomBytes(32).toString('hex');
    const now = new Date();
    const expires = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);
    this.db.prepare(
      'INSERT INTO sessions (token, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)'
    ).run(token, userId, expires.toISOString(), now.toISOString());
    return token;
  }

  getUserBySessionToken(token) {
    if (!token) return null;
    const sess = this.db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
    if (!sess) return null;
    if (new Date(sess.expires_at).getTime() < Date.now()) {
      this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
      return null;
    }
    return this.getUserById(sess.user_id);
  }

  deleteSession(token) {
    if (token) this.db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
  }

  listBiometricCredentials(userId = null) {
    const rows = userId
      ? this.db
          .prepare('SELECT * FROM biometric_credentials WHERE user_id = ? ORDER BY created_at DESC')
          .all(userId)
      : this.db.prepare('SELECT * FROM biometric_credentials ORDER BY created_at DESC').all();
    return rows.map((r) => {
      let transports = ['internal'];
      try {
        const parsed = JSON.parse(r.transports_json || '["internal"]');
        if (Array.isArray(parsed)) transports = parsed;
      } catch {}
      return {
        credentialId: r.credential_id,
        userId: r.user_id,
        userName: r.user_name,
        userEmail: r.user_email,
        userUsername: r.user_username || '',
        userEmpNo: r.user_emp_no || '',
        roleType: r.role_type || 'employee',
        transports,
        deviceLabel: r.device_label || 'This Device (Fingerprint / Face)',
        createdAt: r.created_at,
        lastUsedAt: r.last_used_at || r.created_at
      };
    });
  }

  createBiometricChallenge({ purpose = 'authenticate', identifier = '' } = {}) {
    const nowMs = Date.now();
    this.db.prepare('DELETE FROM biometric_challenges WHERE expires_at_ms <= ?').run(nowMs);
    const challengeId = crypto.randomUUID();
    const challenge = crypto.randomBytes(32).toString('base64url');
    this.db
      .prepare(
        'INSERT INTO biometric_challenges (id, challenge, purpose, expires_at_ms) VALUES (?, ?, ?, ?)'
      )
      .run(challengeId, challenge, String(purpose || 'authenticate'), nowMs + 5 * 60 * 1000);

    let allCreds = this.listBiometricCredentials();
    const rawIdent = String(identifier || '').trim();
    if (rawIdent) {
      const matched = this.getAllUsersByIdentifier(rawIdent);
      const ids = new Set(matched.map((u) => u.id));
      const emails = new Set(matched.map((u) => String(u.email || '').toLowerCase()));
      const filtered = allCreds.filter(
        (c) =>
          ids.has(c.userId) ||
          emails.has(String(c.userEmail || '').toLowerCase()) ||
          String(c.userUsername || '').toLowerCase() === rawIdent.toLowerCase()
      );
      if (filtered.length > 0) allCreds = filtered;
    }

    return {
      ok: true,
      challengeId,
      challenge,
      allowCredentials: allCreds.map((c) => ({
        credentialId: c.credentialId,
        transports: c.transports,
        userName: c.userName,
        userEmail: c.userEmail
      }))
    };
  }

  registerBiometricCredential(userRow, payload = {}) {
    const cleanCredId = String(payload.credentialId || '').trim();
    if (!cleanCredId || cleanCredId.length < 8) {
      throw new Error('Invalid biometric credential identifier.');
    }
    const nowIso = new Date().toISOString();
    const transports = Array.isArray(payload.transports) ? payload.transports : ['internal'];
    const deviceLabel = String(
      payload.deviceLabel || 'This Device (Fingerprint / Face)'
    ).trim();

    this.db
      .prepare(
        `
      INSERT INTO biometric_credentials (
        credential_id, user_id, user_name, user_email, user_username, user_emp_no,
        role_type, public_key_b64, transports_json, device_label, created_at, last_used_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(credential_id) DO UPDATE SET
        user_id = excluded.user_id,
        user_name = excluded.user_name,
        user_email = excluded.user_email,
        user_username = excluded.user_username,
        user_emp_no = excluded.user_emp_no,
        role_type = excluded.role_type,
        public_key_b64 = excluded.public_key_b64,
        transports_json = excluded.transports_json,
        device_label = excluded.device_label,
        last_used_at = excluded.last_used_at
    `
      )
      .run(
        cleanCredId,
        userRow.id,
        userRow.name,
        userRow.email,
        userRow.username || '',
        userRow.employee_number || '',
        userRow.role_type || 'employee',
        String(payload.publicKeyB64 || '').trim(),
        JSON.stringify(transports),
        deviceLabel,
        nowIso,
        nowIso
      );

    const myCreds = this.listBiometricCredentials(userRow.id);
    return {
      ok: true,
      credential: myCreds.find((c) => c.credentialId === cleanCredId) || myCreds[0],
      myCredentials: myCreds
    };
  }

  verifyBiometricChallenge({ challengeId, credentialId, clientDataJsonB64 }) {
    const nowMs = Date.now();
    const cleanChId = String(challengeId || '').trim();
    const cleanCredId = String(credentialId || '').trim();
    if (!cleanChId || !cleanCredId) {
      return { ok: false, status: 400, error: 'Missing biometric challenge or credential ID.' };
    }
    const ch = this.db
      .prepare('SELECT * FROM biometric_challenges WHERE id = ? AND expires_at_ms > ?')
      .get(cleanChId, nowMs);
    if (!ch) {
      return {
        ok: false,
        status: 401,
        error: 'Biometric challenge expired. Please tap Sign In with Fingerprint / Face again.'
      };
    }
    this.db.prepare('DELETE FROM biometric_challenges WHERE id = ?').run(cleanChId);

    if (clientDataJsonB64) {
      try {
        const stdB64 = String(clientDataJsonB64).replace(/-/g, '+').replace(/_/g, '/');
        const clientData = JSON.parse(Buffer.from(stdB64, 'base64').toString('utf8'));
        if (clientData.type && clientData.type !== 'webauthn.get') {
          throw new Error('Unexpected WebAuthn ceremony type.');
        }
        if (clientData.challenge && clientData.challenge !== ch.challenge) {
          throw new Error('WebAuthn challenge mismatch.');
        }
      } catch (err) {
        return {
          ok: false,
          status: 401,
          error: `Biometric verification failed: ${err.message || 'invalid assertion'}`
        };
      }
    }

    const credRow = this.db
      .prepare('SELECT * FROM biometric_credentials WHERE credential_id = ?')
      .get(cleanCredId);
    if (!credRow) {
      return {
        ok: false,
        status: 404,
        error:
          'This Fingerprint / Face passkey is not linked to an account yet. Sign in once with your password and check "Enable Fingerprint / Face Sign-In" to link it.'
      };
    }

    return { ok: true, credRow };
  }

  touchBiometricCredential(credentialId, userId) {
    this.db
      .prepare(
        'UPDATE biometric_credentials SET user_id = ?, last_used_at = ? WHERE credential_id = ?'
      )
      .run(userId, new Date().toISOString(), credentialId);
  }

  removeBiometricCredential(credentialId, actingUser = null) {
    const cleanCredId = String(credentialId || '').trim();
    if (cleanCredId) {
      if (actingUser && actingUser.role_type !== 'admin') {
        this.db
          .prepare('DELETE FROM biometric_credentials WHERE credential_id = ? AND user_id = ?')
          .run(cleanCredId, actingUser.id);
      } else {
        this.db
          .prepare('DELETE FROM biometric_credentials WHERE credential_id = ?')
          .run(cleanCredId);
      }
    } else if (actingUser) {
      this.db.prepare('DELETE FROM biometric_credentials WHERE user_id = ?').run(actingUser.id);
    }
    return {
      ok: true,
      deviceCredentials: this.listBiometricCredentials(),
      myCredentials: actingUser ? this.listBiometricCredentials(actingUser.id) : []
    };
  }

  createOtpChallenge(userId, phone, purpose = 'login_2fa', liveSmsConfigured = false) {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const challengeId = crypto.randomUUID();
    const now = new Date();
    const expires = new Date(now.getTime() + 10 * 60 * 1000);
    this.db.prepare(`
      INSERT INTO otp_challenges (challenge_id, user_id, phone, code_hash, demo_code_hint, purpose, expires_at, verified, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      challengeId,
      userId,
      phone || '',
      hashPassword(code),
      liveSmsConfigured ? '' : code,
      purpose,
      expires.toISOString(),
      now.toISOString()
    );
    return { challengeId, code, expiresAt: expires.toISOString() };
  }

  verifyOtpChallenge(challengeId, code, expectedPurpose = null) {
    const row = this.db.prepare('SELECT * FROM otp_challenges WHERE challenge_id = ?').get(challengeId);
    if (!row || row.verified) return { ok: false, error: 'Invalid or already used verification challenge.' };
    if (expectedPurpose && row.purpose !== expectedPurpose) {
      return { ok: false, error: 'Invalid verification challenge type.' };
    }
    if (new Date(row.expires_at).getTime() < Date.now()) {
      return { ok: false, error: 'Verification code expired. Please request a new code.' };
    }
    if (!verifyPassword(String(code || '').trim(), row.code_hash)) {
      return { ok: false, error: 'Incorrect 6-digit verification code.' };
    }
    this.db.prepare('UPDATE otp_challenges SET verified = 1 WHERE challenge_id = ?').run(challengeId);
    return { ok: true, userId: row.user_id, phone: row.phone, purpose: row.purpose };
  }

  resetUserPassword(userId, newPassword) {
    const pwCheck = validatePasswordPolicy(newPassword, 'New password');
    if (!pwCheck.ok) {
      throw new Error(pwCheck.error);
    }
    const rawUser = this.getUserById(userId);
    if (!rawUser) throw new Error('Account not found.');
    const now = new Date().toISOString();
    this.db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
      .run(hashPassword(newPassword), now, userId);
    this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
    return this.sanitizeUser(this.getUserById(userId));
  }

  listMentorCandidates() {
    return this.db
      .prepare("SELECT * FROM users ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END, name ASC")
      .all()
      .map((r) => this.sanitizeUser(r))
      .filter((u) => !u.metrics?.exited);
  }

  createPreRegisteredEmployee({
    name,
    email,
    employeeNumber,
    assignedMentorUserId = '',
    assignedMentorName = '',
    assignedMentorEmail = '',
    location = 'Preston Hyundai of Millsboro',
    jobRole = 'Sales Consultant',
    supervisorName = 'Theresa Whalen',
    supervisorEmail = 'twhalen@prestonmotor.com',
    phone = '',
    roleType = 'employee'
  }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanEmpNo = String(employeeNumber || '').trim();
    if (!name || !cleanEmail || !cleanEmpNo) {
      throw new Error('Name, Email Address, and Employee Number are required.');
    }
    const existingEmail = this.getUserByEmail(cleanEmail);
    if (existingEmail) throw new Error(`A user with email ${cleanEmail} already exists.`);
    const existingEmp = this.db.prepare('SELECT id FROM users WHERE lower(employee_number) = lower(?)').get(cleanEmpNo);
    if (existingEmp) throw new Error(`Employee Number ${cleanEmpNo} is already assigned.`);

    let mentorName = String(assignedMentorName || '').trim();
    let mentorEmail = String(assignedMentorEmail || '').trim();

    if (assignedMentorUserId) {
      const mentorRow = this.getUserById(String(assignedMentorUserId).trim());
      const mentorUser = this.sanitizeUser(mentorRow);
      if (!mentorUser || mentorUser.metrics?.exited) {
        throw new Error('Selected mentor must be an existing active employee in the system.');
      }
      mentorName = mentorUser.name;
      mentorEmail = mentorUser.email;
    } else if (mentorName) {
      const matchedRow = this.db
        .prepare('SELECT * FROM users WHERE lower(name) = lower(?)')
        .get(mentorName);
      if (matchedRow) {
        mentorName = matchedRow.name;
        mentorEmail = mentorEmail || matchedRow.email;
      }
    } else {
      const candidates = this.listMentorCandidates();
      const sameLoc = candidates.find((c) => c.location === location) || candidates[0];
      if (sameLoc) {
        mentorName = sameLoc.name;
        mentorEmail = sameLoc.email;
      } else {
        const fallbackMentor = DEFAULT_MENTORS_BY_LOCATION[location] || DEFAULT_MENTORS_BY_LOCATION.default;
        mentorName = fallbackMentor.name;
        mentorEmail = fallbackMentor.email;
      }
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const defaultSystems = {
      crm: { label: 'CDK Modern Retail CRM & VinSolutions', status: 'Pending Onboarding', loginUrl: 'https://launch.cdkunify.com' },
      dms: { label: 'CDK Drive / Dealertrack DMS', status: 'Pending Onboarding', loginUrl: 'https://www.dealertrack.com' },
      dialer: { label: 'PAG Cloud Sales Dialer', status: 'Pending Onboarding', loginUrl: 'internal://pag-dialer' },
      callRecording: { label: 'Recorded-Line QA Vault', status: 'Pending Onboarding', loginUrl: 'internal://pag-qa-vault' }
    };
    const defaultMetrics = {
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

    this.db.prepare(`
      INSERT INTO users (
        id, name, email, employee_number, password_hash, phone, two_factor_enabled,
        role_type, job_role, location, supervisor_name, supervisor_email,
        assigned_mentor_name, assigned_mentor_email, status, onboarding_completed,
        system_access_json, metrics_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, '', ?, 1, ?, ?, ?, ?, ?, ?, ?, 'pending_claim', 0, ?, ?, ?, ?)
    `).run(
      id,
      String(name).trim(),
      cleanEmail,
      cleanEmpNo,
      String(phone || '').trim(),
      roleType,
      jobRole,
      location,
      supervisorName,
      supervisorEmail,
      mentorName,
      mentorEmail,
      JSON.stringify(defaultSystems),
      JSON.stringify(defaultMetrics),
      now,
      now
    );

    return this.sanitizeUser(this.getUserById(id));
  }

  upsertClaimedEmployeeFromToken(decoded) {
    if (!decoded || decoded.t !== 'emp' || !decoded.email || !decoded.empNo || !decoded.name) {
      return null;
    }
    const existing =
      this.getUserByEmail(decoded.email) ||
      this.getUserByEmailAndEmpNo(decoded.email, decoded.empNo);
    if (existing) return existing;
    try {
      const created = this.createPreRegisteredEmployee({
        name: String(decoded.name).trim(),
        email: String(decoded.email).trim().toLowerCase(),
        employeeNumber: String(decoded.empNo).trim(),
        assignedMentorName: String(decoded.mentorName || 'Theresa Whalen').trim(),
        assignedMentorEmail: String(decoded.mentorEmail || 'twhalen@prestonmotor.com').trim(),
        location: String(decoded.loc || 'Preston Hyundai of Millsboro').trim(),
        jobRole: String(decoded.role || 'Sales Consultant').trim(),
        supervisorName: String(decoded.supName || 'Theresa Whalen').trim(),
        phone: String(decoded.phone || '').trim()
      });
      return this.getUserById(created.id);
    } catch {
      return this.getUserByEmail(decoded.email);
    }
  }

  activateNewEmployeePassword({ email, identifier, employeeNumber, password, phone, twoFactorEnabled = true }) {
    const user = this.getUserByEmailAndEmpNo(identifier || email, employeeNumber);
    if (!user) {
      throw new Error('No pre-registered employee matched that Username/Email and Employee Number. Please check with your Admin.');
    }
    if (user.status === 'active' && user.password_hash) {
      throw new Error('This employee account has already been activated. Please sign in with your password.');
    }
    const pwCheck = validatePasswordPolicy(password, 'Password');
    if (!pwCheck.ok) {
      throw new Error(pwCheck.error);
    }
    const now = new Date().toISOString();
    const updatedPhone = String(phone || user.phone || '').trim();
    this.db.prepare(`
      UPDATE users
      SET password_hash = ?, phone = ?, two_factor_enabled = ?, status = 'active', updated_at = ?
      WHERE id = ?
    `).run(hashPassword(password), updatedPhone, twoFactorEnabled ? 1 : 0, now, user.id);

    return this.getUserById(user.id);
  }

  completeOnboardingSetup(userId, payload) {
    const user = this.getUserById(userId);
    if (!user) throw new Error('User not found.');

    const location = String(payload.location || user.location || 'Preston Hyundai of Millsboro').trim();
    const startDate = String(payload.startDate || new Date().toISOString().slice(0, 10)).trim();
    const soldCarsBefore = payload.soldCarsBefore ? 1 : 0;
    const soldAtPrestonBefore = soldCarsBefore && payload.soldAtPrestonBefore ? 1 : 0;
    let soldWhere = soldCarsBefore ? String(payload.soldWhere || '').trim() : '';
    if (soldAtPrestonBefore && !/preston|boulevard/i.test(soldWhere)) {
      soldWhere = soldWhere ? `Preston Automotive Group (${soldWhere})` : 'Preston Automotive Group (Returning Alumni)';
    }
    const jobRole = String(payload.jobRole || user.job_role || 'Sales Consultant').trim();
    const supervisorName = String(payload.supervisorName || user.supervisor_name || 'Theresa Whalen').trim();
    const supervisorEmail = String(payload.supervisorEmail || user.supervisor_email || 'management@prestonmotor.com').trim();

    const fallbackMentor = DEFAULT_MENTORS_BY_LOCATION[location] || DEFAULT_MENTORS_BY_LOCATION.default;
    const mentorName = user.assigned_mentor_name || fallbackMentor.name;
    const mentorEmail = user.assigned_mentor_email || fallbackMentor.email;

    const provisionedSystems = {
      crm: {
        label: 'CDK Modern Retail CRM & VinSolutions',
        status: 'Provisioned',
        username: user.email,
        loginUrl: 'https://launch.cdkunify.com',
        provisionedAt: new Date().toISOString()
      },
      dms: {
        label: 'CDK Drive / Dealertrack / AutoFi',
        status: 'Provisioned',
        username: `PAG-${user.employee_number}`,
        loginUrl: 'https://www.dealertrack.com',
        provisionedAt: new Date().toISOString()
      },
      dialer: {
        label: 'PAG Cloud Sales Dialer',
        status: 'Active',
        extension: `x${String(user.employee_number).slice(-4).padStart(4, '4')}`,
        provisionedAt: new Date().toISOString()
      },
      callRecording: {
        label: 'Recorded-Line Quality Assurance',
        status: 'Active (MD/DE Two-Party Disclosure Enabled)',
        provisionedAt: new Date().toISOString()
      }
    };

    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE users
      SET location = ?, start_date = ?, sold_cars_before = ?, sold_where = ?, sold_at_preston_before = ?,
          job_role = ?, supervisor_name = ?, supervisor_email = ?,
          assigned_mentor_name = ?, assigned_mentor_email = ?,
          onboarding_completed = 1, system_access_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      location,
      startDate,
      soldCarsBefore,
      soldWhere,
      soldAtPrestonBefore,
      jobRole,
      supervisorName,
      supervisorEmail,
      mentorName,
      mentorEmail,
      JSON.stringify(provisionedSystems),
      now,
      userId
    );

    // Ensure automated milestone check-ins exist (Week 1, Days 30, 60, 90, 180, 365)
    this.ensureMilestoneSchedule(userId, user.name, location, supervisorName, startDate);

    return this.sanitizeUser(this.getUserById(userId));
  }

  ensureMilestoneSchedule(userId, employeeName, location, managerName, startDate) {
    const existing = this.db.prepare('SELECT count(*) as c FROM check_ins WHERE user_id = ?').get(userId);
    if (existing && existing.c > 0) return;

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
    const stmt = this.db.prepare(`
      INSERT INTO check_ins (
        id, user_id, employee_name, location, manager_name, milestone_type,
        milestone_label, due_date, status, gm_flagged, notes, stay_interview_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '{}', ?)
    `);

    for (const m of milestones) {
      const due = addDaysIso(startDate, m.offsetDays);
      const isOverdue = due < todayStr;
      const gmFlag = isOverdue && (m.type === 'day_30' || m.type === 'day_60') ? 1 : 0;
      stmt.run(
        crypto.randomUUID(),
        userId,
        employeeName,
        location,
        managerName,
        m.type,
        m.label,
        due,
        isOverdue ? 'overdue' : 'scheduled',
        gmFlag,
        now
      );
    }
  }

  createAdminInvite({ email, invitedByUser }) {
    const cleanEmail = String(email || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) throw new Error('Valid email address required.');
    const existingUser = this.getUserByEmail(cleanEmail);
    if (existingUser && existingUser.role_type === 'admin' && existingUser.status === 'active') {
      throw new Error(`${cleanEmail} is already an active Admin.`);
    }

    const token = `PAG-ADM-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO admin_invites (id, email, invite_token, invited_by_user_id, invited_by_name, status, created_at)
      VALUES (?, ?, ?, ?, ?, 'pending', ?)
    `).run(id, cleanEmail, token, invitedByUser.id, invitedByUser.name, now);

    return { id, email: cleanEmail, inviteToken: token, invitedByName: invitedByUser.name, createdAt: now };
  }

  listAdminInvites() {
    return this.db.prepare('SELECT * FROM admin_invites ORDER BY created_at DESC').all().map((r) => ({
      id: r.id,
      email: r.email,
      inviteToken: r.invite_token,
      invitedByName: r.invited_by_name,
      status: r.status,
      createdAt: r.created_at,
      acceptedAt: r.accepted_at
    }));
  }

  acceptAdminInvite({ inviteToken, email, name, password, phone = '', employeeNumber = '' }) {
    const cleanToken = String(inviteToken || '').trim();
    const cleanEmail = String(email || '').trim().toLowerCase();
    const inv = this.db.prepare(
      'SELECT * FROM admin_invites WHERE invite_token = ? AND status = \'pending\''
    ).get(cleanToken);

    if (!inv) throw new Error('Invalid or expired Admin Invite Code.');
    if (cleanEmail && inv.email.toLowerCase() !== cleanEmail) {
      throw new Error(`This invite was issued specifically for ${inv.email}.`);
    }
    if (!name || String(name).trim().length < 2) throw new Error('Please enter your full name.');
    const pwCheck = validatePasswordPolicy(password, 'Password');
    if (!pwCheck.ok) throw new Error(pwCheck.error);

    const now = new Date().toISOString();
    const existing = this.getUserByEmail(inv.email);
    let userId;

    if (existing) {
      userId = existing.id;
      this.db.prepare(`
        UPDATE users
        SET name = ?, password_hash = ?, phone = ?, role_type = 'admin', status = 'active', onboarding_completed = 1, updated_at = ?
        WHERE id = ?
      `).run(String(name).trim(), hashPassword(password), String(phone || existing.phone || '').trim(), now, userId);
    } else {
      userId = crypto.randomUUID();
      const empNo = String(employeeNumber || '').trim() || `ADM-${Math.floor(1000 + Math.random() * 9000)}`;
      this.db.prepare(`
        INSERT INTO users (
          id, name, email, employee_number, password_hash, phone, two_factor_enabled,
          role_type, job_role, location, start_date, supervisor_name, assigned_mentor_name,
          status, onboarding_completed, system_access_json, metrics_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 1, 'admin', 'Platform Administrator', 'PAG Corporate & Central BDC', ?, 'Obi Onyeador', 'Obi Onyeador', 'active', 1, '{}', '{}', ?, ?)
      `).run(userId, String(name).trim(), inv.email, empNo, hashPassword(password), String(phone).trim(), now.slice(0, 10), now, now);
    }

    this.db.prepare('UPDATE admin_invites SET status = \'accepted\', accepted_at = ? WHERE id = ?').run(now, inv.id);
    return this.sanitizeUser(this.getUserById(userId));
  }

  createManualAdmin({
    username,
    password,
    name = '',
    email = '',
    employeeNumber = '',
    phone = '',
    location = 'PAG Corporate & Central BDC',
    jobRole = 'Platform Administrator',
    createdByUser = null
  }) {
    const cleanUsername = String(username || '').trim();
    if (cleanUsername.length < 2) {
      throw new Error('Please enter a username (at least 2 characters) for the new Administrator.');
    }
    const pwCheck = validatePasswordPolicy(password, 'Password');
    if (!pwCheck.ok) {
      throw new Error(pwCheck.error);
    }

    const rawName = String(name || '').trim();
    const rawEmail = String(email || '').trim().toLowerCase();
    if (rawEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
      throw new Error('Please enter a valid email address or leave Email blank.');
    }
    const rawEmpNo = String(employeeNumber || '').trim();

    const usernameConflict = this.db
      .prepare(
        "SELECT * FROM users WHERE (username != '' AND lower(username) = lower(?)) OR lower(email) = lower(?) LIMIT 1"
      )
      .get(cleanUsername, cleanUsername);
    const emailConflict = rawEmail
      ? this.db
          .prepare(
            "SELECT * FROM users WHERE lower(email) = lower(?) OR (username != '' AND lower(username) = lower(?)) LIMIT 1"
          )
          .get(rawEmail, rawEmail)
      : null;
    const empConflict = rawEmpNo
      ? this.db
          .prepare('SELECT * FROM users')
          .all()
          .find((r) => dirEmpNumbersMatch(r.employee_number, rawEmpNo)) || null
      : null;

    const matchedMap = new Map();
    if (usernameConflict) matchedMap.set(usernameConflict.id, usernameConflict);
    if (emailConflict) matchedMap.set(emailConflict.id, emailConflict);
    if (empConflict) matchedMap.set(empConflict.id, empConflict);

    let existingToPromote = null;
    if (matchedMap.size > 1) {
      if (usernameConflict && (!empConflict || usernameConflict.id !== empConflict.id)) {
        throw new Error(`Username "${cleanUsername}" is already assigned to ${usernameConflict.name}.`);
      }
      if (emailConflict && (!empConflict || emailConflict.id !== empConflict.id)) {
        throw new Error(`Email "${rawEmail}" is already assigned to ${emailConflict.name}.`);
      }
      if (empConflict) {
        throw new Error(`Employee Number "${rawEmpNo}" is already assigned to ${empConflict.name}.`);
      }
    } else if (matchedMap.size === 1) {
      const matchedRow = Array.from(matchedMap.values())[0];
      if (matchedRow.role_type === 'admin' || dirEmpNumbersMatch(matchedRow.employee_number, '8886')) {
        if (usernameConflict) {
          throw new Error(`Username "${cleanUsername}" is already assigned to ${usernameConflict.name}.`);
        }
        if (emailConflict) {
          throw new Error(`Email "${rawEmail}" is already assigned to ${emailConflict.name}.`);
        }
        throw new Error(`Employee Number "${rawEmpNo}" is already assigned to ${empConflict.name}.`);
      }
      existingToPromote = matchedRow;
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
      while (this.getUserByEmail(candidate)) {
        candidate = `${slug}.${suffix}@admin.prestonmotor.com`;
        suffix += 1;
      }
      cleanEmail = candidate;
    }

    let cleanEmpNo = rawEmpNo || existingToPromote?.employee_number || '';
    if (!cleanEmpNo) {
      let generated = `ADM-${Math.floor(1000 + Math.random() * 9000)}`;
      while (
        this.db.prepare('SELECT id FROM users WHERE lower(employee_number) = lower(?) LIMIT 1').get(generated)
      ) {
        generated = `ADM-${Math.floor(1000 + Math.random() * 9000)}`;
      }
      cleanEmpNo = generated;
    }

    const now = new Date().toISOString();
    const creatorName = createdByUser?.name || 'Obi Onyeador';
    const creatorEmail = createdByUser?.email || 'oonyeador@prestonmotor.com';
    const cleanLoc =
      String(location || '').trim() ||
      existingToPromote?.location ||
      'PAG Corporate & Central BDC';
    const cleanJobRole = String(jobRole || '').trim() || 'Platform Administrator';
    const cleanPhone = String(phone || '').trim() || existingToPromote?.phone || '';
    const systemAccess = {
      crm: {
        label: 'CDK Modern Retail CRM & VinSolutions',
        status: 'Provisioned',
        username: cleanUsername,
        loginUrl: 'https://launch.cdkunify.com',
        provisionedAt: now
      },
      dms: {
        label: 'CDK Drive / Dealertrack DMS',
        status: 'Provisioned',
        username: `PAG-${cleanEmpNo}`,
        loginUrl: 'https://www.dealertrack.com',
        provisionedAt: now
      }
    };

    const deletedKeys = this.getDeletedUserKeysMap();
    for (const k of userDirectoryKeys({
      id: existingToPromote?.id || '',
      employeeNumber: cleanEmpNo,
      username: cleanUsername,
      email: cleanEmail
    })) {
      delete deletedKeys[k];
    }
    this.setSetting('dir_deleted_user_keys', JSON.stringify(deletedKeys));

    if (existingToPromote) {
      let prevMetrics = {};
      try {
        prevMetrics = JSON.parse(existingToPromote.metrics_json || '{}');
      } catch {
        prevMetrics = {};
      }
      const nextMetrics = {
        ...prevMetrics,
        createdManuallyByAdmin: creatorName,
        createdManuallyAt: now,
        roleUpdatedByAdminAt: now
      };
      this.db.prepare(`
        UPDATE users
        SET name = ?, username = ?, email = ?, employee_number = ?, password_hash = ?, phone = ?,
            two_factor_enabled = 1, role_type = 'admin', job_role = ?, location = ?,
            manager_welcome_sent = 1, status = 'active', onboarding_completed = 1,
            system_access_json = ?, metrics_json = ?, updated_at = ?
        WHERE id = ?
      `).run(
        cleanName,
        cleanUsername,
        cleanEmail,
        cleanEmpNo,
        hashPassword(password),
        cleanPhone,
        cleanJobRole,
        cleanLoc,
        JSON.stringify(systemAccess),
        JSON.stringify(nextMetrics),
        now,
        existingToPromote.id
      );
      return this.sanitizeUser(this.getUserById(existingToPromote.id));
    }

    const userId = crypto.randomUUID();
    const metrics = {
      createdManuallyByAdmin: creatorName,
      createdManuallyAt: now,
      roleUpdatedByAdminAt: now
    };

    this.db.prepare(`
      INSERT INTO users (
        id, name, username, email, employee_number, password_hash, phone, two_factor_enabled,
        role_type, job_role, location, start_date, supervisor_name, supervisor_email,
        assigned_mentor_name, assigned_mentor_email, status, onboarding_completed,
        system_access_json, metrics_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 'admin', ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?, ?, ?, ?)
    `).run(
      userId,
      cleanName,
      cleanUsername,
      cleanEmail,
      cleanEmpNo,
      hashPassword(password),
      cleanPhone,
      cleanJobRole,
      cleanLoc,
      now.slice(0, 10),
      creatorName,
      creatorEmail,
      creatorName,
      creatorEmail,
      JSON.stringify(systemAccess),
      JSON.stringify(metrics),
      now,
      now
    );

    return this.sanitizeUser(this.getUserById(userId));
  }

  logSearch({ user, query, intent, matchedArticleId, matchedTitle, answerPreview }) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO search_logs (
        id, user_id, user_name, user_email, employee_number,
        query, intent, matched_article_id, matched_title, answer_preview, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      user.id,
      user.name,
      user.email,
      user.employeeNumber,
      query,
      intent || '',
      matchedArticleId || '',
      matchedTitle || '',
      String(answerPreview || '').slice(0, 400),
      now
    );
    return id;
  }

  saveCoachingSession({ user, scenario, evaluation, transcript }) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO coaching_sessions (
        id, user_id, user_name, user_email, employee_number,
        scenario_id, scenario_title, overall_score, opener_score, disclosure_passed,
        objection_score, manager_coaching_note, strengths_json, improvements_json, transcript_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      user.id,
      user.name,
      user.email,
      user.employeeNumber,
      scenario.id,
      scenario.title,
      evaluation.overallScore,
      evaluation.openerScore,
      evaluation.disclosurePassed ? 1 : 0,
      evaluation.objectionScore,
      evaluation.managerCoachingNote,
      JSON.stringify(evaluation.strengths || []),
      JSON.stringify(evaluation.improvements || []),
      JSON.stringify(transcript || []),
      now
    );
    return id;
  }

  getUserCoachingSessions(userId) {
    return this.db.prepare('SELECT * FROM coaching_sessions WHERE user_id = ? ORDER BY created_at DESC').all(userId).map((r) => ({
      id: r.id,
      userId: r.user_id,
      userName: r.user_name,
      scenarioId: r.scenario_id,
      scenarioTitle: r.scenario_title,
      overallScore: r.overall_score,
      openerScore: r.opener_score,
      disclosurePassed: Boolean(r.disclosure_passed),
      objectionScore: r.objection_score,
      managerCoachingNote: r.manager_coaching_note,
      strengths: JSON.parse(r.strengths_json || '[]'),
      improvements: JSON.parse(r.improvements_json || '[]'),
      transcript: JSON.parse(r.transcript_json || '[]'),
      createdAt: r.created_at
    }));
  }

  listFavorites(userId) {
    return this.db.prepare('SELECT * FROM favorites WHERE user_id = ? ORDER BY created_at DESC').all(userId).map((r) => ({
      id: r.id,
      itemType: r.item_type,
      itemId: r.item_id,
      title: r.title,
      category: r.category,
      summary: r.summary,
      payload: JSON.parse(r.payload_json || '{}'),
      createdAt: r.created_at
    }));
  }

  toggleFavorite(userId, { itemType, itemId, title, category = '', summary = '', payload = {} }) {
    const existing = this.db.prepare(
      'SELECT id FROM favorites WHERE user_id = ? AND item_type = ? AND item_id = ?'
    ).get(userId, itemType, itemId);

    if (existing) {
      this.db.prepare('DELETE FROM favorites WHERE id = ?').run(existing.id);
      return { favorited: false, id: existing.id };
    }
    const id = crypto.randomUUID();
    this.db.prepare(`
      INSERT INTO favorites (id, user_id, item_type, item_id, title, category, summary, payload_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, userId, itemType, itemId, title, category, summary, JSON.stringify(payload), new Date().toISOString());
    return { favorited: true, id };
  }

  getModuleProgress(userId) {
    const rows = this.db.prepare('SELECT * FROM module_progress WHERE user_id = ?').all(userId);
    const map = {};
    for (const r of rows) {
      map[r.module_id] = {
        moduleId: r.module_id,
        completed: Boolean(r.completed),
        quizScore: r.quiz_score,
        completedSteps: JSON.parse(r.completed_steps_json || '[]'),
        completedAt: r.completed_at
      };
    }
    return map;
  }

  updateModuleProgress(userId, { moduleId, completedSteps = [], completed = false, quizScore = 100 }) {
    const now = completed ? new Date().toISOString() : '';
    this.db.prepare(`
      INSERT INTO module_progress (user_id, module_id, completed, quiz_score, completed_steps_json, completed_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(user_id, module_id) DO UPDATE SET
        completed = excluded.completed,
        quiz_score = excluded.quiz_score,
        completed_steps_json = excluded.completed_steps_json,
        completed_at = CASE WHEN excluded.completed = 1 THEN excluded.completed_at ELSE module_progress.completed_at END
    `).run(userId, moduleId, completed ? 1 : 0, quizScore, JSON.stringify(completedSteps), now);
    return this.getModuleProgress(userId);
  }

  listAnnouncements() {
    return this.db.prepare('SELECT * FROM announcements ORDER BY pinned DESC, created_at DESC').all().map((r) => ({
      id: r.id,
      title: r.title,
      category: r.category,
      locationScope: r.location_scope,
      body: r.body,
      pinned: Boolean(r.pinned),
      authorName: r.author_name,
      createdAt: r.created_at
    }));
  }

  createAnnouncement({ title, category, locationScope = 'All Preston Locations', body, pinned = false, authorName }) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO announcements (id, title, category, location_scope, body, pinned, author_name, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, title, category, locationScope, body, pinned ? 1 : 0, authorName, now);
    return { id, title, category, locationScope, body, pinned, authorName, createdAt: now };
  }

  submitConcernReport({ user, isAnonymous = false, location, category, severity = 'Standard', description }) {
    const id = crypto.randomUUID();
    const ticketCode = `PAG-ETH-${Math.floor(10000 + Math.random() * 90000)}`;
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO concern_reports (
        id, ticket_code, is_anonymous, reporter_user_id, reporter_name,
        location, category, severity, description, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
    `).run(
      id,
      ticketCode,
      isAnonymous ? 1 : 0,
      isAnonymous ? '' : (user?.id || ''),
      isAnonymous ? 'Anonymous Team Member' : (user?.name || 'Team Member'),
      location || user?.location || 'Preston Automotive Group',
      category,
      severity,
      description,
      now
    );
    return { id, ticketCode, status: 'open', createdAt: now };
  }

  listConcernReports() {
    return this.db.prepare('SELECT * FROM concern_reports ORDER BY created_at DESC').all().map((r) => ({
      id: r.id,
      ticketCode: r.ticket_code,
      isAnonymous: Boolean(r.is_anonymous),
      reporterName: r.reporter_name,
      location: r.location,
      category: r.category,
      severity: r.severity,
      description: r.description,
      status: r.status,
      adminNotes: r.admin_notes,
      createdAt: r.created_at
    }));
  }

  updateConcernReport(id, { status, adminNotes }) {
    this.db.prepare('UPDATE concern_reports SET status = ?, admin_notes = ? WHERE id = ?').run(
      status || 'reviewing',
      adminNotes || '',
      id
    );
  }

  listActiveAdmins() {
    return this.db
      .prepare("SELECT * FROM users WHERE role_type = 'admin' AND status = 'active' ORDER BY created_at ASC")
      .all()
      .map((r) => this.sanitizeUser(r));
  }

  _mapKbAttachmentMeta(r, includeDataUrl = false) {
    const out = {
      id: r.id,
      articleId: r.article_id,
      fileName: r.file_name,
      mimeType: r.mime_type || 'application/octet-stream',
      sizeBytes: Number(r.size_bytes) || 0,
      sizeLabel: formatFileSizeLabel(r.size_bytes),
      textExcerpt: r.text_excerpt || '',
      uploadedByUserId: r.uploaded_by_user_id || '',
      uploadedByName: r.uploaded_by_name || 'Team Member',
      uploadedByRole: r.uploaded_by_role || 'Employee',
      createdAt: r.created_at,
      uploadedDateLabel: formatKbDateLabel(r.created_at),
      downloadUrl: `/api/kb/attachments/${encodeURIComponent(r.id)}`
    };
    if (includeDataUrl) {
      out.dataUrl = r.data_url;
    }
    return out;
  }

  getKbAttachmentsByArticleMap() {
    const rows = this.db
      .prepare('SELECT id, article_id, file_name, mime_type, size_bytes, text_excerpt, uploaded_by_user_id, uploaded_by_name, uploaded_by_role, created_at FROM kb_attachments ORDER BY created_at DESC')
      .all();
    const map = new Map();
    for (const r of rows) {
      const list = map.get(r.article_id) || [];
      list.push(this._mapKbAttachmentMeta(r, false));
      map.set(r.article_id, list);
    }
    return map;
  }

  listKbAttachmentsForArticle(articleId) {
    if (!articleId) return [];
    return this.db
      .prepare('SELECT id, article_id, file_name, mime_type, size_bytes, text_excerpt, uploaded_by_user_id, uploaded_by_name, uploaded_by_role, created_at FROM kb_attachments WHERE article_id = ? ORDER BY created_at DESC')
      .all(articleId)
      .map((r) => this._mapKbAttachmentMeta(r, false));
  }

  getKbAttachmentById(attachmentId, { includeDataUrl = true } = {}) {
    if (!attachmentId) return null;
    const row = this.db.prepare('SELECT * FROM kb_attachments WHERE id = ?').get(attachmentId);
    if (!row) return null;
    return this._mapKbAttachmentMeta(row, includeDataUrl);
  }

  getKbArticleById(articleId) {
    if (!articleId) return null;
    const combinedMatch = this.getCombinedKbArticles().find((a) => a.id === articleId);
    if (combinedMatch) return combinedMatch;
    const customRow = this.db.prepare('SELECT * FROM custom_kb_articles WHERE id = ?').get(articleId);
    return customRow ? this._mapKbRow(customRow) : null;
  }

  _extractAttachmentTextExcerpt(fileName, mimeType, dataUrl, explicitExcerpt = '') {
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
      return Buffer.from(b64, 'base64').toString('utf8').replace(/\0/g, '').trim().slice(0, 1500);
    } catch {
      return '';
    }
  }

  addKbAttachments(articleId, attachments = [], uploadedByUser = null, guestName = '') {
    const cleanArticleId = String(articleId || '').trim();
    if (!cleanArticleId) throw new Error('Knowledge Base articleId is required.');

    const customRow = this.db.prepare('SELECT * FROM custom_kb_articles WHERE id = ?').get(cleanArticleId);
    const baselineMatch = KNOWLEDGE_BASE_ARTICLES.find((a) => a.id === cleanArticleId);
    if (!customRow && !baselineMatch) {
      throw new Error('Target Knowledge Base record not found.');
    }

    const items = Array.isArray(attachments) ? attachments : [];
    if (items.length === 0) {
      throw new Error('Please select at least one file to attach.');
    }

    const cleanGuest = String(guestName || '').trim();
    const uploaderId = uploadedByUser?.id || '';
    const uploaderName = uploadedByUser?.name || cleanGuest || 'Team Member';
    const uploaderRole =
      uploadedByUser?.jobRole ||
      uploadedByUser?.roleType ||
      (cleanGuest ? 'Guest (Skipped Login)' : 'Employee');

    const addedAttachments = [];
    const now = new Date().toISOString();

    for (const raw of items) {
      if (!raw) continue;
      const fileName = String(raw.fileName || raw.name || '').trim();
      const rawData = String(raw.dataUrl || raw.base64Data || '').trim();
      if (!fileName || !rawData) {
        throw new Error('Each attached file must include a fileName and dataUrl.');
      }
      const mimeType = String(raw.mimeType || raw.type || 'application/octet-stream').trim() || 'application/octet-stream';
      const dataUrl = rawData.startsWith('data:')
        ? rawData
        : `data:${mimeType};base64,${rawData}`;

      let sizeBytes = Number(raw.sizeBytes ?? raw.size ?? 0);
      if (!sizeBytes || sizeBytes < 0) {
        const commaIdx = dataUrl.indexOf(',');
        const b64Part = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
        sizeBytes = Math.floor((b64Part.length * 3) / 4);
      }
      if (sizeBytes > 15 * 1024 * 1024) {
        throw new Error(`File "${fileName}" exceeds the 15 MB per-file limit.`);
      }

      const textExcerpt = this._extractAttachmentTextExcerpt(
        fileName,
        mimeType,
        dataUrl,
        raw.textExcerpt || ''
      );

      const id = `kb-att-${crypto.randomBytes(5).toString('hex')}`;
      this.db.prepare(`
        INSERT INTO kb_attachments (
          id, article_id, file_name, mime_type, size_bytes, data_url,
          text_excerpt, uploaded_by_user_id, uploaded_by_name, uploaded_by_role, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        cleanArticleId,
        fileName,
        mimeType,
        sizeBytes,
        dataUrl,
        textExcerpt,
        uploaderId,
        uploaderName,
        uploaderRole,
        now
      );

      const savedRow = this.db.prepare('SELECT * FROM kb_attachments WHERE id = ?').get(id);
      addedAttachments.push(this._mapKbAttachmentMeta(savedRow, false));
    }

    if (customRow && (customRow.status || 'approved') === 'approved') {
      this.db.prepare('UPDATE custom_kb_articles SET reviewed_at = ? WHERE id = ?').run(now, cleanArticleId);
    }

    return {
      addedAttachments,
      attachments: this.listKbAttachmentsForArticle(cleanArticleId),
      article: this.getKbArticleById(cleanArticleId)
    };
  }

  deleteKbAttachment(articleId, attachmentId) {
    const existing = this.db
      .prepare('SELECT * FROM kb_attachments WHERE id = ? AND article_id = ?')
      .get(attachmentId, articleId);
    if (!existing) {
      throw new Error('Attachment not found on this Knowledge Base record.');
    }
    this.db.prepare('DELETE FROM kb_attachments WHERE id = ? AND article_id = ?').run(attachmentId, articleId);
    let deletedMap = {};
    try {
      deletedMap = JSON.parse(this.getSetting('kb_deleted_attachment_ids') || '{}');
    } catch {
      deletedMap = {};
    }
    deletedMap[attachmentId] = new Date().toISOString();
    this.setSetting('kb_deleted_attachment_ids', JSON.stringify(deletedMap));
    return {
      deletedId: attachmentId,
      attachments: this.listKbAttachmentsForArticle(articleId),
      article: this.getKbArticleById(articleId)
    };
  }

  _mapKbRow(r, attachmentsMap = null) {
    let parsedCats = [];
    try {
      parsedCats = JSON.parse(r.categories_json || '[]');
    } catch {
      parsedCats = [];
    }
    const categories = normalizeKbCategories(parsedCats.length > 0 ? parsedCats : r.category);
    const attachments = attachmentsMap instanceof Map
      ? (attachmentsMap.get(r.id) || [])
      : this.listKbAttachmentsForArticle(r.id);
    let updatedAt = r.reviewed_at || r.created_at;
    if (attachments.length > 0 && attachments[0].createdAt) {
      if ((new Date(attachments[0].createdAt).getTime() || 0) > (new Date(updatedAt).getTime() || 0)) {
        updatedAt = attachments[0].createdAt;
      }
    }
    return {
      id: r.id,
      title: r.title,
      category: categories.join(' • '),
      categories,
      section: r.section,
      source: r.source,
      tags: JSON.parse(r.tags_json || '[]'),
      summary: r.summary,
      directAnswer: r.direct_answer,
      content: r.content,
      status: r.status || 'approved',
      submittedByUserId: r.submitted_by_user_id || '',
      submittedByName: r.submitted_by_name || '',
      submittedByEmail: r.submitted_by_email || '',
      submittedByRole: r.submitted_by_role || '',
      submittedByLocation: r.submitted_by_location || '',
      reviewedByName: r.reviewed_by_name || '',
      reviewedAt: r.reviewed_at || '',
      createdAt: r.created_at,
      uploadedAt: r.created_at,
      updatedAt,
      uploadedDateLabel: formatKbDateLabel(updatedAt),
      attachments,
      attachmentCount: attachments.length
    };
  }

  listCustomKbArticles() {
    const attMap = this.getKbAttachmentsByArticleMap();
    return this.db
      .prepare("SELECT * FROM custom_kb_articles WHERE COALESCE(status, 'approved') = 'approved' ORDER BY COALESCE(NULLIF(reviewed_at, ''), created_at) DESC")
      .all()
      .map((r) => this._mapKbRow(r, attMap));
  }

  getDeletedKbArticleIdsMap() {
    try {
      const parsed = JSON.parse(this.getSetting('kb_deleted_article_ids') || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  getCombinedKbArticles() {
    const attMap = this.getKbAttachmentsByArticleMap();
    const deletedMap = this.getDeletedKbArticleIdsMap();
    return mergeKbArticles(this.listCustomKbArticles(), KNOWLEDGE_BASE_ARTICLES, attMap, deletedMap);
  }

  deleteKbArticleByAdmin(articleId) {
    const cleanId = String(articleId || '').trim();
    if (!cleanId) throw new Error('Knowledge Base article ID is required.');

    const existingCombined = this.getCombinedKbArticles().find((a) => a.id === cleanId);
    const existingCustom = this.db.prepare('SELECT * FROM custom_kb_articles WHERE id = ?').get(cleanId);
    if (!existingCombined && !existingCustom) {
      throw new Error('Knowledge Base entry not found.');
    }

    const deletedArticle = existingCombined || this._mapKbRow(existingCustom);
    const nowIso = new Date().toISOString();

    const deletedArtMap = this.getDeletedKbArticleIdsMap();
    deletedArtMap[cleanId] = nowIso;
    this.setSetting('kb_deleted_article_ids', JSON.stringify(deletedArtMap));

    let deletedAttMap = {};
    try {
      deletedAttMap = JSON.parse(this.getSetting('kb_deleted_attachment_ids') || '{}');
    } catch {
      deletedAttMap = {};
    }
    const existingAtts = this.db
      .prepare('SELECT id FROM kb_attachments WHERE article_id = ?')
      .all(cleanId);
    for (const row of existingAtts) {
      if (row?.id) deletedAttMap[row.id] = nowIso;
    }
    this.setSetting('kb_deleted_attachment_ids', JSON.stringify(deletedAttMap));

    this.db.prepare('DELETE FROM kb_attachments WHERE article_id = ?').run(cleanId);
    this.db.prepare('DELETE FROM custom_kb_articles WHERE id = ?').run(cleanId);
    this.db
      .prepare("DELETE FROM kb_edit_suggestions WHERE article_id = ? AND status = 'pending'")
      .run(cleanId);
    this.db
      .prepare("DELETE FROM favorites WHERE item_type = 'kb_article' AND item_id = ?")
      .run(cleanId);

    return {
      deletedId: cleanId,
      deletedArticle,
      articles: this.getCombinedKbArticles()
    };
  }

  exportKbCloudPayload() {
    const attMap = this.getKbAttachmentsByArticleMap();
    const customKbArticles = this.db
      .prepare('SELECT * FROM custom_kb_articles ORDER BY created_at DESC')
      .all()
      .map((r) => this._mapKbRow(r, attMap));
    const kbEditSuggestions = this.db
      .prepare('SELECT * FROM kb_edit_suggestions ORDER BY created_at DESC')
      .all()
      .map((r) => this._mapKbEditRow(r));
    const kbAttachments = this.db
      .prepare('SELECT id, article_id, file_name, mime_type, size_bytes, text_excerpt, uploaded_by_user_id, uploaded_by_name, uploaded_by_role, created_at FROM kb_attachments ORDER BY created_at ASC')
      .all()
      .map((r) => {
        const meta = this._mapKbAttachmentMeta(r, false);
        const savedCloudUrl = this.getSetting(`kb_att_cloud_url:${r.id}`);
        if (savedCloudUrl) meta.cloudUrl = savedCloudUrl;
        return meta;
      });
    const deletedKbArticleIds = this.getDeletedKbArticleIdsMap();
    let deletedKbAttachmentIds = {};
    try {
      deletedKbAttachmentIds = JSON.parse(this.getSetting('kb_deleted_attachment_ids') || '{}');
    } catch {
      deletedKbAttachmentIds = {};
    }
    return {
      customKbArticles,
      kbEditSuggestions,
      kbAttachments,
      deletedKbArticleIds,
      deletedKbAttachmentIds
    };
  }

  mergeKbCloudPayload(incoming) {
    if (!incoming || typeof incoming !== 'object') return false;
    let changed = false;

    const localDeletedArts = this.getDeletedKbArticleIdsMap();
    if (incoming.deletedKbArticleIds && typeof incoming.deletedKbArticleIds === 'object') {
      for (const [artId, ts] of Object.entries(incoming.deletedKbArticleIds)) {
        const nextTs = String(ts || '');
        if (nextTs && (!localDeletedArts[artId] || nextTs > localDeletedArts[artId])) {
          localDeletedArts[artId] = nextTs;
          this.db.prepare('DELETE FROM custom_kb_articles WHERE id = ?').run(artId);
          this.db.prepare('DELETE FROM kb_attachments WHERE article_id = ?').run(artId);
          this.db
            .prepare("DELETE FROM kb_edit_suggestions WHERE article_id = ? AND status = 'pending'")
            .run(artId);
          changed = true;
        }
      }
      this.setSetting('kb_deleted_article_ids', JSON.stringify(localDeletedArts));
    }

    let localDeletedAtts = {};
    try {
      localDeletedAtts = JSON.parse(this.getSetting('kb_deleted_attachment_ids') || '{}');
    } catch {
      localDeletedAtts = {};
    }
    if (incoming.deletedKbAttachmentIds && typeof incoming.deletedKbAttachmentIds === 'object') {
      for (const [attId, ts] of Object.entries(incoming.deletedKbAttachmentIds)) {
        const nextTs = String(ts || '');
        if (nextTs && (!localDeletedAtts[attId] || nextTs > localDeletedAtts[attId])) {
          localDeletedAtts[attId] = nextTs;
          const delRes = this.db.prepare('DELETE FROM kb_attachments WHERE id = ?').run(attId);
          if (delRes.changes > 0) changed = true;
        }
      }
      this.setSetting('kb_deleted_attachment_ids', JSON.stringify(localDeletedAtts));
    }

    if (Array.isArray(incoming.customKbArticles)) {
      const rankOf = (st) => {
        const s = String(st || '').toLowerCase();
        return s === 'approved' || s === 'rejected' ? 2 : 1;
      };
      for (const inc of incoming.customKbArticles) {
        if (!inc?.id || !inc?.title) continue;
        const incStatus = inc.status || 'approved';
        const incReviewedAt = inc.reviewedAt || (incStatus === 'approved' ? (inc.updatedAt || inc.createdAt || new Date().toISOString()) : '');
        const incCreatedAt = inc.createdAt || inc.uploadedAt || new Date().toISOString();
        const incTs = inc.updatedAt || incReviewedAt || incCreatedAt;
        if (localDeletedArts[inc.id] && localDeletedArts[inc.id] >= incTs) {
          continue;
        }
        if (localDeletedArts[inc.id] && incTs > localDeletedArts[inc.id]) {
          delete localDeletedArts[inc.id];
          this.setSetting('kb_deleted_article_ids', JSON.stringify(localDeletedArts));
        }
        const existing = this.db.prepare('SELECT * FROM custom_kb_articles WHERE id = ?').get(inc.id);
        const incCats = normalizeKbCategories(inc.categories ?? inc.category);
        const incTags = Array.isArray(inc.tags) ? inc.tags : [];

        if (!existing) {
          this.db.prepare(`
            INSERT INTO custom_kb_articles (
              id, title, category, categories_json, section, source, tags_json, summary, direct_answer, content,
              status, submitted_by_user_id, submitted_by_name, submitted_by_email,
              submitted_by_role, submitted_by_location, reviewed_by_name, reviewed_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            inc.id,
            String(inc.title).trim(),
            incCats.join(' • '),
            JSON.stringify(incCats),
            inc.section || (incCats.some((c) => /handbook|culture|conduct|compliance/i.test(c)) ? 'culture' : 'sales'),
            inc.source || 'Preston Knowledge Base',
            JSON.stringify(incTags),
            String(inc.summary || inc.directAnswer || '').slice(0, 180),
            String(inc.directAnswer || ''),
            String(inc.content || inc.directAnswer || ''),
            incStatus,
            inc.submittedByUserId || '',
            inc.submittedByName || 'Team Member',
            inc.submittedByEmail || '',
            inc.submittedByRole || 'Employee',
            inc.submittedByLocation || 'Preston Automotive Group',
            inc.reviewedByName || '',
            incReviewedAt,
            incCreatedAt
          );
          changed = true;
        } else {
          const curRank = rankOf(existing.status);
          const incRank = rankOf(incStatus);
          const curTs = existing.reviewed_at || existing.created_at || '';
          if (incRank > curRank || (incRank === curRank && incTs > curTs)) {
            this.db.prepare(`
              UPDATE custom_kb_articles
              SET title = ?, category = ?, categories_json = ?, section = ?, source = ?, tags_json = ?,
                  summary = ?, direct_answer = ?, content = ?, status = ?, reviewed_by_name = ?, reviewed_at = ?
              WHERE id = ?
            `).run(
              String(inc.title).trim(),
              incCats.join(' • '),
              JSON.stringify(incCats),
              inc.section || existing.section,
              inc.source || existing.source,
              JSON.stringify(incTags),
              String(inc.summary || inc.directAnswer || '').slice(0, 180),
              String(inc.directAnswer || ''),
              String(inc.content || inc.directAnswer || ''),
              incStatus,
              inc.reviewedByName || existing.reviewed_by_name || '',
              incReviewedAt || incTs,
              inc.id
            );
            changed = true;
          }
        }
      }
    }

    if (Array.isArray(incoming.kbEditSuggestions)) {
      const rankOf = (st) => {
        const s = String(st || '').toLowerCase();
        return s === 'approved' || s === 'rejected' ? 2 : 1;
      };
      for (const sug of incoming.kbEditSuggestions) {
        if (!sug?.id || !sug?.articleId) continue;
        const existing = this.db.prepare('SELECT * FROM kb_edit_suggestions WHERE id = ?').get(sug.id);
        const cats = normalizeKbCategories(sug.proposedCategories ?? sug.proposedCategory);
        const tags = Array.isArray(sug.proposedTags) ? sug.proposedTags : [];
        if (!existing) {
          this.db.prepare(`
            INSERT INTO kb_edit_suggestions (
              id, article_id, original_title, proposed_title, proposed_category, proposed_categories_json,
              proposed_tags_json, proposed_direct_answer, proposed_content, edit_reason, status,
              submitted_by_user_id, submitted_by_name, submitted_by_email, submitted_by_role,
              submitted_by_location, reviewed_by_name, reviewed_at, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            sug.id,
            sug.articleId,
            sug.originalTitle || sug.proposedTitle || '',
            sug.proposedTitle || '',
            cats.join(' • '),
            JSON.stringify(cats),
            JSON.stringify(tags),
            sug.proposedDirectAnswer || '',
            sug.proposedContent || sug.proposedDirectAnswer || '',
            sug.reason || '',
            sug.status || 'pending',
            sug.submittedByUserId || '',
            sug.submittedByName || 'Team Member',
            sug.submittedByEmail || '',
            sug.submittedByRole || 'Employee',
            sug.submittedByLocation || 'Preston Automotive Group',
            sug.reviewedByName || '',
            sug.reviewedAt || '',
            sug.createdAt || new Date().toISOString()
          );
          changed = true;
        } else {
          const curRank = rankOf(existing.status);
          const incRank = rankOf(sug.status);
          const curTs = existing.reviewed_at || existing.created_at || '';
          const incTs = sug.reviewedAt || sug.updatedAt || sug.createdAt || '';
          if (incRank > curRank || (incRank === curRank && incTs > curTs)) {
            this.db.prepare(`
              UPDATE kb_edit_suggestions
              SET status = ?, reviewed_by_name = ?, reviewed_at = ?
              WHERE id = ?
            `).run(sug.status || existing.status, sug.reviewedByName || existing.reviewed_by_name, sug.reviewedAt || incTs, sug.id);
            changed = true;
          }
        }
      }
    }

    if (Array.isArray(incoming.kbAttachments)) {
      for (const att of incoming.kbAttachments) {
        if (!att?.id || !att?.articleId) continue;
        if (localDeletedAtts[att.id]) continue;
        if (att.cloudUrl || att.externalUrl) {
          this.setSetting(`kb_att_cloud_url:${att.id}`, att.cloudUrl || att.externalUrl);
        }
        const existing = this.db.prepare('SELECT id, data_url FROM kb_attachments WHERE id = ?').get(att.id);
        if (!existing) {
          this.db.prepare(`
            INSERT INTO kb_attachments (
              id, article_id, file_name, mime_type, size_bytes, data_url,
              text_excerpt, uploaded_by_user_id, uploaded_by_name, uploaded_by_role, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            att.id,
            att.articleId,
            att.fileName || 'Attachment',
            att.mimeType || 'application/octet-stream',
            Number(att.sizeBytes || 0),
            att.inlineDataUrl || att.dataUrl || '',
            att.textExcerpt || '',
            att.uploadedByUserId || '',
            att.uploadedByName || 'Preston Team',
            att.uploadedByRole || 'Employee',
            att.createdAt || new Date().toISOString()
          );
          changed = true;
        }
      }
    }

    return changed;
  }

  listPendingKbSubmissions() {
    const attMap = this.getKbAttachmentsByArticleMap();
    return this.db
      .prepare("SELECT * FROM custom_kb_articles WHERE status = 'pending_approval' ORDER BY created_at DESC")
      .all()
      .map((r) => this._mapKbRow(r, attMap));
  }

  listUserPendingKbSubmissions(userId) {
    if (!userId) return [];
    const attMap = this.getKbAttachmentsByArticleMap();
    return this.db
      .prepare("SELECT * FROM custom_kb_articles WHERE submitted_by_user_id = ? AND status = 'pending_approval' ORDER BY created_at DESC")
      .all(userId)
      .map((r) => this._mapKbRow(r, attMap));
  }

  _mapKbEditRow(r) {
    let parsedCats = [];
    try {
      parsedCats = JSON.parse(r.proposed_categories_json || '[]');
    } catch {
      parsedCats = [];
    }
    const proposedCategories = normalizeKbCategories(parsedCats.length > 0 ? parsedCats : r.proposed_category);
    let proposedTags = [];
    try {
      proposedTags = JSON.parse(r.proposed_tags_json || '[]');
    } catch {
      proposedTags = [];
    }
    return {
      id: r.id,
      articleId: r.article_id,
      originalTitle: r.original_title,
      proposedTitle: r.proposed_title,
      proposedCategory: proposedCategories.join(' • '),
      proposedCategories,
      proposedTags,
      proposedDirectAnswer: r.proposed_direct_answer,
      proposedContent: r.proposed_content,
      reason: r.edit_reason || '',
      status: r.status || 'pending',
      submittedByUserId: r.submitted_by_user_id || '',
      submittedByName: r.submitted_by_name || 'Team Member',
      submittedByEmail: r.submitted_by_email || '',
      submittedByRole: r.submitted_by_role || 'Employee',
      submittedByLocation: r.submitted_by_location || 'Preston Automotive Group',
      reviewedByName: r.reviewed_by_name || '',
      reviewedAt: r.reviewed_at || '',
      createdAt: r.created_at,
      uploadedAt: r.created_at,
      updatedAt: r.reviewed_at || r.created_at,
      uploadedDateLabel: formatKbDateLabel(r.created_at)
    };
  }

  createKbEditSuggestion({
    articleId,
    proposedTitle,
    proposedCategory,
    proposedCategories,
    proposedTags,
    proposedDirectAnswer,
    proposedContent,
    reason = '',
    submittedByUser = null,
    guestName = ''
  }) {
    const target = this.getCombinedKbArticles().find((a) => a.id === articleId);
    if (!target) {
      throw new Error('Target Knowledge Base entry or SOP not found.');
    }

    const cleanTitle = String(proposedTitle ?? target.title ?? '').trim();
    const cleanDirect = String(proposedDirectAnswer ?? target.directAnswer ?? '').trim();
    if (!cleanTitle || !cleanDirect) {
      throw new Error('Proposed Title and Quick Direct Answer are required.');
    }

    const resolvedCategories = normalizeKbCategories(
      proposedCategories ?? proposedCategory ?? target.categories ?? target.category
    );
    const parsedTags =
      proposedTags === undefined
        ? (Array.isArray(target.tags) ? target.tags : [])
        : Array.isArray(proposedTags)
          ? proposedTags.map((t) => String(t).trim()).filter(Boolean)
          : String(proposedTags || '').split(',').map((t) => t.trim()).filter(Boolean);

    const id = `kb-edit-${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();
    const cleanGuestName = String(guestName || '').trim();

    this.db.prepare(`
      INSERT INTO kb_edit_suggestions (
        id, article_id, original_title, proposed_title, proposed_category, proposed_categories_json,
        proposed_tags_json, proposed_direct_answer, proposed_content, edit_reason, status,
        submitted_by_user_id, submitted_by_name, submitted_by_email, submitted_by_role,
        submitted_by_location, reviewed_by_name, reviewed_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, '', '', ?)
    `).run(
      id,
      target.id,
      target.title,
      cleanTitle,
      resolvedCategories.join(' • '),
      JSON.stringify(resolvedCategories),
      JSON.stringify(parsedTags),
      cleanDirect,
      String(proposedContent ?? target.content ?? cleanDirect).trim(),
      String(reason || '').trim(),
      submittedByUser?.id || '',
      submittedByUser?.name || cleanGuestName || 'Team Member (Guest)',
      submittedByUser?.email || '',
      submittedByUser?.jobRole || submittedByUser?.roleType || (cleanGuestName ? 'Guest (Skipped Login)' : 'Employee'),
      submittedByUser?.location || 'Preston Automotive Group',
      now
    );

    const row = this.db.prepare('SELECT * FROM kb_edit_suggestions WHERE id = ?').get(id);
    return {
      ...this._mapKbEditRow(row),
      currentDirectAnswer: target.directAnswer,
      currentContent: target.content
    };
  }

  listPendingKbEditSuggestions() {
    const combinedById = new Map(this.getCombinedKbArticles().map((a) => [a.id, a]));
    return this.db
      .prepare("SELECT * FROM kb_edit_suggestions WHERE status = 'pending' ORDER BY created_at DESC")
      .all()
      .map((r) => {
        const mapped = this._mapKbEditRow(r);
        const current = combinedById.get(mapped.articleId);
        return {
          ...mapped,
          currentTitle: current?.title || mapped.originalTitle,
          currentDirectAnswer: current?.directAnswer || '',
          currentContent: current?.content || '',
          currentUpdatedDateLabel: current?.uploadedDateLabel || formatKbDateLabel(current)
        };
      });
  }

  listUserPendingKbEditSuggestions(userId) {
    if (!userId) return [];
    return this.db
      .prepare("SELECT * FROM kb_edit_suggestions WHERE submitted_by_user_id = ? AND status = 'pending' ORDER BY created_at DESC")
      .all(userId)
      .map((r) => this._mapKbEditRow(r));
  }

  reviewKbEditSuggestion(suggestionId, actionOrOptions, maybeAdminUserId = '') {
    const action = typeof actionOrOptions === 'string' ? actionOrOptions : actionOrOptions?.action;
    let adminUser = typeof actionOrOptions === 'object' ? actionOrOptions?.adminUser : null;
    if (!adminUser && maybeAdminUserId) {
      adminUser = this.getUserById(maybeAdminUserId);
    }

    const row = this.db.prepare('SELECT * FROM kb_edit_suggestions WHERE id = ?').get(suggestionId);
    if (!row) throw new Error('Knowledge Base edit suggestion not found.');

    const nextStatus = action === 'approve' ? 'approved' : 'rejected';
    const now = new Date().toISOString();
    const mapped = this._mapKbEditRow(row);
    let updatedArticle = null;

    if (nextStatus === 'approved') {
      const target = this.getCombinedKbArticles().find((a) => a.id === mapped.articleId);
      const originalCreatedAt = target?.uploadedAt || target?.createdAt || now;
      const baseSource = String(target?.source || 'Preston Knowledge Base').replace(/\s*•\s*Updated.*$/i, '');
      const updatedSource = `${baseSource} • Updated by ${mapped.submittedByName}`;
      const resolvedSection = mapped.proposedCategories.some((c) => /handbook|culture|conduct|compliance/i.test(c))
        ? 'culture'
        : (target?.section || 'sales');

      this.db.prepare(`
        INSERT OR REPLACE INTO custom_kb_articles (
          id, title, category, categories_json, section, source, tags_json, summary, direct_answer, content,
          status, submitted_by_user_id, submitted_by_name, submitted_by_email,
          submitted_by_role, submitted_by_location, reviewed_by_name, reviewed_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'approved', ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        mapped.articleId,
        mapped.proposedTitle,
        mapped.proposedCategory,
        JSON.stringify(mapped.proposedCategories),
        resolvedSection,
        updatedSource,
        JSON.stringify(mapped.proposedTags),
        mapped.proposedDirectAnswer.slice(0, 180),
        mapped.proposedDirectAnswer,
        mapped.proposedContent || mapped.proposedDirectAnswer,
        mapped.submittedByUserId,
        mapped.submittedByName,
        mapped.submittedByEmail,
        mapped.submittedByRole,
        mapped.submittedByLocation,
        adminUser?.name || 'Administrator',
        now,
        originalCreatedAt
      );

      const artRow = this.db.prepare('SELECT * FROM custom_kb_articles WHERE id = ?').get(mapped.articleId);
      if (artRow) updatedArticle = this._mapKbRow(artRow);
    }

    this.db.prepare(`
      UPDATE kb_edit_suggestions
      SET status = ?, reviewed_by_name = ?, reviewed_at = ?
      WHERE id = ?
    `).run(nextStatus, adminUser?.name || 'Administrator', now, suggestionId);

    const updatedSugRow = this.db.prepare('SELECT * FROM kb_edit_suggestions WHERE id = ?').get(suggestionId);
    const suggestion = this._mapKbEditRow(updatedSugRow);
    return {
      status: suggestion.status,
      suggestion,
      updatedArticle
    };
  }

  getAdminAlertsSummary() {
    const pendingKbEditSuggestions = this.listPendingKbEditSuggestions();
    const pendingKbSubmissions = this.listPendingKbSubmissions();
    const openConcernReports = this.listConcernReports().filter((c) => c.status !== 'resolved');
    const gmCheckpointEscalations = this.computeWorkforceAnalytics()?.checkpointEscalations || [];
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

  createCustomKbArticle({
    title,
    category,
    categories,
    section = '',
    source = '',
    tags = [],
    directAnswer,
    content,
    attachments = [],
    submittedByUser = null
  }) {
    const id = `kb-custom-${crypto.randomBytes(4).toString('hex')}`;
    const now = new Date().toISOString();
    const isAdmin = !submittedByUser || submittedByUser.roleType === 'admin';
    const status = isAdmin ? 'approved' : 'pending_approval';
    const resolvedCategories = normalizeKbCategories(categories ?? category);
    const categoryLabel = resolvedCategories.join(' • ');
    const resolvedSection =
      section ||
      (resolvedCategories.some((c) => /handbook|culture|conduct|compliance/i.test(c)) ? 'culture' : 'sales');
    const effectiveSource =
      source ||
      (isAdmin
        ? `PAG Admin Knowledge Base (${submittedByUser?.name || 'Admin'})`
        : `Team Contribution — ${submittedByUser.name} (${submittedByUser.location || 'PAG'})`);

    this.db.prepare(`
      INSERT INTO custom_kb_articles (
        id, title, category, categories_json, section, source, tags_json, summary, direct_answer, content,
        status, submitted_by_user_id, submitted_by_name, submitted_by_email,
        submitted_by_role, submitted_by_location, reviewed_by_name, reviewed_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      String(title).trim(),
      categoryLabel,
      JSON.stringify(resolvedCategories),
      resolvedSection,
      effectiveSource,
      JSON.stringify(tags),
      String(directAnswer).trim().slice(0, 180),
      String(directAnswer).trim(),
      String(content || directAnswer).trim(),
      status,
      submittedByUser?.id || '',
      submittedByUser?.name || 'Administrator',
      submittedByUser?.email || '',
      submittedByUser?.jobRole || submittedByUser?.roleType || 'Admin',
      submittedByUser?.location || 'Preston Automotive Group',
      isAdmin ? (submittedByUser?.name || 'Administrator') : '',
      isAdmin ? now : '',
      now
    );

    if (Array.isArray(attachments) && attachments.length > 0) {
      this.addKbAttachments(id, attachments, submittedByUser);
    }

    const row = this.db.prepare('SELECT * FROM custom_kb_articles WHERE id = ?').get(id);
    return this._mapKbRow(row);
  }

  reviewKbSubmission(articleId, { action, adminUser }) {
    const row = this.db.prepare('SELECT * FROM custom_kb_articles WHERE id = ?').get(articleId);
    if (!row) throw new Error('Knowledge Base submission not found.');
    const nextStatus = action === 'approve' ? 'approved' : 'rejected';
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE custom_kb_articles
      SET status = ?, reviewed_by_name = ?, reviewed_at = ?
      WHERE id = ?
    `).run(nextStatus, adminUser?.name || 'Administrator', now, articleId);
    const updated = this.db.prepare('SELECT * FROM custom_kb_articles WHERE id = ?').get(articleId);
    return this._mapKbRow(updated);
  }

  logOutboxMessage({ channel, recipient, subject = '', body, category = '', deliveryStatus = 'logged_outbox', metadata = {} }) {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    this.db.prepare(`
      INSERT INTO outbox_messages (id, channel, recipient, subject, body, category, delivery_status, metadata_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, channel, recipient, subject, body, category, deliveryStatus, JSON.stringify(metadata), now);
    return { id, channel, recipient, subject, category, deliveryStatus, createdAt: now };
  }

  listOutboxMessages(limit = 50) {
    return this.db.prepare('SELECT * FROM outbox_messages ORDER BY created_at DESC LIMIT ?').all(limit).map((r) => ({
      id: r.id,
      channel: r.channel,
      recipient: r.recipient,
      subject: r.subject,
      body: r.body,
      category: r.category,
      deliveryStatus: r.delivery_status,
      metadata: JSON.parse(r.metadata_json || '{}'),
      createdAt: r.created_at
    }));
  }

  listAllUsersForAdmin() {
    const users = this.db
      .prepare(
        `SELECT * FROM users
         ORDER BY CASE role_type WHEN 'admin' THEN 0 WHEN 'manager' THEN 1 ELSE 2 END ASC,
                  created_at DESC`
      )
      .all();
    return users.map((u) => {
      const sanitized = this.sanitizeUser(u);
      const sCount = this.db.prepare('SELECT count(*) as c FROM search_logs WHERE user_id = ?').get(u.id)?.c || 0;
      const lastSearch = this.db.prepare('SELECT query, created_at FROM search_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 1').get(u.id);
      const coachingStats = this.db.prepare(
        'SELECT count(*) as c, avg(overall_score) as avgScore, sum(CASE WHEN disclosure_passed = 0 THEN 1 ELSE 0 END) as missedDisclosures FROM coaching_sessions WHERE user_id = ?'
      ).get(u.id);
      const modCompleted = this.db.prepare('SELECT count(*) as c FROM module_progress WHERE user_id = ? AND completed = 1').get(u.id)?.c || 0;

      return {
        ...sanitized,
        searchCount: sCount,
        lastSearchQuery: lastSearch?.query || '',
        coachingSessionCount: coachingStats?.c || 0,
        avgCoachingScore: coachingStats?.avgScore ? Math.round(coachingStats.avgScore) : null,
        missedDisclosuresCount: coachingStats?.missedDisclosures || 0,
        completedModulesCount: modCompleted,
        totalModulesCount: SALES_TRAINING_MODULES.length
      };
    });
  }

  getUserAdminInspector(userId) {
    const raw = this.getUserById(userId);
    if (!raw) throw new Error('User not found.');
    const user = this.sanitizeUser(raw);
    const searches = this.db.prepare('SELECT * FROM search_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 100').all(userId).map((s) => ({
      id: s.id,
      query: s.query,
      intent: s.intent,
      matchedArticleId: s.matched_article_id,
      matchedTitle: s.matched_title,
      answerPreview: s.answer_preview,
      createdAt: s.created_at
    }));
    const coachingSessions = this.getUserCoachingSessions(userId);
    const moduleProgress = this.getModuleProgress(userId);
    const checkIns = this.getUserCheckIns(userId);
    const careerPath = CAREER_PATHS[user.jobRole] || CAREER_PATHS['Sales Consultant'];

    return { user, searches, coachingSessions, moduleProgress, checkIns, careerPath };
  }

  updateUserAdminFields(
    userId,
    {
      username,
      email,
      newPassword,
      password,
      roleType,
      assignedMentorName,
      assignedMentorEmail,
      supervisorName,
      location,
      jobRole,
      systemKey,
      systemStatus,
      addCertification
    } = {},
    actingAdminUser = null
  ) {
    const raw = this.getUserById(userId);
    if (!raw) throw new Error('User not found.');
    const user = this.sanitizeUser(raw);
    const nowIso = new Date().toISOString();

    let nextUsername = raw.username || '';
    if (username !== undefined && username !== null) {
      const cleanUsername = String(username).trim();
      if (cleanUsername) {
        if (cleanUsername.length < 2) {
          throw new Error('Username must be at least 2 characters.');
        }
        const uConflict = this.db
          .prepare(
            "SELECT id, name FROM users WHERE ((username != '' AND lower(username) = lower(?)) OR lower(email) = lower(?)) AND id != ? LIMIT 1"
          )
          .get(cleanUsername, cleanUsername, userId);
        if (uConflict) {
          throw new Error(`Username "${cleanUsername}" is already assigned to another account (${uConflict.name}).`);
        }
      }
      nextUsername = cleanUsername;
    }

    let nextEmail = raw.email;
    let emailChanged = false;
    if (email !== undefined && email !== null) {
      const cleanEmail = String(email).trim().toLowerCase();
      if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
        throw new Error('Please enter a valid email address.');
      }
      const conflict = this.db
        .prepare('SELECT id, name FROM users WHERE lower(email) = lower(?) AND id != ? LIMIT 1')
        .get(cleanEmail, userId);
      if (conflict) {
        throw new Error(`Email "${cleanEmail}" is already assigned to another account (${conflict.name}).`);
      }
      if (cleanEmail !== String(raw.email || '').trim().toLowerCase()) {
        nextEmail = cleanEmail;
        emailChanged = true;
      }
    }

    let nextPasswordHash = raw.password_hash;
    let nextStatus = raw.status;
    let passwordChanged = false;
    const rawNewPw =
      newPassword !== undefined && newPassword !== null && String(newPassword) !== ''
        ? String(newPassword)
        : password !== undefined && password !== null && String(password) !== ''
          ? String(password)
          : '';
    if (rawNewPw.length > 0) {
      const pwCheck = validatePasswordPolicy(rawNewPw, 'New password');
      if (!pwCheck.ok) {
        throw new Error(pwCheck.error);
      }
      nextPasswordHash = hashPassword(rawNewPw);
      nextStatus = 'active';
      passwordChanged = true;
    }

    let nextRoleType = raw.role_type;
    let nextOnboardingCompleted = Number(raw.onboarding_completed) ? 1 : 0;
    let nextJobRole = jobRole ?? raw.job_role;
    let roleChanged = false;
    if (roleType !== undefined && roleType !== null && String(roleType).trim() !== '') {
      const cleanRole = String(roleType).trim().toLowerCase();
      if (!['admin', 'manager', 'employee'].includes(cleanRole)) {
        throw new Error('Role type must be admin, manager, or employee.');
      }
      if (raw.role_type === 'admin' && cleanRole !== 'admin') {
        if (dirEmpNumbersMatch(raw.employee_number, '8886')) {
          throw new Error('Primary Administrator (#8886) cannot be demoted from Administrator.');
        }
        if (raw.status === 'active' && this.listActiveAdmins().length <= 1) {
          throw new Error('Cannot remove Administrator privileges from the only active Administrator.');
        }
      }
      if (cleanRole !== raw.role_type) {
        nextRoleType = cleanRole;
        roleChanged = true;
        if (cleanRole === 'admin') {
          nextStatus = 'active';
          nextOnboardingCompleted = 1;
          if (jobRole === undefined && (!nextJobRole || nextJobRole === 'Sales Consultant')) {
            nextJobRole = 'Platform Administrator';
          }
        }
      }
    }

    const systems = { ...user.systemAccess };
    if (
      emailChanged &&
      systems.crm &&
      systems.crm.username &&
      String(systems.crm.username).trim().toLowerCase() === String(raw.email || '').trim().toLowerCase()
    ) {
      systems.crm = { ...systems.crm, username: nextEmail };
    }
    if (systemKey && systems[systemKey]) {
      systems[systemKey] = { ...systems[systemKey], status: systemStatus || 'Provisioned' };
    } else if (systemKey) {
      systems[systemKey] = { label: systemKey.toUpperCase(), status: systemStatus || 'Provisioned' };
    }

    const metrics = { ...user.metrics };
    if (roleChanged) {
      metrics.roleUpdatedByAdminAt = nowIso;
    }
    if (addCertification) {
      const certs = Array.isArray(metrics.certifications) ? [...metrics.certifications] : [];
      if (!certs.includes(addCertification)) certs.push(addCertification);
      metrics.certifications = certs;
    }
    if (emailChanged) {
      metrics.lastAdminEmailUpdateAt = nowIso;
    }
    if (passwordChanged) {
      metrics.manualPasswordOverride = true;
      metrics.lastAdminPasswordResetAt = nowIso;
    }

    this.db.prepare(`
      UPDATE users
      SET username = ?, email = ?, password_hash = ?, status = ?, role_type = ?, onboarding_completed = ?,
          assigned_mentor_name = ?, assigned_mentor_email = ?, supervisor_name = ?,
          location = ?, job_role = ?, system_access_json = ?, metrics_json = ?, updated_at = ?
      WHERE id = ?
    `).run(
      nextUsername,
      nextEmail,
      nextPasswordHash,
      nextStatus,
      nextRoleType,
      nextOnboardingCompleted,
      assignedMentorName ?? raw.assigned_mentor_name,
      assignedMentorEmail ?? raw.assigned_mentor_email,
      supervisorName ?? raw.supervisor_name,
      location ?? raw.location,
      nextJobRole,
      JSON.stringify(systems),
      JSON.stringify(metrics),
      nowIso,
      userId
    );

    if (emailChanged && raw.email) {
      this.db
        .prepare('UPDATE users SET assigned_mentor_email = ? WHERE lower(assigned_mentor_email) = lower(?)')
        .run(nextEmail, raw.email);
    }

    if (passwordChanged && (!actingAdminUser || actingAdminUser.id !== userId)) {
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
      this.db.prepare('DELETE FROM otp_challenges WHERE user_id = ?').run(userId);
    }

    return this.sanitizeUser(this.getUserById(userId));
  }

  deleteUserByAdmin(userId, actingAdminUser = null) {
    const raw = this.getUserById(userId);
    if (!raw) throw new Error('Employee record not found.');
    if (actingAdminUser && actingAdminUser.id === raw.id) {
      throw new Error('You cannot delete your own active Administrator account.');
    }
    if (raw.role_type === 'admin' && raw.status === 'active') {
      const activeAdmins = this.listActiveAdmins();
      if (activeAdmins.length <= 1) {
        throw new Error('Cannot delete the only active Administrator account.');
      }
    }

    const deletedUser = this.sanitizeUser(raw);
    const nowIso = new Date().toISOString();
    const tombstones = buildUserDeletionTombstones(deletedUser, nowIso);
    if (Object.keys(tombstones).length > 0) {
      const curTombstones = this.getDeletedUserKeysMap();
      Object.assign(curTombstones, tombstones);
      this.setSetting('dir_deleted_user_keys', JSON.stringify(curTombstones));
    }

    this.db.exec('BEGIN');
    try {
      this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
      this.db.prepare('DELETE FROM otp_challenges WHERE user_id = ?').run(userId);
      this.db.prepare('DELETE FROM search_logs WHERE user_id = ?').run(userId);
      this.db.prepare('DELETE FROM coaching_sessions WHERE user_id = ?').run(userId);
      this.db.prepare('DELETE FROM favorites WHERE user_id = ?').run(userId);
      this.db.prepare('DELETE FROM module_progress WHERE user_id = ?').run(userId);
      this.db.prepare('DELETE FROM check_ins WHERE user_id = ?').run(userId);
      this.db
        .prepare("DELETE FROM custom_kb_articles WHERE submitted_by_user_id = ? AND status = 'pending_approval'")
        .run(userId);
      this.db
        .prepare("DELETE FROM kb_edit_suggestions WHERE submitted_by_user_id = ? AND status = 'pending'")
        .run(userId);
      this.db.prepare('DELETE FROM users WHERE id = ?').run(userId);
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }

    return deletedUser;
  }

  getDeletedUserKeysMap() {
    try {
      const parsed = JSON.parse(this.getSetting('dir_deleted_user_keys') || '{}');
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  exportUserForCloudDirectory(userId) {
    const raw = this.getUserById(userId);
    if (!raw) return null;
    const safe = this.sanitizeUser(raw);
    return sanitizeUserForCloudDirectory({
      ...safe,
      roleUpdatedByAdminAt: safe.metrics?.roleUpdatedByAdminAt || '',
      passwordHash: raw.password_hash || '',
      cloudSyncedUser: true
    });
  }

  exportDirectoryCloudPayload() {
    const rows = this.db.prepare('SELECT * FROM users ORDER BY created_at DESC').all();
    const users = [];
    for (const row of rows) {
      const safe = this.sanitizeUser(row);
      const candidate = {
        ...safe,
        roleUpdatedByAdminAt: safe.metrics?.roleUpdatedByAdminAt || '',
        passwordHash: row.password_hash || ''
      };
      if (isCloudSyncableUser(candidate)) {
        const cleaned = sanitizeUserForCloudDirectory({ ...candidate, cloudSyncedUser: true });
        if (cleaned) users.push(cleaned);
      }
    }
    return {
      users,
      adminInvites: this.listAdminInvites(),
      deletedUserKeys: this.getDeletedUserKeysMap()
    };
  }

  mergeDirectoryCloudPayload(incoming) {
    if (!incoming || typeof incoming !== 'object') return false;
    let changed = false;

    const deletedKeys = this.getDeletedUserKeysMap();
    if (incoming.deletedUserKeys && typeof incoming.deletedUserKeys === 'object') {
      for (const [k, ts] of Object.entries(incoming.deletedUserKeys)) {
        if (k === 'emp:8886') continue;
        const nextTs = String(ts || '');
        if (nextTs && (!deletedKeys[k] || nextTs > deletedKeys[k])) {
          deletedKeys[k] = nextTs;
          changed = true;
        }
      }
      this.setSetting('dir_deleted_user_keys', JSON.stringify(deletedKeys));
    }

    const latestTombstoneFor = (uObj) => {
      if (!uObj || dirEmpNumbersMatch(uObj.employeeNumber ?? uObj.employee_number, '8886')) {
        return '';
      }
      let latest = '';
      for (const k of userDirectoryKeys(uObj)) {
        const ts = String(deletedKeys[k] || '');
        if (ts && ts > latest) latest = ts;
      }
      return latest;
    };

    // Delete any non-8886 local users superseded by tombstones
    const existingRows = this.db.prepare('SELECT * FROM users').all();
    for (const r of existingRows) {
      const delTs = latestTombstoneFor(r);
      const uTs = String(r.updated_at || r.created_at || '');
      if (delTs && (!uTs || delTs >= uTs)) {
        // Avoid deleting sole active admin
        if (r.role_type === 'admin' && r.status === 'active' && this.listActiveAdmins().length <= 1) {
          continue;
        }
        this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(r.id);
        this.db.prepare('DELETE FROM otp_challenges WHERE user_id = ?').run(r.id);
        this.db.prepare('DELETE FROM users WHERE id = ?').run(r.id);
        changed = true;
      }
    }

    // Upsert incoming synced users & Administrators
    if (Array.isArray(incoming.users)) {
      const allRows = () => this.db.prepare('SELECT * FROM users').all();
      for (const rawInc of incoming.users) {
        const inc = sanitizeUserForCloudDirectory(rawInc);
        if (!inc) continue;
        const incTs = String(inc.updatedAt || inc.createdAt || '');
        const delTs = latestTombstoneFor(inc);
        if (delTs && (!incTs || delTs >= incTs)) continue;

        if (delTs && incTs > delTs) {
          for (const k of userDirectoryKeys(inc)) {
            if (deletedKeys[k] && deletedKeys[k] < incTs) {
              delete deletedKeys[k];
            }
          }
          this.setSetting('dir_deleted_user_keys', JSON.stringify(deletedKeys));
        }

        const matchedRow = allRows().find(
          (r) =>
            r.id === inc.id ||
            dirEmpNumbersMatch(r.employee_number, inc.employeeNumber) ||
            String(r.email || '').trim().toLowerCase() === inc.email.toLowerCase() ||
            (inc.username &&
              r.username &&
              String(r.username).trim().toLowerCase() === inc.username.toLowerCase())
        );

        if (!matchedRow) {
          const isAdmin = inc.roleType === 'admin';
          const systems = {
            crm: {
              label: 'CDK Modern Retail CRM & VinSolutions',
              status: isAdmin || inc.status === 'active' ? 'Provisioned' : 'Pending Onboarding',
              username: inc.username || inc.email,
              loginUrl: 'https://launch.cdkunify.com'
            },
            dms: {
              label: 'CDK Drive / Dealertrack DMS',
              status: isAdmin || inc.status === 'active' ? 'Provisioned' : 'Pending Onboarding',
              username: `PAG-${inc.employeeNumber}`,
              loginUrl: 'https://www.dealertrack.com'
            }
          };
          const metrics = {
            ...(isAdmin
              ? { createdManuallyByAdmin: 'Cloud Directory Sync', createdManuallyAt: inc.createdAt }
              : {}),
            ...(inc.roleUpdatedByAdminAt ? { roleUpdatedByAdminAt: inc.roleUpdatedByAdminAt } : {})
          };
          this.db.prepare(`
            INSERT INTO users (
              id, name, username, email, employee_number, password_hash, phone, two_factor_enabled,
              role_type, job_role, location, start_date, sold_cars_before, sold_where, sold_at_preston_before,
              supervisor_name, supervisor_email, assigned_mentor_name, assigned_mentor_email,
              manager_welcome_sent, status, onboarding_completed, system_access_json, metrics_json,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            inc.id,
            inc.name,
            inc.username || '',
            inc.email,
            inc.employeeNumber,
            inc.passwordHash || '',
            inc.phone || '',
            inc.twoFactorEnabled === false ? 0 : 1,
            inc.roleType,
            inc.jobRole,
            inc.location,
            inc.startDate || inc.createdAt.slice(0, 10),
            inc.soldCarsBefore ? 1 : 0,
            inc.soldWhere || '',
            inc.soldAtPrestonBefore ? 1 : 0,
            inc.supervisorName || 'Theresa Whalen',
            inc.supervisorEmail || 'twhalen@prestonmotor.com',
            inc.assignedMentorName || 'Theresa Whalen',
            inc.assignedMentorEmail || 'twhalen@prestonmotor.com',
            isAdmin || inc.status === 'active' ? 1 : 0,
            inc.status,
            inc.onboardingCompleted ? 1 : 0,
            JSON.stringify(systems),
            JSON.stringify(metrics),
            inc.createdAt,
            inc.updatedAt
          );
          changed = true;
        } else {
          const curTs = String(matchedRow.updated_at || matchedRow.created_at || '');
          let curMetrics = {};
          try {
            curMetrics = JSON.parse(matchedRow.metrics_json || '{}');
          } catch {
            curMetrics = {};
          }
          const roleRes = resolveMergedRoleAndJob(
            {
              ...matchedRow,
              roleType: matchedRow.role_type,
              jobRole: matchedRow.job_role,
              onboardingCompleted: Boolean(matchedRow.onboarding_completed),
              metrics: curMetrics
            },
            inc
          );
          if (
            incTs > curTs ||
            (!matchedRow.password_hash && Boolean(inc.passwordHash)) ||
            (!matchedRow.username && Boolean(inc.username)) ||
            matchedRow.role_type !== roleRes.roleType
          ) {
            if (roleRes.roleUpdatedByAdminAt) {
              curMetrics = { ...curMetrics, roleUpdatedByAdminAt: roleRes.roleUpdatedByAdminAt };
            }
            this.db.prepare(`
              UPDATE users
              SET name = ?, username = ?, email = ?, password_hash = ?, phone = ?,
                  role_type = ?, job_role = ?, location = ?, supervisor_name = ?,
                  assigned_mentor_name = ?, assigned_mentor_email = ?, status = ?,
                  onboarding_completed = ?, metrics_json = ?, updated_at = ?
              WHERE id = ?
            `).run(
              inc.name || matchedRow.name,
              inc.username || matchedRow.username || '',
              inc.email || matchedRow.email,
              inc.passwordHash || matchedRow.password_hash || '',
              inc.phone || matchedRow.phone || '',
              roleRes.roleType,
              roleRes.jobRole,
              inc.location || matchedRow.location,
              inc.supervisorName || matchedRow.supervisor_name,
              inc.assignedMentorName || matchedRow.assigned_mentor_name,
              inc.assignedMentorEmail || matchedRow.assigned_mentor_email,
              roleRes.status,
              roleRes.onboardingCompleted ? 1 : 0,
              JSON.stringify(curMetrics),
              incTs >= curTs ? incTs : curTs,
              matchedRow.id
            );
            changed = true;
          }
        }
      }
    }

    // Merge Admin Invites
    if (Array.isArray(incoming.adminInvites)) {
      for (const inv of incoming.adminInvites) {
        if (!inv?.inviteToken || !inv?.email) continue;
        const ex = this.db
          .prepare('SELECT * FROM admin_invites WHERE invite_token = ?')
          .get(inv.inviteToken);
        if (!ex) {
          this.db.prepare(`
            INSERT INTO admin_invites (id, email, invite_token, invited_by_user_id, invited_by_name, status, created_at, accepted_at)
            VALUES (?, ?, ?, '', ?, ?, ?, ?)
          `).run(
            inv.id || crypto.randomUUID(),
            String(inv.email).trim().toLowerCase(),
            String(inv.inviteToken).trim(),
            inv.invitedByName || 'Platform Administrator',
            inv.status || 'pending',
            inv.createdAt || new Date().toISOString(),
            inv.acceptedAt || null
          );
          changed = true;
        } else if (ex.status !== 'accepted' && inv.status === 'accepted') {
          this.db
            .prepare("UPDATE admin_invites SET status = 'accepted', accepted_at = ? WHERE id = ?")
            .run(inv.acceptedAt || new Date().toISOString(), ex.id);
          changed = true;
        }
      }
    }

    return changed;
  }

  getUserCheckIns(userId) {
    return this.db.prepare('SELECT * FROM check_ins WHERE user_id = ? ORDER BY due_date ASC').all(userId).map((c) => ({
      id: c.id,
      userId: c.user_id,
      employeeName: c.employee_name,
      location: c.location,
      managerName: c.manager_name,
      milestoneType: c.milestone_type,
      milestoneLabel: c.milestone_label,
      dueDate: c.due_date,
      status: c.status,
      gmFlagged: Boolean(c.gm_flagged),
      notes: c.notes,
      stayInterview: JSON.parse(c.stay_interview_json || '{}'),
      completedAt: c.completed_at
    }));
  }

  completeCheckIn(checkInId, { notes = '', stayInterview = null }) {
    const row = this.db.prepare('SELECT * FROM check_ins WHERE id = ?').get(checkInId);
    if (!row) throw new Error('Check-in milestone not found.');
    const now = new Date().toISOString();
    this.db.prepare(`
      UPDATE check_ins
      SET status = 'completed', gm_flagged = 0, notes = ?, stay_interview_json = ?, completed_at = ?
      WHERE id = ?
    `).run(
      notes,
      stayInterview ? JSON.stringify(stayInterview) : row.stay_interview_json,
      now,
      checkInId
    );
    return this.db.prepare('SELECT * FROM check_ins WHERE id = ?').get(checkInId);
  }

  markManagerWelcomeSent(userId) {
    this.db.prepare('UPDATE users SET manager_welcome_sent = 1, updated_at = ? WHERE id = ?').run(new Date().toISOString(), userId);
  }

  getManagerWorkflowHub(locationFilter = '') {
    const directoryUserIds = new Set(
      this.db.prepare('SELECT id FROM users').all().map((r) => r.id)
    );

    const allUsers = this.db.prepare('SELECT * FROM users WHERE role_type = \'employee\' ORDER BY start_date DESC').all()
      .map((u) => this.sanitizeUser(u))
      .filter((u) => directoryUserIds.has(u.id) && !u.metrics?.exited)
      .filter((u) => !locationFilter || u.location === locationFilter);

    const activeEmployeeIds = new Set(allUsers.map((u) => u.id));

    const allCheckIns = this.db.prepare('SELECT * FROM check_ins ORDER BY due_date ASC').all()
      .filter((c) => directoryUserIds.has(c.user_id) && activeEmployeeIds.has(c.user_id))
      .map((c) => ({
        id: c.id,
        userId: c.user_id,
        employeeName: c.employee_name,
        location: c.location,
        managerName: c.manager_name,
        milestoneType: c.milestone_type,
        milestoneLabel: c.milestone_label,
        dueDate: c.due_date,
        status: c.status,
        gmFlagged: Boolean(c.gm_flagged),
        notes: c.notes,
        stayInterview: JSON.parse(c.stay_interview_json || '{}'),
        completedAt: c.completed_at
      }))
      .filter((c) => !locationFilter || c.location === locationFilter);

    // Build Weekly Coaching Digests
    const coachingDigest = [];
    const stayInterviewPrompts = [];
    const anniversaryTriggers = [];
    const pendingWelcomePrompts = [];

    for (const emp of allUsers) {
      const tenureDays = daysBetween(emp.startDate);
      const progress = this.getModuleProgress(emp.id);
      const sessions = this.getUserCoachingSessions(emp.id);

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

      // Days 60 to 95 Stay Interview window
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

      // 6-Month (165–200d) and 1-Year (350–390d) Anniversary Recognition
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
      pendingKbApprovals: this.listPendingKbSubmissions().filter(
        (p) => !p.submittedByUserId || directoryUserIds.has(p.submittedByUserId)
      ),
      checkIns: allCheckIns,
      coachingDigest,
      stayInterviewPrompts,
      anniversaryTriggers,
      pendingWelcomePrompts
    };
  }

  computeWorkforceAnalytics() {
    const rawEmployees = this.db.prepare('SELECT * FROM users WHERE role_type = \'employee\'').all().map((u) => this.sanitizeUser(u));
    const allCheckIns = this.db.prepare('SELECT * FROM check_ins').all();

    // Cohort averages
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
      const empCheckIns = allCheckIns.filter((c) => c.user_id === emp.id);
      const completedStay = empCheckIns.filter((c) => c.status === 'completed' && c.stay_interview_json && c.stay_interview_json !== '{}').length;
      mStats.completedStayInterviews += completedStay;

      const progress = this.getModuleProgress(emp.id);
      const completedModCount = Object.values(progress).filter((p) => p.completed).length;
      const completionPct = Math.round((completedModCount / SALES_TRAINING_MODULES.length) * 100);

      let riskScore = 12;
      const riskSignals = [];

      // 1. Missing 30 or 60 day check-in -> GM Escalation
      const missing30or60 = empCheckIns.filter(
        (c) => (c.milestone_type === 'day_30' || c.milestone_type === 'day_60') &&
               (c.status === 'overdue' || (tenureDays > (c.milestone_type === 'day_30' ? 32 : 62) && c.status !== 'completed'))
      );

      if (missing30or60.length > 0) {
        const locObj = PRESTON_LOCATIONS.find((l) => l.name === emp.location) || PRESTON_LOCATIONS[0];
        riskScore += 26;
        mStats.overdueCheckpoints += missing30or60.length;
        riskSignals.push(`Missing ${missing30or60.map((x) => x.milestone_type.replace('_', ' ').toUpperCase()).join(' & ')} check-in`);
        checkpointEscalations.push({
          userId: emp.id,
          employeeName: emp.name,
          employeeNumber: emp.employeeNumber,
          location: emp.location,
          generalManager: locObj.gm,
          directManager: mgr,
          tenureDays,
          missingMilestones: missing30or60.map((x) => x.milestone_label),
          dueDate: missing30or60[0].due_date
        });
      }

      // 2. Ramp Velocity vs Store & Role Cohort
      const isFixedOps = /service|tech|apprentice/i.test(emp.jobRole);
      if (!isFixedOps && tenureDays >= 14) {
        const firstSale = emp.metrics?.timeToFirstSaleDays;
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
        const firstBilled = emp.metrics?.timeToFirstBilledHourDays;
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

      // 3. Absence & Training Drift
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

    const managerRollups = Array.from(managerMap.values()).map((m) => {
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
    }).sort((a, b) => a.retentionRatePct - b.retentionRatePct || b.highRiskActiveCount - a.highRiskActiveCount);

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

  importWorkforceRecords(records = []) {
    let updated = 0;
    let created = 0;
    const now = new Date().toISOString();

    for (const rec of records) {
      const empNo = String(rec.employeeNumber || rec.employee_number || '').trim();
      const email = String(rec.email || '').trim().toLowerCase();
      if (!empNo && !email) continue;

      let existing = empNo
        ? this.db.prepare('SELECT * FROM users WHERE lower(employee_number) = lower(?)').get(empNo)
        : null;
      if (!existing && email) existing = this.getUserByEmail(email);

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
        const mergedMetrics = { ...JSON.parse(existing.metrics_json || '{}'), ...incomingMetrics };
        this.db.prepare(`
          UPDATE users
          SET location = COALESCE(NULLIF(?, ''), location),
              supervisor_name = COALESCE(NULLIF(?, ''), supervisor_name),
              job_role = COALESCE(NULLIF(?, ''), job_role),
              metrics_json = ?, updated_at = ?
          WHERE id = ?
        `).run(
          rec.location || '',
          rec.supervisorName || '',
          rec.jobRole || '',
          JSON.stringify(mergedMetrics),
          now,
          existing.id
        );
        updated += 1;
      } else if (rec.name && email && empNo) {
        const createdUser = this.createPreRegisteredEmployee({
          name: rec.name,
          email,
          employeeNumber: empNo,
          location: rec.location || 'Preston Hyundai of Millsboro',
          jobRole: rec.jobRole || 'Sales Consultant',
          supervisorName: rec.supervisorName || 'Theresa Whalen'
        });
        this.db.prepare('UPDATE users SET start_date = ?, metrics_json = ? WHERE id = ?').run(
          rec.startDate || now.slice(0, 10),
          JSON.stringify(incomingMetrics),
          createdUser.id
        );
        created += 1;
      }
    }
    return { updated, created, totalProcessed: updated + created };
  }
}
