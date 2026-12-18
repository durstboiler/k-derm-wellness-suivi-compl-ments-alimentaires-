/**
 * ui.js — Thèmes, rendu du tableau de bord, sliders tactiles, modales & diagnostics
 */
const THEME_NAMES = {
  bois: { light: 'Bois Clair', dark: 'Bois Nuit' },
  nature: { light: 'Nature Prairie', dark: 'Nature Nuit' },
  moderne: { light: 'Moderne Brume', dark: 'Moderne Ardoise' }
};

const PALETTE_KEYS = ['bois', 'nature', 'moderne'];
const LEGACY_PALETTES = ['peche', 'lin', 'terracotta', 'kozo'];

function normalizePaletteName(name) {
  return PALETTE_KEYS.includes(name) ? name : 'bois';
}

const TIME_SLOTS = [
  { id: 'matin', label: 'Matin (Réveil / Déjeuner)', icon: '🌅' },
  { id: 'midi', label: 'Midi (Déjeuner)', icon: '☀️' },
  { id: 'soir', label: 'Soir (Dîner)', icon: '🌆' },
  { id: 'coucher', label: 'Coucher (Nuit)', icon: '🌙' }
];

let noteDebounceTimer = null;
let currentSelectedTreatmentId = null;

// --- THÈMES & CONFORT VISUEL ---
function getCurrentPalette() {
  if (document.body.classList.contains('theme-nature')) return 'nature';
  if (document.body.classList.contains('theme-moderne')) return 'moderne';
  return 'bois';
}

function updateThemeUI(isLight) {
  const palette = getCurrentPalette();
  const label = document.getElementById('currentThemeLabel');
  const btnText = document.getElementById('themeToggleText');
  const btnIcon = document.getElementById('themeToggleIcon');

  const currentFullName = THEME_NAMES[palette][isLight ? 'light' : 'dark'];
  if (label) label.innerText = currentFullName;
  if (btnText) btnText.innerText = isLight ? 'Passer en Sombre' : 'Passer en Clair';
  if (btnIcon) btnIcon.innerText = isLight ? '🌙' : '☀️';

  const surfaceColor = getComputedStyle(document.body).getPropertyValue('--bg-surface').trim();
  if (surfaceColor) {
    document.getElementById('metaThemeColor')?.setAttribute('content', surfaceColor);
  }
}

async function applyPalette(paletteName, save = true) {
  const targetPalette = normalizePaletteName(paletteName);
  document.body.classList.remove(...PALETTE_KEYS.map(p => `theme-${p}`));
  document.body.classList.remove(...LEGACY_PALETTES.map(p => `theme-${p}`));
  document.body.classList.add(`theme-${targetPalette}`);

  document.querySelectorAll('#paletteSelectionGroup button').forEach(btn => {
    if (btn.getAttribute('data-palette') === targetPalette) {
      btn.classList.add('theme-border-strong', 'btn-primary');
      btn.classList.remove('btn-secondary');
    } else {
      btn.classList.remove('theme-border-strong', 'btn-primary');
      btn.classList.add('btn-secondary');
    }
  });

  const isLight = document.body.classList.contains('light-theme');
  updateThemeUI(isLight);

  if (save) {
    const settings = (await dbGet('settings', 'app_settings')) || { key: 'app_settings' };
    settings.palette = targetPalette;
    settings.activeCustomThemeId = null;
    settings.appearance = { ...NEUTRAL_APPEARANCE };
    await dbPut('settings', settings);
    clearAppliedAppearance();
    appearanceDraft = { ...NEUTRAL_APPEARANCE };
    refreshAppearanceControls();
    highlightSelectedTheme(settings);
    await refreshDashboard();
  }
}

async function toggleTheme() {
  const isLight = document.body.classList.toggle('light-theme');
  updateThemeUI(isLight);

  const settings = (await dbGet('settings', 'app_settings')) || { key: 'app_settings' };
  settings.theme = isLight ? 'light' : 'dark';
  await dbPut('settings', settings);
  await refreshDashboard();
}

async function applyExactFontSize(pxSize, save = true) {
  document.documentElement.style.fontSize = `${pxSize}px`;
  const displayEl = document.getElementById('activeFontSizeDisplay');
  if (displayEl) displayEl.innerText = `${pxSize} px`;

  document.querySelectorAll('#fontSizeButtonsGroup button').forEach(btn => {
    if (parseInt(btn.getAttribute('data-px'), 10) === pxSize) {
      btn.className = 'py-1.5 btn-primary text-xs font-bold transition';
    } else {
      btn.className = 'py-1.5 btn-secondary text-xs font-semibold transition';
    }
  });

  if (save) {
    const settings = (await dbGet('settings', 'app_settings')) || { key: 'app_settings' };
    settings.fontSizePx = pxSize;
    await dbPut('settings', settings);
  }
}

async function toggleHighContrast(enabled) {
  document.body.classList.remove('contrast-125');
  document.body.classList.toggle('high-contrast', enabled);
  const settings = (await dbGet('settings', 'app_settings')) || { key: 'app_settings' };
  settings.highContrast = enabled;
  await dbPut('settings', settings);
}

const NEUTRAL_APPEARANCE = { brightness: 100, contrast: 100, hue: 0, saturation: 100 };

let appearanceDraft = { ...NEUTRAL_APPEARANCE };
let appliedAppearance = { ...NEUTRAL_APPEARANCE };

function normalizeAppearance(src) {
  const a = src || {};
  const num = (v, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  return {
    brightness: num(a.brightness, 100),
    contrast: num(a.contrast, 100),
    hue: num(a.hue, 0),
    saturation: num(a.saturation, 100)
  };
}

function buildInverseAppearanceFilter(app) {
  const b = app.brightness;
  const c = app.contrast;
  const h = app.hue;
  const s = app.saturation;
  if (b === 100 && c === 100 && h === 0 && s === 100) return 'none';
  if (s <= 0) return 'none';
  const invS = (10000 / s).toFixed(2);
  const invC = (10000 / c).toFixed(2);
  const invB = (10000 / b).toFixed(2);
  return `saturate(${invS}%) hue-rotate(${-h}deg) contrast(${invC}%) brightness(${invB}%)`;
}

function applyAppearanceFilters() {
  const b = appliedAppearance.brightness;
  const c = appliedAppearance.contrast;
  const h = appliedAppearance.hue;
  const s = appliedAppearance.saturation;
  const isNeutral = (b === 100 && c === 100 && h === 0 && s === 100);
  const filterValue = isNeutral ? '' : `brightness(${b}%) contrast(${c}%) hue-rotate(${h}deg) saturate(${s}%)`;

  Array.from(document.body.children).forEach(el => {
    if (!el || el.tagName === 'SCRIPT') return;
    el.style.filter = filterValue;
  });

  document.documentElement.style.setProperty('--appearance-icon-filter', buildInverseAppearanceFilter(appliedAppearance));
}

let ICON_TEST_REGEX;
let ICON_SPLIT_REGEX;
try {
  ICON_TEST_REGEX = new RegExp('(?:\\p{Extended_Pictographic}|[\\u2190-\\u21FF\\u2300-\\u23FF\\u25A0-\\u25FF\\u2600-\\u27BF\\u2B00-\\u2BFF\\uFE0F\\u200D])', 'u');
  ICON_SPLIT_REGEX = new RegExp('(?:\\p{Extended_Pictographic}|[\\u2190-\\u21FF\\u2300-\\u23FF\\u25A0-\\u25FF\\u2600-\\u27BF\\u2B00-\\u2BFF\\uFE0F\\u200D])+', 'gu');
} catch (err) {
  ICON_TEST_REGEX = /[\u2190-\u21FF\u2300-\u23FF\u25A0-\u25FF\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u200D\uD83C-\uDBFF\uDC00-\uDFFF]/;
  ICON_SPLIT_REGEX = /[\u2190-\u21FF\u2300-\u23FF\u25A0-\u25FF\u2600-\u27BF\u2B00-\u2BFF\uFE0F\u200D\uD83C-\uDBFF\uDC00-\uDFFF]+/g;
}

let iconWrapScheduled = false;
let iconWrapRunning = false;

function canHostIconSpan(textNode) {
  const parent = textNode.parentElement;
  if (!parent) return false;
  const tag = parent.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'OPTION' || tag === 'TITLE' || tag === 'PRE' || tag === 'CODE') return false;
  if (parent.classList && parent.classList.contains('appearance-icon')) return false;
  if (parent.namespaceURI && parent.namespaceURI.indexOf('svg') !== -1) return false;
  return true;
}

function wrapIconGlyphs(root) {
  if (!root) return 0;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
  const targets = [];
  let node = walker.nextNode();
  while (node) {
    if (node.nodeValue && canHostIconSpan(node) && ICON_TEST_REGEX.test(node.nodeValue)) {
      targets.push(node);
    }
    node = walker.nextNode();
  }

  targets.forEach(textNode => {
    const text = textNode.nodeValue;
    const frag = document.createDocumentFragment();
    let lastIndex = 0;
    let match;
    ICON_SPLIT_REGEX.lastIndex = 0;
    while ((match = ICON_SPLIT_REGEX.exec(text)) !== null) {
      if (match.index > lastIndex) {
        frag.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
      }
      const span = document.createElement('span');
      span.className = 'appearance-icon';
      span.textContent = match[0];
      frag.appendChild(span);
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < text.length) {
      frag.appendChild(document.createTextNode(text.slice(lastIndex)));
    }
    if (textNode.parentNode) textNode.parentNode.replaceChild(frag, textNode);
  });

  return targets.length;
}

