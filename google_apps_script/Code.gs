/**
 * Preston Automotive Onboarding — Multi-Device Cloud Knowledge Base Sync Hub
 *
 * Stores shared Knowledge Base articles, built-in SOP overrides, pending KB submissions,
 * KB edit suggestions, announcements, and KB binary file attachments inside Google Drive
 * ("Preston Onboarding/pag_kb_cloud_sync.json" + "Preston Onboarding/KB Cloud Attachments/").
 *
 * Deployed as a Web App (Execute as: Me, Who has access: Anyone) so ALL users —
 * whether logged in (Admin, Manager, Employee) or Guest (not logged in) across
 * Web Browsers and Android phones — automatically see and sync the latest Knowledge Base.
 */

var PRESTON_DRIVE_FOLDER_ID = '1iTCV5aoWod7ShtBuDmskV1f8OtJA_lwV';
var PRESTON_DRIVE_FOLDER_NAME = 'Preston Onboarding';
var KB_CLOUD_DB_FILENAME = 'pag_kb_cloud_sync.json';
var KB_ATTACHMENTS_FOLDER_NAME = 'KB Cloud Attachments';

function jsonOutput(payload) {
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateAppFolder() {
  try {
    if (PRESTON_DRIVE_FOLDER_ID) {
      var byId = DriveApp.getFolderById(PRESTON_DRIVE_FOLDER_ID);
      if (byId && !byId.isTrashed()) return byId;
    }
  } catch (err) {}

  var iter = DriveApp.getFoldersByName(PRESTON_DRIVE_FOLDER_NAME);
  while (iter.hasNext()) {
    var f = iter.next();
    if (!f.isTrashed()) return f;
  }
  return DriveApp.createFolder(PRESTON_DRIVE_FOLDER_NAME);
}

function getOrCreateAttachmentsFolder(appFolder) {
  var iter = appFolder.getFoldersByName(KB_ATTACHMENTS_FOLDER_NAME);
  while (iter.hasNext()) {
    var f = iter.next();
    if (!f.isTrashed()) return f;
  }
  return appFolder.createFolder(KB_ATTACHMENTS_FOLDER_NAME);
}

function createEmptyState() {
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

function findDbFile(appFolder) {
  var iter = appFolder.getFilesByName(KB_CLOUD_DB_FILENAME);
  var best = null;
  var bestTime = 0;
  while (iter.hasNext()) {
    var f = iter.next();
    if (f.isTrashed()) continue;
    var t = f.getLastUpdated() ? f.getLastUpdated().getTime() : 0;
    if (!best || t > bestTime) {
      best = f;
      bestTime = t;
    }
  }
  return best;
}

function loadCloudState(appFolder) {
  var file = findDbFile(appFolder);
  if (!file) {
    return { file: null, state: createEmptyState() };
  }
  try {
    var raw = file.getBlob().getDataAsString('UTF-8');
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { file: file, state: createEmptyState() };
    }
    if (!Array.isArray(parsed.customKbArticles)) parsed.customKbArticles = [];
    if (!Array.isArray(parsed.kbEditSuggestions)) parsed.kbEditSuggestions = [];
    if (!Array.isArray(parsed.kbAttachments)) parsed.kbAttachments = [];
    if (!parsed.deletedKbArticleIds || typeof parsed.deletedKbArticleIds !== 'object') {
      parsed.deletedKbArticleIds = {};
    }
    if (!parsed.deletedKbAttachmentIds || typeof parsed.deletedKbAttachmentIds !== 'object') {
      parsed.deletedKbAttachmentIds = {};
    }
    if (!Array.isArray(parsed.announcements)) parsed.announcements = [];
    parsed.kbRevision = Number(parsed.kbRevision || 1);
    return { file: file, state: parsed };
  } catch (err) {
    return { file: file, state: createEmptyState() };
  }
}

function saveCloudState(appFolder, existingFile, state) {
  state.kbRevision = Number(state.kbRevision || 0) + 1;
  state.updatedAt = new Date().toISOString();
  var serialized = JSON.stringify(state);
  if (existingFile) {
    existingFile.setContent(serialized);
    return existingFile;
  }
  return appFolder.createFile(KB_CLOUD_DB_FILENAME, serialized, MimeType.PLAIN_TEXT);
}

function itemTimestamp(item) {
  if (!item || typeof item !== 'object') return '';
  return String(
    item.updatedAt ||
    item.reviewedAt ||
    item.uploadedAt ||
    item.createdAt ||
    ''
  );
}

function statusRank(status) {
  var s = String(status || '').toLowerCase();
  if (s === 'approved' || s === 'rejected') return 2;
  return 1;
}

function parseDataUrl(rawDataUrl, fallbackMime) {
  var str = String(rawDataUrl || '').trim();
  if (!str) return null;
  var mime = String(fallbackMime || 'application/octet-stream');
  var b64 = str;
  if (str.indexOf('data:') === 0) {
    var commaIdx = str.indexOf(',');
    if (commaIdx < 0) return null;
    var header = str.substring(5, commaIdx);
    var semiIdx = header.indexOf(';');
    if (semiIdx >= 0) {
      mime = header.substring(0, semiIdx) || mime;
    } else if (header) {
      mime = header;
    }
    b64 = str.substring(commaIdx + 1);
  }
  b64 = b64.replace(/\s+/g, '');
  if (!b64) return null;
  return { mimeType: mime, base64: b64 };
}

function storeAttachmentInDrive(attFolder, incAtt) {
  var rawSource = incAtt.dataUrl || incAtt.base64Data || '';
  var parsed = parseDataUrl(rawSource, incAtt.mimeType);
  if (!parsed) return null;
  var bytes = Utilities.base64Decode(parsed.base64);
  var cleanName = String(incAtt.fileName || 'attachment.bin').replace(/[\\/:*?"<>|]+/g, '_');
  var driveName = String(incAtt.id || ('att-' + new Date().getTime())) + '_' + cleanName;
  var blob = Utilities.newBlob(bytes, parsed.mimeType, driveName);
  var created = attFolder.createFile(blob);
  return {
    id: String(incAtt.id),
    articleId: String(incAtt.articleId || ''),
    fileName: String(incAtt.fileName || cleanName),
    mimeType: parsed.mimeType,
    sizeBytes: Number(incAtt.sizeBytes || bytes.length || 0),
    driveFileId: created.getId(),
    uploadedByUserId: String(incAtt.uploadedByUserId || ''),
    uploadedByName: String(incAtt.uploadedByName || 'Preston Team'),
    createdAt: String(incAtt.createdAt || new Date().toISOString())
  };
}

function stripAttachmentBlobsFromArticle(article) {
  if (!article || typeof article !== 'object') return article;
  var copy = {};
  var keys = Object.keys(article);
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (k === 'attachments' && Array.isArray(article.attachments)) {
      copy.attachments = article.attachments.map(function (a) {
        if (!a || typeof a !== 'object') return a;
        var ac = {};
        var ak = Object.keys(a);
        for (var j = 0; j < ak.length; j++) {
          if (ak[j] !== 'dataUrl' && ak[j] !== 'base64Data') {
            ac[ak[j]] = a[ak[j]];
          }
        }
        return ac;
      });
    } else {
      copy[k] = article[k];
    }
  }
  return copy;
}

function mergeIncomingIntoState(state, incoming, appFolder) {
  var changed = false;
  var attFolder = null;

  // 1. Merge tombstone maps
  if (incoming.deletedKbArticleIds && typeof incoming.deletedKbArticleIds === 'object') {
    var delArtKeys = Object.keys(incoming.deletedKbArticleIds);
    for (var d1 = 0; d1 < delArtKeys.length; d1++) {
      var aid = delArtKeys[d1];
      var incomingDelTs = String(incoming.deletedKbArticleIds[aid] || '');
      var curDelTs = String(state.deletedKbArticleIds[aid] || '');
      if (incomingDelTs && (!curDelTs || incomingDelTs > curDelTs)) {
        state.deletedKbArticleIds[aid] = incomingDelTs;
        changed = true;
      }
    }
  }

  if (incoming.deletedKbAttachmentIds && typeof incoming.deletedKbAttachmentIds === 'object') {
    var delAttKeys = Object.keys(incoming.deletedKbAttachmentIds);
    for (var d2 = 0; d2 < delAttKeys.length; d2++) {
      var attId = delAttKeys[d2];
      var incAttDelTs = String(incoming.deletedKbAttachmentIds[attId] || '');
      var curAttDelTs = String(state.deletedKbAttachmentIds[attId] || '');
      if (incAttDelTs && (!curAttDelTs || incAttDelTs > curAttDelTs)) {
        state.deletedKbAttachmentIds[attId] = incAttDelTs;
        changed = true;
      }
    }
  }

  // 2. Merge KB Attachments (upload binary blobs to Drive if provided)
  var attMap = {};
  for (var a0 = 0; a0 < state.kbAttachments.length; a0++) {
    var exAtt = state.kbAttachments[a0];
    if (exAtt && exAtt.id && !state.deletedKbAttachmentIds[exAtt.id]) {
      attMap[exAtt.id] = exAtt;
    } else if (exAtt && state.deletedKbAttachmentIds[exAtt.id]) {
      changed = true;
    }
  }

  var incomingAttachments = Array.isArray(incoming.kbAttachments) ? incoming.kbAttachments.slice() : [];
  if (Array.isArray(incoming.customKbArticles)) {
    for (var ca = 0; ca < incoming.customKbArticles.length; ca++) {
      var artWithAtt = incoming.customKbArticles[ca];
      if (artWithAtt && Array.isArray(artWithAtt.attachments)) {
        for (var caa = 0; caa < artWithAtt.attachments.length; caa++) {
          var inlineAtt = artWithAtt.attachments[caa];
          if (inlineAtt && inlineAtt.id) {
            if (!inlineAtt.articleId && artWithAtt.id) inlineAtt.articleId = artWithAtt.id;
            incomingAttachments.push(inlineAtt);
          }
        }
      }
    }
  }

  for (var ia = 0; ia < incomingAttachments.length; ia++) {
    var incAtt = incomingAttachments[ia];
    if (!incAtt || !incAtt.id) continue;
    if (state.deletedKbAttachmentIds[incAtt.id]) continue;

    var curAtt = attMap[incAtt.id];
    if (curAtt && curAtt.driveFileId) {
      if (!curAtt.articleId && incAtt.articleId) {
        curAtt.articleId = String(incAtt.articleId);
        changed = true;
      }
      continue;
    }

    if (incAtt.dataUrl || incAtt.base64Data) {
      try {
        if (!attFolder) attFolder = getOrCreateAttachmentsFolder(appFolder);
        var storedMeta = storeAttachmentInDrive(attFolder, incAtt);
        if (storedMeta) {
          attMap[storedMeta.id] = storedMeta;
          changed = true;
          continue;
        }
      } catch (uploadErr) {}
    }

    if (!curAtt) {
      attMap[incAtt.id] = {
        id: String(incAtt.id),
        articleId: String(incAtt.articleId || ''),
        fileName: String(incAtt.fileName || 'Attachment'),
        mimeType: String(incAtt.mimeType || 'application/octet-stream'),
        sizeBytes: Number(incAtt.sizeBytes || 0),
        driveFileId: String(incAtt.driveFileId || ''),
        externalUrl: String(incAtt.externalUrl || ''),
        builtInPath: String(incAtt.builtInPath || ''),
        uploadedByUserId: String(incAtt.uploadedByUserId || ''),
        uploadedByName: String(incAtt.uploadedByName || 'Preston Team'),
        createdAt: String(incAtt.createdAt || new Date().toISOString())
      };
      changed = true;
    }
  }

  var nextAttList = [];
  var attMapKeys = Object.keys(attMap);
  for (var akIdx = 0; akIdx < attMapKeys.length; akIdx++) {
    var kAtt = attMap[attMapKeys[akIdx]];
    if (kAtt && !state.deletedKbAttachmentIds[kAtt.id]) {
      nextAttList.push(kAtt);
    }
  }
  nextAttList.sort(function (x, y) {
    return String(x.createdAt || '').localeCompare(String(y.createdAt || ''));
  });
  state.kbAttachments = nextAttList;

  // 3. Merge Custom KB Articles & Built-in KB Overrides
  var artMap = {};
  for (var i = 0; i < state.customKbArticles.length; i++) {
    var exArt = state.customKbArticles[i];
    if (!exArt || !exArt.id) continue;
    var delTs = state.deletedKbArticleIds[exArt.id];
    if (delTs && delTs >= itemTimestamp(exArt)) {
      changed = true;
      continue;
    }
    artMap[exArt.id] = stripAttachmentBlobsFromArticle(exArt);
  }

  if (Array.isArray(incoming.customKbArticles)) {
    for (var j = 0; j < incoming.customKbArticles.length; j++) {
      var rawInc = incoming.customKbArticles[j];
      if (!rawInc || !rawInc.id || !rawInc.title) continue;
      var incArt = stripAttachmentBlobsFromArticle(rawInc);
      var incTs = itemTimestamp(incArt);
      var delArtTs = state.deletedKbArticleIds[incArt.id];
      if (delArtTs && (!incTs || delArtTs >= incTs)) {
        continue;
      }
      if (delArtTs && incTs > delArtTs) {
        delete state.deletedKbArticleIds[incArt.id];
      }

      var curArt = artMap[incArt.id];
      if (!curArt) {
        artMap[incArt.id] = incArt;
        changed = true;
        continue;
      }

      var curRank = statusRank(curArt.status);
      var incRank = statusRank(incArt.status);
      var curTs = itemTimestamp(curArt);

      if (incRank > curRank) {
        artMap[incArt.id] = incArt;
        changed = true;
      } else if (incRank === curRank && incTs > curTs) {
        artMap[incArt.id] = incArt;
        changed = true;
      } else if (incRank === curRank && incTs === curTs && JSON.stringify(incArt) !== JSON.stringify(curArt)) {
        artMap[incArt.id] = incArt;
        changed = true;
      }
    }
  }

  var nextArtList = [];
  var artKeys = Object.keys(artMap);
  for (var m = 0; m < artKeys.length; m++) {
    nextArtList.push(artMap[artKeys[m]]);
  }
  nextArtList.sort(function (a, b) {
    return itemTimestamp(b).localeCompare(itemTimestamp(a));
  });
  state.customKbArticles = nextArtList;

  // 4. Merge KB Edit Suggestions
  var sugMap = {};
  for (var s0 = 0; s0 < state.kbEditSuggestions.length; s0++) {
    var exSug = state.kbEditSuggestions[s0];
    if (exSug && exSug.id) sugMap[exSug.id] = exSug;
  }
  if (Array.isArray(incoming.kbEditSuggestions)) {
    for (var s1 = 0; s1 < incoming.kbEditSuggestions.length; s1++) {
      var incSug = incoming.kbEditSuggestions[s1];
      if (!incSug || !incSug.id) continue;
      var curSug = sugMap[incSug.id];
      if (!curSug) {
        sugMap[incSug.id] = incSug;
        changed = true;
        continue;
      }
      var curSugRank = statusRank(curSug.status);
      var incSugRank = statusRank(incSug.status);
      var curSugTs = itemTimestamp(curSug);
      var incSugTs = itemTimestamp(incSug);
      if (incSugRank > curSugRank || (incSugRank === curSugRank && incSugTs > curSugTs)) {
        sugMap[incSug.id] = incSug;
        changed = true;
      }
    }
  }
  var nextSugList = [];
  var sugKeys = Object.keys(sugMap);
  for (var sk = 0; sk < sugKeys.length; sk++) {
    nextSugList.push(sugMap[sugKeys[sk]]);
  }
  nextSugList.sort(function (a, b) {
    return itemTimestamp(b).localeCompare(itemTimestamp(a));
  });
  state.kbEditSuggestions = nextSugList;

  // 5. Merge Announcements
  var annMap = {};
  for (var n0 = 0; n0 < state.announcements.length; n0++) {
    var exAnn = state.announcements[n0];
    if (exAnn && exAnn.id) annMap[exAnn.id] = exAnn;
  }
  if (Array.isArray(incoming.announcements)) {
    for (var n1 = 0; n1 < incoming.announcements.length; n1++) {
      var incAnn = incoming.announcements[n1];
      if (!incAnn || !incAnn.id || !incAnn.title) continue;
      var curAnn = annMap[incAnn.id];
      if (!curAnn || itemTimestamp(incAnn) > itemTimestamp(curAnn)) {
        annMap[incAnn.id] = incAnn;
        changed = true;
      }
    }
  }
  var nextAnnList = [];
  var annKeys = Object.keys(annMap);
  for (var nk = 0; nk < annKeys.length; nk++) {
    nextAnnList.push(annMap[annKeys[nk]]);
  }
  nextAnnList.sort(function (a, b) {
    return itemTimestamp(b).localeCompare(itemTimestamp(a));
  });
  state.announcements = nextAnnList;

  return changed;
}

function doGet(e) {
  try {
    var params = (e && e.parameter) ? e.parameter : {};
    var action = String(params.action || 'pull').toLowerCase();
    var appFolder = getOrCreateAppFolder();
    var loaded = loadCloudState(appFolder);
    var state = loaded.state;

    if (action === 'ping') {
      return jsonOutput({
        ok: true,
        service: 'preston-onboarding-kb-cloud',
        kbRevision: state.kbRevision,
        updatedAt: state.updatedAt
      });
    }

    if (action === 'download_attachment') {
      var attId = String(params.id || '').trim();
      var targetAtt = null;
      for (var i = 0; i < state.kbAttachments.length; i++) {
        if (state.kbAttachments[i].id === attId) {
          targetAtt = state.kbAttachments[i];
          break;
        }
      }
      if (!targetAtt || !targetAtt.driveFileId) {
        return jsonOutput({ ok: false, error: 'Attachment not found in cloud storage.' });
      }
      var driveFile = DriveApp.getFileById(targetAtt.driveFileId);
      var blob = driveFile.getBlob();
      var mime = targetAtt.mimeType || blob.getContentType() || 'application/octet-stream';
      var b64 = Utilities.base64Encode(blob.getBytes());
      return jsonOutput({
        ok: true,
        attachment: {
          id: targetAtt.id,
          articleId: targetAtt.articleId,
          fileName: targetAtt.fileName,
          mimeType: mime,
          sizeBytes: targetAtt.sizeBytes || blob.getBytes().length,
          uploadedByUserId: targetAtt.uploadedByUserId || '',
          uploadedByName: targetAtt.uploadedByName || 'Preston Team',
          createdAt: targetAtt.createdAt || '',
          dataUrl: 'data:' + mime + ';base64,' + b64
        }
      });
    }

    return jsonOutput({
      ok: true,
      kbRevision: state.kbRevision,
      updatedAt: state.updatedAt,
      customKbArticles: state.customKbArticles,
      kbEditSuggestions: state.kbEditSuggestions,
      kbAttachments: state.kbAttachments,
      deletedKbArticleIds: state.deletedKbArticleIds,
      deletedKbAttachmentIds: state.deletedKbAttachmentIds,
      announcements: state.announcements
    });
  } catch (err) {
    return jsonOutput({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
  } catch (lockErr) {
    return jsonOutput({ ok: false, error: 'Cloud sync lock busy, retry shortly.' });
  }

  try {
    var rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var body = JSON.parse(rawBody);
    var appFolder = getOrCreateAppFolder();
    var loaded = loadCloudState(appFolder);
    var state = loaded.state;

    var changed = mergeIncomingIntoState(state, body || {}, appFolder);
    if (changed || !loaded.file) {
      saveCloudState(appFolder, loaded.file, state);
    }

    return jsonOutput({
      ok: true,
      changed: changed,
      kbRevision: state.kbRevision,
      updatedAt: state.updatedAt,
      customKbArticles: state.customKbArticles,
      kbEditSuggestions: state.kbEditSuggestions,
      kbAttachments: state.kbAttachments,
      deletedKbArticleIds: state.deletedKbArticleIds,
      deletedKbAttachmentIds: state.deletedKbAttachmentIds,
      announcements: state.announcements
    });
  } catch (err) {
    return jsonOutput({ ok: false, error: String(err && err.message ? err.message : err) });
  } finally {
    try { lock.releaseLock(); } catch (e2) {}
  }
}
