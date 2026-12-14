// Preston Automotive Onboarding — Multi-Device Cloud Knowledge Base Sync Engine
// Synchronizes approved Knowledge Base entries, built-in SOP overrides, pending submissions,
// edit suggestions, and file attachments across all browsers, Android phones, user accounts,
// and unauthenticated Guest sessions automatically.

export const KB_SYNC_NTFY_TOPIC = 'pag_kb_sync_7f3a9d2e4b8c105a';
export const KB_FILES_NTFY_TOPIC = 'pag_kb_files_7f3a9d2e4b8c105a';
export const KB_CLOUD_CHECKPOINT_URL =
  'https://api.restful-api.dev/objects/ff808181a2289a8e01a258953c610d65';
export const KB_STATIC_SNAPSHOT_URL =
  'https://sending2obi-888.github.io/preston-onboarding/kb_cloud_snapshot.json';

export function isCloudKbSyncDisabled() {
  if (typeof globalThis !== 'undefined' && globalThis.__PAG_DISABLE_CLOUD_KB_SYNC__) {
    return true;
  }
  if (typeof window === 'undefined' && !(typeof globalThis !== 'undefined' && globalThis.__PAG_ENABLE_CLOUD_KB_SYNC_IN_NODE__)) {
    return true;
  }
  return false;
}

export function createEmptyCloudKbState() {
  return {
    version: 1,
    kbRevision: 1,
    updatedAt: new Date().toISOString(),
    customKbArticles: [],
    kbEditSuggestions: [],
    kbAttachments: [],
    deletedKbArticleIds: {},
    deletedKbAttachmentIds: {},
    announcements: []
  };
}

export function itemTimestamp(item) {
  if (!item || typeof item !== 'object') return '';
  return String(
    item.updatedAt ||
      item.reviewedAt ||
      item.uploadedAt ||
      item.createdAt ||
      ''
  );
}

export function kbStatusRank(status) {
  const s = String(status || '').trim().toLowerCase();
  if (s === 'approved' || s === 'rejected') return 2;
  return 1;
}

function stripLargeBlobsFromArticle(art) {
  if (!art || typeof art !== 'object') return art;
  const copy = { ...art };
  if (Array.isArray(copy.attachments)) {
    copy.attachments = copy.attachments.map((att) => {
      if (!att || typeof att !== 'object') return att;
      const { dataUrl, base64Data, inlineDataUrl, ...meta } = att;
      return meta;
    });
  }
  return copy;
}

function sanitizeAttachmentMetaForManifest(att) {
  if (!att || typeof att !== 'object') return att;
  const { dataUrl, base64Data, inlineDataUrl, ...meta } = att;
  const candidateInline = inlineDataUrl || dataUrl || '';
  // Keep tiny inline backup (< 24 KB) ONLY if no cloudUrl/externalUrl exists yet
  if (!meta.cloudUrl && !meta.externalUrl && !meta.staticPath && candidateInline && candidateInline.length <= 24000) {
    meta.inlineDataUrl = candidateInline;
  }
  return meta;
}