function startAppearanceIconProtection() {
  if (!document.body || typeof MutationObserver === 'undefined') return;
  iconWrapRunning = true;
  wrapIconGlyphs(document.body);
  iconWrapRunning = false;

  const observer = new MutationObserver(() => {
    if (iconWrapRunning || iconWrapScheduled) return;
    iconWrapScheduled = true;
    setTimeout(() => {
      iconWrapScheduled = false;
      iconWrapRunning = true;
      wrapIconGlyphs(document.body);
      iconWrapRunning = false;
    }, 60);
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startAppearanceIconProtection);
} else {
  startAppearanceIconProtection();
}

function refreshAppearanceLabels() {
  const lblB = document.getElementById('lblBrightness');
  const lblC = document.getElementById('lblContrast');
  const lblH = document.getElementById('lblHue');
  const lblS = document.getElementById('lblSaturation');
  if (lblB) lblB.innerText = `${appearanceDraft.brightness} %`;
  if (lblC) lblC.innerText = `${appearanceDraft.contrast} %`;
  if (lblH) lblH.innerText = `${appearanceDraft.hue}°`;
  if (lblS) lblS.innerText = `${appearanceDraft.saturation} %`;
}

function refreshAppearanceControls() {
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el) el.value = val;
  };
  setVal('rngBrightness', appearanceDraft.brightness);
  setVal('rngContrast', appearanceDraft.contrast);
  setVal('rngHue', appearanceDraft.hue);
  setVal('rngSaturation', appearanceDraft.saturation);
  refreshAppearanceLabels();
}

function loadAppearanceFromSettings(settings) {
  const hasActiveCustom = !!(settings && settings.activeCustomThemeId);
  appliedAppearance = normalizeAppearance(hasActiveCustom ? settings.appearance : null);
  appearanceDraft = { ...appliedAppearance };
  applyAppearanceFilters();
}

function clearAppliedAppearance() {
  appliedAppearance = { ...NEUTRAL_APPEARANCE };
  applyAppearanceFilters();
}

let appearanceLiveRafId = null;

function onAppearanceSliderChange(key, rawValue) {
  const val = parseInt(rawValue, 10);
  if (isNaN(val)) return;
  appearanceDraft[key] = val;
  appliedAppearance[key] = val;
  refreshAppearanceLabels();

  if (appearanceLiveRafId) cancelAnimationFrame(appearanceLiveRafId);
  appearanceLiveRafId = requestAnimationFrame(() => {
    appearanceLiveRafId = null;
    applyAppearanceFilters();
  });
}

function highlightSelectedTheme(settings) {
  const group = document.getElementById('paletteSelectionGroup');
  if (!group) return;
  const activePalette = getCurrentPalette();
  const activeCustomId = settings && settings.activeCustomThemeId ? settings.activeCustomThemeId : null;

  group.querySelectorAll('button').forEach(btn => {
    const isCustom = btn.hasAttribute('data-custom-theme');
    let isSelected = false;
    if (isCustom) {
      isSelected = !!activeCustomId && btn.getAttribute('data-custom-theme') === activeCustomId;
    } else {
      isSelected = !activeCustomId && btn.getAttribute('data-palette') === activePalette;
    }
    if (isSelected) {
      btn.classList.add('theme-border-strong', 'btn-primary');
      btn.classList.remove('btn-secondary');
    } else {
      btn.classList.remove('theme-border-strong', 'btn-primary');
      btn.classList.add('btn-secondary');
    }
  });
}

function renderCustomThemeButtons(themes) {
  const group = document.getElementById('paletteSelectionGroup');
  if (!group) return;
  group.querySelectorAll('[data-custom-theme]').forEach(el => el.remove());
  (themes || []).forEach(t => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.setAttribute('data-custom-theme', t.id);
    btn.className = 'p-2.5 rounded-xl btn-secondary text-left transition flex items-center justify-between';
    btn.innerHTML = `
      <div>
        <div class="font-bold text-xs theme-text-heading">🎨 ${t.name}</div>
        <div class="text-[9px] theme-text-subtle">Thème personnalisé</div>
      </div>
    `;
    btn.onclick = () => applyCustomTheme(t.id);
    group.appendChild(btn);
  });
}

async function applyCustomTheme(themeId) {
  const settings = (await dbGet('settings', 'app_settings')) || { key: 'app_settings' };
  const list = Array.isArray(settings.customThemes) ? settings.customThemes : [];
  const theme = list.find(t => t.id === themeId);
  if (!theme) return;

  const customPalette = normalizePaletteName(theme.palette);
  document.body.classList.remove(...PALETTE_KEYS.map(p => `theme-${p}`));
  document.body.classList.remove(...LEGACY_PALETTES.map(p => `theme-${p}`));
  document.body.classList.add(`theme-${customPalette}`);
  document.body.classList.toggle('light-theme', !!theme.light);
  updateThemeUI(!!theme.light);

  appliedAppearance = normalizeAppearance(theme.appearance);
  appearanceDraft = { ...appliedAppearance };
  applyAppearanceFilters();
  refreshAppearanceControls();

  settings.palette = customPalette;
  settings.theme = theme.light ? 'light' : 'dark';
  settings.appearance = { ...appliedAppearance };
  settings.activeCustomThemeId = theme.id;
  await dbPut('settings', settings);

  highlightSelectedTheme(settings);
  await refreshDashboard();
}

async function saveCurrentCustomTheme() {
  const input = document.getElementById('customThemeNameInput');
  const name = (input && input.value ? input.value : '').trim();
  if (!name) {
    alert('Indiquez un nom pour ce thème.');
    return;
  }
  const settings = (await dbGet('settings', 'app_settings')) || { key: 'app_settings' };
  if (!Array.isArray(settings.customThemes)) settings.customThemes = [];
  const newTheme = {
    id: 'ct-' + Date.now(),
    name,
    palette: getCurrentPalette(),
    light: document.body.classList.contains('light-theme'),
    appearance: { ...appearanceDraft }
  };
  settings.customThemes.push(newTheme);
  settings.activeCustomThemeId = newTheme.id;
  settings.appearance = { ...newTheme.appearance };
  await dbPut('settings', settings);

  if (input) input.value = '';
  appliedAppearance = { ...newTheme.appearance };
  applyAppearanceFilters();
  renderCustomThemeButtons(settings.customThemes);
  highlightSelectedTheme(settings);
  alert(`Thème « ${name} » enregistré et sélectionné.`);
}

// --- SPLASH & EN-TÊTE ---
function showReassuringSplash(profileName, onComplete = null) {
  const splash = document.getElementById('welcomeSplash');
  const nameEl = document.getElementById('splashName');
  if (nameEl) {
    nameEl.innerText = profileName ? `Bonjour, ${profileName}` : 'Bienvenue';
  }
  if (!splash) {
    if (typeof onComplete === 'function') onComplete();
    return;
  }
  splash.style.display = 'flex';
  splash.style.opacity = '1';
  splash.style.pointerEvents = 'auto';
  setTimeout(() => dismissSplashScreen(onComplete), 1000);
}

function dismissSplashScreen(onComplete = null) {
  const splash = document.getElementById('welcomeSplash');
  if (!splash) {
    if (typeof onComplete === 'function') onComplete();
    return;
  }
  splash.style.pointerEvents = 'none';
  splash.style.opacity = '0';
  setTimeout(() => {
    splash.style.display = 'none';
    if (typeof onComplete === 'function') onComplete();
  }, 500);
}

function applyActiveProfileHeader(profile) {
  if (!profile) return;
  document.getElementById('headerProfileName').innerText = profile.name;
  document.getElementById('headerAvatarCircle').innerText = profile.name.charAt(0) || 'U';
}

// --- BANDEAU TEMPOREL ---
function syncNativeDatePicker() {
  const picker = document.getElementById('nativeDatePicker');
  picker.value = currentDate;

  const parts = currentDate.split('-');
  const d = new Date(parts[0], parts[1] - 1, parts[2]);
  const formatted = d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
  document.getElementById('dateLabelDisplay').innerText = formatted;
}

function renderDateBands() {
  const container = document.getElementById('dateScrollContainer');
  container.innerHTML = '';
  const base = new Date(currentDate + 'T12:00:00');

  for (let i = -7; i <= 7; i++) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    const iso = d.toISOString().split('T')[0];
    const isSelected = (iso === currentDate);

    const btn = document.createElement('button');
    btn.className = `flex-shrink-0 flex flex-col items-center justify-center w-12 py-2 rounded-xl transition touch-target ${
      isSelected ? 'btn-primary font-bold shadow-md scale-105' : 'btn-secondary'
    }`;
    btn.innerHTML = `
      <span class="text-[10px] uppercase">${d.toLocaleDateString('fr-FR', { weekday: 'short' })}</span>
      <span class="text-sm">${d.getDate()}</span>
    `;
    btn.onclick = () => {
      currentDate = iso;
      syncNativeDatePicker();
      renderDateBands();
      refreshDashboard();
    };
    container.appendChild(btn);

    if (isSelected) {
      setTimeout(() => {
        btn.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }, 50);
    }
  }
}

