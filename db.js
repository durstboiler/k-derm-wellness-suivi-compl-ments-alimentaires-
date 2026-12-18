/**
 * db.js — Couche de persistance locale IndexedDB & sauvegarde JSON
 */
const DB_NAME = 'k-derm-wellness-db';
const DB_VERSION = 2;
let dbInstance = null;
let dbOpenAttemptInflight = null;

function requestDatabaseOpen(version) {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timerId = null;
    let req = null;

    const finalize = (isOk, value) => {
      if (settled) return;
      settled = true;
      if (timerId) clearTimeout(timerId);
      if (isOk) resolve(value); else reject(value);
    };

    timerId = setTimeout(() => {
      finalize(false, new Error('INDEXEDDB_OPEN_TIMEOUT'));
    }, 2500);

    try {
      req = (typeof version === 'number') ? indexedDB.open(DB_NAME, version) : indexedDB.open(DB_NAME);
    } catch (err) {
      finalize(false, err);
      return;
    }

    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains('userProfiles')) db.createObjectStore('userProfiles', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('treatments')) db.createObjectStore('treatments', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('factors')) db.createObjectStore('factors', { keyPath: 'id' });
      if (db.objectStoreNames.contains('dailyLogs')) {
        const oldStore = e.target.transaction.objectStore('dailyLogs');
        if (oldStore.keyPath !== 'id') {
          db.deleteObjectStore('dailyLogs');
          db.createObjectStore('dailyLogs', { keyPath: 'id' });
        }
      } else {
        db.createObjectStore('dailyLogs', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings', { keyPath: 'key' });
    };

    req.onsuccess = (e) => {
      const db = e.target.result;
      if (settled) {
        try { db.close(); } catch (_) {}
        return;
      }
      db.onversionchange = () => {
        try { db.close(); } catch (_) {}
      };
      finalize(true, db);
    };

    req.onblocked = () => {
      window.AppLogger?.warn('db.js::openDatabase', 'Ouverture IndexedDB bloquée par une autre instance');
    };

    req.onerror = (e) => {
      const err = (e && e.target && e.target.error) ? e.target.error : new Error('IndexedDB open error');
      finalize(false, err);
    };
  });
}

async function openDatabase() {
  if (dbInstance) return dbInstance;
  if (dbOpenAttemptInflight) return dbOpenAttemptInflight;

  dbOpenAttemptInflight = (async () => {
    let lastError = null;

    const tryOpen = async (version) => {
      const db = await requestDatabaseOpen(version);
      dbInstance = db;
      window.AppLogger?.info('db.js::openDatabase', 'Base IndexedDB ouverte', { version: db.version });
      return dbInstance;
    };

    try {
      return await tryOpen(null);
    } catch (err) {
      lastError = err;
      window.AppLogger?.warn('db.js::openDatabase', '1ère ouverture IndexedDB échouée, nouvelle tentative', { message: err && err.message ? err.message : String(err) });
    }

    await new Promise(r => setTimeout(r, 600));

    try {
      let knownVersion = null;
      if (typeof indexedDB.databases === 'function') {
        try {
          const dbs = await indexedDB.databases();
          const list = Array.isArray(dbs) ? dbs : [];
          window.AppLogger?.info('db.js::openDatabase', 'Diagnostic bases IndexedDB', { dbs: list.map(d => ({ name: d.name, version: d.version })) });
          const found = list.find(d => d && d.name === DB_NAME);
          if (found && typeof found.version === 'number') knownVersion = found.version;
        } catch (_) {}
      }
      return await tryOpen(knownVersion);
    } catch (err) {
      lastError = err;
      window.AppLogger?.warn('db.js::openDatabase', '2e ouverture IndexedDB échouée, dernière tentative', { message: err && err.message ? err.message : String(err) });
    }

    await new Promise(r => setTimeout(r, 900));

    try {
      return await tryOpen(null);
    } catch (err) {
      lastError = err;
      window.AppLogger?.error('db.js::openDatabase', 'Échec définitif ouverture IndexedDB', { message: err && err.message ? err.message : String(err) });
      throw lastError;
    }
  })();

  try {
    return await dbOpenAttemptInflight;
  } finally {
    dbOpenAttemptInflight = null;
  }
}