export function mergeKbCloudPayloads(baseInput, incomingInput) {
  const state = {
    version: 1,
    kbRevision: Number(baseInput?.kbRevision || 1),
    updatedAt: String(baseInput?.updatedAt || new Date().toISOString()),
    customKbArticles: Array.isArray(baseInput?.customKbArticles)
      ? [...baseInput.customKbArticles]
      : [],
    kbEditSuggestions: Array.isArray(baseInput?.kbEditSuggestions)
      ? [...baseInput.kbEditSuggestions]
      : [],
    kbAttachments: Array.isArray(baseInput?.kbAttachments)
      ? [...baseInput.kbAttachments]
      : [],
    deletedKbArticleIds:
      baseInput?.deletedKbArticleIds && typeof baseInput.deletedKbArticleIds === 'object'
        ? { ...baseInput.deletedKbArticleIds }
        : {},
    deletedKbAttachmentIds:
      baseInput?.deletedKbAttachmentIds && typeof baseInput.deletedKbAttachmentIds === 'object'
        ? { ...baseInput.deletedKbAttachmentIds }
        : {},
    announcements: Array.isArray(baseInput?.announcements)
      ? [...baseInput.announcements]
      : []
  };

  if (!incomingInput || typeof incomingInput !== 'object') {
    return { changed: false, state };
  }

  let changed = false;

  // 1. Tombstones
  if (incomingInput.deletedKbArticleIds && typeof incomingInput.deletedKbArticleIds === 'object') {
    for (const [id, ts] of Object.entries(incomingInput.deletedKbArticleIds)) {
      const nextTs = String(ts || '');
      const curTs = String(state.deletedKbArticleIds[id] || '');
      if (nextTs && (!curTs || nextTs > curTs)) {
        state.deletedKbArticleIds[id] = nextTs;
        changed = true;
      }
    }
  }

  if (
    incomingInput.deletedKbAttachmentIds &&
    typeof incomingInput.deletedKbAttachmentIds === 'object'
  ) {
    for (const [id, ts] of Object.entries(incomingInput.deletedKbAttachmentIds)) {
      const nextTs = String(ts || '');
      const curTs = String(state.deletedKbAttachmentIds[id] || '');
      if (nextTs && (!curTs || nextTs > curTs)) {
        state.deletedKbAttachmentIds[id] = nextTs;
        changed = true;
      }
    }
  }

  // 2. Attachments
  const attMap = new Map();
  for (const exAtt of state.kbAttachments) {
    if (!exAtt?.id) continue;
    if (state.deletedKbAttachmentIds[exAtt.id]) {
      changed = true;
      continue;
    }
    attMap.set(exAtt.id, sanitizeAttachmentMetaForManifest(exAtt));
  }

  const incomingAtts = Array.isArray(incomingInput.kbAttachments)
    ? [...incomingInput.kbAttachments]
    : [];
  if (Array.isArray(incomingInput.customKbArticles)) {
    for (const art of incomingInput.customKbArticles) {
      if (Array.isArray(art?.attachments)) {
        for (const a of art.attachments) {
          if (a?.id) {
            incomingAtts.push({ ...a, articleId: a.articleId || art.id });
          }
        }
      }
    }
  }

  for (const rawIncAtt of incomingAtts) {
    if (!rawIncAtt?.id) continue;
    if (state.deletedKbAttachmentIds[rawIncAtt.id]) continue;
    const incAtt = sanitizeAttachmentMetaForManifest(rawIncAtt);
    const curAtt = attMap.get(incAtt.id);
    if (!curAtt) {
      attMap.set(incAtt.id, incAtt);
      changed = true;
      continue;
    }
    const curIsFallback = Boolean(curAtt.reconstructedFallback);
    const incIsFallback = Boolean(incAtt.reconstructedFallback);
    let bestCloudUrl = '';
    let isReconstructedFallback = false;

    if (curIsFallback && incAtt.cloudUrl && !incIsFallback) {
      // Real original/re-uploaded attachment supersedes a reconstructed policy fallback
      bestCloudUrl = incAtt.cloudUrl;
      isReconstructedFallback = false;
    } else if (incIsFallback && curAtt.cloudUrl && !curIsFallback) {
      bestCloudUrl = curAtt.cloudUrl;
      isReconstructedFallback = false;
    } else {
      bestCloudUrl =
        // Prefer permanent GitHub Pages URL over temporary ntfy URL when same tier
        (curAtt.cloudUrl && curAtt.cloudUrl.includes('github.io') ? curAtt.cloudUrl : '') ||
        (incAtt.cloudUrl && incAtt.cloudUrl.includes('github.io') ? incAtt.cloudUrl : '') ||
        incAtt.cloudUrl ||
        curAtt.cloudUrl ||
        '';
      isReconstructedFallback = Boolean(
        bestCloudUrl &&
          ((bestCloudUrl === curAtt.cloudUrl && curIsFallback) ||
            (bestCloudUrl === incAtt.cloudUrl && incIsFallback))
      );
    }

    const mergedAtt = {
      ...curAtt,
      ...incAtt,
      cloudUrl: bestCloudUrl,
      externalUrl: incAtt.externalUrl || curAtt.externalUrl || '',
      staticPath:
        bestCloudUrl && bestCloudUrl.includes('github.io')
          ? incAtt.staticPath || curAtt.staticPath || ''
          : ''
    };
    if (isReconstructedFallback) {
      mergedAtt.reconstructedFallback = true;
    } else {
      delete mergedAtt.reconstructedFallback;
    }
    if (mergedAtt.cloudUrl || mergedAtt.externalUrl || mergedAtt.staticPath) {
      delete mergedAtt.inlineDataUrl;
    }
    if (JSON.stringify(mergedAtt) !== JSON.stringify(curAtt)) {
      attMap.set(incAtt.id, mergedAtt);
      changed = true;
    }
  }

  state.kbAttachments = [...attMap.values()].sort((a, b) =>
    String(a.createdAt || '').localeCompare(String(b.createdAt || ''))
  );

  // 3. Custom KB Articles & Built-in KB Overrides
  const artMap = new Map();
  for (const exArt of state.customKbArticles) {
    if (!exArt?.id) continue;
    const delTs = state.deletedKbArticleIds[exArt.id];
    if (delTs && delTs >= itemTimestamp(exArt)) {
      changed = true;
      continue;
    }
    artMap.set(exArt.id, stripLargeBlobsFromArticle(exArt));
  }

  if (Array.isArray(incomingInput.customKbArticles)) {
    for (const rawIncArt of incomingInput.customKbArticles) {
      if (!rawIncArt?.id || !rawIncArt?.title) continue;
      const incArt = stripLargeBlobsFromArticle(rawIncArt);
      const incTs = itemTimestamp(incArt);
      const delTs = state.deletedKbArticleIds[incArt.id];
      if (delTs && (!incTs || delTs >= incTs)) {
        continue;
      }
      if (delTs && incTs > delTs) {
        delete state.deletedKbArticleIds[incArt.id];
        changed = true;
      }

      const curArt = artMap.get(incArt.id);
      if (!curArt) {
        artMap.set(incArt.id, incArt);
        changed = true;
        continue;
      }

      const curRank = kbStatusRank(curArt.status);
      const incRank = kbStatusRank(incArt.status);
      const curTs = itemTimestamp(curArt);

      if (incRank > curRank) {
        artMap.set(incArt.id, incArt);
        changed = true;
      } else if (incRank === curRank && incTs > curTs) {
        artMap.set(incArt.id, incArt);
        changed = true;
      } else if (
        incRank === curRank &&
        incTs === curTs &&
        JSON.stringify(incArt) !== JSON.stringify(curArt)
      ) {
        artMap.set(incArt.id, incArt);
        changed = true;
      }
    }
  }

  state.customKbArticles = [...artMap.values()].sort((a, b) =>
    itemTimestamp(b).localeCompare(itemTimestamp(a))
  );

  // 4. KB Edit Suggestions
  const sugMap = new Map();
  for (const exSug of state.kbEditSuggestions) {
    if (exSug?.id) sugMap.set(exSug.id, exSug);
  }
  if (Array.isArray(incomingInput.kbEditSuggestions)) {
    for (const incSug of incomingInput.kbEditSuggestions) {
      if (!incSug?.id) continue;
      const curSug = sugMap.get(incSug.id);
      if (!curSug) {
        sugMap.set(incSug.id, incSug);
        changed = true;
        continue;
      }
      const curRank = kbStatusRank(curSug.status);
      const incRank = kbStatusRank(incSug.status);
      const curTs = itemTimestamp(curSug);
      const incTs = itemTimestamp(incSug);
      if (incRank > curRank || (incRank === curRank && incTs > curTs)) {
        sugMap.set(incSug.id, incSug);
        changed = true;
      }
    }
  }
  state.kbEditSuggestions = [...sugMap.values()].sort((a, b) =>
    itemTimestamp(b).localeCompare(itemTimestamp(a))
  );

  // 5. Announcements
  const annMap = new Map();
  for (const exAnn of state.announcements) {
    if (exAnn?.id) annMap.set(exAnn.id, exAnn);
  }
  if (Array.isArray(incomingInput.announcements)) {
    for (const incAnn of incomingInput.announcements) {
      if (!incAnn?.id || !incAnn?.title) continue;
      const curAnn = annMap.get(incAnn.id);
      if (!curAnn || itemTimestamp(incAnn) > itemTimestamp(curAnn)) {
        annMap.set(incAnn.id, incAnn);
        changed = true;
      }
    }
  }
  state.announcements = [...annMap.values()].sort((a, b) =>
    itemTimestamp(b).localeCompare(itemTimestamp(a))
  );

  if (changed) {
    state.kbRevision = Math.max(
      Number(state.kbRevision || 1) + 1,
      Number(incomingInput.kbRevision || 1)
    );
    state.updatedAt = new Date().toISOString();
  }

  return { changed, state };
}