// --- OBSERVANCE DES PRISES ---
async function renderTreatmentBands(dailyLog, allTreatments) {
  const container = document.getElementById('treatmentSlotsContainer');
  container.innerHTML = '';

  let totalSlotsCount = 0;
  let takenSlotsCount = 0;

  const standardIds = TIME_SLOTS.map(s => s.id);
  const customTimeSet = new Set();
  allTreatments.forEach(t => {
    (t.slots || []).forEach(s => {
      if (!standardIds.includes(s)) customTimeSet.add(s);
    });
  });

  const dynamicSlots = [
    ...TIME_SLOTS,
    ...Array.from(customTimeSet).sort().map(timeVal => ({
      id: timeVal,
      label: `Horaire précis (${timeVal})`,
      icon: '⏰'
    }))
  ];

  dynamicSlots.forEach(slot => {
    const slotTreatments = allTreatments.filter(t => t.slots && t.slots.includes(slot.id));
    if (slotTreatments.length === 0) return;

    const slotHoursList = Array.from(new Set(
      slotTreatments
        .map(t => t.slotHours?.[slot.id] || DEFAULT_SLOT_HOURS[slot.id] || (slot.id.includes(':') ? slot.id : ''))
        .filter(Boolean)
    )).sort();
    const headerHourTag = slotHoursList.length > 0 ? ` • ⏰ ${slotHoursList.join(' / ')}` : '';

    const slotBlock = document.createElement('div');
    slotBlock.className = 'theme-inner p-3 theme-border';

    let innerHTML = `
      <div class="flex items-center justify-between text-[11px] font-semibold theme-text-muted mb-2 uppercase tracking-wide">
        <span>${slot.icon} ${slot.label}${headerHourTag}</span>
      </div>
      <div class="space-y-2">
    `;

    slotTreatments.forEach(t => {
      totalSlotsCount++;
      const key = `${t.id}_${slot.id}`;
      const adRecord = dailyLog.adherence[key] || { status: 'pending', timestamp: null };
      const status = adRecord.status || 'pending';
      const timeStr = adRecord.timestamp ? `à ${adRecord.timestamp}` : '';

      if (status === 'taken') takenSlotsCount++;

      let statusBadge = '<span class="text-xs theme-text-subtle">En attente</span>';
      let itemBoxStyle = 'theme-surface theme-border';
      if (status === 'taken') {
        statusBadge = `<span class="text-xs badge-status-optimal font-bold">✓ Pris ${timeStr}</span>`;
        itemBoxStyle = 'badge-box-optimal';
      } else if (status === 'missed') {
        statusBadge = '<span class="text-xs badge-status-danger font-bold">✕ Sauté</span>';
        itemBoxStyle = 'badge-box-danger';
      }

      const matchingBlock = (t.intakeBlocks || []).find(b => b.slotKey === slot.id);
      const blockForm = matchingBlock?.form || t.form;
      const blockQty = matchingBlock?.posologyValue ?? t.posologyValue;
      const blockUnit = matchingBlock?.posologyUnit || t.posologyUnit || 'quantité';
      const posologyLabel = blockQty ? `${blockQty} (${blockUnit})` : (t.dosage || '');
      const slotHourBadge = matchingBlock?.time || t.slotHours?.[slot.id] || DEFAULT_SLOT_HOURS[slot.id] || '';
      const metaLine = [blockForm, posologyLabel, slotHourBadge ? `⏰ ${slotHourBadge}` : ''].filter(Boolean).join(' • ');
          const lowStockBadge = (t.stockAlertEnabled && typeof t.stockRemaining === 'number' && t.stockRemaining <= (t.stockThreshold ?? 0))
            ? `<span class="text-[10px] badge-status-warning block mt-1">⚠️ Stock bas : ${t.stockRemaining} ${t.posologyUnit || 'quantité'}</span>`
            : '';

          innerHTML += `
            <div class="flex items-center justify-between p-2.5 rounded-lg ${itemBoxStyle} transition">
              <div onclick="openTreatmentDetailModal('${t.id}')" class="cursor-pointer pr-2 flex-1">
                <span class="text-xs font-medium theme-text-heading block hover:opacity-80">${t.name}<span class="info-pill-badge">i</span></span>
                <span class="text-[10px] theme-text-muted">${metaLine}</span>
                ${lowStockBadge}
              </div>
              <button onclick="toggleAdherence('${key}')" class="touch-target px-3 py-1 rounded-lg theme-surface theme-border text-xs font-semibold hover:border-strong transition shadow flex-shrink-0">
                ${statusBadge}
              </button>
            </div>
          `;
    });

    innerHTML += `</div>`;
    slotBlock.innerHTML = innerHTML;
    container.appendChild(slotBlock);
  });

  const scoreEl = document.getElementById('adherenceScore');
  const progressBar = document.getElementById('adherenceProgressBar');

  if (totalSlotsCount === 0) {
    scoreEl.innerText = 'Aucune prise programmée';
    progressBar.style.width = '0%';
  } else {
    const pct = Math.round((takenSlotsCount / totalSlotsCount) * 100);
    scoreEl.innerText = `${pct}% validé (${takenSlotsCount}/${totalSlotsCount})`;
    progressBar.style.width = `${pct}%`;
  }
}

async function adjustTreatmentStockOnAdherence(treatmentId, prevStatus, nextStatus) {
  const treatment = await dbGet('treatments', treatmentId);
  if (!treatment || !treatment.stockAlertEnabled || typeof treatment.stockRemaining !== 'number') return;

  const step = Number(treatment.posologyValue) || 1;
  let updated = false;

  if (prevStatus !== 'taken' && nextStatus === 'taken') {
    treatment.stockRemaining = Math.max(0, Math.round((treatment.stockRemaining - step) * 100) / 100);
    updated = true;
  } else if (prevStatus === 'taken' && nextStatus !== 'taken') {
    treatment.stockRemaining = Math.round((treatment.stockRemaining + step) * 100) / 100;
    updated = true;
  }

  if (updated) {
    await dbPut('treatments', treatment);
    if (nextStatus === 'taken' && treatment.stockRemaining <= (treatment.stockThreshold ?? 0)) {
      const msg = `Stock faible pour ${treatment.name} : il reste ${treatment.stockRemaining} (${treatment.posologyUnit || 'quantité'}).`;
      window.AppLogger?.warn('ui.js::adjustTreatmentStockOnAdherence', msg);
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('Alerte Stock Complément', { body: msg });
      }
    }
  }
}

async function toggleAdherence(slotKey) {
  const log = await getOrCreateDailyLog(currentDate);
  const curRecord = log.adherence[slotKey] || { status: 'pending', timestamp: null };
  const curStatus = curRecord.status;

  let nextStatus = 'pending';
  let nextTimestamp = null;

  if (curStatus === 'pending') {
    nextStatus = 'taken';
    const now = new Date();
    nextTimestamp = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  } else if (curStatus === 'taken') {
    nextStatus = 'missed';
  }

  const lastUnderscore = slotKey.lastIndexOf('_');
  const treatmentId = lastUnderscore > -1 ? slotKey.substring(0, lastUnderscore) : slotKey;
  await adjustTreatmentStockOnAdherence(treatmentId, curStatus, nextStatus);

  log.adherence[slotKey] = { status: nextStatus, timestamp: nextTimestamp };
  await dbPut('dailyLogs', log);
  refreshDashboard();
}

// --- FACTEURS DE BIEN-ÊTRE & SLIDERS ---
function getStatusClassForScore(val) {
  if (val >= 8) return 'badge-status-optimal';
  if (val >= 6) return 'badge-status-good';
  if (val >= 4) return 'badge-status-warning';
  return 'badge-status-danger';
}

