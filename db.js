/**
 * db.js — Couche de persistance locale IndexedDB & sauvegarde JSON
 */
const DB_NAME = 'k-derm-wellness-db';
const DB_VERSION = 2;
let dbInstance = null;

function openDatabase() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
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
      dbInstance = e.target.result;
      window.AppLogger?.info('db.js::openDatabase', 'Base IndexedDB ouverte (v2 cloisonnée par profil)');
      resolve(dbInstance);
    };
    req.onerror = (e) => {
      window.AppLogger?.error('db.js::openDatabase', 'Erreur ouverture IndexedDB', e.target.error);
      reject(e.target.error);
    };
  });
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

async function exportDatabaseToJson() {
  try {
    const dump = {
      exportedAt: new Date().toISOString(),
      userProfiles: await dbGetAll('userProfiles'),
      treatments: await dbGetAll('treatments'),
      factors: await dbGetAll('factors'),
      dailyLogs: await dbGetAll('dailyLogs')
    };
    const blob = new Blob([JSON.stringify(dump, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `suivi_bienetre_backup_${currentDate}.json`;
    a.click();
    URL.revokeObjectURL(url);
    window.AppLogger?.info('db.js::exportDatabaseToJson', 'Export JSON généré');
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
      const parsed = JSON.parse(e.target?.result);
      if (!parsed.userProfiles || !parsed.treatments || !parsed.factors || !parsed.dailyLogs) {
        throw new Error('Format JSON non conforme.');
      }

      if (confirm('Restaurer la sauvegarde ? Les données actuelles seront remplacées.')) {
        const fallbackProfileId = parsed.userProfiles[0]?.id || activeProfileId;
        for (const p of parsed.userProfiles) await dbPut('userProfiles', p);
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

        window.AppLogger?.info('db.js::handleImportJsonFile', 'Import JSON réussi');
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