function dbPut(store, data) {
  return new Promise((resolve, reject) => {
    try {
      const tx = dbInstance.transaction(store, 'readwrite');
      const req = tx.objectStore(store).put(data);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        window.AppLogger?.error('db.js::dbPut', `Échec écriture dans ${store}`, req.error);
        reject(req.error);
      };
    } catch (err) {
      window.AppLogger?.error('db.js::dbPut', `Exception écriture dans ${store}`, err);
      reject(err);
    }
  });
}

function dbGet(store, key) {
  return new Promise((resolve, reject) => {
    try {
      const tx = dbInstance.transaction(store, 'readonly');
      const req = tx.objectStore(store).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (err) {
      window.AppLogger?.error('db.js::dbGet', `Exception lecture ${store}/${key}`, err);
      reject(err);
    }
  });
}

function dbGetAll(store) {
  return new Promise((resolve, reject) => {
    try {
      const tx = dbInstance.transaction(store, 'readonly');
      const req = tx.objectStore(store).getAll();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    } catch (err) {
      window.AppLogger?.error('db.js::dbGetAll', `Exception lecture globale ${store}`, err);
      reject(err);
    }
  });
}

function dbDelete(store, key) {
  return new Promise((resolve, reject) => {
    try {
      const tx = dbInstance.transaction(store, 'readwrite');
      tx.objectStore(store).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    } catch (err) {
      window.AppLogger?.error('db.js::dbDelete', `Exception suppression ${store}/${key}`, err);
      reject(err);
    }
  });
}

async function getProfileTreatments() {
  const all = await dbGetAll('treatments');
  if (!activeProfileId) return all;
  return all.filter(t => t.profileId === activeProfileId);
}

async function loadInformationsList() {
  try {
    const rec = await dbGet('settings', 'informations');
    if (rec && Array.isArray(rec.items)) return rec.items;
  } catch (_) {}

  // Migration douce depuis l'ancien object store 'informations' s'il existe encore
  let migrated = [];
  try {
    if (dbInstance && dbInstance.objectStoreNames.contains('informations')) {
      const legacy = await dbGetAll('informations');
      if (Array.isArray(legacy)) migrated = legacy;
    }
  } catch (_) {}

  try {
    await dbPut('settings', { key: 'informations', items: migrated });
  } catch (_) {}
  return migrated;
}

async function saveInformationsList(items) {
  const list = Array.isArray(items) ? items : [];
  await dbPut('settings', { key: 'informations', items: list });
}

async function addInformationRecord(info) {
  const list = await loadInformationsList();
  const idx = list.findIndex(i => i && i.id === info.id);
  if (idx >= 0) list[idx] = info; else list.push(info);
  await saveInformationsList(list);
}

async function deleteInformationRecord(infoId) {
  const list = await loadInformationsList();
  await saveInformationsList(list.filter(i => i && i.id !== infoId));
}

async function getProfileInformations() {
  const all = await loadInformationsList();
  if (!activeProfileId) return all;
  return all.filter(i => i.profileId === activeProfileId);
}

function sortWellbeingFactors(factorsList) {
  const rank = { favorite: 0, occasional: 1 };
  return [...factorsList].sort((a, b) => {
    const rA = rank[a.category] ?? 0;
    const rB = rank[b.category] ?? 0;
    if (rA !== rB) return rA - rB;
    return (a.label || '').localeCompare(b.label || '', 'fr', { sensitivity: 'base' });
  });
}

async function getProfileFactors() {
  const all = await dbGetAll('factors');
  if (!activeProfileId) return sortWellbeingFactors(all);

  let scoped = all.filter(f => f.profileId === activeProfileId);
  if (scoped.length === 0 && typeof DEFAULT_PROFILE_FACTORS !== 'undefined') {
    for (let i = 0; i < DEFAULT_PROFILE_FACTORS.length; i++) {
      const def = DEFAULT_PROFILE_FACTORS[i];
      const seeded = {
        ...def,
        id: `${activeProfileId}_${def.id}`,
        profileId: activeProfileId,
        colorIndex: i % 6
      };
      await dbPut('factors', seeded);
      scoped.push(seeded);
    }
  }
  for (const f of scoped) {
    if (f.category === 'secondary') {
      f.category = 'favorite';
      await dbPut('factors', f);
    }
  }
  const keptFactors = [];
  for (const f of scoped) {
    const labelLc = (f.label || '').trim().toLowerCase();
    if (labelLc.startsWith('trouble digestif')) {
      await dbDelete('factors', f.id);
      continue;
    }
    keptFactors.push(f);
  }
  scoped = keptFactors;
  if (typeof DEFAULT_PROFILE_FACTORS !== 'undefined') {
    const poidsDef = DEFAULT_PROFILE_FACTORS.find(d => d.id === 'f-6');
    const hasPoids = scoped.some(f => (f.label || '').trim().toLowerCase() === 'poids');
    if (poidsDef && !hasPoids) {
      const seededPoids = {
        ...poidsDef,
        id: `${activeProfileId}_${poidsDef.id}`,
        profileId: activeProfileId
      };
      await dbPut('factors', seededPoids);
      scoped.push(seededPoids);
    }
  }
  return sortWellbeingFactors(scoped);
}

async function getProfileDailyLogs() {
  const all = await dbGetAll('dailyLogs');
  if (!activeProfileId) return all;
  return all.filter(l => l.profileId === activeProfileId);
}

async function migrateLegacyUnscopedRecords(defaultProfileId) {
  if (!defaultProfileId) return;
  const treatments = await dbGetAll('treatments');
  for (const t of treatments) {
    if (!t.profileId) {
      t.profileId = defaultProfileId;
      await dbPut('treatments', t);
    }
  }
  const factors = await dbGetAll('factors');
  for (const f of factors) {
    if (!f.profileId) {
      f.profileId = defaultProfileId;
      await dbPut('factors', f);
    }
  }
  const logs = await dbGetAll('dailyLogs');
  for (const l of logs) {
    if (!l.profileId || !l.id) {
      const oldKey = l.id || l.date;
      l.profileId = defaultProfileId;
      l.id = `${defaultProfileId}_${l.date}`;
      await dbPut('dailyLogs', l);
      if (oldKey && oldKey !== l.id) {
        await dbDelete('dailyLogs', oldKey);
      }
    }
  }
}

async function getOrCreateDailyLog(dateStr) {
  const scopedId = activeProfileId ? `${activeProfileId}_${dateStr}` : dateStr;
  let log = await dbGet('dailyLogs', scopedId);
  if (!log) {
    log = {
      id: scopedId,
      profileId: activeProfileId,
      date: dateStr,
      adherence: {},
      evaluations: {},
      occasional: {},
      notes: ''
    };
  }
  if (typeof log.adherence === 'object') {
    for (const k in log.adherence) {
      if (typeof log.adherence[k] === 'string') {
        log.adherence[k] = { status: log.adherence[k], timestamp: null };
      }
    }
  }
  return log;
}

const BACKUP_APP_ID = 'k-derm-wellness';
const BACKUP_SCHEMA_VERSION = 2;

const BACKUP_MIGRATIONS = {
  1: (raw) => {
    const profiles = Array.isArray(raw.userProfiles)
      ? raw.userProfiles
      : (raw.profile ? [raw.profile] : []);
    return {
      ...raw,
      schemaVersion: 2,
      profiles,
      preferences: raw.preferences || {}
    };
  }
};

function normalizeProfileRecord(p) {
  return {
    showDailyNotes: false,
    birthDate: null,
    weight: null,
    notes: '',
    ...p
  };
}

function normalizeBackupPayload(data) {
  const profiles = (Array.isArray(data.profiles) ? data.profiles : []).map(normalizeProfileRecord);
  return {
    app: data.app || BACKUP_APP_ID,
    kind: data.kind || 'backup',
    schemaVersion: parseInt(data.schemaVersion, 10) || BACKUP_SCHEMA_VERSION,
    exportedAt: data.exportedAt || new Date().toISOString(),
    profiles,
    treatments: Array.isArray(data.treatments) ? data.treatments : [],
    factors: Array.isArray(data.factors) ? data.factors : [],
    dailyLogs: Array.isArray(data.dailyLogs) ? data.dailyLogs : [],
    informations: Array.isArray(data.informations) ? data.informations : [],
    preferences: data.preferences || {}
  };
}

function migrateBackupPayload(raw) {
  if (!raw || typeof raw !== 'object') {
    throw new Error('Contenu de sauvegarde illisible.');
  }
  let data = { ...raw };
  let version = parseInt(data.schemaVersion, 10);
  if (!Number.isFinite(version) || version < 1) version = 1;

  while (version < BACKUP_SCHEMA_VERSION) {
    const migrate = BACKUP_MIGRATIONS[version];
    data = migrate ? migrate(data) : { ...data, schemaVersion: version + 1 };
    const next = parseInt(data.schemaVersion, 10);
    version = Number.isFinite(next) && next > version ? next : version + 1;
    data.schemaVersion = version;
  }

  if (version > BACKUP_SCHEMA_VERSION) {
    window.AppLogger?.warn('db.js::migrateBackupPayload', 'Sauvegarde plus récente que l’application : import en mode compatibilité', { version, supported: BACKUP_SCHEMA_VERSION });
  }
  return normalizeBackupPayload(data);
}

async function buildFullBackup() {
  const settings = (await dbGet('settings', 'app_settings')) || {};
  return {
    app: BACKUP_APP_ID,
    kind: 'backup',
    schemaVersion: BACKUP_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    profiles: await dbGetAll('userProfiles'),
    treatments: await dbGetAll('treatments'),
    factors: await dbGetAll('factors'),
    dailyLogs: await dbGetAll('dailyLogs'),
    informations: await loadInformationsList(),
    preferences: {
      theme: settings.theme || 'dark',
      palette: settings.palette || 'bois',
      appearance: settings.appearance || null,
      timeSlots: settings.timeSlots || null,
      fontSizePx: settings.fontSizePx || null,
      highContrast: !!settings.highContrast
    }
  };
}

async function buildProfileBackup(profileId) {
  const profile = await dbGet('userProfiles', profileId);
  if (!profile) return null;
  const full = await buildFullBackup();
  return {
    ...full,
    kind: 'profile-backup',
    profiles: [profile],
    treatments: full.treatments.filter(t => t.profileId === profileId),
    factors: full.factors.filter(f => f.profileId === profileId),
    dailyLogs: full.dailyLogs.filter(l => l.profileId === profileId),
    informations: (full.informations || []).filter(i => i.profileId === profileId)
  };
}

function slugifyFileLabel(label) {
  const cleaned = String(label || 'profil')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'profil';
}

function buildBackupFileName(prefix, profileName) {
  const d = new Date();
  const stamp = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const base = profileName ? `${prefix}_${slugifyFileLabel(profileName)}` : prefix;
  return `${base}_${stamp}.json`;
}

let documentsDirHandleCache = null;

async function loadDocumentsDirectoryHandle() {
  if (documentsDirHandleCache) return documentsDirHandleCache;
  try {
    const rec = await dbGet('settings', 'app_documents_dir');
    if (rec && rec.handle) documentsDirHandleCache = rec.handle;
  } catch (_) {}
  return documentsDirHandleCache;
}

async function ensureDirectoryPermission(handle, allowPrompt) {
  try {
    const opts = { mode: 'readwrite' };
    if ((await handle.queryPermission(opts)) === 'granted') return true;
    if (allowPrompt && (await handle.requestPermission(opts)) === 'granted') return true;
  } catch (_) {}
  return false;
}

async function chooseDocumentsDirectory() {
  if (typeof window.showDirectoryPicker !== 'function') {
    alert('Ce navigateur ne permet pas de choisir un dossier : les sauvegardes seront téléchargées automatiquement (dossier Téléchargements / Documents).');
    return;
  }
  try {
    const handle = await window.showDirectoryPicker({ mode: 'readwrite', startIn: 'documents' });
    const granted = await ensureDirectoryPermission(handle, true);
    if (!granted) {
      alert('Accès en écriture refusé pour ce dossier.');
      return;
    }
    documentsDirHandleCache = handle;
    try {
      await dbPut('settings', { key: 'app_documents_dir', handle });
    } catch (persistErr) {
      window.AppLogger?.warn('db.js::chooseDocumentsDirectory', 'Dossier non mémorisé pour les prochaines sessions', persistErr);
    }
    window.AppLogger?.info('db.js::chooseDocumentsDirectory', 'Dossier de sauvegarde sélectionné', { name: handle.name });
    alert(`Dossier de sauvegarde défini : « ${handle.name} ». Les profils y seront enregistrés automatiquement.`);
  } catch (err) {
    if (err && err.name === 'AbortError') return;
    window.AppLogger?.warn('db.js::chooseDocumentsDirectory', 'Sélection du dossier impossible', err);
  }
}

async function triggerFileDownload(filename, text) {
  const blob = new Blob([text], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

async function saveJsonToDocuments(filename, payload, options = {}) {
  const text = JSON.stringify(payload, null, 2);

  if (!options.forceDownload) {
    const dirHandle = await loadDocumentsDirectoryHandle();
    if (dirHandle) {
      const granted = await ensureDirectoryPermission(dirHandle, !!options.allowPrompt);
      if (granted) {
        try {
          const fileHandle = await dirHandle.getFileHandle(filename, { create: true });
          const writable = await fileHandle.createWritable();
          await writable.write(text);
          await writable.close();
          window.AppLogger?.info('db.js::saveJsonToDocuments', 'Sauvegarde écrite dans le dossier choisi', { filename });
          return { mode: 'directory', name: filename };
        } catch (err) {
          window.AppLogger?.warn('db.js::saveJsonToDocuments', 'Écriture dans le dossier mémorisé impossible, repli', err);
        }
      } else if (options.forceDirectory) {
        alert("Impossible d'écrire dans le dossier choisi (autorisation refusée ou expirée). Sélectionnez à nouveau le dossier.");
      }
    } else if (options.forceDirectory) {
      alert("Aucun dossier de sauvegarde n'est défini. Utilisez « Choisir un dossier… ».");
    }
  }

  if (options.preferPicker && !options.forceDownload && typeof window.showSaveFilePicker === 'function') {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        startIn: 'documents',
        types: [{ description: 'Sauvegarde JSON', accept: { 'application/json': ['.json'] } }]
      });
      const writable = await handle.createWritable();
      await writable.write(text);
      await writable.close();
      window.AppLogger?.info('db.js::saveJsonToDocuments', 'Sauvegarde exportée via le sélecteur de fichier', { filename: handle.name });
      return { mode: 'picker', name: handle.name || filename };
    } catch (err) {
      if (err && err.name === 'AbortError') {
        return { mode: 'aborted', name: filename };
      }
      window.AppLogger?.warn('db.js::saveJsonToDocuments', 'Sélecteur de fichier indisponible, repli téléchargement', err);
    }
  }

  await triggerFileDownload(filename, text);
  window.AppLogger?.info('db.js::saveJsonToDocuments', 'Sauvegarde téléchargée (dossier Téléchargements)', { filename });
  return { mode: 'download', name: filename };
}