async function renderEvaluationFactors(dailyLog, allFactors) {
  const fav = document.getElementById('favoriteFactorsList');
  const occ = document.getElementById('occasionalFactorsList');

  fav.innerHTML = '';
  occ.innerHTML = '';

  let sum = 0;
  let count = 0;

  const sortedFactors = sortWellbeingFactors(allFactors);

  sortedFactors.forEach((factor, idx) => {
    const colorIdx = typeof factor.colorIndex === 'number' ? (factor.colorIndex % 6) : (idx % 6);

    if (factor.category === 'occasional') {
      const div = document.createElement('div');
      div.className = `flex items-center justify-between p-2.5 rounded-lg theme-inner theme-border factor-color-${colorIdx}`;
      const labelHtml = `
        <span class="text-xs font-medium theme-text-main flex items-center space-x-2">
          <span class="w-2 h-2 rounded-full factor-dot-${colorIdx} inline-block"></span>
          <span>${factor.label}</span>
        </span>
      `;
      if (factor.evalType === 'notify') {
        const mode = factor.inputMode === 'text' ? 'text' : 'number';
        const storedEntry = dailyLog.factorEntries ? dailyLog.factorEntries[factor.id] : '';
        const entryValue = storedEntry !== undefined && storedEntry !== null ? String(storedEntry).replace(/"/g, '&quot;') : '';
        div.innerHTML = `
          ${labelHtml}
          <input type="${mode === 'text' ? 'text' : 'number'}" ${mode === 'number' ? 'inputmode="numeric" step="any"' : ''}
                 value="${entryValue}"
                 oninput="updateFactorEntry('${factor.id}', this.value)"
                 class="w-24 px-2 py-1 input-theme text-xs">
        `;
      } else {
        const checked = !!dailyLog.occasional[factor.id];
        div.innerHTML = `
          ${labelHtml}
          <input type="checkbox" ${checked ? 'checked' : ''} onchange="toggleOccasional('${factor.id}', this.checked)" class="theme-checkbox">
        `;
      }
      occ.appendChild(div);
      return;
    }

    const val = dailyLog.evaluations[factor.id] !== undefined ? dailyLog.evaluations[factor.id] : (factor.defaultValue ?? 5);
    sum += val;
    count++;

    const statusClass = getStatusClassForScore(val);

    const el = document.createElement('div');
    el.className = `theme-inner p-3 theme-border factor-color-${colorIdx} space-y-2 glow-card`;
    el.innerHTML = `
      <div class="flex justify-between items-center text-xs">
        <span onclick="openFactorDetailModal('${factor.id}')" class="font-medium theme-text-heading cursor-pointer hover:opacity-80 flex items-center space-x-1.5">
          <span class="w-2 h-2 rounded-full factor-dot-${colorIdx} inline-block"></span>
          <span>${factor.label}</span>
          <span class="text-[10px] theme-text-subtle">📈</span>
        </span>
        <span class="font-bold ${statusClass}" id="val_${factor.id}">${val}/10</span>
      </div>
      <div class="drag-slider-track" id="track_${factor.id}">
        <div class="drag-slider-fill" id="fill_${factor.id}" style="width: ${val * 10}%;"></div>
        <div class="drag-slider-thumb flex items-center justify-center font-bold text-[10px]" 
             id="thumb_${factor.id}" style="left: calc(${val * 10}% - 16px);">
          <span id="thumbVal_${factor.id}">${val}</span>
        </div>
      </div>
    `;

    fav.appendChild(el);
  });

  const avgScoreEl = document.getElementById('dailyAvgScore');
  const badgeEl = document.getElementById('dailyAvgBadge');

  if (count > 0) {
    const avg = (sum / count).toFixed(1);
    avgScoreEl.innerText = `${avg}/10`;
    avgScoreEl.className = `text-base font-extrabold ${getStatusClassForScore(parseFloat(avg))}`;

    badgeEl.classList.remove('hidden');
    if (avg >= 8) {
      badgeEl.innerText = 'Optimal';
      badgeEl.className = 'text-[10px] px-1.5 py-0.5 rounded badge-box-optimal';
    } else if (avg >= 6) {
      badgeEl.innerText = 'Bon';
      badgeEl.className = 'text-[10px] px-1.5 py-0.5 rounded badge-box-good';
    } else if (avg >= 4) {
      badgeEl.innerText = 'Moyen';
      badgeEl.className = 'text-[10px] px-1.5 py-0.5 rounded badge-box-warning';
    } else {
      badgeEl.innerText = 'Difficile';
      badgeEl.className = 'text-[10px] px-1.5 py-0.5 rounded badge-box-danger';
    }
  } else {
    avgScoreEl.innerText = '--/10';
    badgeEl.classList.add('hidden');
  }

  document.getElementById('dailyNoteTextarea').value = dailyLog.notes || '';
}

async function updateSlider(factorId, value) {
  const valNum = parseInt(value, 10);
  const valDisplay = document.getElementById(`val_${factorId}`);
  if (valDisplay) {
    valDisplay.innerText = `${valNum}/10`;
    valDisplay.className = `font-bold ${getStatusClassForScore(valNum)}`;
  }

  const log = await getOrCreateDailyLog(currentDate);
  log.evaluations[factorId] = valNum;
  await dbPut('dailyLogs', log);

  const factors = await getProfileFactors();
  const numFactors = factors.filter(f => f.category !== 'occasional');
  let sum = 0;
  numFactors.forEach(f => {
    sum += (log.evaluations[f.id] !== undefined ? log.evaluations[f.id] : (f.defaultValue ?? 5));
  });
  if (numFactors.length > 0) {
    const avg = (sum / numFactors.length).toFixed(1);
    const avgScoreEl = document.getElementById('dailyAvgScore');
    avgScoreEl.innerText = `${avg}/10`;
    avgScoreEl.className = `text-base font-extrabold ${getStatusClassForScore(parseFloat(avg))}`;
  }
}

async function toggleOccasional(factorId, checked) {
  const log = await getOrCreateDailyLog(currentDate);
  log.occasional[factorId] = checked;
  await dbPut('dailyLogs', log);
}

async function updateFactorEntry(factorId, value) {
  const log = await getOrCreateDailyLog(currentDate);
  if (!log.factorEntries) log.factorEntries = {};
  log.factorEntries[factorId] = value;
  await dbPut('dailyLogs', log);
}

function setupNotesListener() {
  const textarea = document.getElementById('dailyNoteTextarea');
  const statusEl = document.getElementById('noteSavedStatus');

  textarea.addEventListener('input', () => {
    statusEl.innerText = 'Modification...';
    statusEl.className = 'text-[10px] badge-status-warning';

    clearTimeout(noteDebounceTimer);
    noteDebounceTimer = setTimeout(async () => {
      const log = await getOrCreateDailyLog(currentDate);
      log.notes = textarea.value;
      await dbPut('dailyLogs', log);
      statusEl.innerText = 'Enregistré';
      statusEl.className = 'text-[10px] theme-text-subtle';
    }, 600);
  });
}

function attachStrictDragListeners(factors) {
  factors.filter(f => f.category !== 'occasional').forEach(f => {
    const track = document.getElementById(`track_${f.id}`);
    const thumb = document.getElementById(`thumb_${f.id}`);
    const fill = document.getElementById(`fill_${f.id}`);
    const display = document.getElementById(`val_${f.id}`);
    const thumbVal = document.getElementById(`thumbVal_${f.id}`);
    if (!track || !thumb) return;

    let isDragging = false;
    let startX = 0;
    let hasMoved = false;

    const onTouchStart = (e) => {
      isDragging = true;
      hasMoved = false;
      startX = e.touches ? e.touches[0].clientX : e.clientX;
      thumb.style.transition = 'none';
      fill.style.transition = 'none';
    };

    const onTouchMove = (e) => {
      if (!isDragging) return;
      const currentX = e.touches ? e.touches[0].clientX : e.clientX;
      if (Math.abs(currentX - startX) > 4) hasMoved = true;
      if (!hasMoved) return;

      const rect = track.getBoundingClientRect();
      let ratio = (currentX - rect.left) / rect.width;
      ratio = Math.max(0, Math.min(1, ratio));
      const score = Math.round(ratio * 10);

      fill.style.width = `${ratio * 100}%`;
      thumb.style.left = `calc(${ratio * 100}% - 16px)`;
      display.innerText = `${score}/10`;
      display.className = `font-bold ${getStatusClassForScore(score)}`;
      thumbVal.innerText = score;
    };

    const onTouchEnd = async () => {
      if (!isDragging) return;
      isDragging = false;
      thumb.style.transition = '';
      fill.style.transition = '';

      if (hasMoved) {
        const currentScore = parseInt(thumbVal.innerText, 10);
        await updateSlider(f.id, currentScore);
      }
    };

    thumb.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd);

    thumb.addEventListener('mousedown', onTouchStart);
    window.addEventListener('mousemove', onTouchMove);
    window.addEventListener('mouseup', onTouchEnd);
  });
}

let screenWakeLockSentinel = null;
let wakeLockDesired = false;

function switchSettingsTab(tabName) {
  const genPane = document.getElementById('settingsTabGeneral');
  const appPane = document.getElementById('settingsTabAppearance');
  const dbgPane = document.getElementById('settingsTabDebug');
  const btnGen = document.getElementById('btnSettingsTabGeneral');
  const btnApp = document.getElementById('btnSettingsTabAppearance');
  const btnDbg = document.getElementById('btnSettingsTabDebug');

  const debugTabVisible = btnDbg ? !btnDbg.classList.contains('hidden') : false;

  let target = 'general';
  if (tabName === 'appearance') target = 'appearance';
  else if (tabName === 'debug' && debugTabVisible) target = 'debug';

  genPane?.classList.toggle('hidden', target !== 'general');
  appPane?.classList.toggle('hidden', target !== 'appearance');
  dbgPane?.classList.toggle('hidden', target !== 'debug');

  if (btnGen) btnGen.className = `px-3 py-1.5 rounded-lg text-xs font-semibold ${target === 'general' ? 'btn-primary' : 'btn-secondary'}`;
  if (btnApp) btnApp.className = `px-3 py-1.5 rounded-lg text-xs font-semibold ${target === 'appearance' ? 'btn-primary' : 'btn-secondary'}`;
  if (btnDbg) {
    btnDbg.className = `px-3 py-1.5 rounded-lg text-xs font-semibold ${target === 'debug' ? 'btn-primary' : 'btn-secondary'}`;
    if (!debugTabVisible) btnDbg.classList.add('hidden');
  }

  if (target === 'debug') updateDebugStatusIndicators();
  if (target === 'appearance') refreshAppearanceControls();
}

function updateDebugStatusIndicators() {
  const permEl = document.getElementById('debugNotifyPermStatus');
  if (permEl) {
    const perm = 'Notification' in window ? Notification.permission : 'non-supporté';
    permEl.innerText = perm;
    permEl.className = `font-bold ${perm === 'granted' ? 'badge-status-optimal' : 'badge-status-warning'}`;
  }

  const wlEl = document.getElementById('debugWakeLockStatus');
  if (wlEl) {
    const isActive = !!screenWakeLockSentinel;
    wlEl.innerText = isActive ? 'Actif (écran maintenu)' : 'Inactif';
    wlEl.className = `font-bold ${isActive ? 'badge-status-optimal' : 'theme-text-subtle'}`;
  }
}

async function toggleDebugMode(enabled, save = true) {
  const tabBtn = document.getElementById('btnSettingsTabDebug');
  if (tabBtn) {
    tabBtn.classList.toggle('hidden', !enabled);
  }
  if (!enabled) {
    switchSettingsTab('general');
  }
  if (save) {
    const settings = (await dbGet('settings', 'app_settings')) || { key: 'app_settings' };
    settings.debugMode = !!enabled;
    await dbPut('settings', settings);
  }
}

async function toggleScreenWakeLock(enabled, save = true) {
  wakeLockDesired = !!enabled;
  const chk = document.getElementById('chkWakeLock');
  if (chk) chk.checked = wakeLockDesired;

  if (wakeLockDesired) {
    if (!('wakeLock' in navigator)) {
      window.AppLogger?.warn('ui.js::toggleScreenWakeLock', 'Screen Wake Lock non supporté par ce navigateur');
      if (save) alert('Le verrouillage d’écran (Wake Lock) n’est pas pris en charge par ce navigateur.');
      wakeLockDesired = false;
      if (chk) chk.checked = false;
    } else {
      try {
        screenWakeLockSentinel = await navigator.wakeLock.request('screen');
        window.AppLogger?.info('ui.js::toggleScreenWakeLock', 'Verrouillage d’écran activé');
        screenWakeLockSentinel.addEventListener('release', () => {
          screenWakeLockSentinel = null;
          updateDebugStatusIndicators();
        });
      } catch (err) {
        window.AppLogger?.error('ui.js::toggleScreenWakeLock', 'Échec activation Wake Lock', err);
        if (save) alert(`Impossible d’activer le verrouillage d’écran : ${err.message || err}`);
        wakeLockDesired = false;
        if (chk) chk.checked = false;
      }
    }
  } else if (screenWakeLockSentinel) {
    try {
      await screenWakeLockSentinel.release();
    } catch (_) {}
    screenWakeLockSentinel = null;
    window.AppLogger?.info('ui.js::toggleScreenWakeLock', 'Verrouillage d’écran désactivé');
  }

  updateDebugStatusIndicators();

  if (save) {
    const settings = (await dbGet('settings', 'app_settings')) || { key: 'app_settings' };
    settings.wakeLockEnabled = wakeLockDesired;
    await dbPut('settings', settings);
  }
}

