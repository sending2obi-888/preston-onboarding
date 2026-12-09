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

  // Archive any ephemeral ntfy.sh attachment files permanently into web_app/kb_files/cloud/
  let archivedFiles = 0;
  for (const att of merged.kbAttachments) {
    if (!att?.id || !att.cloudUrl) continue;
    if (att.cloudUrl.includes('ntfy.sh/file/')) {
      try {
        const resp = await fetch(att.cloudUrl);
        if (resp.ok) {
          const ab = await resp.arrayBuffer();
          const buf = Buffer.from(ab);
          if (buf.length > 0 && buf.length <= 15 * 1024 * 1024) {
            fs.mkdirSync(CLOUD_FILES_DIR, { recursive: true });
            const safeName = `${String(att.id).replace(/[^a-zA-Z0-9_-]/g, '')}_${String(
              att.fileName || 'file.bin'
            ).replace(/[^a-zA-Z0-9._-]/g, '_')}`;
            const diskPath = path.join(CLOUD_FILES_DIR, safeName);
            fs.writeFileSync(diskPath, buf);
            att.cloudUrl = `${PAGES_BASE_URL}/kb_files/cloud/${encodeURIComponent(safeName)}`;
            att.staticPath = `kb_files/cloud/${safeName}`;
            archivedFiles += 1;
          }
        }
      } catch {}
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