export function dataUrlToBytes(dataUrl) {
  const str = String(dataUrl || '').trim();
  if (!str) return null;
  let mimeType = 'application/octet-stream';
  let b64 = str;
  if (str.startsWith('data:')) {
    const commaIdx = str.indexOf(',');
    if (commaIdx < 0) return null;
    const header = str.slice(5, commaIdx);
    const semiIdx = header.indexOf(';');
    mimeType = (semiIdx >= 0 ? header.slice(0, semiIdx) : header) || mimeType;
    b64 = str.slice(commaIdx + 1);
  }
  b64 = b64.replace(/\s+/g, '');
  if (!b64) return null;

  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return { mimeType, bytes: new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength) };
  }
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return { mimeType, bytes };
}

export function bytesToDataUrl(bytes, mimeType = 'application/octet-stream') {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let b64 = '';
  if (typeof Buffer !== 'undefined') {
    b64 = Buffer.from(u8).toString('base64');
  } else {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < u8.length; i += chunkSize) {
      binary += String.fromCharCode(...u8.subarray(i, i + chunkSize));
    }
    b64 = btoa(binary);
  }
  return `data:${mimeType || 'application/octet-stream'};base64,${b64}`;
}

export const KB_MAX_SINGLE_UPLOAD_BYTES = 1_600_000;
export const KB_CHUNK_SIZE_BYTES = 1_450_000;