async function testAndroidNotificationNow() {
  try {
    if (!('Notification' in window)) {
      alert('API Notification non disponible sur ce navigateur.');
      return;
    }
    if (Notification.permission !== 'granted') {
      const perm = await Notification.requestPermission();
      updateDebugStatusIndicators();
      if (perm !== 'granted') {
        window.AppLogger?.warn('ui.js::testAndroidNotificationNow', 'Permission refusée lors du test', { perm });
        alert(`Permission notification non accordée (${perm}). Autorisez les notifications dans les paramètres Android.`);
        return;
      }
    }

    const now = new Date();
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const sent = await sendNativePhoneNotification(
      `Test Notification Android (${hhmm})`,
      'Si cette alerte apparaît dans votre barre Android, vos rappels sont opérationnels.',
      'all',
      'Test Notification Android',
      true
    );
    updateDebugStatusIndicators();
    if (sent) {
      window.AppLogger?.info('ui.js::testAndroidNotificationNow', 'Notification de test envoyée', { hhmm });
    } else {
      window.AppLogger?.error('ui.js::testAndroidNotificationNow', 'Notification de test non affichée', { hhmm });
      alert('Notification non affichée : vérifiez que les notifications de l’application sont autorisées dans les paramètres Android.');
    }
  } catch (err) {
    window.AppLogger?.error('ui.js::testAndroidNotificationNow', 'Erreur envoi notification test', err);
    alert(`Erreur lors de l'envoi de la notification : ${err.message || err}`);
  }
}

// --- MODALES PARAMÈTRES & NOTIFICATIONS ---
async function openSettingsModal() {
  const settings = (await dbGet('settings', 'app_settings')) || {};
  const timeSlots = settings.timeSlots || { matin: '08:00', midi: '12:30', soir: '19:30', coucher: '22:30' };
  if (document.getElementById('timeSlot_matin')) document.getElementById('timeSlot_matin').value = timeSlots.matin || '08:00';
  if (document.getElementById('timeSlot_midi')) document.getElementById('timeSlot_midi').value = timeSlots.midi || '12:30';
  if (document.getElementById('timeSlot_soir')) document.getElementById('timeSlot_soir').value = timeSlots.soir || '19:30';
  if (document.getElementById('timeSlot_coucher')) document.getElementById('timeSlot_coucher').value = timeSlots.coucher || '22:30';

  const notifyBtn = document.getElementById('btnRequestNotify');
  if (notifyBtn && 'Notification' in window && Notification.permission === 'granted') {
    notifyBtn.innerText = '✓ Alertes actives';
    notifyBtn.className = 'px-2.5 py-1 badge-box-optimal text-[11px] font-semibold';
  }

  document.getElementById('chkHighContrast').checked = !!settings.highContrast;
  const debugEnabled = !!settings.debugMode;
  const chkDebug = document.getElementById('chkDebugMode');
  if (chkDebug) chkDebug.checked = debugEnabled;
  await toggleDebugMode(debugEnabled, false);
  switchSettingsTab('general');

  const chkWl = document.getElementById('chkWakeLock');
  if (chkWl) chkWl.checked = !!settings.wakeLockEnabled || !!screenWakeLockSentinel;
  updateDebugStatusIndicators();

  loadAppearanceFromSettings(settings);
  refreshAppearanceControls();
  renderCustomThemeButtons(settings.customThemes || []);
  highlightSelectedTheme(settings);

  document.getElementById('settingsModal').classList.remove('hidden');
}

function closeSettingsModal() {
  document.getElementById('settingsModal').classList.add('hidden');
}

async function saveTimeSlotPreference(slot, val) {
  const settings = (await dbGet('settings', 'app_settings')) || { key: 'app_settings' };
  if (!settings.timeSlots) settings.timeSlots = {};
  settings.timeSlots[slot] = val;
  await dbPut('settings', settings);
}

async function requestNotificationAccess() {
  if (!('Notification' in window)) {
    alert('Les notifications ne sont pas prises en charge par ce navigateur.');
    return;
  }
  const perm = await Notification.requestPermission();
  if (perm === 'granted') {
    const btn = document.getElementById('btnRequestNotify');
    if (btn) {
      btn.innerText = '✓ Alertes actives';
      btn.className = 'px-2.5 py-1 badge-box-optimal text-[11px] font-semibold';
    }
    window.AppLogger?.info('ui.js::requestNotificationAccess', 'Notifications système autorisées sur le téléphone');
  } else {
    alert('Autorisation refusée ou bloquée par les paramètres du téléphone.');
  }
}

let lastTriggeredReminderSlot = 'all';
let lastTriggeredReminderLabel = 'Rappel de prise';
const firedRemindersSession = new Set();

let reminderFactorDrafts = {};
let reminderCheckDrafts = {};
let reminderEntryDrafts = {};
let reminderDraftKey = null;

const DEFAULT_SLOT_HOURS = {
  matin: '08:00',
  midi: '12:30',
  soir: '19:30',
  coucher: '22:30'
};

function resolveIntakeBlockForSlot(treatment, slotKey) {
  const blocks = treatment.intakeBlocks || [];
  return blocks.find(b => b.slotKey === slotKey || b.time === slotKey) || null;
}

function formatIntakeDose(treatment, slotKey) {
  const blk = resolveIntakeBlockForSlot(treatment, slotKey);
  const qty = blk?.posologyValue ?? treatment.posologyValue ?? 1;
  const unit = blk?.posologyUnit || treatment.posologyUnit || 'quantité';
  const time = blk?.time || treatment.slotHours?.[slotKey] || (String(slotKey).includes(':') ? slotKey : '');
  return {
    qty,
    unit,
    time,
    form: blk?.form || treatment.form || ''
  };
}

async function renderScheduledReminderDoses(slotId = 'all', slotLabel = 'Rappel de prise') {
  const log = await getOrCreateDailyLog(currentDate);
  const allTreatments = await getProfileTreatments();

  const reminderEntries = [];
  allTreatments.forEach(t => {
    const slots = t.slots || [];
    if (slotId === 'all') {
      slots.forEach(s => reminderEntries.push({ treatment: t, slot: s }));
    } else if (slots.includes(slotId)) {
      reminderEntries.push({ treatment: t, slot: slotId });
    }
  });

  let reminderInfos = [];
  if (slotId === 'info' && typeof getProfileInformations === 'function') {
    try {
      const allInfos = await getProfileInformations();
      reminderInfos = allInfos.filter(inf => inf && inf.title === slotLabel);
      if (reminderInfos.length === 0) reminderInfos = allInfos;
    } catch (_) {}
  }

  const countBadge = document.getElementById('srTreatmentsCountBadge');
  if (countBadge) {
    if (reminderEntries.length > 0) {
      countBadge.innerText = `${reminderEntries.length} prise${reminderEntries.length > 1 ? 's' : ''}`;
    } else if (reminderInfos.length > 0) {
      countBadge.innerText = `${reminderInfos.length} information${reminderInfos.length > 1 ? 's' : ''}`;
    } else {
      countBadge.innerText = '0 prise';
    }
  }

  const listEl = document.getElementById('srTreatmentsList');
  listEl.innerHTML = '';

  reminderInfos.forEach(inf => {
    const card = document.createElement('div');
    card.className = 'p-3 rounded-lg theme-inner theme-border space-y-1';
    const titleTxt = String(inf.title || 'Information').replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const noteTxt = String(inf.note || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\n/g, '<br>');
    card.innerHTML = `
      <div class="text-xs font-bold theme-text-heading">📌 ${titleTxt}</div>
      <div class="text-[11px] theme-text-main">${noteTxt}</div>
    `;
    listEl.appendChild(card);
  });

  if (reminderEntries.length === 0 && reminderInfos.length === 0) {
    listEl.innerHTML = `<div class="theme-inner p-3 theme-border text-[11px] theme-text-subtle">Aucun complément programmé sur ce créneau.</div>`;
    return;
  }

  reminderEntries.forEach(({ treatment, slot }) => {
    const key = `${treatment.id}_${slot}`;
    const adRecord = log.adherence[key] || { status: 'pending', timestamp: null };
    const isTaken = adRecord.status === 'taken';
    const dose = formatIntakeDose(treatment, slot);
    const scheduledTime = dose.time ? ` à ${dose.time}` : '';

    const card = document.createElement('div');
    card.className = `p-3 rounded-lg flex items-center justify-between transition ${
      isTaken ? 'badge-box-optimal' : 'theme-inner theme-border'
    }`;
    card.innerHTML = `
      <div class="pr-2 flex-1">
        <div class="text-xs font-bold theme-text-heading">${treatment.name}</div>
        <div class="text-[11px] theme-text-main mt-0.5">
          Posologie : <strong>${dose.qty} ${dose.unit}</strong> • ${dose.form}
        </div>
        <div class="text-[10px] theme-text-subtle mt-0.5">Créneau : ${slot}${scheduledTime}</div>
      </div>
      <button type="button" onclick="validateReminderDose('${key}', '${slotId}', '${slotLabel.replace(/'/g, "\\'")}')"
              class="touch-target px-3 py-1.5 rounded-lg ${isTaken ? 'theme-surface theme-border badge-status-optimal' : 'btn-primary'} text-xs font-bold shadow flex-shrink-0">
        ${isTaken ? `✓ Pris${adRecord.timestamp ? ' à ' + adRecord.timestamp : ''}` : '✓ Valider la prise'}
      </button>
    `;
    listEl.appendChild(card);
  });
}

let reminderEvalNoticeShown = false;

