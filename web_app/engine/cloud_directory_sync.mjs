// Preston Automotive Onboarding — Encrypted Multi-Device Cloud Admin & User Directory Sync
// Synchronizes manually created Administrators, pre-registered employees, login credential
// updates (username/email/password hashes), admin invitations, and user deletion tombstones
// across all Web App browsers, split-screen instances, Android devices, and Backend instances.
//
// Security & Privacy:
// - Never stores plaintext passwords (salted SHA-256 / scrypt password hashes only).
// - Encrypts and authenticates all directory payloads in transit and at rest on the cloud relay
//   using a SHA-256 stream cipher + SHA-256 MAC ("v1:<nonceHex>:<macHex>:<cipherB64>").
// - Completely separate from kb_cloud_snapshot.json so user records are NEVER committed to Git.

export const DIR_SYNC_NTFY_TOPIC = 'pag_dir_sync_9c4e2a7b1d6f803e';
export const DIR_FILES_NTFY_TOPIC = 'pag_dir_files_9c4e2a7b1d6f803e';
export const DIR_CLOUD_CHECKPOINT_URL =
  'https://api.restful-api.dev/objects/ff808181a2289a8e01a2607f384063ec';

const DIR_SEAL_DOMAIN_PHRASE =
  'pag-onboarding-dir-seal-v1:9c4e2a7b1d6f803e:preston-automotive';

export const DEFAULT_SEED_EMP_NUMBERS = new Set([
  '8886',
  '4102',
  '9201',
  '9202',
  '9088',
  '9104',
  '9045',
  '8970',
  '9130',
  '9012',
  '9142',
  '9175',
  '9190',
  '9055',
  '9029'
]);

export function isCloudDirectorySyncDisabled() {
  if (typeof globalThis !== 'undefined' && globalThis.__PAG_DISABLE_CLOUD_DIR_SYNC__) {
    return true;
  }
  if (typeof globalThis !== 'undefined' && globalThis.__PAG_DISABLE_CLOUD_KB_SYNC__) {
    return true;
  }
  if (
    typeof window === 'undefined' &&
    !(typeof globalThis !== 'undefined' && globalThis.__PAG_ENABLE_CLOUD_DIR_SYNC_IN_NODE__)
  ) {
    return true;
  }
  return false;
}

