/**
 * app.js — Point d'entrée, état global, Service Worker & orchestration
 */
let activeProfileId = null;
let currentDate = new Date().toISOString().split('T')[0];

async function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    window.AppLogger?.warn('app.js::registerServiceWorker', 'Service Worker non supporté par ce navigateur');
    return;
  }
  try {
    const reg = await navigator.serviceWorker.register('./sw.js');
    window.AppLogger?.info('app.js::registerServiceWorker', 'Service Worker actif pour le mode hors-ligne', { scope: reg.scope });
  } catch (err) {
    window.AppLogger?.error('app.js::registerServiceWorker', 'Échec enregistrement Service Worker (HTTPS ou localhost requis)', err);
  }
}

async function refreshDashboard() {
  try {
    const log = await getOrCreateDailyLog(currentDate);
    const treatments = await getProfileTreatments();
    const factors = await getProfileFactors();

    await renderTreatmentBands(log, treatments);
    await renderEvaluationFactors(log, factors);
    attachStrictDragListeners(factors);
  } catch (err) {
    window.AppLogger?.error('app.js::refreshDashboard', 'Erreur rafraîchissement tableau de bord', err);
  }
}

function bindGlobalEvents() {
  document.getElementById('nativeDatePicker').addEventListener('change', (e) => {
    if (e.target.value) {
      currentDate = e.target.value;
      syncNativeDatePicker();
      renderDateBands();
      refreshDashboard();
    }
  });

  document.getElementById('btnToday').onclick = () => {
    currentDate = new Date().toISOString().split('T')[0];
    syncNativeDatePicker();
    renderDateBands();
    refreshDashboard();
  };

  document.getElementById('btnWizardPrev').onclick = async () => {
    if (wizardCurrentStep > 1) {
      wizardCurrentStep--;
      await updateWizardUI();
    }
  };

  document.getElementById('btnWizardNext').onclick = async () => {
    if (wizardCurrentStep === 1) {
      const name = document.getElementById('obName').value.trim();
      if (!name) {
        alert('Veuillez renseigner votre prénom ou pseudonyme.');
        return;
      }
      wizardCurrentStep = 2;
      await updateWizardUI();
    } else if (wizardCurrentStep === 2) {
      wizardCurrentStep = 3;
      await updateWizardUI();
    } else if (wizardCurrentStep === 3) {
      await finalizeWizard();
    }
  };

  document.getElementById('btnOpenProfiles').onclick = openProfilesModal;
  document.getElementById('btnExportData').onclick = exportDatabaseToJson;
  document.getElementById('btnNavSettings').onclick = openSettingsModal;
  document.getElementById('btnNavReport').onclick = openReportModal;
  document.getElementById('btnNavDiagnostics').onclick = openDiagnosticsModal;

  document.getElementById('btnNavToday').onclick = () => {
    currentDate = new Date().toISOString().split('T')[0];
    syncNativeDatePicker();
    renderDateBands();
    refreshDashboard();
  };

  document.getElementById('btnNavAddTreatment').onclick = openTreatmentsManagerModal;
}

function showStartupErrorScreen(err) {
  if (document.getElementById('startupErrorOverlay')) return;
  const overlay = document.createElement('div');
  overlay.id = 'startupErrorOverlay';
  overlay.style.position = 'fixed';
  overlay.style.inset = '0';
  overlay.style.zIndex = '9999';
  overlay.style.display = 'flex';
  overlay.style.flexDirection = 'column';
  overlay.style.alignItems = 'center';
  overlay.style.justifyContent = 'center';
  overlay.style.gap = '12px';
  overlay.style.padding = '24px';
  overlay.style.textAlign = 'center';
  overlay.style.background = 'var(--bg-app, #231b14)';
  overlay.style.color = 'var(--text-main, #ecdecb)';
  overlay.innerHTML = `
    <div style="font-size:2rem;">⚠️</div>
    <div style="font-size:0.95rem;font-weight:700;color:var(--text-heading,#fdf7ee);">Stockage local indisponible</div>
    <div style="font-size:0.78rem;max-width:320px;line-height:1.4;">
      L'application n'a pas pu ouvrir sa base de données locale (IndexedDB).
      Fermez les autres onglets ou fenêtres de l'application, puis réessayez.
    </div>
    <button type="button" onclick="location.reload()"
      style="margin-top:8px;padding:10px 18px;border:none;border-radius:12px;background:var(--accent-primary,#dc8441);color:#fff;font-weight:700;font-size:0.8rem;">
      Réessayer
    </button>
  `;
  document.body.appendChild(overlay);
}