function switchScheduledReminderTab(tabName) {
  const isEval = tabName === 'eval';

  if (!isEval) {
    reminderEvalNoticeShown = false;
  }

  document.getElementById('srTabDoses')?.classList.toggle('hidden', isEval);
  document.getElementById('srTabEval')?.classList.toggle('hidden', !isEval);

  const btnDoses = document.getElementById('srTabBtnDoses');
  const btnEval = document.getElementById('srTabBtnEval');
  if (btnDoses) btnDoses.className = `px-3 py-1.5 rounded-lg text-xs font-semibold ${isEval ? 'btn-secondary' : 'btn-primary'}`;
  if (btnEval) btnEval.className = `px-3 py-1.5 rounded-lg text-xs font-semibold ${isEval ? 'btn-primary' : 'btn-secondary'}`;

  document.getElementById('srBtnNext')?.classList.toggle('hidden', isEval);
  document.getElementById('srBtnBack')?.classList.toggle('hidden', !isEval);
  document.getElementById('srBtnValidate')?.classList.toggle('hidden', !isEval);

  if (isEval && !reminderEvalNoticeShown) {
    reminderEvalNoticeShown = true;
    const occasionalEl = document.getElementById('srFactorsOccasionalList');
    if (occasionalEl) occasionalEl.classList.remove('hidden');
    const arrowEl = document.getElementById('srArrowOccasional');
    if (arrowEl) arrowEl.innerText = '▾';
    setTimeout(() => {
      alert("Facteurs de suivi : pour des raisons de praticité, il est conseillé de limiter le nombre de facteurs au strict nécessaire afin de ne pas mobiliser trop de temps sur chaque notification.");
    }, 80);
  }
}

function toggleReminderFactorSection(section) {
  const listEl = document.getElementById('srFactorsOccasionalList');
  const arrowEl = document.getElementById('srArrowOccasional');
  if (!listEl) return;
  listEl.classList.remove('hidden');
  if (arrowEl) arrowEl.innerText = '▾';
}

function getReminderFactorEvalType(f) {
  if (f.evalType === 'check') return 'check';
  if (f.evalType === 'score') return 'score';
  if (f.evalType === 'notify') return 'notify';
  return f.category === 'occasional' ? 'check' : 'score';
}

function buildReminderFactorCard(f, log) {
  const evalType = getReminderFactorEvalType(f);
  const favTag = f.category === 'favorite'
    ? '<span class="text-[9px] px-1.5 py-0.5 rounded badge-box-optimal ml-1">Journalier</span>'
    : '';

  let evaluationHtml = '';
  if (evalType === 'check') {
    const stored = log.occasional ? !!log.occasional[f.id] : false;
    const draft = reminderCheckDrafts[f.id];
    const checked = draft !== undefined ? !!draft : stored;
    evaluationHtml = `
      <label class="flex items-center justify-between text-xs">
        <span class="text-[10px] theme-text-subtle">Évaluation (cocher si présent)</span>
        <input type="checkbox" ${checked ? 'checked' : ''} onchange="onReminderCheckToggle('${f.id}', this.checked)" class="theme-checkbox">
      </label>
    `;
  } else if (evalType === 'notify') {
    const mode = f.inputMode === 'text' ? 'text' : 'number';
    const storedEntry = log.factorEntries ? log.factorEntries[f.id] : undefined;
    const draftEntry = reminderEntryDrafts[f.id];
    const currentEntry = draftEntry !== undefined ? draftEntry : storedEntry;
    const entryValue = currentEntry !== undefined && currentEntry !== null ? String(currentEntry).replace(/"/g, '&quot;') : '';
    evaluationHtml = `
      <div class="flex justify-between items-center text-xs">
        <span class="text-[10px] theme-text-subtle">Saisie ${mode === 'text' ? 'texte' : 'valeur'}</span>
      </div>
      <input type="${mode === 'text' ? 'text' : 'number'}" ${mode === 'number' ? 'inputmode="numeric" step="any"' : ''} value="${entryValue}"
             oninput="onReminderEntryInput('${f.id}', this.value)"
             class="w-full px-2 py-1.5 input-theme text-xs">
    `;
  } else {
    const storedVal = log.evaluations ? log.evaluations[f.id] : undefined;
    const draftVal = reminderFactorDrafts[f.id];
    const hasValue = draftVal !== undefined || storedVal !== undefined;
    const currentVal = draftVal !== undefined ? draftVal : storedVal;
    const sliderVal = hasValue ? currentVal : 5;
    const valueLabel = hasValue
      ? `${currentVal}/10`
      : '<span class="text-[10px] font-normal theme-text-subtle">Non renseigné</span>';
    const valueClass = hasValue
      ? `font-bold ${getStatusClassForScore(currentVal)}`
      : 'font-bold theme-text-subtle';
    evaluationHtml = `
      <div class="flex justify-between items-center text-xs">
        <span class="text-[10px] theme-text-subtle">Évaluation</span>
        <span class="${valueClass}" id="sr_val_${f.id}">${valueLabel}</span>
      </div>
      <input type="range" min="0" max="10" step="1" value="${sliderVal}" data-sr-factor="${f.id}"
             oninput="updateReminderFactorPreview('${f.id}', this.value)"
             class="w-full h-2 theme-surface rounded-lg appearance-none cursor-pointer theme-checkbox">
    `;
  }

  const item = document.createElement('div');
  item.className = 'theme-inner p-2.5 theme-border space-y-1.5';
  item.innerHTML = `
    <div class="flex justify-between items-center text-xs">
      <span class="theme-text-heading font-medium">${f.label}${favTag}</span>
    </div>
    ${evaluationHtml}
  `;
  return item;
}

function renderReminderFactors(allFactors, log) {
  const favEl = document.getElementById('srFactorsFavoriteList');
  const occEl = document.getElementById('srFactorsOccasionalList');
  if (!favEl || !occEl) return;

  favEl.innerHTML = '';
  occEl.innerHTML = '';

  sortWellbeingFactors(allFactors).forEach(f => {
    const card = buildReminderFactorCard(f, log);
    if (f.category === 'occasional') occEl.appendChild(card);
    else favEl.appendChild(card);
  });

  if (favEl.children.length === 0) {
    favEl.innerHTML = `<div class="theme-inner p-3 theme-border text-[11px] theme-text-subtle">Aucun facteur journalier.</div>`;
  }
  if (occEl.children.length === 0) {
    occEl.innerHTML = `<div class="theme-inner p-3 theme-border text-[11px] theme-text-subtle">Aucun facteur ponctuel.</div>`;
  }
}

function onReminderCheckToggle(factorId, checked) {
  reminderCheckDrafts[factorId] = !!checked;
}

function onReminderEntryInput(factorId, value) {
  reminderEntryDrafts[factorId] = value;
}

async function openScheduledReminderModal(slotId = 'all', slotLabel = 'Rappel de prise') {
  try {
    lastTriggeredReminderSlot = slotId;
    lastTriggeredReminderLabel = slotLabel;

    const todayIso = new Date().toISOString().split('T')[0];
    if (currentDate !== todayIso) {
      currentDate = todayIso;
      syncNativeDatePicker();
      renderDateBands();
    }

    const draftKey = `${currentDate}|${slotId}`;
    if (reminderDraftKey !== draftKey) {
      reminderFactorDrafts = {};
      reminderCheckDrafts = {};
      reminderEntryDrafts = {};
      reminderDraftKey = draftKey;
    }

    const log = await getOrCreateDailyLog(currentDate);
    const allFactors = await getProfileFactors();

    document.getElementById('srModalTitle').innerText = slotLabel;

    await renderScheduledReminderDoses(slotId, slotLabel);
    renderReminderFactors(allFactors, log);

    document.getElementById('srFactorsOccasionalList')?.classList.remove('hidden');
    const aOcc = document.getElementById('srArrowOccasional');
    if (aOcc) aOcc.innerText = '▾';

    const profile = activeProfileId ? await dbGet('userProfiles', activeProfileId) : null;
    const notesBlock = document.getElementById('srDailyNotesBlock');
    const notesInput = document.getElementById('srDailyNotesInput');
    if (notesBlock && notesInput) {
      if (profile && profile.showDailyNotes) {
        notesBlock.classList.remove('hidden');
        notesInput.value = log.notes || '';
      } else {
        notesBlock.classList.add('hidden');
      }
    }

    switchScheduledReminderTab('doses');

    // L'écran principal bascule d'abord sur la date du jour, le popup s'affiche ensuite
    if (typeof refreshDashboard === 'function') {
      await refreshDashboard();
    }
    const reminderModalEl = document.getElementById('scheduledReminderModal');
    setTimeout(() => {
      reminderModalEl.classList.remove('hidden');
    }, 30);
  } catch (err) {
    window.AppLogger?.error('ui.js::openScheduledReminderModal', 'Erreur ouverture écran de rappel', err);
  }
}

function closeScheduledReminderModal() {
  document.getElementById('scheduledReminderModal')?.classList.add('hidden');
}

function updateReminderFactorPreview(factorId, rawVal) {
  const valNum = parseInt(rawVal, 10);
  if (isNaN(valNum)) return;
  reminderFactorDrafts[factorId] = valNum;
  const label = document.getElementById(`sr_val_${factorId}`);
  if (label) {
    label.innerText = `${valNum}/10`;
    label.className = `font-bold ${getStatusClassForScore(valNum)}`;
  }
}

async function validateReminderDose(slotKey, modalSlotId, modalSlotLabel) {
  const log = await getOrCreateDailyLog(currentDate);
  const curRecord = log.adherence[slotKey] || { status: 'pending', timestamp: null };
  const curStatus = curRecord.status;

  const nextStatus = curStatus === 'taken' ? 'pending' : 'taken';
  const now = new Date();
  const nextTimestamp = nextStatus === 'taken'
    ? `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`
    : null;

  const lastUnderscore = slotKey.lastIndexOf('_');
  const treatmentId = lastUnderscore > -1 ? slotKey.substring(0, lastUnderscore) : slotKey;
  await adjustTreatmentStockOnAdherence(treatmentId, curStatus, nextStatus);

  log.adherence[slotKey] = { status: nextStatus, timestamp: nextTimestamp };
  await dbPut('dailyLogs', log);

  await refreshDashboard();
  await renderScheduledReminderDoses(modalSlotId, modalSlotLabel);
}

async function validateScheduledReminderScreen() {
  try {
    const log = await getOrCreateDailyLog(currentDate);
    if (!log.evaluations) log.evaluations = {};
    if (!log.occasional) log.occasional = {};
    Object.entries(reminderFactorDrafts).forEach(([factorId, valNum]) => {
      if (factorId && !isNaN(valNum)) {
        log.evaluations[factorId] = valNum;
      }
    });
    Object.entries(reminderCheckDrafts).forEach(([factorId, checked]) => {
      if (factorId) {
        log.occasional[factorId] = !!checked;
      }
    });
    if (!log.factorEntries) log.factorEntries = {};
    Object.entries(reminderEntryDrafts).forEach(([factorId, value]) => {
      if (factorId) {
        log.factorEntries[factorId] = value;
      }
    });
    const notesBlock = document.getElementById('srDailyNotesBlock');
    const notesInput = document.getElementById('srDailyNotesInput');
    if (notesBlock && notesInput && !notesBlock.classList.contains('hidden')) {
      log.notes = notesInput.value;
    }
    await dbPut('dailyLogs', log);
    reminderFactorDrafts = {};
    reminderCheckDrafts = {};
    reminderEntryDrafts = {};
    reminderDraftKey = null;
    window.AppLogger?.info('ui.js::validateScheduledReminderScreen', 'Prises et facteurs validés depuis le rappel', { date: currentDate });
    closeScheduledReminderModal();
    await refreshDashboard();
  } catch (err) {
    window.AppLogger?.error('ui.js::validateScheduledReminderScreen', 'Erreur validation rappel programmé', err);
  }
}

async function sendNativePhoneNotification(title, body, slotId, slotLabel, uniqueTag = false) {
  if (!('Notification' in window) || Notification.permission !== 'granted') {
    window.AppLogger?.warn('ui.js::sendNativePhoneNotification', 'Permission notification téléphone non accordée');
    return false;
  }

  const baseTag = `kderm-reminder-${slotId}`;
  const options = {
    body,
    icon: './icon.svg',
    tag: uniqueTag ? `${baseTag}-${Date.now()}` : baseTag,
    renotify: true,
    data: { slotId, slotLabel }
  };
  const minimalOptions = {
    body,
    tag: options.tag,
    data: options.data
  };

  if ('serviceWorker' in navigator) {
    try {
      let reg = await navigator.serviceWorker.getRegistration();
      if (!reg || !reg.active) {
        reg = await Promise.race([
          navigator.serviceWorker.ready,
          new Promise(resolve => setTimeout(() => resolve(null), 2000))
        ]);
      }
      if (reg && typeof reg.showNotification === 'function') {
        try {
          await reg.showNotification(title, options);
          return true;
        } catch (iconErr) {
          window.AppLogger?.warn('ui.js::sendNativePhoneNotification', 'Notification refusée avec icône, nouvelle tentative minimale', iconErr);
          await reg.showNotification(title, minimalOptions);
          return true;
        }
      }
    } catch (swErr) {
      window.AppLogger?.warn('ui.js::sendNativePhoneNotification', 'Échec via Service Worker, repli sur Notification directe', swErr);
    }
  }

  try {
    const notif = new Notification(title, minimalOptions);
    notif.onclick = () => {
      window.focus();
      openScheduledReminderModal(slotId, slotLabel);
    };
    return true;
  } catch (directErr) {
    window.AppLogger?.error('ui.js::sendNativePhoneNotification', 'Notification système indisponible sur ce navigateur', directErr);
    return false;
  }
}

async function triggerScheduledReminder(slotId, slotLabel) {
  const treatments = await getProfileTreatments();

  const entries = [];
  treatments.forEach(t => {
    (t.slots || []).forEach(slotKey => {
      if (slotId === 'all' || slotKey === slotId) {
        entries.push({ treatment: t, slot: slotKey });
      }
    });
  });

  if (entries.length === 0) return;

  const title = `Suivi Bien-être • ${slotLabel}`;
  const body = entries
    .map(({ treatment, slot }) => {
      const dose = formatIntakeDose(treatment, slot);
      return `${treatment.name} : ${dose.qty} ${dose.unit}${dose.time ? ` (${dose.time})` : ''}`;
    })
    .join(' | ');

  window.AppLogger?.info('ui.js::triggerScheduledReminder', 'Notification téléphone déclenchée', { slotId, title, body });
  await sendNativePhoneNotification(title, body, slotId, slotLabel);
}

function parseHHMMToMinutes(hhmmStr) {
  if (!hhmmStr || typeof hhmmStr !== 'string' || !hhmmStr.includes(':')) return null;
  const [hStr, mStr] = hhmmStr.split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (isNaN(h) || isNaN(m)) return null;
  return h * 60 + m;
}

function isWithinTwoMinuteCatchupWindow(scheduledHHMM, nowMinutes) {
  const targetMinutes = parseHHMMToMinutes(scheduledHHMM);
  if (targetMinutes === null) return false;
  const diff = nowMinutes - targetMinutes;
  return diff >= 0 && diff <= 2;
}

function isInformationScheduledToday(info, nowDate, isoWeekday) {
  if (!info) return false;
  if (info.weekMode === 'interval') {
    const step = parseInt(info.intervalDays, 10) || 1;
    if (step <= 1) return true;
    const dayIndex = Math.floor(new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate()).getTime() / 86400000);
    return (dayIndex % step) === 0;
  }
  const days = (Array.isArray(info.weekDays) && info.weekDays.length > 0)
    ? info.weekDays.map(d => parseInt(d, 10)).filter(d => !isNaN(d) && d >= 1 && d <= 7)
    : [1, 2, 3, 4, 5, 6, 7];
  return days.includes(isoWeekday);
}