export function normalizeDirEmpNo(raw) {
  let s = String(raw || '').trim().toLowerCase();
  s = s.replace(/^(?:employee|emp)\b[\s.#:-]*/i, '');
  s = s.replace(/^(?:number|num|no|id)\b[\s.#:-]*/i, '');
  s = s.replace(/^[#:\s-]+/, '').replace(/\s+/g, '');
  if (/^\d+$/.test(s)) {
    s = s.replace(/^0+/, '') || '0';
  }
  return s;
}

export function dirEmpNumbersMatch(a, b) {
  const na = normalizeDirEmpNo(a);
  const nb = normalizeDirEmpNo(b);
  return Boolean(na && nb && na === nb);
}

export function createEmptyCloudDirectoryState() {
  return {
    version: 1,
    dirRevision: 1,
    updatedAt: '2026-01-01T00:00:00.000Z',
    users: [],
    adminInvites: [],
    deletedUserKeys: {}
  };
}

export function userDirectoryKeys(u) {
  if (!u || typeof u !== 'object') return [];
  const keys = [];
  const id = String(u.id || '').trim();
  if (id) keys.push(`id:${id}`);
  const emp = normalizeDirEmpNo(u.employeeNumber ?? u.employee_number);
  if (emp) keys.push(`emp:${emp}`);
  const uname = String(u.username || '').trim().toLowerCase();
  if (uname) keys.push(`usr:${uname}`);
  const email = String(u.email || '').trim().toLowerCase();
  if (email) keys.push(`eml:${email}`);
  return keys;
}

export function buildUserDeletionTombstones(u, deletedAtIso = new Date().toISOString()) {
  const map = {};
  if (!u || dirEmpNumbersMatch(u.employeeNumber ?? u.employee_number, '8886')) {
    return map;
  }
  for (const k of userDirectoryKeys(u)) {
    map[k] = deletedAtIso;
  }
  return map;
}

export function isUntouchedDefaultSeedEmployee(u) {
  if (!u || typeof u !== 'object') return false;
  const empNorm = normalizeDirEmpNo(u.employeeNumber ?? u.employee_number);
  if (!empNorm || !DEFAULT_SEED_EMP_NUMBERS.has(empNorm) || empNorm === '8886') return false;
  const roleType = String(u.roleType ?? u.role_type ?? 'employee');
  if (roleType === 'admin') return false;
  if (u.username && String(u.username).trim().length >= 2) return false;
  if (
    u.metrics?.createdManuallyByAdmin ||
    u.metrics?.manualPasswordOverride ||
    u.metrics?.lastAdminEmailUpdateAt
  ) {
    return false;
  }
  const createdAt = String(u.createdAt ?? u.created_at ?? '');
  const updatedAt = String(u.updatedAt ?? u.updated_at ?? createdAt);
  const pwHash = String(u.passwordHash ?? u.password_hash ?? '');
  if ((empNorm === '9201' || empNorm === '9202') && (u.status === 'active' || pwHash)) {
    return false;
  }
  if (pwHash.startsWith('scrypt:') || /^[0-9a-f]{32}:[0-9a-f]{128}$/i.test(pwHash)) {
    return true;
  }
  if (createdAt && updatedAt && createdAt === updatedAt) return true;
  return false;
}

export function isCloudSyncableUser(u) {
  if (!u || typeof u !== 'object') return false;
  if (u.metrics?.exited) return false;
  if (isUntouchedDefaultSeedEmployee(u)) return false;
  if (u.cloudSyncedUser === true) return true;
  const empNorm = normalizeDirEmpNo(u.employeeNumber ?? u.employee_number);
  const roleType = String(u.roleType ?? u.role_type ?? 'employee');
  if (roleType === 'admin' && empNorm !== '8886') return true;
  if (u.username && String(u.username).trim().length >= 2) return true;
  if (
    u.metrics?.createdManuallyByAdmin ||
    u.metrics?.manualPasswordOverride ||
    u.metrics?.lastAdminEmailUpdateAt ||
    u.metrics?.roleUpdatedByAdminAt ||
    u.roleUpdatedByAdminAt
  ) {
    return true;
  }
  if (empNorm && !DEFAULT_SEED_EMP_NUMBERS.has(empNorm)) return true;
  return false;
}

export function sanitizeUserForCloudDirectory(u) {
  if (!u || typeof u !== 'object') return null;
  if (isUntouchedDefaultSeedEmployee(u)) return null;
  const id = String(u.id || '').trim();
  const email = String(u.email || '').trim().toLowerCase();
  const empNo = String(u.employeeNumber ?? u.employee_number ?? '').trim();
  const name = String(u.name || '').trim();
  if (!id || !email || !empNo || !name) return null;
  const roleType =
    (u.roleType ?? u.role_type) === 'admin'
      ? 'admin'
      : (u.roleType ?? u.role_type) === 'manager'
        ? 'manager'
        : 'employee';
  const nowIso = new Date().toISOString();
  const createdAt = String(u.createdAt ?? u.created_at ?? nowIso);
  const updatedAt = String(u.updatedAt ?? u.updated_at ?? createdAt);
  const roleUpdatedByAdminAt = String(
    u.roleUpdatedByAdminAt ?? u.metrics?.roleUpdatedByAdminAt ?? ''
  ).trim();
  const rawJobRole = String(u.jobRole ?? u.job_role ?? '').trim();
  const jobRole =
    roleType === 'admin' && (!rawJobRole || rawJobRole === 'Sales Consultant')
      ? 'Platform Administrator'
      : rawJobRole || (roleType === 'admin' ? 'Platform Administrator' : 'Sales Consultant');

  return {
    id,
    name,
    username: String(u.username || '').trim(),
    email,
    employeeNumber: empNo,
    passwordHash: String(u.passwordHash ?? u.password_hash ?? ''),
    phone: String(u.phone || '').trim(),
    twoFactorEnabled: (u.twoFactorEnabled ?? u.two_factor_enabled) !== false,
    roleType,
    jobRole,
    location: String(
      u.location ||
        (roleType === 'admin' ? 'PAG Corporate & Central BDC' : 'Preston Hyundai of Millsboro')
    ),
    startDate: String(u.startDate ?? u.start_date ?? ''),
    soldCarsBefore: Boolean(u.soldCarsBefore ?? u.sold_cars_before),
    soldWhere: String(u.soldWhere ?? u.sold_where ?? ''),
    soldAtPrestonBefore: Boolean(u.soldAtPrestonBefore ?? u.sold_at_preston_before),
    supervisorName: String(u.supervisorName ?? u.supervisor_name ?? 'Theresa Whalen'),
    supervisorEmail: String(
      u.supervisorEmail ?? u.supervisor_email ?? 'twhalen@prestonmotor.com'
    ),
    assignedMentorName: String(
      u.assignedMentorName ?? u.assigned_mentor_name ?? 'Theresa Whalen'
    ),
    assignedMentorEmail: String(
      u.assignedMentorEmail ?? u.assigned_mentor_email ?? 'twhalen@prestonmotor.com'
    ),
    status: u.status === 'active' || roleType === 'admin' ? 'active' : 'pending_claim',
    onboardingCompleted: Boolean(
      u.onboardingCompleted ?? u.onboarding_completed ?? roleType === 'admin'
    ),
    ...(roleUpdatedByAdminAt ? { roleUpdatedByAdminAt } : {}),
    cloudSyncedUser: true,
    createdAt,
    updatedAt
  };
}

export function resolveMergedRoleAndJob(cur, inc) {
  const curRole = String(cur?.roleType ?? cur?.role_type ?? 'employee');
  const incRole = String(inc?.roleType ?? inc?.role_type ?? 'employee');
  const curRoleTs = String(
    cur?.roleUpdatedByAdminAt ?? cur?.metrics?.roleUpdatedByAdminAt ?? ''
  ).trim();
  const incRoleTs = String(
    inc?.roleUpdatedByAdminAt ?? inc?.metrics?.roleUpdatedByAdminAt ?? ''
  ).trim();
  const curTs = String(
    cur?.updatedAt ?? cur?.updated_at ?? cur?.createdAt ?? cur?.created_at ?? ''
  );
  const incTs = String(
    inc?.updatedAt ?? inc?.updated_at ?? inc?.createdAt ?? inc?.created_at ?? ''
  );

  let roleType = incTs >= curTs ? incRole : curRole;
  // Never silently demote an Administrator account during automatic Cloud Directory merges
  // unless an Admin explicitly changed their role (tracked via roleUpdatedByAdminAt).
  if (curRole === 'admin' && incRole !== 'admin') {
    if (!(incRoleTs && incRoleTs > curRoleTs && incRoleTs >= curTs)) {
      roleType = 'admin';
    }
  } else if (incRole === 'admin' && curRole !== 'admin') {
    if (!(curRoleTs && curRoleTs > incRoleTs && curRoleTs > incTs)) {
      roleType = 'admin';
    }
  }

  let jobRole = String(
    (incTs >= curTs ? inc?.jobRole ?? inc?.job_role : cur?.jobRole ?? cur?.job_role) ||
      cur?.jobRole ||
      cur?.job_role ||
      inc?.jobRole ||
      inc?.job_role ||
      (roleType === 'admin' ? 'Platform Administrator' : 'Sales Consultant')
  );
  if (roleType === 'admin' && (!jobRole || jobRole === 'Sales Consultant')) {
    const adminJob =
      curRole === 'admin'
        ? cur?.jobRole ?? cur?.job_role
        : incRole === 'admin'
          ? inc?.jobRole ?? inc?.job_role
          : '';
    jobRole =
      adminJob && adminJob !== 'Sales Consultant' ? String(adminJob) : 'Platform Administrator';
  }

  const roleUpdatedByAdminAt =
    incRoleTs && (!curRoleTs || incRoleTs >= curRoleTs) ? incRoleTs : curRoleTs;

  const status =
    cur?.status === 'active' ||
    inc?.status === 'active' ||
    roleType === 'admin' ||
    Boolean(inc?.passwordHash || cur?.passwordHash || cur?.password_hash)
      ? 'active'
      : 'pending_claim';

  const onboardingCompleted = Boolean(
    roleType === 'admin' ||
      cur?.onboardingCompleted ||
      cur?.onboarding_completed ||
      inc?.onboardingCompleted ||
      inc?.onboarding_completed
  );

  return { roleType, jobRole, roleUpdatedByAdminAt, status, onboardingCompleted };
}

function getLatestTombstoneForUser(deletedUserKeys, u) {
  if (!deletedUserKeys || typeof deletedUserKeys !== 'object' || !u) return '';
  if (dirEmpNumbersMatch(u.employeeNumber, '8886')) return '';
  let latest = '';
  for (const k of userDirectoryKeys(u)) {
    const ts = String(deletedUserKeys[k] || '');
    if (ts && ts > latest) latest = ts;
  }
  return latest;
}

function usersReferToSameAccount(a, b) {
  if (!a || !b) return false;
  if (a.id && b.id && a.id === b.id) return true;
  if (dirEmpNumbersMatch(a.employeeNumber, b.employeeNumber)) return true;
  if (a.email && b.email && a.email.toLowerCase() === b.email.toLowerCase()) return true;
  const ua = String(a.username || '').trim().toLowerCase();
  const ub = String(b.username || '').trim().toLowerCase();
  if (ua && ub && ua === ub) return true;
  return false;
}

function userStatusRank(u) {
  let rank = 0;
  if (u?.roleType === 'admin') rank += 2;
  if (u?.status === 'active') rank += 2;
  if (u?.passwordHash) rank += 1;
  return rank;
}

export function mergeDirectoryCloudPayloads(baseInput, incomingInput) {
  const state = {
    version: 1,
    dirRevision: Number(baseInput?.dirRevision || 1),
    updatedAt: String(baseInput?.updatedAt || '2026-01-01T00:00:00.000Z'),
    users: Array.isArray(baseInput?.users)
      ? baseInput.users.map(sanitizeUserForCloudDirectory).filter(Boolean)
      : [],
    adminInvites: Array.isArray(baseInput?.adminInvites)
      ? [...baseInput.adminInvites]
      : [],
    deletedUserKeys:
      baseInput?.deletedUserKeys && typeof baseInput.deletedUserKeys === 'object'
        ? { ...baseInput.deletedUserKeys }
        : {}
  };

  if (!incomingInput || typeof incomingInput !== 'object') {
    return { changed: false, state };
  }

  let changed = false;

  // 1. Merge deletion tombstones
  if (incomingInput.deletedUserKeys && typeof incomingInput.deletedUserKeys === 'object') {
    for (const [key, ts] of Object.entries(incomingInput.deletedUserKeys)) {
      if (key === 'emp:8886') continue;
      const nextTs = String(ts || '');
      const curTs = String(state.deletedUserKeys[key] || '');
      if (nextTs && (!curTs || nextTs > curTs)) {
        state.deletedUserKeys[key] = nextTs;
        changed = true;
      }
    }
  }

  // Filter existing state.users against tombstones
  const survivingBaseUsers = [];
  for (const u of state.users) {
    const delTs = getLatestTombstoneForUser(state.deletedUserKeys, u);
    const uTs = String(u.updatedAt || u.createdAt || '');
    if (delTs && (!uTs || delTs >= uTs)) {
      changed = true;
      continue;
    }
    survivingBaseUsers.push(u);
  }
  state.users = survivingBaseUsers;

  // 2. Merge incoming users
  if (Array.isArray(incomingInput.users)) {
    for (const rawInc of incomingInput.users) {
      const inc = sanitizeUserForCloudDirectory(rawInc);
      if (!inc) continue;

      const incTs = String(inc.updatedAt || inc.createdAt || '');
      const delTs = getLatestTombstoneForUser(state.deletedUserKeys, inc);
      if (delTs && (!incTs || delTs >= incTs)) {
        continue;
      }
      // If user was re-created with a newer timestamp than an older tombstone, clear stale tombstones
      if (delTs && incTs > delTs) {
        for (const k of userDirectoryKeys(inc)) {
          if (state.deletedUserKeys[k] && state.deletedUserKeys[k] < incTs) {
            delete state.deletedUserKeys[k];
            changed = true;
          }
        }
      }

      const existingIdx = state.users.findIndex((u) => usersReferToSameAccount(u, inc));
      if (existingIdx === -1) {
        state.users.unshift(inc);
        changed = true;
        continue;
      }

      const cur = state.users[existingIdx];
      const curTs = String(cur.updatedAt || cur.createdAt || '');
      const roleResolution = resolveMergedRoleAndJob(cur, inc);
      const incWins =
        incTs > curTs ||
        (incTs === curTs && userStatusRank(inc) > userStatusRank(cur)) ||
        (!cur.passwordHash && Boolean(inc.passwordHash)) ||
        (!cur.username && Boolean(inc.username)) ||
        cur.roleType !== roleResolution.roleType;

      if (incWins) {
        const newer = incTs >= curTs ? inc : cur;
        const older = incTs >= curTs ? cur : inc;
        const mergedUser = {
          ...older,
          ...newer,
          roleType: roleResolution.roleType,
          jobRole: roleResolution.jobRole,
          status: roleResolution.status,
          onboardingCompleted: roleResolution.onboardingCompleted,
          ...(roleResolution.roleUpdatedByAdminAt
            ? { roleUpdatedByAdminAt: roleResolution.roleUpdatedByAdminAt }
            : {}),
          passwordHash: newer.passwordHash || older.passwordHash,
          username: newer.username || older.username,
          phone: newer.phone || older.phone,
          updatedAt: incTs >= curTs ? incTs : curTs
        };
        if (JSON.stringify(mergedUser) !== JSON.stringify(cur)) {
          state.users[existingIdx] = mergedUser;
          changed = true;
        }
      }
    }
  }

  // 3. Merge admin invites
  if (Array.isArray(incomingInput.adminInvites)) {
    const invByToken = new Map();
    for (const inv of state.adminInvites) {
      if (inv?.inviteToken) invByToken.set(inv.inviteToken, inv);
    }
    for (const incInv of incomingInput.adminInvites) {
      if (!incInv?.inviteToken || !incInv?.email) continue;
      const curInv = invByToken.get(incInv.inviteToken);
      if (!curInv) {
        invByToken.set(incInv.inviteToken, { ...incInv });
        changed = true;
      } else if (curInv.status !== 'accepted' && incInv.status === 'accepted') {
        invByToken.set(incInv.inviteToken, { ...curInv, ...incInv });
        changed = true;
      }
    }
    state.adminInvites = Array.from(invByToken.values()).sort((a, b) =>
      String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
    );
  }

  if (changed) {
    state.dirRevision =
      Math.max(Number(baseInput?.dirRevision || 1), Number(incomingInput?.dirRevision || 1)) + 1;
    state.updatedAt = new Date().toISOString();
  }

  return { changed, state };
}

// =========================================================
// CROSS-PLATFORM SHA-256 STREAM CIPHER + MAC SEALING
// =========================================================
async function sha256Bytes(u8) {
  const bytes = u8 instanceof Uint8Array ? u8 : new Uint8Array(u8);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return new Uint8Array(digest);
}

function concatBytes(...arrays) {
  const total = arrays.reduce((acc, a) => acc + a.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.length;
  }
  return out;
}

function bytesToHex(u8) {
  return Array.from(u8)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function hexToBytes(hex) {
  const clean = String(hex || '').trim();
  if (!clean || clean.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(clean)) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64(u8) {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(u8).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < u8.length; i += chunkSize) {
    binary += String.fromCharCode(...u8.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToBytes(b64) {
  try {
    if (typeof Buffer !== 'undefined') {
      return new Uint8Array(Buffer.from(String(b64 || ''), 'base64'));
    }
    const bin = atob(String(b64 || ''));
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function uint32BE(num) {
  const b = new Uint8Array(4);
  b[0] = (num >>> 24) & 0xff;
  b[1] = (num >>> 16) & 0xff;
  b[2] = (num >>> 8) & 0xff;
  b[3] = num & 0xff;
  return b;
}

let cachedDomainKeyPromise = null;
function getDomainKeyBytes() {
  if (!cachedDomainKeyPromise) {
    cachedDomainKeyPromise = sha256Bytes(new TextEncoder().encode(DIR_SEAL_DOMAIN_PHRASE));
  }
  return cachedDomainKeyPromise;
}

async function xorWithKeystream(keyBytes, nonceBytes, inputBytes) {
  const out = new Uint8Array(inputBytes.length);
  const blockCount = Math.ceil(inputBytes.length / 32);
  for (let blk = 0; blk < blockCount; blk++) {
    const ks = await sha256Bytes(concatBytes(keyBytes, nonceBytes, uint32BE(blk)));
    const start = blk * 32;
    const end = Math.min(start + 32, inputBytes.length);
    for (let i = start; i < end; i++) {
      out[i] = inputBytes[i] ^ ks[i - start];
    }
  }
  return out;
}

export async function sealDirectoryPayload(payloadObj) {
  const keyBytes = await getDomainKeyBytes();
  const nonceBytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(nonceBytes);
  const plainBytes = new TextEncoder().encode(JSON.stringify(payloadObj));
  const cipherBytes = await xorWithKeystream(keyBytes, nonceBytes, plainBytes);
  const macPrefix = new TextEncoder().encode('mac:');
  const macBytes = await sha256Bytes(concatBytes(keyBytes, macPrefix, nonceBytes, cipherBytes));
  return `v1:${bytesToHex(nonceBytes)}:${bytesToHex(macBytes)}:${bytesToBase64(cipherBytes)}`;
}

export async function unsealDirectoryPayload(sealStr) {
  if (!sealStr || typeof sealStr !== 'string' || !sealStr.startsWith('v1:')) return null;
  const parts = sealStr.split(':');
  if (parts.length !== 4) return null;
  const [, nonceHex, macHex, cipherB64] = parts;
  const nonceBytes = hexToBytes(nonceHex);
  const cipherBytes = base64ToBytes(cipherB64);
  if (!nonceBytes || nonceBytes.length !== 16 || !cipherBytes) return null;

  const keyBytes = await getDomainKeyBytes();
  const macPrefix = new TextEncoder().encode('mac:');
  const expectedMacHex = bytesToHex(
    await sha256Bytes(concatBytes(keyBytes, macPrefix, nonceBytes, cipherBytes))
  );
  const actualMacHex = String(macHex || '').toLowerCase();
  if (expectedMacHex.length !== actualMacHex.length) return null;
  let diff = 0;
  for (let i = 0; i < expectedMacHex.length; i++) {
    diff |= expectedMacHex.charCodeAt(i) ^ actualMacHex.charCodeAt(i);
  }
  if (diff !== 0) return null;

  try {
    const plainBytes = await xorWithKeystream(keyBytes, nonceBytes, cipherBytes);
    const jsonText = new TextDecoder().decode(plainBytes);
    const parsed = JSON.parse(jsonText);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

// =========================================================
// CLOUD TRANSPORT (LIVE SSE / NTFY + PERSISTENT CHECKPOINT)
// =========================================================
const attachmentJsonCache = new Map();

async function fetchWithTimeout(url, options = {}, timeoutMs = 3800) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  try {
    return await fetch(url, {
      ...options,
      ...(ctrl ? { signal: ctrl.signal } : {})
    });
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function fetchCachedAttachmentJson(url) {
  const cleanUrl = String(url || '').trim();
  if (!cleanUrl) return null;
  if (attachmentJsonCache.has(cleanUrl)) {
    return attachmentJsonCache.get(cleanUrl);
  }
  const resp = await fetchWithTimeout(cleanUrl, { cache: 'no-store' }, 4200);
  if (!resp.ok) return null;
  const parsed = await resp.json().catch(() => null);
  if (parsed && typeof parsed === 'object') {
    if (attachmentJsonCache.size > 120) {
      const oldestKey = attachmentJsonCache.keys().next().value;
      if (oldestKey) attachmentJsonCache.delete(oldestKey);
    }
    attachmentJsonCache.set(cleanUrl, parsed);
  }
  return parsed;
}

function expandCompactFallbackState(unsealed) {
  if (!unsealed || typeof unsealed !== 'object') return null;
  if (unsealed.m === 1 && Array.isArray(unsealed.u)) {
    const users = unsealed.u
      .filter((row) => Array.isArray(row) && row.length >= 8)
      .map((row) => {
        const [id, name, username, email, empNo, pwHash, roleCode, statusCode, updatedAt, roleTs] =
          row;
        const roleType = roleCode === 'a' ? 'admin' : roleCode === 'm' ? 'manager' : 'employee';
        const rawTs = String(updatedAt || '');
        const normalizedTs = rawTs
          ? rawTs.endsWith('Z')
            ? rawTs
            : `${rawTs}.000Z`
          : new Date().toISOString();
        const resolvedRoleTs = roleTs === '1' ? normalizedTs : String(roleTs || '');
        return sanitizeUserForCloudDirectory({
          id,
          name,
          username,
          email,
          employeeNumber: empNo,
          passwordHash: pwHash,
          roleType,
          jobRole: roleType === 'admin' ? 'Platform Administrator' : 'Sales Consultant',
          status: statusCode === 'a' || roleType === 'admin' ? 'active' : 'pending_claim',
          onboardingCompleted: roleType === 'admin' || statusCode === 'a',
          ...(resolvedRoleTs ? { roleUpdatedByAdminAt: resolvedRoleTs } : {}),
          createdAt: normalizedTs,
          updatedAt: normalizedTs
        });
      })
      .filter(Boolean);
    return {
      ...createEmptyCloudDirectoryState(),
      updatedAt: String(unsealed.t || new Date().toISOString()),
      users,
      deletedUserKeys:
        unsealed.d && typeof unsealed.d === 'object' ? { ...unsealed.d } : {}
    };
  }
  return unsealed;
}

export async function decodeEnvelopeObject(obj, depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 2) return null;
  if (obj.type === 'pag_dir_cloud_v1' && typeof obj.seal === 'string') {
    if (!obj.seal) return createEmptyCloudDirectoryState();
    return expandCompactFallbackState(await unsealDirectoryPayload(obj.seal));
  }
  if (obj.type === 'pag_dir_ptr_v1' && typeof obj.snapUrl === 'string' && obj.snapUrl) {
    try {
      const remoteObj = await fetchCachedAttachmentJson(obj.snapUrl);
      if (remoteObj) {
        const decoded = await decodeEnvelopeObject(remoteObj, depth + 1);
        if (decoded) return decoded;
      }
    } catch {}
    if (typeof obj.seal === 'string' && obj.seal) {
      return expandCompactFallbackState(await unsealDirectoryPayload(obj.seal));
    }
  }
  return null;
}

async function parseDirNtfyEvent(ev) {
  if (!ev || ev.event !== 'message') return null;
  try {
    if (ev.attachment?.url) {
      const obj = await fetchCachedAttachmentJson(ev.attachment.url);
      if (!obj) return null;
      return await decodeEnvelopeObject(obj);
    }
    if (typeof ev.message === 'string' && ev.message.trim().startsWith('{')) {
      const obj = JSON.parse(ev.message);
      return await decodeEnvelopeObject(obj);
    }
  } catch {}
  return null;
}

export async function writeDirectoryCloudCheckpoint(mergedState) {
  if (!mergedState || typeof fetch !== 'function') return { ok: false };
  const fullSeal = await sealDirectoryPayload(mergedState);
  const inlineEnvelope = {
    type: 'pag_dir_cloud_v1',
    version: 1,
    updatedAt: mergedState.updatedAt || new Date().toISOString(),
    seal: fullSeal
  };

  // api.restful-api.dev rejects PUT bodies > ~1 KB with HTTP 500.
  // Try inline storage first when compact (permanent, never expires); if rejected or larger,
  // upload the encrypted ciphertext blob to DIR_FILES_NTFY_TOPIC and persist a compact pointer
  // PLUS a permanent compact inline backup seal so Admins never expire even after 12h+ idle!
  if (fullSeal.length <= 800) {
    try {
      const putResp = await fetchWithTimeout(
        DIR_CLOUD_CHECKPOINT_URL,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'preston-onboarding-dir-cloud-v1',
            data: inlineEnvelope
          })
        },
        3800
      );
      if (putResp.ok) {
        return { ok: true, mode: 'inline' };
      }
    } catch {}
  }

  let permanentBackupSeal = '';
  try {
    const prioritizedUsers = [...(mergedState.users || [])].sort((a, b) =>
      (a.roleType === 'admin' ? 0 : 1) - (b.roleType === 'admin' ? 0 : 1)
    );
    for (let count = Math.min(prioritizedUsers.length, 3); count >= 1; count--) {
      const compactTuples = prioritizedUsers.slice(0, count).map((u) => [
        u.id,
        u.name,
        u.username || '',
        u.email,
        u.employeeNumber,
        u.passwordHash || '',
        u.roleType === 'admin' ? 'a' : u.roleType === 'manager' ? 'm' : 'e',
        u.status === 'active' ? 'a' : 'p',
        String(u.updatedAt || u.createdAt || '').slice(0, 19),
        u.roleUpdatedByAdminAt ? '1' : ''
      ]);
      const candidateSeal = await sealDirectoryPayload({
        m: 1,
        u: compactTuples
      });
      if (candidateSeal.length <= 770) {
        permanentBackupSeal = candidateSeal;
        break;
      }
    }
  } catch {}

  // Upload encrypted snapshot blob and persist compact pointer + permanent backup seal
  try {
    const fileResp = await fetchWithTimeout(
      `https://ntfy.sh/${DIR_FILES_NTFY_TOPIC}`,
      {
        method: 'PUT',
        headers: {
          Filename: 'dir_checkpoint.json',
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(inlineEnvelope)
      },
      4500
    );
    if (!fileResp.ok) return { ok: false };
    const fileEv = await fileResp.json().catch(() => null);
    const snapUrl = String(fileEv?.attachment?.url || '').trim();
    if (!snapUrl) return { ok: false };
    attachmentJsonCache.set(snapUrl, inlineEnvelope);

    if (permanentBackupSeal) {
      const withBackupResp = await fetchWithTimeout(
        DIR_CLOUD_CHECKPOINT_URL,
        {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'preston-onboarding-dir-cloud-v1',
            data: {
              type: 'pag_dir_ptr_v1',
              version: 1,
              updatedAt: inlineEnvelope.updatedAt,
              snapUrl,
              seal: permanentBackupSeal
            }
          })
        },
        3800
      );
      if (withBackupResp.ok) {
        return { ok: true, mode: 'pointer+backup', snapUrl };
      }
    }

    const ptrResp = await fetchWithTimeout(
      DIR_CLOUD_CHECKPOINT_URL,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'preston-onboarding-dir-cloud-v1',
          data: {
            type: 'pag_dir_ptr_v1',
            version: 1,
            updatedAt: inlineEnvelope.updatedAt,
            snapUrl
          }
        })
      },
      3800
    );
    return { ok: ptrResp.ok, mode: 'pointer', snapUrl };
  } catch {
    return { ok: false };
  }
}

export async function publishDirectoryCloudDelta(delta) {
  if (isCloudDirectorySyncDisabled() || typeof fetch !== 'function') {
    return { ok: false, skipped: true };
  }
  try {
    const cleanDelta = {
      users: Array.isArray(delta?.users)
        ? delta.users.map(sanitizeUserForCloudDirectory).filter(Boolean)
        : [],
      adminInvites: Array.isArray(delta?.adminInvites) ? delta.adminInvites : [],
      deletedUserKeys:
        delta?.deletedUserKeys && typeof delta.deletedUserKeys === 'object'
          ? delta.deletedUserKeys
          : {}
    };
    if (
      cleanDelta.users.length === 0 &&
      cleanDelta.adminInvites.length === 0 &&
      Object.keys(cleanDelta.deletedUserKeys).length === 0
    ) {
      return { ok: true, empty: true };
    }

    const deltaSeal = await sealDirectoryPayload(cleanDelta);
    const liveEnvelope = {
      type: 'pag_dir_cloud_v1',
      sentAt: new Date().toISOString(),
      seal: deltaSeal
    };

    // 1. Real-time live broadcast to all open Web & Mobile instances (< 200ms)
    const ntfyPromise = fetchWithTimeout(
      `https://ntfy.sh/${DIR_SYNC_NTFY_TOPIC}`,
      {
        method: 'POST',
        body: JSON.stringify(liveEnvelope)
      },
      4200
    ).catch(() => null);

    // 2. Persistent encrypted Cloud Checkpoint read-merge-write
    const checkpointPromise = (async () => {
      try {
        let baseState = createEmptyCloudDirectoryState();
        const getResp = await fetchWithTimeout(
          DIR_CLOUD_CHECKPOINT_URL,
          { cache: 'no-store' },
          3500
        );
        if (getResp.ok) {
          const existingObj = await getResp.json().catch(() => null);
          const unsealed = await decodeEnvelopeObject(existingObj?.data);
          if (unsealed) baseState = unsealed;
        }
        const { state: merged } = mergeDirectoryCloudPayloads(baseState, cleanDelta);
        await writeDirectoryCloudCheckpoint(merged);
      } catch {}
    })();

    await Promise.all([ntfyPromise, checkpointPromise]);
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

export async function pullDirectoryCloudState({
  includeCheckpoint = true,
  sinceUnixSec = 0,
  fullHistory = false
} = {}) {
  if (isCloudDirectorySyncDisabled() || typeof fetch !== 'function') {
    return { ok: false, state: createEmptyCloudDirectoryState(), maxEventTime: sinceUnixSec };
  }

  let merged = createEmptyCloudDirectoryState();
  let maxEventTime = Number(sinceUnixSec || 0);
  let anySucceeded = false;

  // 1. Persistent Encrypted Cloud Checkpoint
  if (includeCheckpoint) {
    try {
      const resp = await fetchWithTimeout(
        DIR_CLOUD_CHECKPOINT_URL,
        { cache: 'no-store' },
        3500
      );
      if (resp.ok) {
        anySucceeded = true;
        const obj = await resp.json().catch(() => null);
        const decoded = await decodeEnvelopeObject(obj?.data);
        if (decoded) {
          merged = mergeDirectoryCloudPayloads(merged, decoded).state;
        }
      }
    } catch {}
  }

  // 2. Real-Time ntfy.sh Delta Stream
  try {
    const sinceParam =
      !fullHistory && maxEventTime > 0
        ? String(maxEventTime)
        : fullHistory || includeCheckpoint
          ? 'all'
          : '12h';
    const resp = await fetchWithTimeout(
      `https://ntfy.sh/${DIR_SYNC_NTFY_TOPIC}/json?poll=1&since=${encodeURIComponent(sinceParam)}`,
      { cache: 'no-store' },
      4200
    );
    if (resp.ok) {
      anySucceeded = true;
      const rawText = await resp.text();
      const lines = rawText
        .split('\n')
        .map((l) => l.trim())
        .filter(Boolean);
      for (const line of lines) {
        try {
          const ev = JSON.parse(line);
          if (typeof ev.time === 'number' && ev.time >= maxEventTime) {
            maxEventTime = ev.time + 1;
          }
          const delta = await parseDirNtfyEvent(ev);
          if (delta) {
            merged = mergeDirectoryCloudPayloads(merged, delta).state;
          }
        } catch {}
      }
    }
  } catch {}

  return { ok: anySucceeded, state: merged, maxEventTime };
}

export function subscribeDirectoryCloudSse(onDelta) {
  if (
    isCloudDirectorySyncDisabled() ||
    typeof EventSource === 'undefined' ||
    typeof onDelta !== 'function'
  ) {
    return null;
  }
  try {
    const es = new EventSource(`https://ntfy.sh/${DIR_SYNC_NTFY_TOPIC}/sse`);
    es.onmessage = async (msgEv) => {
      try {
        const ev = JSON.parse(msgEv.data || '{}');
        const delta = await parseDirNtfyEvent(ev);
        if (delta) {
          onDelta(delta, ev.time || 0);
        }
      } catch {}
    };
    return es;
  } catch {
    return null;
  }
}