async function putBinaryToNtfyFiles(safeName, contentType, bodyBytes) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const resp = await fetch(`https://ntfy.sh/${KB_FILES_NTFY_TOPIC}`, {
        method: 'PUT',
        headers: {
          Filename: safeName,
          'Content-Type': contentType || 'application/octet-stream'
        },
        body: bodyBytes
      });
      if (resp.ok) {
        const data = await resp.json().catch(() => ({}));
        const url = String(data?.attachment?.url || '');
        if (url) return url;
      }
    } catch {}
  }
  return '';
}

export async function uploadAttachmentBlobToCloud({ id, fileName, mimeType, dataUrl }) {
  if (isCloudKbSyncDisabled() || typeof fetch !== 'function') return '';
  const parsed = dataUrlToBytes(dataUrl);
  if (!parsed || !parsed.bytes.length) return '';
  const safeId = String(id || 'att').replace(/[^a-zA-Z0-9_-]/g, '');
  const safeBaseName = String(fileName || 'file.bin').replace(/[^a-zA-Z0-9._-]/g, '_');
  const resolvedMime = mimeType || parsed.mimeType || 'application/octet-stream';

  // Single-request fast path for <= 1.6 MB (safely below ntfy.sh's 2.0 MB single-attachment limit)
  if (parsed.bytes.length <= KB_MAX_SINGLE_UPLOAD_BYTES) {
    return putBinaryToNtfyFiles(`${safeId}_${safeBaseName}`, resolvedMime, parsed.bytes);
  }

  // Multi-part chunked upload for > 1.6 MB files (e.g. 4.23 MB operational policy PDFs up to 25 MB+)
  try {
    const totalBytes = parsed.bytes.length;
    const totalChunks = Math.ceil(totalBytes / KB_CHUNK_SIZE_BYTES);
    const chunkUrls = [];
    for (let i = 0; i < totalChunks; i++) {
      const start = i * KB_CHUNK_SIZE_BYTES;
      const end = Math.min(start + KB_CHUNK_SIZE_BYTES, totalBytes);
      const slice = parsed.bytes.subarray(start, end);
      const chunkUrl = await putBinaryToNtfyFiles(
        `${safeId}_part${i + 1}of${totalChunks}.bin`,
        'application/octet-stream',
        slice
      );
      if (!chunkUrl) return '';
      chunkUrls.push(chunkUrl);
    }

    const manifestJson = JSON.stringify({
      type: 'pag_kb_chunked_file_v1',
      version: 1,
      id: String(id || ''),
      fileName: String(fileName || 'attachment.bin'),
      mimeType: resolvedMime,
      totalBytes,
      chunks: chunkUrls
    });
    const manifestBytes =
      typeof Buffer !== 'undefined'
        ? new Uint8Array(Buffer.from(manifestJson, 'utf8'))
        : new TextEncoder().encode(manifestJson);
    return putBinaryToNtfyFiles(
      `${safeId}_chunk_manifest.json`,
      'application/json',
      manifestBytes
    );
  } catch {
    return '';
  }
}