function startScheduledReminderChecker() {
  setInterval(async () => {
    if (!activeProfileId || !dbInstance) return;
    const now = new Date();
    const todayIso = now.toISOString().split('T')[0];
    const nowMinutes = now.getHours() * 60 + now.getMinutes();

    const settings = (await dbGet('settings', 'app_settings')) || {};
    const fallbackHours = {
      matin: settings.timeSlots?.matin || DEFAULT_SLOT_HOURS.matin,
      midi: settings.timeSlots?.midi || DEFAULT_SLOT_HOURS.midi,
      soir: settings.timeSlots?.soir || DEFAULT_SLOT_HOURS.soir,
      coucher: settings.timeSlots?.coucher || DEFAULT_SLOT_HOURS.coucher
    };

    const treatments = await getProfileTreatments();

    const slotLabels = {
      matin: 'Prise du Matin',
      midi: 'Prise du Midi',
      soir: 'Prise du Soir',
      coucher: 'Prise du Coucher'
    };

    // 1. Créneaux standards : une notification par heure programmée (HH:MM)
    for (const slotId of ['matin', 'midi', 'soir', 'coucher']) {
      const dueByHour = {};

      treatments.forEach(t => {
        if (!(t.slots || []).includes(slotId)) return;
        const dose = formatIntakeDose(t, slotId);
        const effectiveHour = dose.time || fallbackHours[slotId];
        if (!isWithinTwoMinuteCatchupWindow(effectiveHour, nowMinutes)) return;

        const dedupKey = `${activeProfileId}_${todayIso}_${t.id}_${slotId}_${effectiveHour}`;
        if (firedRemindersSession.has(dedupKey)) return;
        firedRemindersSession.add(dedupKey);

        if (!dueByHour[effectiveHour]) dueByHour[effectiveHour] = [];
        dueByHour[effectiveHour].push({ treatment: t, dose });
      });

      for (const [displayHour, entries] of Object.entries(dueByHour)) {
        const title = `Suivi Bien-être • ${slotLabels[slotId]} (${displayHour})`;
        const body = entries
          .map(({ treatment, dose }) => `${treatment.name} : ${dose.qty} ${dose.unit}`)
          .join(' | ');
        await sendNativePhoneNotification(title, body, slotId, `${slotLabels[slotId]} (${displayHour})`);
      }
    }

    // 2. Heures précises (HH:MM) enregistrées dans Traitements & Compléments avec rattrapage de 2 minutes
    const dueExactByHour = {};
    treatments.forEach(t => {
      (t.slots || []).forEach(slotKey => {
        if (['matin', 'midi', 'soir', 'coucher'].includes(slotKey)) return;
        const dose = formatIntakeDose(t, slotKey);
        const effectiveHour = dose.time || slotKey;
        if (!isWithinTwoMinuteCatchupWindow(effectiveHour, nowMinutes)) return;

        const dedupExact = `${activeProfileId}_${todayIso}_${t.id}_exact_${effectiveHour}`;
        if (firedRemindersSession.has(dedupExact)) return;
        firedRemindersSession.add(dedupExact);

        if (!dueExactByHour[effectiveHour]) dueExactByHour[effectiveHour] = [];
        dueExactByHour[effectiveHour].push({ treatment: t, dose });
      });
    });

    for (const [hourKey, entries] of Object.entries(dueExactByHour)) {
      const title = `Suivi Bien-être • Prise à ${hourKey}`;
      const body = entries
        .map(({ treatment, dose }) => `${treatment.name} : ${dose.qty} ${dose.unit}`)
        .join(' | ');
      await sendNativePhoneNotification(title, body, hourKey, `Prise programmée à ${hourKey}`);
    }

    // 3. Informations programmées (titre + note)
    if (typeof getProfileInformations === 'function') {
      const informations = await getProfileInformations();
      const isoWeekday = now.getDay() === 0 ? 7 : now.getDay();

      for (const info of informations) {
        const infoTime = info.time || '';
        if (!isWithinTwoMinuteCatchupWindow(infoTime, nowMinutes)) continue;
        if (!isInformationScheduledToday(info, now, isoWeekday)) continue;

        const dedupInfo = `${activeProfileId}_${todayIso}_info_${info.id}_${infoTime}`;
        if (firedRemindersSession.has(dedupInfo)) continue;
        firedRemindersSession.add(dedupInfo);

        const title = info.title || 'Information';
        const body = info.note || '';
        await sendNativePhoneNotification(title, body, 'info', title, true);
      }
    }
  }, 15000);
}

