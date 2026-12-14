#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  KB_CLOUD_CHECKPOINT_URL,
  createEmptyCloudKbState,
  mergeKbCloudPayloads,
  pullKbCloudState
} from '../web_app/engine/cloud_kb_sync.mjs';

globalThis.__PAG_ENABLE_CLOUD_KB_SYNC_IN_NODE__ = true;

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const SNAPSHOT_FILE = path.join(PROJECT_ROOT, 'web_app', 'kb_cloud_snapshot.json');
const CLOUD_FILES_DIR = path.join(PROJECT_ROOT, 'web_app', 'kb_files', 'cloud');
const PAGES_BASE_URL = 'https://sending2obi-888.github.io/preston-onboarding';

function canonicalFingerprint(stateObj) {
  return JSON.stringify({
    customKbArticles: stateObj.customKbArticles || [],
    kbEditSuggestions: stateObj.kbEditSuggestions || [],
    kbAttachments: stateObj.kbAttachments || [],
    deletedKbArticleIds: stateObj.deletedKbArticleIds || {},
    deletedKbAttachmentIds: stateObj.deletedKbAttachmentIds || {},
    announcements: stateObj.announcements || []
  });
}

async function run() {
  let localSnap = createEmptyCloudKbState();
  if (fs.existsSync(SNAPSHOT_FILE)) {
    try {
      localSnap = JSON.parse(fs.readFileSync(SNAPSHOT_FILE, 'utf8'));
    } catch {
      localSnap = createEmptyCloudKbState();
    }
  }
  const beforeFp = canonicalFingerprint(localSnap);

  const pulled = await pullKbCloudState({
    includeSnapshot: false,
    includeCheckpoint: true,
    sinceUnixSec: 0
  });

  let { state: merged } = mergeKbCloudPayloads(localSnap, pulled.state);

  // Archive any ephemeral ntfy.sh attachment files (including >2MB multi-part chunked manifests) permanently into web_app/kb_files/cloud/
  let archivedFiles = 0;
  for (const att of merged.kbAttachments) {
    if (!att?.id || !att.cloudUrl) continue;
    if (att.cloudUrl.includes('ntfy.sh/file/')) {
      try {
        const resp = await fetch(att.cloudUrl);
        if (resp.ok) {
          const ab = await resp.arrayBuffer();
          let buf = Buffer.from(ab);
          // Detect multi-part chunked attachment manifest (pag_kb_chunked_file_v1) for >2MB files
          if (buf.length > 0 && buf.length < 65536 && buf[0] === 0x7b) {
            try {
              const maybeManifest = JSON.parse(buf.toString('utf8'));
              if (
                maybeManifest &&
                maybeManifest.type === 'pag_kb_chunked_file_v1' &&
                Array.isArray(maybeManifest.chunks) &&
                maybeManifest.chunks.length > 0
              ) {
                const partBuffers = [];
                let allPartsOk = true;
                for (const chunkUrl of maybeManifest.chunks) {
                  const cResp = await fetch(String(chunkUrl || ''));
                  if (!cResp.ok) {
                    allPartsOk = false;
                    break;
                  }
                  partBuffers.push(Buffer.from(await cResp.arrayBuffer()));
                }
                if (allPartsOk && partBuffers.length === maybeManifest.chunks.length) {
                  buf = Buffer.concat(partBuffers);
                } else {
                  buf = Buffer.alloc(0);
                }
              }
            } catch {
              // Raw file starting with '{' (e.g. .json attachment) — keep buf as-is
            }
          }

          if (buf.length > 0 && buf.length <= 25 * 1024 * 1024) {
            fs.mkdirSync(CLOUD_FILES_DIR, { recursive: true });
            const safeName = `${String(att.id).replace(/[^a-zA-Z0-9_-]/g, '')}_${String(
              att.fileName || 'file.bin'
            ).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
            const diskPath = path.join(CLOUD_FILES_DIR, safeName);
            fs.writeFileSync(diskPath, buf);
            att.cloudUrl = `${PAGES_BASE_URL}/kb_files/cloud/${encodeURIComponent(safeName)}`;
            att.staticPath = `kb_files/cloud/${safeName}`;
            att.sizeBytes = buf.length;
            delete att.reconstructedFallback;
            archivedFiles += 1;
          }
        }
      } catch {}
    }
  }

  // Ensure embedded article.attachments[] always mirror the permanent GitHub Pages cloudUrl & staticPath
  const byAttId = new Map((merged.kbAttachments || []).map((a) => [a.id, a]));
  for (const art of merged.customKbArticles || []) {
    if (!Array.isArray(art?.attachments)) continue;
    for (const emb of art.attachments) {
      const canonical = emb?.id ? byAttId.get(emb.id) : null;
      if (canonical?.cloudUrl) {
        emb.cloudUrl = canonical.cloudUrl;
        if (canonical.staticPath) emb.staticPath = canonical.staticPath;
        if (canonical.reconstructedFallback) {
          emb.reconstructedFallback = true;
        } else {
          delete emb.reconstructedFallback;
        }
      }
    }
  }

  const afterFp = canonicalFingerprint(merged);
  if (beforeFp === afterFp && archivedFiles === 0) {
    console.log('[Cloud KB Persist] Snapshot is already up to date.');
    return;
  }

  merged.kbRevision = Math.max(Number(localSnap.kbRevision || 1) + 1, Number(merged.kbRevision || 1));
  merged.updatedAt = new Date().toISOString();
  fs.writeFileSync(SNAPSHOT_FILE, `${JSON.stringify(merged, null, 2)}\n`, 'utf8');
  console.log(
    `[Cloud KB Persist] Updated kb_cloud_snapshot.json (rev ${merged.kbRevision}, ${merged.customKbArticles.length} custom KB records, ${archivedFiles} newly archived files).`
  );

  // Sync updated permanent GitHub Pages file URLs back to Layer 2 Checkpoint
  if (archivedFiles > 0) {
    try {
      await fetch(KB_CLOUD_CHECKPOINT_URL, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: 'preston-onboarding-kb-cloud-v1',
          data: merged
        })
      });
    } catch {}
  }
}

run().catch((err) => {
  console.error('[Cloud KB Persist] Error:', err?.message || err);
  process.exit(1);
});