export async function fetchAttachmentDataUrlFromCloudUrl(cloudUrl, fallbackMimeType = 'application/octet-stream') {
  if (!cloudUrl || isCloudKbSyncDisabled() || typeof fetch !== 'function') return '';
  try {
    const resp = await fetch(cloudUrl, { cache: 'no-store' });
    if (!resp.ok) return '';
    const contentType = resp.headers.get('content-type') || fallbackMimeType;
    const ab = await resp.arrayBuffer();
    let u8 = new Uint8Array(ab);
    let finalMime = fallbackMimeType || contentType;

    // Transparently reassemble multi-part chunked attachments (pag_kb_chunked_file_v1)
    if (u8.length > 0 && u8.length < 65536 && u8[0] === 0x7b) {
      try {
        const text =
          typeof Buffer !== 'undefined'
            ? Buffer.from(u8).toString('utf8')
            : new TextDecoder().decode(u8);
        const maybeManifest = JSON.parse(text);
        if (
          maybeManifest &&
          maybeManifest.type === 'pag_kb_chunked_file_v1' &&
          Array.isArray(maybeManifest.chunks) &&
          maybeManifest.chunks.length > 0
        ) {
          const chunkArrays = [];
          let totalLen = 0;
          for (const chunkUrl of maybeManifest.chunks) {
            const cResp = await fetch(String(chunkUrl || ''), { cache: 'no-store' });
            if (!cResp.ok) return '';
            const cBytes = new Uint8Array(await cResp.arrayBuffer());
            chunkArrays.push(cBytes);
            totalLen += cBytes.length;
          }
          const combined = new Uint8Array(totalLen);
          let offset = 0;
          for (const arr of chunkArrays) {
            combined.set(arr, offset);
            offset += arr.length;
          }
          u8 = combined;
          if (maybeManifest.mimeType) finalMime = maybeManifest.mimeType;
        }
      } catch {
        // Not a chunk manifest; return u8 directly
      }
    }

    if (!u8.length) return '';
    return bytesToDataUrl(u8, finalMime);
  } catch {
    return '';
  }
}

async function parseNtfyEventEnvelope(ev) {
  if (!ev || ev.event !== 'message') return null;
  try {
    if (ev.attachment?.url) {
      const attResp = await fetch(ev.attachment.url, { cache: 'no-store' });
      if (!attResp.ok) return null;
      const obj = await attResp.json();
      if (obj && obj.type === 'pag_kb_cloud_delta') return obj;
      return null;
    }
    if (typeof ev.message === 'string' && ev.message.trim().startsWith('{')) {
      const obj = JSON.parse(ev.message);
      if (obj && obj.type === 'pag_kb_cloud_delta') return obj;
    }
  } catch {
    return null;
  }
  return null;
}

export async function publishKbCloudDelta(delta, { resolveAttachmentDataUrl } = {}) {
  if (isCloudKbSyncDisabled() || typeof fetch !== 'function') {
    return { ok: false, skipped: true };
  }

  try {
    const preparedAttachments = [];
    if (Array.isArray(delta?.kbAttachments)) {
      for (const rawAtt of delta.kbAttachments) {
        if (!rawAtt?.id) continue;
        const copy = { ...rawAtt };
        let dataUrl = copy.dataUrl || copy.inlineDataUrl || '';
        if (!dataUrl && typeof resolveAttachmentDataUrl === 'function') {
          dataUrl = (await resolveAttachmentDataUrl(copy.id).catch(() => '')) || '';
        }
        if (!copy.cloudUrl && !copy.externalUrl && dataUrl) {
          const uploadedUrl = await uploadAttachmentBlobToCloud({
            id: copy.id,
            fileName: copy.fileName,
            mimeType: copy.mimeType,
            dataUrl
          });
          if (uploadedUrl) {
            copy.cloudUrl = uploadedUrl;
          }
        }
        preparedAttachments.push(sanitizeAttachmentMetaForManifest(copy));
      }
    }

    const envelope = {
      type: 'pag_kb_cloud_delta',
      sentAt: new Date().toISOString(),
      customKbArticles: Array.isArray(delta?.customKbArticles)
        ? delta.customKbArticles.map(stripLargeBlobsFromArticle)
        : [],
      kbEditSuggestions: Array.isArray(delta?.kbEditSuggestions)
        ? delta.kbEditSuggestions
        : [],
      kbAttachments: preparedAttachments,
      deletedKbArticleIds:
        delta?.deletedKbArticleIds && typeof delta.deletedKbArticleIds === 'object'
          ? delta.deletedKbArticleIds
          : {},
      deletedKbAttachmentIds:
        delta?.deletedKbAttachmentIds && typeof delta.deletedKbAttachmentIds === 'object'
          ? delta.deletedKbAttachmentIds
          : {},
      announcements: Array.isArray(delta?.announcements) ? delta.announcements : []
    };

    // 1. Broadcast immediately on ntfy.sh live event bus (< 200ms delivery to all open clients)
    const ntfyPromise = fetch(`https://ntfy.sh/${KB_SYNC_NTFY_TOPIC}`, {
      method: 'POST',
      body: JSON.stringify(envelope)
    }).catch(() => null);

    // 2. Update persistent Layer 2 Cloud Checkpoint (read-merge-write)
    const checkpointPromise = (async () => {
      try {
        let baseData = createEmptyCloudKbState();
        const getResp = await fetch(KB_CLOUD_CHECKPOINT_URL, { cache: 'no-store' });
        if (getResp.ok) {
          const existingObj = await getResp.json().catch(() => null);
          if (existingObj?.data && typeof existingObj.data === 'object') {
            baseData = existingObj.data;
          }
        }
        const { state: merged } = mergeKbCloudPayloads(baseData, envelope);
        await fetch(KB_CLOUD_CHECKPOINT_URL, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: 'preston-onboarding-kb-cloud-v1',
            data: merged
          })
        });
      } catch {
        // Non-fatal; ntfy + GitHub Pages snapshot still cover sync
      }
    })();

    await Promise.all([ntfyPromise, checkpointPromise]);
    return { ok: true, kbAttachments: preparedAttachments };
  } catch {
    return { ok: false };
  }
}