async function generateRealisticDemoData() {
  if (!confirm('Générer 30 jours de données simulées ?')) return;

  const treatments = await getProfileTreatments();
  const factors = await getProfileFactors();
  const today = new Date();

  for (let i = 29; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const iso = d.toISOString().split('T')[0];

    const log = {
      id: activeProfileId ? `${activeProfileId}_${iso}` : iso,
      profileId: activeProfileId,
      date: iso,
      adherence: {},
      evaluations: {},
      occasional: {},
      notes: i % 7 === 0 ? 'Bilan de fin de semaine : bonne forme globale.' : ''
    };

    treatments.forEach(t => {
      t.slots.forEach(slot => {
        const key = `${t.id}_${slot}`;
        const isTaken = Math.random() < 0.85;
        log.adherence[key] = {
          status: isTaken ? 'taken' : 'missed',
          timestamp: isTaken ? (slot === 'matin' ? '08:10' : (slot === 'midi' ? '12:45' : (slot === 'soir' ? '19:40' : '22:15'))) : null
        };
      });
    });

    const progressFactor = (30 - i) / 30;
    factors.forEach(f => {
      if (f.category === 'occasional') {
        log.occasional[f.id] = (i === 25 || i === 24);
      } else {
        const base = f.defaultValue ?? 5;
        const simulated = Math.min(10, Math.max(2, Math.round(base + (progressFactor * 2.5) + (Math.random() * 2 - 1))));
        log.evaluations[f.id] = simulated;
      }
    });

    await dbPut('dailyLogs', log);
  }

  alert('Simulation sur 30 jours générée ! Ouvrez le « Bilan » pour voir les résultats.');
  closeSettingsModal();
  await refreshDashboard();
}

// --- MODALES CONTEXTUELLES ---
async function openQuickEvalModal() {
  const factors = await getProfileFactors();
  const log = await getOrCreateDailyLog(currentDate);
  const container = document.getElementById('quickEvalList');
  container.innerHTML = '';

  factors.filter(f => f.category !== 'occasional').forEach(f => {
    const val = log.evaluations[f.id] !== undefined ? log.evaluations[f.id] : (f.defaultValue ?? 5);
    const item = document.createElement('div');
    item.className = 'theme-inner p-3 theme-border space-y-1.5';
    item.innerHTML = `
      <div class="flex justify-between text-xs">
        <span class="theme-text-heading font-medium">${f.label}</span>
        <span class="font-bold theme-text-muted" id="qe_val_${f.id}">${val}/10</span>
      </div>
      <input type="range" min="0" max="10" value="${val}" 
             oninput="document.getElementById('qe_val_${f.id}').innerText = this.value + '/10'; updateSlider('${f.id}', this.value)" 
             class="w-full h-2 theme-surface rounded-lg appearance-none cursor-pointer theme-checkbox">
    `;
    container.appendChild(item);
  });

  document.getElementById('quickEvalModal').classList.remove('hidden');
}

function closeQuickEvalModal() {
  document.getElementById('quickEvalModal').classList.add('hidden');
  refreshDashboard();
}

async function openTreatmentDetailModal(treatmentId) {
  currentSelectedTreatmentId = treatmentId;
  const treatment = await dbGet('treatments', treatmentId);
  if (!treatment) return;

  document.getElementById('tdModalTitle').innerText = treatment.name;
  const logs = await getProfileDailyLogs();

  let scheduledCount = 0;
  let takenCount = 0;
  const recentLogs = logs.slice(-30);
  recentLogs.forEach(l => {
    if (l.adherence) {
      treatment.slots.forEach(slot => {
        const key = `${treatment.id}_${slot}`;
        const record = l.adherence[key];
        if (record) {
          scheduledCount++;
          if (record.status === 'taken') takenCount++;
        }
      });
    }
  });
  const pct30 = scheduledCount > 0 ? Math.round((takenCount / scheduledCount) * 100) : 100;

  const content = document.getElementById('tdModalContent');
  const posologyDisplay = treatment.posologyValue
    ? `${treatment.posologyValue} (${treatment.posologyUnit || 'quantité'})`
    : (treatment.dosage || 'Non précisée');
  const stockRow = treatment.stockAlertEnabled
    ? `<div class="theme-text-muted">Stock restant : <span class="theme-text-heading font-semibold">${treatment.stockRemaining} ${treatment.posologyUnit || 'quantité'} (alerte ≤ ${treatment.stockThreshold})</span></div>`
    : '';
  const onsetRow = treatment.onsetRange
    ? `<div class="theme-text-muted">Latence thérapeutique : <span class="theme-text-heading font-semibold">${treatment.onsetRange}</span></div>`
    : '';
  const optimalRow = treatment.optimalRange
    ? `<div class="theme-text-muted">Plateau thérapeutique : <span class="theme-text-heading font-semibold">${treatment.optimalRange}</span></div>`
    : '';
  const noteRow = treatment.note
    ? `<div class="theme-text-muted">Note : <span class="theme-text-heading font-semibold">${treatment.note}</span></div>`
    : '';

  content.innerHTML = `
    <div class="theme-inner p-3 theme-border space-y-1">
      <div class="theme-text-muted">Format : <span class="theme-text-heading font-semibold">${treatment.form}</span></div>
      <div class="theme-text-muted">Posologie : <span class="theme-text-heading font-semibold">${posologyDisplay}</span></div>
      ${stockRow}
      <div class="theme-text-muted">Créneaux / Horaires : <span class="theme-text-heading font-semibold">${treatment.slots.join(', ')}</span></div>
      ${onsetRow}
      ${optimalRow}
      ${noteRow}
    </div>
    <div class="theme-inner p-3 theme-border space-y-1">
      <div class="flex justify-between">
        <span class="theme-text-muted">Observance récente :</span>
        <span class="badge-status-optimal font-bold">${pct30}%</span>
      </div>
      <div class="text-[10px] theme-text-subtle">Calculé sur ${scheduledCount} prises programmées enregistrées</div>
    </div>
  `;

  document.getElementById('btnDeleteTreatment').onclick = async () => {
    if (confirm(`Supprimer définitivement ${treatment.name} de votre cure ?`)) {
      await dbDelete('treatments', treatmentId);
      closeTreatmentDetailModal();
      refreshDashboard();
    }
  };

  document.getElementById('treatmentDetailModal').classList.remove('hidden');
}

function closeTreatmentDetailModal() {
  document.getElementById('treatmentDetailModal').classList.add('hidden');
}

async function openFactorDetailModal(factorId) {
  const factor = await dbGet('factors', factorId);
  if (!factor) return;

  document.getElementById('fdModalTitle').innerText = factor.label;
  const logs = await getProfileDailyLogs();

  const last7Days = [];
  const now = new Date(currentDate);
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const iso = d.toISOString().split('T')[0];
    const log = logs.find(l => l.date === iso);
    const val = log && log.evaluations && log.evaluations[factorId] !== undefined
      ? log.evaluations[factorId]
      : null;
    last7Days.push({ date: iso, dayName: d.toLocaleDateString('fr-FR', { weekday: 'narrow' }), val });
  }

  const content = document.getElementById('fdModalContent');
  const barsHtml = last7Days.map(item => {
    const heightPct = item.val !== null ? Math.max(10, item.val * 10) : 5;
    let barClass = 'theme-inner-alt';
    if (item.val !== null) {
      if (item.val >= 7) barClass = 'badge-box-optimal';
      else if (item.val >= 5) barClass = 'badge-box-warning';
      else barClass = 'badge-box-danger';
    }
    return `
      <div class="flex-1 flex flex-col items-center">
        <span class="text-[9px] theme-text-muted mb-1">${item.val !== null ? item.val : '-'}</span>
        <div class="w-full theme-inner h-20 flex items-end p-0.5 theme-border">
          <div class="w-full ${barClass} transition-all duration-300" style="height: ${heightPct}%;"></div>
        </div>
        <span class="text-[10px] theme-text-subtle mt-1 uppercase">${item.dayName}</span>
      </div>
    `;
  }).join('');

  content.innerHTML = `
    <div class="text-xs theme-text-muted mb-2">Historique des 7 derniers jours :</div>
    <div class="theme-inner p-3 theme-border flex items-end space-x-1.5 justify-between">
      ${barsHtml}
    </div>
    <div class="text-[11px] theme-text-subtle text-center">Catégorie : <span class="capitalize theme-text-heading">${factor.category}</span></div>
  `;

  document.getElementById('factorDetailModal').classList.remove('hidden');
}

function closeFactorDetailModal() {
  document.getElementById('factorDetailModal').classList.add('hidden');
}

// --- MODALE DIAGNOSTICS & LOGS ---
function openDiagnosticsModal() {
  refreshDiagnosticsView();
  document.getElementById('diagnosticsModal').classList.remove('hidden');
}

function closeDiagnosticsModal() {
  document.getElementById('diagnosticsModal').classList.add('hidden');
}

async function refreshDiagnosticsView() {
  const netEl = document.getElementById('diagNetStatus');
  const swEl = document.getElementById('diagSwStatus');
  const dbEl = document.getElementById('diagDbStatus');
  const logEl = document.getElementById('diagLogOutput');

  const isOnline = navigator.onLine;
  netEl.innerText = isOnline ? 'En ligne' : 'Hors-ligne';
  netEl.className = `font-bold text-xs ${isOnline ? 'badge-status-optimal' : 'badge-status-warning'}`;

  let swActive = false;
  if ('serviceWorker' in navigator) {
    const reg = await navigator.serviceWorker.getRegistration();
    swActive = !!(reg && (reg.active || reg.installing || reg.waiting));
  }
  swEl.innerText = swActive ? 'Actif' : 'Inactif';
  swEl.className = `font-bold text-xs ${swActive ? 'badge-status-optimal' : 'badge-status-warning'}`;

  dbEl.innerText = dbInstance ? 'Connectée' : 'Erreur';
  dbEl.className = `font-bold text-xs ${dbInstance ? 'badge-status-optimal' : 'badge-status-danger'}`;

  logEl.textContent = window.AppLogger ? window.AppLogger.read() : 'Logger indisponible.';
}

function copyDiagnosticsLogs() {
  const content = window.AppLogger ? window.AppLogger.read() : '';
  navigator.clipboard.writeText(content).then(() => {
    alert('Journal app.log copié dans le presse-papiers !');
  });
}