let pendingProfileBackupId = null;

async function pickProfileBackupFolder() {
  if (typeof window.showDirectoryPicker !== 'function') {
    alert("Ce navigateur ne permet pas de choisir un dossier de sauvegarde. Le fichier sera enregistré dans les Téléchargements.");
    return 'unsupported';
  }
  try {
    const handle = await window.showDirectoryPicker({ mode: 'readwrite', startIn: 'documents' });
    documentsDirHandleCache = handle;
    try {
      await dbPut('settings', { key: 'app_documents_dir', handle });
    } catch (persistErr) {
      window.AppLogger?.warn('db.js::pickProfileBackupFolder', 'Dossier non mémorisé pour les prochaines sessions', persistErr);
    }
    const granted = await ensureDirectoryPermission(handle, true);
    window.AppLogger?.info('db.js::pickProfileBackupFolder', 'Dossier de sauvegarde choisi', { name: handle.name, granted });
    return granted ? 'ok' : 'denied';
  } catch (err) {
    if (err && err.name === 'AbortError') return 'cancelled';
    window.AppLogger?.warn('db.js::pickProfileBackupFolder', 'Sélection du dossier impossible', err);
    alert("Impossible de choisir ce dossier : " + (err.message || err));
    return 'error';
  }
}

function openProfileSaveModal(profileId) {
  pendingProfileBackupId = profileId;
  const info = document.getElementById('profileSaveDirInfo');
  if (info) {
    const name = documentsDirHandleCache && documentsDirHandleCache.name ? documentsDirHandleCache.name : '';
    info.innerText = name
      ? `Dossier mémorisé : « ${name} » (vous pouvez en choisir un autre).`
      : 'Aucun dossier mémorisé : choisissez un dossier ou utilisez les Téléchargements.';
  }
  document.getElementById('profileSaveModal')?.classList.remove('hidden');
}