export async function pullKbCloudState({
  includeSnapshot = false,
  includeCheckpoint = false,
  sinceUnixSec = 0,
  snapshotUrlOverride = ''
} = {}) {
  if (isCloudKbSyncDisabled() || typeof fetch !== 'function') {
    return { ok: false, state: createEmptyCloudKbState(), maxEventTime: sinceUnixSec };
  }

  let merged = createEmptyCloudKbState();
  let maxEventTime = Number(sinceUnixSec || 0);
  let anySucceeded = false;

  // 1. Static GitHub Pages Snapshot (permanent repository-backed baseline)
  if (includeSnapshot) {
    const snapUrl =
      snapshotUrlOverride ||
      (typeof window !== 'undefined'
        ? `./kb_cloud_snapshot.json?t=${Math.floor(Date.now() / 30000)}`
        : `${KB_STATIC_SNAPSHOT_URL}?t=${Math.floor(Date.now() / 30000)}`);
    try {
      const resp = await fetch(snapUrl, { cache: 'no-store' });
      if (resp.ok) {
        const snap = await resp.json().catch(() => null);
        if (snap && typeof snap === 'object') {
          merged = mergeKbCloudPayloads(merged, snap).state;
          anySucceeded = true;
        }
      }
    } catch {}
  }

  // 2. Layer 2 Persistent Cloud Checkpoint (queried on initial boot / manual sync only)
  if (includeCheckpoint) {
    try {
      const resp = await fetch(KB_CLOUD_CHECKPOINT_URL, { cache: 'no-store' });
      if (resp.ok) {
        const obj = await resp.json().catch(() => null);
        if (obj?.data && typeof obj.data === 'object') {
          merged = mergeKbCloudPayloads(merged, obj.data).state;
          anySucceeded = true;
        }
      }
    } catch {}
  }

  // 3. Layer 1 Real-Time ntfy.sh Delta Stream
  try {
    const sinceParam = maxEventTime > 0 ? String(maxEventTime) : '12h';
    const resp = await fetch(
      `https://ntfy.sh/${KB_SYNC_NTFY_TOPIC}/json?poll=1&since=${encodeURIComponent(sinceParam)}`,
      { cache: 'no-store' }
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
          const delta = await parseNtfyEventEnvelope(ev);
          if (delta) {
            merged = mergeKbCloudPayloads(merged, delta).state;
          }
        } catch {}
      }
    }
  } catch {}

  return { ok: anySucceeded, state: merged, maxEventTime };
}

export function subscribeKbCloudSse(onDelta) {
  if (
    isCloudKbSyncDisabled() ||
    typeof EventSource === 'undefined' ||
    typeof onDelta !== 'function'
  ) {
    return null;
  }
  try {
    const es = new EventSource(`https://ntfy.sh/${KB_SYNC_NTFY_TOPIC}/sse`);
    es.onmessage = async (msgEv) => {
      try {
        const ev = JSON.parse(msgEv.data || '{}');
        const delta = await parseNtfyEventEnvelope(ev);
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