async function initApp() {
  // Filet de sécurité : ne jamais rester bloqué sur l'écran d'introduction
  setTimeout(() => {
    const splash = document.getElementById('welcomeSplash');
    if (splash && splash.style.display !== 'none' && splash.style.opacity !== '0') {
      dismissSplashScreen();
    }
  }, 4000);

  try {
    window.AppLogger?.info('app.js::initApp', 'Démarrage application Suivi Compléments & Bien-être');
    bindGlobalEvents();
    registerServiceWorker().catch(() => {});
    await openDatabase();
  } catch (err) {
    window.AppLogger?.error('app.js::initApp', 'Erreur critique au démarrage', err);
    try { dismissSplashScreen(); } catch (_) {}
    try { showStartupErrorScreen(err); } catch (_) {}
    return;
  }

  const profiles = await dbGetAll('userProfiles');
  const settings = await dbGet('settings', 'app_settings');

  const savedPalette = settings?.palette || 'bois';
  await applyPalette(savedPalette, false);

  if (settings?.theme === 'light') {
    document.body.classList.add('light-theme');
    updateThemeUI(true);
  } else {
    updateThemeUI(false);
  }

  if (settings?.fontSizePx) {
    applyExactFontSize(settings.fontSizePx, false);
  }

  document.body.classList.remove('contrast-125');
  if (settings?.highContrast) {
    document.body.classList.add('high-contrast');
  }
  if (typeof loadAppearanceFromSettings === 'function') {
    loadAppearanceFromSettings(settings);
  }
  if (settings?.debugMode) {
    await toggleDebugMode(true, false);
  }
  if (settings?.wakeLockEnabled) {
    toggleScreenWakeLock(true, false).catch(() => {});
  }

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible' && wakeLockDesired && !screenWakeLockSentinel) {
      await toggleScreenWakeLock(true, false);
    }
  });

  if (!profiles || profiles.length === 0) {
    showReassuringSplash('', () => openOnboardingWizard());
  } else {
    activeProfileId = settings?.activeProfileId || profiles[0].id;
    await migrateLegacyUnscopedRecords(activeProfileId);
    const currentProf = profiles.find(p => p.id === activeProfileId) || profiles[0];
    applyActiveProfileHeader(currentProf);
    showReassuringSplash(currentProf.name);
    syncNativeDatePicker();
    renderDateBands();
    await refreshDashboard();
  }

  setupNotesListener();
  startScheduledReminderChecker();

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type === 'OPEN_SCHEDULED_REMINDER') {
        openScheduledReminderModal(event.data.slotId || 'all', event.data.slotLabel || 'Rappel de prise');
      }
    });
  }

  const urlParams = new URLSearchParams(window.location.search);
  const reminderSlotParam = urlParams.get('reminderSlot');
  if (reminderSlotParam && activeProfileId) {
    const reminderLabelParam = urlParams.get('reminderLabel') || 'Rappel de prise';
    window.history.replaceState({}, document.title, window.location.pathname);
    await openScheduledReminderModal(reminderSlotParam, reminderLabelParam);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  initApp().catch((err) => {
    window.AppLogger?.error('app.js::initApp', 'Erreur non gérée au démarrage', err);
    try { dismissSplashScreen(); } catch (_) {}
  });
});