function closeProfileSaveModal() {
  document.getElementById('profileSaveModal')?.classList.add('hidden');
}

async function saveProfileToChosenFolder() {
  const profileId = pendingProfileBackupId;
  closeProfileSaveModal();
  if (!profileId) return;
  const status = await pickProfileBackupFolder();
  if (status === 'cancelled') return;
  if (status === 'ok') {
    await writeProfileBackupToDocuments(profileId, { allowPrompt: true, forceDirectory: true });
    return;
  }
  await writeProfileBackupToDocuments(profileId, { forceDownload: true });
}

async function saveProfileToDownloads() {
  const profileId = pendingProfileBackupId;
  closeProfileSaveModal();
  if (!profileId) return;
  await writeProfileBackupToDocuments(profileId, { forceDownload: true });
}

async function writeProfileBackupToDocuments(profileId, options = {}) {
  try {
    const backup = await buildProfileBackup(profileId);
    if (!backup) return null;
    const filename = buildBackupFileName('MSS_profil', backup.profiles[0]?.name || profileId);
    return await saveJsonToDocuments(filename, backup, {
      allowPrompt: options.allowPrompt !== false,
      forceDirectory: !!options.forceDirectory,
      forceDownload: !!options.forceDownload
    });
  } catch (err) {
    window.AppLogger?.error('db.js::writeProfileBackupToDocuments', 'Échec sauvegarde du profil', err);
    return null;
  }
}

async function exportDatabaseToJson() {
  try {
    const dump = await buildFullBackup();
    const filename = buildBackupFileName('MSS_sauvegarde_complete');
    const result = await saveJsonToDocuments(filename, dump, { preferPicker: true, allowPrompt: true });
    if (result && result.mode === 'aborted') return;
    window.AppLogger?.info('db.js::exportDatabaseToJson', 'Export JSON généré', { mode: result?.mode, filename: result?.name });
  } catch (err) {
    window.AppLogger?.error('db.js::exportDatabaseToJson', 'Échec export JSON', err);
  }
}

async function handleImportJsonFile(event) {
  const file = event.target.files?.[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const raw = JSON.parse(e.target?.result);
      const parsed = migrateBackupPayload(raw);

      if (!parsed.profiles || parsed.profiles.length === 0) {
        throw new Error('Aucun profil trouvé dans cette sauvegarde.');
      }

      if (confirm('Restaurer la sauvegarde ? Les données des profils contenus seront remplacées.')) {
        const fallbackProfileId = parsed.profiles[0]?.id || activeProfileId;
        for (const p of parsed.profiles) await dbPut('userProfiles', p);
        for (const t of parsed.treatments) {
          if (!t.profileId && fallbackProfileId) t.profileId = fallbackProfileId;
          await dbPut('treatments', t);
        }
        for (const f of parsed.factors) {
          if (!f.profileId && fallbackProfileId) f.profileId = fallbackProfileId;
          await dbPut('factors', f);
        }
        for (const l of parsed.dailyLogs) {
          if (!l.profileId && fallbackProfileId) l.profileId = fallbackProfileId;
          if (!l.id && l.profileId && l.date) l.id = `${l.profileId}_${l.date}`;
          await dbPut('dailyLogs', l);
        }
        if (Array.isArray(parsed.informations) && parsed.informations.length > 0) {
          const current = await loadInformationsList();
          const merged = [...current];
          parsed.informations.forEach(inf => {
            if (!inf || !inf.id) return;
            if (!inf.profileId && fallbackProfileId) inf.profileId = fallbackProfileId;
            const idx = merged.findIndex(x => x && x.id === inf.id);
            if (idx >= 0) merged[idx] = inf; else merged.push(inf);
          });
          await saveInformationsList(merged);
        }

        window.AppLogger?.info('db.js::handleImportJsonFile', 'Import JSON réussi', { schemaVersion: parsed.schemaVersion, profils: parsed.profiles.length });
        alert('Restauration effectuée avec succès !');
        closeSettingsModal();
        location.reload();
      }
    } catch (err) {
      window.AppLogger?.error('db.js::handleImportJsonFile', 'Erreur import JSON', err);
      alert('Erreur : ' + err.message);
    }
  };
  reader.readAsText(file);
}

async function purgeEntireDatabase() {
  if (confirm('ATTENTION : Supprimer définitivement toute la base de données locale ?')) {
    window.AppLogger?.warn('db.js::purgeEntireDatabase', 'Purge complète demandée');
    indexedDB.deleteDatabase(DB_NAME);
    location.reload();
  }
}
