/**
 * wizard.js — Assistant d'onboarding (3 étapes) et gestion multi-profils
 */
let wizardCurrentStep = 1;
let wizardEditingProfileId = null;
let wizardTreatmentsBuffer = [];
let wizardFactorsBuffer = [];
let wizardIntakeBlocks = [];
let editingTreatmentTarget = null; // null | { context: 'wizard'|'manager', index?: number, id?: string }
let infoWeekMode = 'calendar';
let infoWeekDays = [1, 2, 3, 4, 5, 6, 7];
let infoIntervalDays = 1;

const DEFAULT_PROFILE_FACTORS = [
  { id: 'f-1', label: 'Qualité du Sommeil', category: 'favorite', defaultValue: 7, colorIndex: 0, evalType: 'score', weekMode: 'calendar', weekDays: [1, 2, 3, 4, 5, 6, 7], intervalDays: 1 },
  { id: 'f-2', label: 'Niveau d’Énergie', category: 'favorite', defaultValue: 6, colorIndex: 1, evalType: 'score', weekMode: 'calendar', weekDays: [1, 2, 3, 4, 5, 6, 7], intervalDays: 1 },
  { id: 'f-6', label: 'Poids', category: 'occasional', colorIndex: 5, evalType: 'notify', inputMode: 'number', weekMode: 'calendar', weekDays: [1, 2, 3, 4, 5, 6, 7], intervalDays: 1 }
];

function populateBirthDateSelects() {
  const daySel = document.getElementById('obBirthDay');
  const monthSel = document.getElementById('obBirthMonth');
  const yearSel = document.getElementById('obBirthYear');

  if (daySel && daySel.options.length === 0) {
    let html = '<option value="">Jour</option>';
    for (let d = 1; d <= 31; d++) html += `<option value="${d}">${d}</option>`;
    daySel.innerHTML = html;
  }
  if (monthSel && monthSel.options.length === 0) {
    const months = ['Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin', 'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre'];
    let html = '<option value="">Mois</option>';
    months.forEach((m, i) => { html += `<option value="${i + 1}">${m}</option>`; });
    monthSel.innerHTML = html;
  }
  if (yearSel && yearSel.options.length === 0) {
    const nowYear = new Date().getFullYear();
    let html = '<option value="">Année</option>';
    for (let y = nowYear; y >= nowYear - 110; y--) html += `<option value="${y}">${y}</option>`;
    yearSel.innerHTML = html;
  }
}

function getBirthDateField() {
  return document.getElementById('obBirthDate') || document.getElementById('obAge');
}

function readBirthDateValue() {
  const daySel = document.getElementById('obBirthDay');
  const monthSel = document.getElementById('obBirthMonth');
  const yearSel = document.getElementById('obBirthYear');
  if (daySel && monthSel && yearSel) {
    const d = daySel.value;
    const m = monthSel.value;
    const y = yearSel.value;
    if (!d || !m || !y) return '';
    return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  const el = getBirthDateField();
  if (!el || typeof el.value !== 'string') return '';
  return el.value.trim();
}

function writeBirthDateValue(value) {
  populateBirthDateSelects();
  const daySel = document.getElementById('obBirthDay');
  const monthSel = document.getElementById('obBirthMonth');
  const yearSel = document.getElementById('obBirthYear');

  if (daySel && monthSel && yearSel) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
    daySel.value = match ? String(parseInt(match[3], 10)) : '';
    monthSel.value = match ? String(parseInt(match[2], 10)) : '';
    yearSel.value = match ? match[1] : '';
    return;
  }
  const el = getBirthDateField();
  if (el) el.value = value || '';
}

async function getConfiguredDefaultSlotHours() {
  const settings = (await dbGet('settings', 'app_settings')) || {};
  return {
    matin: settings.timeSlots?.matin || '08:00',
    midi: settings.timeSlots?.midi || '12:30',
    soir: settings.timeSlots?.soir || '19:30',
    coucher: settings.timeSlots?.coucher || '22:30'
  };
}

function getPosologyUnitForForm(form) {
  return form === 'Poudre' ? 'milligramme' : 'quantité';
}

function updateWizardPosologyUnit() {
  const firstForm = wizardIntakeBlocks[0]?.form || 'Gélule';
  const unit = getPosologyUnitForForm(firstForm);
  document.querySelectorAll('.wt-dynamic-unit').forEach(el => {
    el.innerText = unit;
  });
}

function toggleWizardStockFields(enabled) {
  const group = document.getElementById('wtStockFieldsGroup');
  if (!group) return;
  group.classList.toggle('hidden', !enabled);
}

function toggleWizardNoteField(enabled) {
  const group = document.getElementById('wtNoteGroup');
  if (!group) return;
  group.classList.toggle('hidden', !enabled);
  if (!enabled) {
    const noteField = document.getElementById('wtNote');
    if (noteField) noteField.value = '';
  }
}

function showTreatmentAddForm() {
  document.getElementById('infoEditorCard')?.classList.add('hidden');
  document.getElementById('sharedTreatmentEditorCard')?.classList.remove('hidden');
  resetTreatmentEditorForm();
}

function showInformationAddForm() {
  document.getElementById('sharedTreatmentEditorCard')?.classList.add('hidden');
  document.getElementById('infoEditorCard')?.classList.remove('hidden');
  resetInformationEditorForm();
}

function mountTreatmentEditorIn(targetMountId) {
  const card = document.getElementById('sharedTreatmentEditorCard');
  const mount = document.getElementById(targetMountId);
  if (card && mount && card.parentElement !== mount) {
    mount.appendChild(card);
  }
}

const WEEK_DAY_LABELS = [
  { iso: 1, short: 'lun.' },
  { iso: 2, short: 'mar.' },
  { iso: 3, short: 'mer.' },
  { iso: 4, short: 'jeu.' },
  { iso: 5, short: 'ven.' },
  { iso: 6, short: 'sam.' },
  { iso: 7, short: 'dim.' }
];

const INTAKE_INTERVAL_OPTIONS = [
  { days: 1, label: 'Tous les jours' },
  { days: 2, label: 'Tous les 2 jours' },
  { days: 3, label: 'Tous les 3 jours' },
  { days: 4, label: 'Tous les 4 jours' },
  { days: 5, label: 'Tous les 5 jours' },
  { days: 6, label: 'Tous les 6 jours' },
  { days: 7, label: '1 fois par semaine' },
  { days: 14, label: 'Toutes les 2 semaines' },
  { days: 21, label: 'Toutes les 3 semaines' },
  { days: 30, label: 'Tous les mois' }
];

let wtStockThresholdManual = false;

function normalizeWeekDays(days) {
  const base = Array.isArray(days) && days.length > 0 ? days : [1, 2, 3, 4, 5, 6, 7];
  const cleaned = base
    .map(d => parseInt(d, 10))
    .filter(d => !isNaN(d) && d >= 1 && d <= 7);
  const unique = cleaned.filter((d, i, arr) => arr.indexOf(d) === i).sort((a, b) => a - b);
  return unique.length > 0 ? unique : [1, 2, 3, 4, 5, 6, 7];
}

function countIntakeOccurrencesInTwoWeeks(blk) {
  if (!blk) return 0;
  if (blk.weekMode === 'interval') {
    const spacing = parseInt(blk.intervalDays, 10) || 1;
    return Math.max(1, Math.floor(14 / spacing));
  }
  return Math.max(1, normalizeWeekDays(blk.weekDays).length * 2);
}

function computeTwoWeekNeed() {
  let need = 0;
  (wizardIntakeBlocks || []).forEach(blk => {
    const qty = parseFloat(blk.posologyValue);
    if (!qty || qty <= 0) return;
    need += qty * countIntakeOccurrencesInTwoWeeks(blk);
  });
  return Math.ceil(need * 100) / 100;
}

function refreshAutoStockThreshold() {
  const thresholdInput = document.getElementById('wtStockThreshold');
  const hintEl = document.getElementById('wtStockThresholdHint');
  if (!thresholdInput) return;

  const autoValue = computeTwoWeekNeed();
  if (!wtStockThresholdManual) {
    thresholdInput.value = autoValue > 0 ? autoValue : '';
  }

  if (hintEl) {
    if (autoValue <= 0) {
      hintEl.innerText = '';
    } else {
      const stockInit = parseFloat(document.getElementById('wtStockInitial')?.value);
      let durationTxt = '';
      if (!isNaN(stockInit) && stockInit > 0) {
        const weeks = (stockInit / autoValue) * 2;
        durationTxt = ` • stock actuel ≈ ${weeks.toFixed(1)} semaine(s)`;
      }
      hintEl.innerText = `Seuil pré-rempli : 2 semaines de prises (${autoValue} unité(s))${durationTxt}`;
    }
  }
}

function markStockThresholdManual() {
  wtStockThresholdManual = true;
}

function onStockFieldInput() {
  refreshAutoStockThreshold();
}

function toggleWizardTherapeuticFields(enabled) {
  const group = document.getElementById('wtTherapeuticRangesGroup');
  if (!group) return;
  group.classList.toggle('hidden', !enabled);
}

function buildWeekCalendarHtml(blk, idx) {
  const selected = normalizeWeekDays(blk.weekDays);
  return `
    <div class="flex flex-wrap gap-1 w-full">
      ${WEEK_DAY_LABELS.map(day => {
        const isOn = selected.includes(day.iso);
        return `<button type="button" onclick="toggleIntakeBlockWeekDay(${idx}, ${day.iso})"
                  class="flex-1 min-w-[44px] px-2 py-1 rounded-lg text-[10px] font-semibold text-center whitespace-nowrap transition ${isOn ? 'btn-primary' : 'btn-secondary'}">${day.short}</button>`;
      }).join('')}
    </div>
  `;
}

function buildIntervalSelectHtml(blk, idx) {
  const current = parseInt(blk.intervalDays, 10) || 1;
  return `
    <select onchange="onIntakeBlockFieldChange(${idx}, 'intervalDays', this.value)" class="w-full px-2.5 py-1.5 input-theme text-xs">
      ${INTAKE_INTERVAL_OPTIONS.map(opt => `<option value="${opt.days}" ${current === opt.days ? 'selected' : ''}>${opt.label}</option>`).join('')}
    </select>
  `;
}

function toggleIntakeBlockWeekMode(index) {
  const blk = wizardIntakeBlocks[index];
  if (!blk) return;
  blk.weekMode = blk.weekMode === 'interval' ? 'calendar' : 'interval';
  blk.weekDays = normalizeWeekDays(blk.weekDays);
  blk.intervalDays = parseInt(blk.intervalDays, 10) || 1;
  renderIntakeBlocks();
  refreshAutoStockThreshold();
}

function toggleIntakeBlockWeekDay(index, isoDay) {
  const blk = wizardIntakeBlocks[index];
  if (!blk) return;
  const day = parseInt(isoDay, 10);
  if (isNaN(day)) return;
  const current = normalizeWeekDays(blk.weekDays);
  const next = current.includes(day) ? current.filter(d => d !== day) : [...current, day];
  blk.weekDays = normalizeWeekDays(next.length > 0 ? next : [day]);
  blk.weekMode = 'calendar';
  renderIntakeBlocks();
  refreshAutoStockThreshold();
}

function renderIntakeBlocks() {
  const container = document.getElementById('wtIntakeBlocksContainer');
  if (!container) return;
  container.innerHTML = '';

  wizardIntakeBlocks.forEach((blk, idx) => {
    const unit = getPosologyUnitForForm(blk.form);
    const isCustomMoment = blk.moment === 'autre';
    const weekMode = blk.weekMode === 'interval' ? 'interval' : 'calendar';
    const row = document.createElement('div');
    row.className = 'theme-surface p-2.5 theme-border space-y-2';
    row.innerHTML = `
      <div class="flex items-center justify-between">
        <span class="text-[10px] font-bold uppercase tracking-wider theme-text-muted">Prise #${idx + 1}</span>
        ${wizardIntakeBlocks.length > 1
          ? `<button type="button" onclick="removeIntakeBlockRow(${idx})" class="text-[10px] badge-status-danger px-2 py-0.5 font-bold">✕ Retirer</button>`
          : ''}
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="text-[10px] theme-text-muted block mb-1">Format</label>
          <select onchange="onIntakeBlockFieldChange(${idx}, 'form', this.value)" class="w-full px-2.5 py-1.5 input-theme text-xs">
            <option value="Gélule" ${blk.form === 'Gélule' ? 'selected' : ''}>Gélule</option>
            <option value="Comprimé" ${blk.form === 'Comprimé' ? 'selected' : ''}>Comprimé</option>
            <option value="Goutte" ${blk.form === 'Goutte' ? 'selected' : ''}>Goutte</option>
            <option value="Poudre" ${blk.form === 'Poudre' ? 'selected' : ''}>Poudre</option>
            <option value="Ampoule" ${blk.form === 'Ampoule' ? 'selected' : ''}>Ampoule</option>
          </select>
        </div>
        <div>
          <label class="text-[10px] theme-text-muted block mb-1">Posologie / prise</label>
          <div class="flex items-center space-x-1">
            <input type="number" min="1" step="1" value="${blk.posologyValue}" placeholder="Ex: 2"
                   oninput="onIntakeBlockFieldChange(${idx}, 'posologyValue', this.value)"
                   class="w-full px-2 py-1.5 input-theme text-xs">
            <span class="px-2 py-1.5 rounded-lg theme-inner theme-border text-[10px] font-semibold theme-text-heading flex-shrink-0">${unit}</span>
          </div>
        </div>
      </div>
      <div class="space-y-1.5">
        <div class="flex items-center justify-between">
          <span class="text-[10px] theme-text-muted">Type de semaine</span>
          <button type="button" onclick="toggleIntakeBlockWeekMode(${idx})"
                  class="px-1 py-0.5 rounded-full theme-inner theme-border flex items-center space-x-1 text-[10px] font-semibold transition">
            <span class="px-2 py-0.5 rounded-full ${weekMode === 'calendar' ? 'btn-primary' : 'theme-text-subtle'}">Calendrier</span>
            <span class="px-2 py-0.5 rounded-full ${weekMode === 'interval' ? 'btn-primary' : 'theme-text-subtle'}">Intervalle</span>
          </button>
        </div>
        ${weekMode === 'interval' ? buildIntervalSelectHtml(blk, idx) : buildWeekCalendarHtml(blk, idx)}
      </div>
      <div class="grid grid-cols-2 gap-2">
        <div>
          <label class="text-[10px] theme-text-muted block mb-1">Moment de prise</label>
          <select onchange="onIntakeBlockMomentChange(${idx}, this.value)" class="w-full px-2.5 py-1.5 input-theme text-xs">
            <option value="matin" ${blk.moment === 'matin' ? 'selected' : ''}>🌅 Matin</option>
            <option value="midi" ${blk.moment === 'midi' ? 'selected' : ''}>☀️ Midi</option>
            <option value="soir" ${blk.moment === 'soir' ? 'selected' : ''}>🌆 Soir</option>
            <option value="coucher" ${blk.moment === 'coucher' ? 'selected' : ''}>🌙 Coucher</option>
            <option value="autre" ${isCustomMoment ? 'selected' : ''}>⏰ Autre horaire</option>
          </select>
        </div>
        <div>
          <label class="text-[10px] theme-text-muted block mb-1">Heure de notification</label>
          <input type="time" value="${blk.time}"
                 oninput="onIntakeBlockFieldChange(${idx}, 'time', this.value)"
                 class="w-full px-2.5 py-1.5 input-theme text-xs">
        </div>
      </div>
    `;
    container.appendChild(row);
  });

  updateWizardPosologyUnit();
}

function onIntakeBlockFieldChange(index, field, value) {
  if (!wizardIntakeBlocks[index]) return;
  wizardIntakeBlocks[index][field] = value;
  if (field === 'form') {
    renderIntakeBlocks();
    return;
  }
  if (field === 'posologyValue' || field === 'intervalDays') {
    refreshAutoStockThreshold();
  }
}

async function onIntakeBlockMomentChange(index, newMoment) {
  if (!wizardIntakeBlocks[index]) return;
  wizardIntakeBlocks[index].moment = newMoment;
  const defaults = await getConfiguredDefaultSlotHours();
  if (defaults[newMoment]) {
    wizardIntakeBlocks[index].time = defaults[newMoment];
  }
  renderIntakeBlocks();
}

async function addIntakeBlockRow() {
  const defaults = await getConfiguredDefaultSlotHours();
  const order = ['matin', 'midi', 'soir', 'coucher'];
  const used = new Set(wizardIntakeBlocks.map(b => b.moment));
  const nextMoment = order.find(m => !used.has(m)) || 'autre';
  const baseBlock = wizardIntakeBlocks[wizardIntakeBlocks.length - 1] || { form: 'Gélule', posologyValue: 1 };

  wizardIntakeBlocks.push({
    form: baseBlock.form || 'Gélule',
    posologyValue: baseBlock.posologyValue || 1,
    moment: nextMoment,
    time: defaults[nextMoment] || '10:00',
    weekMode: baseBlock.weekMode === 'interval' ? 'interval' : 'calendar',
    weekDays: normalizeWeekDays(baseBlock.weekDays),
    intervalDays: parseInt(baseBlock.intervalDays, 10) || 1
  });
  renderIntakeBlocks();
  refreshAutoStockThreshold();
}

function removeIntakeBlockRow(index) {
  if (wizardIntakeBlocks.length <= 1) return;
  wizardIntakeBlocks.splice(index, 1);
  renderIntakeBlocks();
}

async function resetTreatmentEditorForm() {
  editingTreatmentTarget = null;

  const heading = document.getElementById('wtFormHeading');
  if (heading) heading.innerText = 'Ajouter un traitement';
  const submitBtn = document.getElementById('btnSubmitTreatmentForm');
  if (submitBtn) submitBtn.innerText = '+ Enregistrer ce traitement';
  const cancelBtn = document.getElementById('btnCancelTreatmentEdit');
  if (cancelBtn) cancelBtn.classList.add('hidden');

  document.getElementById('wtName').value = '';

  const defaults = await getConfiguredDefaultSlotHours();
  wizardIntakeBlocks = [
    {
      form: 'Gélule',
      posologyValue: '',
      moment: 'matin',
      time: defaults.matin,
      weekMode: 'calendar',
      weekDays: [1, 2, 3, 4, 5, 6, 7],
      intervalDays: 1
    }
  ];
  renderIntakeBlocks();

  wtStockThresholdManual = false;
  document.getElementById('wtStockInitial').value = '';
  document.getElementById('wtStockThreshold').value = '';
  const stockChk = document.getElementById('wtStockAlertEnabled');
  if (stockChk) stockChk.checked = false;
  toggleWizardStockFields(false);
  refreshAutoStockThreshold();

  document.getElementById('wtOnsetMin').value = '';
  document.getElementById('wtOnsetMax').value = '';
  document.getElementById('wtOnsetUnit').value = 'jours';
  document.getElementById('wtOptimalMin').value = '';
  document.getElementById('wtOptimalMax').value = '';
  document.getElementById('wtOptimalUnit').value = 'semaines';

  const rangesChk = document.getElementById('wtShowTherapeuticRanges');
  if (rangesChk) rangesChk.checked = false;
  toggleWizardTherapeuticFields(false);

  const noteChk = document.getElementById('wtNoteEnabled');
  if (noteChk) noteChk.checked = false;
  const noteField = document.getElementById('wtNote');
  if (noteField) noteField.value = '';
  toggleWizardNoteField(false);
}

function parseRangeString(rangeStr) {
  if (!rangeStr) return { min: '', max: '', unit: '' };
  const bothMatch = rangeStr.match(/^(\d+(?:\.\d+)?)\s*à\s*(\d+(?:\.\d+)?)\s+(\S+)$/);
  if (bothMatch) return { min: bothMatch[1], max: bothMatch[2], unit: bothMatch[3] };
  const singleMatch = rangeStr.match(/^(\d+(?:\.\d+)?)\s+(\S+)$/);
  if (singleMatch) return { min: singleMatch[1], max: '', unit: singleMatch[2] };
  return { min: '', max: '', unit: '' };
}

async function populateTreatmentEditorForm(treatment, targetMeta) {
  editingTreatmentTarget = targetMeta;
  const heading = document.getElementById('wtFormHeading');
  if (heading) heading.innerText = `Modifier : ${treatment.name}`;
  const submitBtn = document.getElementById('btnSubmitTreatmentForm');
  if (submitBtn) submitBtn.innerText = '✓ Mettre à jour ce complément';
  const cancelBtn = document.getElementById('btnCancelTreatmentEdit');
  if (cancelBtn) cancelBtn.classList.remove('hidden');

  document.getElementById('wtName').value = treatment.name || '';

  const defaults = await getConfiguredDefaultSlotHours();
  const standardSlots = ['matin', 'midi', 'soir', 'coucher'];

  if (Array.isArray(treatment.intakeBlocks) && treatment.intakeBlocks.length > 0) {
    wizardIntakeBlocks = treatment.intakeBlocks.map(b => ({
      ...b,
      weekMode: b.weekMode === 'interval' ? 'interval' : 'calendar',
      weekDays: normalizeWeekDays(b.weekDays),
      intervalDays: parseInt(b.intervalDays, 10) || 1
    }));
  } else {
    const slots = treatment.slots || ['matin'];
    const slotHours = treatment.slotHours || {};
    wizardIntakeBlocks = slots.map(s => {
      const isStd = standardSlots.includes(s);
      return {
        form: treatment.form || 'Gélule',
        posologyValue: treatment.posologyValue ?? 1,
        moment: isStd ? s : 'autre',
        time: isStd ? (slotHours[s] || defaults[s]) : s,
        weekMode: 'calendar',
        weekDays: [1, 2, 3, 4, 5, 6, 7],
        intervalDays: 1
      };
    });
  }
  renderIntakeBlocks();

  const stockEnabled = !!treatment.stockAlertEnabled;
  const stockChk = document.getElementById('wtStockAlertEnabled');
  if (stockChk) stockChk.checked = stockEnabled;
  toggleWizardStockFields(stockEnabled);
  document.getElementById('wtStockInitial').value = stockEnabled && treatment.stockRemaining !== null ? treatment.stockRemaining : '';
  wtStockThresholdManual = false;
  document.getElementById('wtStockThreshold').value = stockEnabled && treatment.stockThreshold != null ? treatment.stockThreshold : '';
  refreshAutoStockThreshold();

  const onset = parseRangeString(treatment.onsetRange);
  document.getElementById('wtOnsetMin').value = onset.min;
  document.getElementById('wtOnsetMax').value = onset.max;
  if (onset.unit) document.getElementById('wtOnsetUnit').value = onset.unit;

  const optimal = parseRangeString(treatment.optimalRange);
  document.getElementById('wtOptimalMin').value = optimal.min;
  document.getElementById('wtOptimalMax').value = optimal.max;
  if (optimal.unit) document.getElementById('wtOptimalUnit').value = optimal.unit;

  const hasRanges = !!(treatment.onsetRange || treatment.optimalRange);
  const rangesChk = document.getElementById('wtShowTherapeuticRanges');
  if (rangesChk) rangesChk.checked = hasRanges;
  toggleWizardTherapeuticFields(hasRanges);

  const hasNote = !!(treatment.note || treatment.noteEnabled);
  const noteChk = document.getElementById('wtNoteEnabled');
  if (noteChk) noteChk.checked = hasNote;
  const noteField = document.getElementById('wtNote');
  if (noteField) noteField.value = treatment.note || '';
  toggleWizardNoteField(hasNote);

  document.getElementById('infoEditorCard')?.classList.add('hidden');
  document.getElementById('sharedTreatmentEditorCard')?.classList.remove('hidden');

  document.getElementById('sharedTreatmentEditorCard')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function closeOnboardingWizard() {
  mountTreatmentEditorIn('managerFormMount');
  document.getElementById('onboardingModal')?.classList.add('hidden');
  wizardEditingProfileId = null;
  editingTreatmentTarget = null;
}

async function openOnboardingWizard() {
  wizardCurrentStep = 1;
  wizardEditingProfileId = null;

  const titleEl = document.getElementById('wizardTitle');
  if (titleEl) titleEl.innerText = 'Configuration du Profil';
  const closeBtn = document.getElementById('btnCloseWizardModal');
  if (closeBtn) closeBtn.classList.toggle('hidden', !activeProfileId);

  const defaults = await getConfiguredDefaultSlotHours();
  const appSettings = (await dbGet('settings', 'app_settings')) || {};
  wizardTreatmentsBuffer = [];
  if (appSettings.debugMode) {
    wizardTreatmentsBuffer = [
      {
        id: 't-' + Date.now() + '-1',
        name: 'Magnésium Bisglycinate',
        form: 'Gélule',
        posologyValue: 2,
        posologyUnit: 'quantité',
        stockAlertEnabled: false,
        stockRemaining: null,
        stockThreshold: null,
        onsetRange: '7 à 14 jours',
        optimalRange: '4 à 8 semaines',
        slots: ['matin', 'soir'],
        slotHours: { matin: defaults.matin, soir: defaults.soir }
      },
      {
        id: 't-' + Date.now() + '-2',
        name: 'Vitamine D3 + K2',
        form: 'Goutte',
        posologyValue: 2,
        posologyUnit: 'quantité',
        stockAlertEnabled: false,
        stockRemaining: null,
        stockThreshold: null,
        onsetRange: '2 à 4 semaines',
        optimalRange: '2 à 3 mois',
        slots: ['matin'],
        slotHours: { matin: defaults.matin }
      }
    ];
  }
  wizardFactorsBuffer = DEFAULT_PROFILE_FACTORS.map(f => ({ ...f }));

  document.getElementById('obName').value = '';
  writeBirthDateValue('');
  document.getElementById('obWeight').value = '';
  document.getElementById('obNotes').value = '';
  const notesChk = document.getElementById('chkShowDailyNotes');
  if (notesChk) notesChk.checked = false;

  await resetTreatmentEditorForm();
  await updateWizardUI();
  document.getElementById('onboardingModal').classList.remove('hidden');
}

async function openEditProfileWizard(profileId) {
  const targetId = profileId || activeProfileId;
  if (!targetId) {
    await openOnboardingWizard();
    return;
  }

  const profile = await dbGet('userProfiles', targetId);
  if (!profile) {
    await openOnboardingWizard();
    return;
  }

  closeProfilesModal();
  wizardCurrentStep = 1;
  wizardEditingProfileId = targetId;

  const titleEl = document.getElementById('wizardTitle');
  if (titleEl) titleEl.innerText = `Modifier : ${profile.name}`;
  const closeBtn = document.getElementById('btnCloseWizardModal');
  if (closeBtn) closeBtn.classList.remove('hidden');

  document.getElementById('obName').value = profile.name || '';
  writeBirthDateValue(profile.birthDate || '');
  document.getElementById('obWeight').value = profile.weight ?? '';
  document.getElementById('obNotes').value = profile.notes || '';
  const notesChk = document.getElementById('chkShowDailyNotes');
  if (notesChk) notesChk.checked = !!profile.showDailyNotes;

  const allTreatments = await dbGetAll('treatments');
  wizardTreatmentsBuffer = allTreatments
    .filter(t => t.profileId === targetId)
    .map(t => ({ ...t, slots: [...(t.slots || [])], slotHours: { ...(t.slotHours || {}) } }));

  const allFactors = await dbGetAll('factors');
  const scopedFactors = allFactors.filter(f => f.profileId === targetId);
  wizardFactorsBuffer = scopedFactors.length > 0
    ? scopedFactors.map((f, idx) => ({ colorIndex: idx % 6, ...f }))
    : DEFAULT_PROFILE_FACTORS.map(f => ({ ...f }));

  await resetTreatmentEditorForm();
  await updateWizardUI();
  document.getElementById('onboardingModal').classList.remove('hidden');
}

async function updateWizardUI() {
  document.getElementById('wizardStep1').classList.add('hidden');
  document.getElementById('wizardStep2').classList.add('hidden');
  document.getElementById('wizardStep3').classList.add('hidden');

  const d1 = document.getElementById('dotStep1');
  const d2 = document.getElementById('dotStep2');
  const d3 = document.getElementById('dotStep3');

  d1.className = 'w-2.5 h-2.5 rounded-full btn-secondary';
  d2.className = 'w-2.5 h-2.5 rounded-full btn-secondary';
  d3.className = 'w-2.5 h-2.5 rounded-full btn-secondary';

  const prevBtn = document.getElementById('btnWizardPrev');
  const nextBtn = document.getElementById('btnWizardNext');

  if (wizardCurrentStep === 1) {
    mountTreatmentEditorIn('managerFormMount');
    document.getElementById('wizardStep1').classList.remove('hidden');
    document.getElementById('wizardSubtitle').innerText = 'Étape 1 sur 3 : Profil & Métriques';
    d1.className = 'w-2.5 h-2.5 rounded-full btn-primary';
    prevBtn.disabled = true;
    nextBtn.innerText = 'Suivant';
  } else if (wizardCurrentStep === 2) {
    mountTreatmentEditorIn('wizardStep2FormMount');
    document.getElementById('sharedTreatmentEditorCard')?.classList.remove('hidden');
    document.getElementById('infoEditorCard')?.classList.add('hidden');
    await resetTreatmentEditorForm();
    document.getElementById('wizardStep2').classList.remove('hidden');
    document.getElementById('wizardSubtitle').innerText = 'Étape 2 sur 3 : Traitements & informations';
    d2.className = 'w-2.5 h-2.5 rounded-full btn-primary';
    prevBtn.disabled = false;
    nextBtn.innerText = 'Suivant';
    renderWizardStep2TreatmentsList();
  } else if (wizardCurrentStep === 3) {
    mountTreatmentEditorIn('managerFormMount');
    document.getElementById('sharedTreatmentEditorCard')?.classList.add('hidden');
    document.getElementById('wizardStep3').classList.remove('hidden');
    document.getElementById('wizardSubtitle').innerText = 'Étape 3 sur 3 : Facteurs de Suivis santé';
    d3.className = 'w-2.5 h-2.5 rounded-full btn-primary';
    prevBtn.disabled = false;
    nextBtn.innerText = wizardEditingProfileId ? 'Enregistrer les modifications' : 'Valider & Démarrer la cure';
    alert("Pour des raisons de praticité, il est conseillé de limiter le nombre de facteurs au strict nécessaire afin de ne pas mobiliser trop de temps sur chaque notification.");
    renderWizardFactorsList();
  }
}

async function openTreatmentsManagerModal() {
  if (!activeProfileId) {
    await openOnboardingWizard();
    return;
  }
  mountTreatmentEditorIn('managerFormMount');
  document.getElementById('sharedTreatmentEditorCard')?.classList.add('hidden');
  document.getElementById('infoEditorCard')?.classList.add('hidden');
  await resetTreatmentEditorForm();
  resetInformationEditorForm();
  await renderWizardTreatmentsList();
  document.getElementById('treatmentsManagerModal')?.classList.remove('hidden');
}

function closeTreatmentsManagerModal() {
  editingTreatmentTarget = null;
  document.getElementById('treatmentsManagerModal')?.classList.add('hidden');
  refreshDashboard();
}

function addCustomFactorInWizard() {
  const labelInput = document.getElementById('wfCustomLabel');
  const catSelect = document.getElementById('wfCustomCategory');
  const label = labelInput?.value.trim();
  const category = catSelect?.value || 'favorite';
  if (!label) {
    alert('Indiquez le nom du facteur de bien-être.');
    return;
  }
  const alreadyExists = wizardFactorsBuffer.some(
    f => f.label.trim().toLowerCase() === label.toLowerCase()
  );
  if (alreadyExists) {
    alert('Ce facteur existe déjà dans la liste.');
    return;
  }

  const slug = label.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const nextColorIndex = wizardFactorsBuffer.length % 6;
  wizardFactorsBuffer.push({
    id: `f-custom-${Date.now()}-${slug}`,
    label,
    category,
    defaultValue: 6,
    colorIndex: nextColorIndex,
    evalType: category === 'occasional' ? 'check' : 'score',
    inputMode: 'number',
    weekMode: 'calendar',
    weekDays: [1, 2, 3, 4, 5, 6, 7],
    intervalDays: 1
  });
  labelInput.value = '';
  renderWizardFactorsList();
}

function removeWizardFactor(index) {
  wizardFactorsBuffer.splice(index, 1);
  renderWizardFactorsList();
}

function renderWizardFactorsList() {
  const container = document.getElementById('wizardFactorsList');
  if (!container) return;
  container.innerHTML = '';
  wizardFactorsBuffer = sortWellbeingFactors(wizardFactorsBuffer);
  wizardFactorsBuffer.forEach((f, idx) => {
    const colorIdx = typeof f.colorIndex === 'number' ? (f.colorIndex % 6) : (idx % 6);
    f.colorIndex = colorIdx;
    const isOccasional = f.category === 'occasional';
    f.category = isOccasional ? 'occasional' : 'favorite';
    const evalType = f.evalType === 'check' ? 'check' : (f.evalType === 'notify' ? 'notify' : (f.evalType === 'score' ? 'score' : (isOccasional ? 'check' : 'score')));
    const inputMode = f.inputMode === 'text' ? 'text' : 'number';
    const weekMode = f.weekMode === 'interval' ? 'interval' : 'calendar';
    const weekDays = normalizeWeekDays(f.weekDays);
    const intervalDays = parseInt(f.intervalDays, 10) || 1;

    const frequencyInfo = isOccasional
      ? 'Menu déroulant. Fréquence réglable.'
      : 'Affichage visible. Fréquence fixe journalière';

    const weekControlsHtml = weekMode === 'interval'
      ? `<select onchange="updateWizardFactorIntervalDays(${idx}, this.value)" class="w-full px-2 py-1 input-theme text-[10px]">
          ${INTAKE_INTERVAL_OPTIONS.map(opt => `<option value="${opt.days}" ${intervalDays === opt.days ? 'selected' : ''}>${opt.label}</option>`).join('')}
        </select>`
      : `<div class="flex flex-wrap gap-1 w-full">
          ${WEEK_DAY_LABELS.map(day => {
            const isOn = weekDays.includes(day.iso);
            return `<button type="button" onclick="toggleWizardFactorWeekDay(${idx}, ${day.iso})"
                      class="flex-1 min-w-[44px] px-2 py-1 rounded-lg text-[10px] font-semibold text-center whitespace-nowrap transition ${isOn ? 'btn-primary' : 'btn-secondary'}">${day.short}</button>`;
          }).join('')}
        </div>`;

    const weekBlockHtml = !isOccasional ? '' : `
      <div class="space-y-1">
        <div class="flex items-center justify-between">
          <span class="text-[10px] theme-text-muted">Type de semaine</span>
          <button type="button" onclick="toggleWizardFactorWeekMode(${idx})" class="px-1 py-0.5 rounded-full theme-inner theme-border flex items-center space-x-1 text-[10px] font-semibold transition">
            <span class="px-2 py-0.5 rounded-full ${weekMode === 'calendar' ? 'btn-primary' : 'theme-text-subtle'}">Calendrier</span>
            <span class="px-2 py-0.5 rounded-full ${weekMode === 'interval' ? 'btn-primary' : 'theme-text-subtle'}">Intervalle</span>
          </button>
        </div>
        ${weekControlsHtml}
      </div>
    `;

    const inputModeBlockHtml = evalType !== 'notify' ? '' : `
      <div class="flex items-center justify-between space-x-2">
        <span class="text-[10px] theme-text-muted">Saisie</span>
        <button type="button" onclick="toggleWizardFactorInputMode(${idx})" class="px-2 py-1 rounded-full theme-inner theme-border flex items-center space-x-1 text-xs font-semibold transition">
          <span class="px-4 py-1.5 rounded-full ${inputMode === 'number' ? 'btn-primary' : 'theme-text-subtle'}">Chiffre</span>
          <span class="px-4 py-1.5 rounded-full ${inputMode === 'text' ? 'btn-primary' : 'theme-text-subtle'}">Texte</span>
        </button>
      </div>
    `;

    const row = document.createElement('div');
    row.className = `p-2 rounded-lg theme-inner theme-border factor-color-${colorIdx} text-xs space-y-1.5`;
    row.setAttribute('data-factor-id', f.id);
    row.innerHTML = `
      <div class="flex items-center justify-between space-x-2">
        <div class="flex items-center space-x-2 flex-1">
          <span class="w-2.5 h-2.5 rounded-full factor-dot-${colorIdx} flex-shrink-0"></span>
          <span class="font-medium theme-text-heading">${f.label}</span>
        </div>
        <button type="button" onclick="removeWizardFactor(${idx})" title="Supprimer ce facteur" class="badge-status-danger px-2 py-1 font-bold">✕</button>
      </div>
      <div class="flex items-center justify-between space-x-2">
        <span class="text-[10px] theme-text-muted">Fréquence d'apparition</span>
        <select onchange="updateWizardFactorCategory(${idx}, this.value)" class="input-theme text-xs px-2 py-1">
          <option value="favorite" ${!isOccasional ? 'selected' : ''}>Journalier</option>
          <option value="occasional" ${isOccasional ? 'selected' : ''}>Ponctuel</option>
        </select>
      </div>
      <div class="flex items-center justify-between space-x-2">
        <span class="text-[10px] theme-text-muted">Type d'évaluation</span>
        <select onchange="updateWizardFactorEvalType(${idx}, this.value)" class="input-theme text-xs px-2 py-1">
          <option value="score" ${evalType === 'score' ? 'selected' : ''}>Evaluer</option>
          <option value="check" ${evalType === 'check' ? 'selected' : ''}>Cocher</option>
          <option value="notify" ${evalType === 'notify' ? 'selected' : ''}>Notifier</option>
        </select>
      </div>
      <div class="text-[10px] theme-text-subtle">${frequencyInfo}</div>
      ${inputModeBlockHtml}
      ${weekBlockHtml}
    `;
    container.appendChild(row);
  });
}

function updateWizardFactorCategory(index, cat) {
  const f = wizardFactorsBuffer[index];
  if (!f) return;
  f.category = cat === 'occasional' ? 'occasional' : 'favorite';
  renderWizardFactorsList();
  const cards = document.querySelectorAll('#wizardFactorsList [data-factor-id]');
  const card = Array.from(cards).find(el => el.getAttribute('data-factor-id') === String(f.id));
  if (card) {
    card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}

function updateWizardFactorEvalType(index, evalType) {
  if (!wizardFactorsBuffer[index]) return;
  wizardFactorsBuffer[index].evalType = evalType === 'check' ? 'check' : (evalType === 'notify' ? 'notify' : 'score');
  renderWizardFactorsList();
}

function toggleWizardFactorInputMode(index) {
  const f = wizardFactorsBuffer[index];
  if (!f) return;
  f.inputMode = f.inputMode === 'text' ? 'number' : 'text';
  renderWizardFactorsList();
}

function toggleWizardFactorWeekMode(index) {
  const f = wizardFactorsBuffer[index];
  if (!f) return;
  f.weekMode = f.weekMode === 'interval' ? 'calendar' : 'interval';
  f.weekDays = normalizeWeekDays(f.weekDays);
  f.intervalDays = parseInt(f.intervalDays, 10) || 1;
  renderWizardFactorsList();
}

function toggleWizardFactorWeekDay(index, isoDay) {
  const f = wizardFactorsBuffer[index];
  if (!f) return;
  const day = parseInt(isoDay, 10);
  if (isNaN(day)) return;
  const current = normalizeWeekDays(f.weekDays);
  const next = current.includes(day) ? current.filter(d => d !== day) : [...current, day];
  f.weekDays = normalizeWeekDays(next.length > 0 ? next : [day]);
  f.weekMode = 'calendar';
  renderWizardFactorsList();
}

function updateWizardFactorIntervalDays(index, value) {
  if (!wizardFactorsBuffer[index]) return;
  wizardFactorsBuffer[index].intervalDays = parseInt(value, 10) || 1;
  renderWizardFactorsList();
}



function formatOptionalRange(minVal, maxVal, unit) {
  const minClean = minVal.trim();
  const maxClean = maxVal.trim();
  if (!minClean && !maxClean) return '';
  if (minClean && maxClean) return `${minClean} à ${maxClean} ${unit}`;
  return `${minClean || maxClean} ${unit}`;
}
function formatTreatmentSlotsSummary(t) {
  const slotHours = t.slotHours || {};
  return (t.slots || []).map(s => (slotHours[s] ? `${s} (${slotHours[s]})` : s)).join(', ');
}

function buildTreatmentCardElement(t, onClickEditFn, onClickRemoveFn) {
  const item = document.createElement('div');
  item.className = 'flex items-center justify-between p-2 rounded-lg theme-inner theme-border text-xs';
  const posologyHtml = t.posologyValue
    ? `<div class="text-[10px] theme-text-muted">Posologie : ${t.posologyValue} (${t.posologyUnit || 'quantité'})</div>`
    : '';
  const stockHtml = t.stockAlertEnabled
    ? `<div class="text-[10px] theme-text-subtle">Stock : ${t.stockRemaining} • Alerte ≤ ${t.stockThreshold} (${t.posologyUnit || 'quantité'})</div>`
    : '';
  const onsetHtml = t.onsetRange ? `<div class="text-[10px] theme-text-subtle">Latence thérapeutique : ${t.onsetRange}</div>` : '';
  const optimalHtml = t.optimalRange ? `<div class="text-[10px] theme-text-subtle">Plateau thérapeutique : ${t.optimalRange}</div>` : '';
  const noteHtml = t.note ? `<div class="text-[10px] theme-text-subtle">Note : ${t.note}</div>` : '';

  const infoDiv = document.createElement('div');
  infoDiv.className = 'pr-2 flex-1 cursor-pointer hover:opacity-80 transition';
  infoDiv.title = 'Cliquer pour modifier ce complément';
  infoDiv.onclick = onClickEditFn;
  infoDiv.innerHTML = `
    <span class="font-bold theme-text-heading">${t.name} <span class="text-[10px] theme-text-subtle">✎</span></span>
    <span class="theme-text-muted"> • ${t.form}</span>
    ${posologyHtml}
    ${stockHtml}
    ${onsetHtml}
    ${optimalHtml}
    ${noteHtml}
    <div class="text-[10px] theme-text-subtle">Horaires : ${formatTreatmentSlotsSummary(t)}</div>
  `;

  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'badge-status-danger px-2 py-1 font-semibold flex-shrink-0';
  delBtn.innerText = 'Retirer';
  delBtn.onclick = (e) => {
    e.stopPropagation();
    onClickRemoveFn();
  };

  item.appendChild(infoDiv);
  item.appendChild(delBtn);
  return item;
}

function renderWizardStep2TreatmentsList() {
  const container = document.getElementById('wizardStep2TreatmentList');
  if (!container) return;
  container.innerHTML = '';

  if (wizardTreatmentsBuffer.length === 0) {
    container.innerHTML = `<div class="theme-inner p-2.5 theme-border text-[11px] theme-text-subtle">Aucun complément dans la liste.</div>`;
    return;
  }

  wizardTreatmentsBuffer.forEach((t, idx) => {
    const card = buildTreatmentCardElement(
      t,
      () => populateTreatmentEditorForm(t, { context: 'wizard', index: idx }),
      () => {
        if (editingTreatmentTarget?.context === 'wizard' && editingTreatmentTarget.index === idx) {
          resetTreatmentEditorForm();
        }
        wizardTreatmentsBuffer.splice(idx, 1);
        renderWizardStep2TreatmentsList();
      }
    );
    container.appendChild(card);
  });
}

function formatInformationScheduleSummary(info) {
  const time = info.time || '';
  if (info.weekMode === 'interval') {
    const step = parseInt(info.intervalDays, 10) || 1;
    const opt = INTAKE_INTERVAL_OPTIONS.find(o => o.days === step);
    return `${opt ? opt.label : 'Tous les ' + step + ' jours'}${time ? ' • ⏰ ' + time : ''}`;
  }
  const days = normalizeWeekDays(info.weekDays);
  const labels = WEEK_DAY_LABELS.filter(d => days.includes(d.iso)).map(d => d.short).join(' ');
  return `${labels || 'Tous les jours'}${time ? ' • ⏰ ' + time : ''}`;
}

function buildInformationCardElement(info, onRemoveFn) {
  const item = document.createElement('div');
  item.className = 'flex items-start justify-between p-2 rounded-lg theme-inner theme-border text-xs';
  const noteHtml = info.note ? `<div class="text-[10px] theme-text-subtle">${info.note}</div>` : '';
  const infoDiv = document.createElement('div');
  infoDiv.className = 'pr-2 flex-1';
  infoDiv.innerHTML = `
    <span class="font-bold theme-text-heading">🗒️ ${info.title || 'Information'}</span>
    ${noteHtml}
    <div class="text-[10px] theme-text-subtle">Notification : ${formatInformationScheduleSummary(info)}</div>
  `;
  const delBtn = document.createElement('button');
  delBtn.type = 'button';
  delBtn.className = 'badge-status-danger px-2 py-1 font-semibold flex-shrink-0';
  delBtn.innerText = 'Retirer';
  delBtn.onclick = onRemoveFn;
  item.appendChild(infoDiv);
  item.appendChild(delBtn);
  return item;
}

async function renderWizardTreatmentsList() {
  const container = document.getElementById('wizardTreatmentList');
  if (!container) return;
  container.innerHTML = '';

  const treatments = await getProfileTreatments();
  const informations = (typeof getProfileInformations === 'function') ? await getProfileInformations() : [];

  if (treatments.length === 0 && informations.length === 0) {
    container.innerHTML = `<div class="theme-inner p-2.5 theme-border text-[11px] theme-text-subtle">Aucun élément enregistré pour ce profil. Utilisez les boutons « Ajouter » ci-dessous.</div>`;
    return;
  }

  treatments.forEach((t) => {
    const card = buildTreatmentCardElement(
      t,
      () => populateTreatmentEditorForm(t, { context: 'manager', id: t.id }),
      () => removeTreatmentFromManager(t.id)
    );
    container.appendChild(card);
  });

  informations.forEach((info) => {
    const card = buildInformationCardElement(info, () => removeInformationFromManager(info.id));
    container.appendChild(card);
  });
}

function resetInformationEditorForm() {
  const titleInput = document.getElementById('infoTitle');
  const noteInput = document.getElementById('infoNote');
  const timeInput = document.getElementById('infoTime');
  if (titleInput) titleInput.value = '';
  if (noteInput) noteInput.value = '';
  if (timeInput) timeInput.value = '09:00';
  infoWeekMode = 'calendar';
  infoWeekDays = [1, 2, 3, 4, 5, 6, 7];
  infoIntervalDays = 1;
  renderInformationWeekControls();
}

function toggleInformationWeekMode() {
  infoWeekMode = infoWeekMode === 'interval' ? 'calendar' : 'interval';
  renderInformationWeekControls();
}

function toggleInformationWeekDay(isoDay) {
  const day = parseInt(isoDay, 10);
  if (isNaN(day)) return;
  const next = infoWeekDays.includes(day) ? infoWeekDays.filter(d => d !== day) : [...infoWeekDays, day];
  infoWeekDays = normalizeWeekDays(next.length > 0 ? next : [day]);
  infoWeekMode = 'calendar';
  renderInformationWeekControls();
}

function onInformationIntervalChange(value) {
  infoIntervalDays = parseInt(value, 10) || 1;
}

function renderInformationWeekControls() {
  const container = document.getElementById('infoWeekControls');
  const btnCal = document.getElementById('infoWeekModeCalendar');
  const btnInt = document.getElementById('infoWeekModeInterval');
  if (btnCal) btnCal.className = `px-2 py-0.5 rounded-full ${infoWeekMode === 'calendar' ? 'btn-primary' : 'theme-text-subtle'}`;
  if (btnInt) btnInt.className = `px-2 py-0.5 rounded-full ${infoWeekMode === 'interval' ? 'btn-primary' : 'theme-text-subtle'}`;
  if (!container) return;

  if (infoWeekMode === 'interval') {
    container.innerHTML = `
      <select onchange="onInformationIntervalChange(this.value)" class="w-full px-2.5 py-1.5 input-theme text-xs">
        ${INTAKE_INTERVAL_OPTIONS.map(opt => `<option value="${opt.days}" ${infoIntervalDays === opt.days ? 'selected' : ''}>${opt.label}</option>`).join('')}
      </select>
    `;
    return;
  }

  container.innerHTML = `
    <div class="flex flex-wrap gap-1 w-full">
      ${WEEK_DAY_LABELS.map(day => {
        const isOn = infoWeekDays.includes(day.iso);
        return `<button type="button" onclick="toggleInformationWeekDay(${day.iso})"
                  class="flex-1 min-w-[44px] px-2 py-1 rounded-lg text-[10px] font-semibold text-center whitespace-nowrap transition ${isOn ? 'btn-primary' : 'btn-secondary'}">${day.short}</button>`;
      }).join('')}
    </div>
  `;
}

async function submitInformationEditorForm() {
  const title = (document.getElementById('infoTitle')?.value || '').trim();
  const note = (document.getElementById('infoNote')?.value || '').trim();
  const time = document.getElementById('infoTime')?.value || '';
  if (!title) {
    alert("Indiquez le titre de l'information.");
    return;
  }
  if (!time) {
    alert("Indiquez l'heure d'affichage de la notification.");
    return;
  }
  if (!activeProfileId) return;

  const info = {
    id: `${activeProfileId}_i-${Date.now()}`,
    profileId: activeProfileId,
    title,
    note,
    weekMode: infoWeekMode === 'interval' ? 'interval' : 'calendar',
    weekDays: normalizeWeekDays(infoWeekDays),
    intervalDays: parseInt(infoIntervalDays, 10) || 1,
    time
  };

  await addInformationRecord(info);
  window.AppLogger?.info('wizard.js::submitInformationEditorForm', 'Information ajoutée', { id: info.id, title });
  resetInformationEditorForm();
  await renderWizardTreatmentsList();
}

async function removeInformationFromManager(infoId) {
  await deleteInformationRecord(infoId);
  await renderWizardTreatmentsList();
}

function readTreatmentDataFromEditorForm() {
  const name = document.getElementById('wtName').value.trim();
  if (!name) {
    alert('Indiquez le nom du produit.');
    return null;
  }

  if (!wizardIntakeBlocks || wizardIntakeBlocks.length === 0) {
    alert('Ajoutez au moins une prise.');
    return null;
  }

  const normalizedBlocks = [];
  const allSlots = [];
  const slotHours = {};

  for (let i = 0; i < wizardIntakeBlocks.length; i++) {
    const blk = wizardIntakeBlocks[i];
    const qty = parseFloat(blk.posologyValue);
    if (isNaN(qty) || qty <= 0) {
      alert(`Indiquez une posologie numérique valide pour la prise #${i + 1}.`);
      return null;
    }
    if (!blk.time) {
      alert(`Indiquez une heure de notification pour la prise #${i + 1}.`);
      return null;
    }

    const slotKey = blk.moment === 'autre' ? blk.time : blk.moment;
    if (!allSlots.includes(slotKey)) {
      allSlots.push(slotKey);
    }
    slotHours[slotKey] = blk.time;

    normalizedBlocks.push({
      form: blk.form,
      posologyValue: qty,
      posologyUnit: getPosologyUnitForForm(blk.form),
      moment: blk.moment,
      slotKey,
      time: blk.time,
      weekMode: blk.weekMode === 'interval' ? 'interval' : 'calendar',
      weekDays: normalizeWeekDays(blk.weekDays),
      intervalDays: parseInt(blk.intervalDays, 10) || 1
    });
  }

  const primaryBlock = normalizedBlocks[0];
  const form = primaryBlock.form;
  const posologyValue = primaryBlock.posologyValue;
  const posologyUnit = primaryBlock.posologyUnit;

  const stockAlertEnabled = !!document.getElementById('wtStockAlertEnabled')?.checked;
  let stockRemaining = null;
  let stockThreshold = null;

  if (stockAlertEnabled) {
    stockRemaining = parseFloat(document.getElementById('wtStockInitial').value);
    stockThreshold = parseFloat(document.getElementById('wtStockThreshold').value);
    if (isNaN(stockThreshold)) {
      const autoThreshold = computeTwoWeekNeed();
      if (autoThreshold > 0) stockThreshold = autoThreshold;
    }
    if (isNaN(stockRemaining) || stockRemaining < 0 || isNaN(stockThreshold) || stockThreshold < 0) {
      alert('Renseignez un stock actuel et un seuil d’alerte valides.');
      return null;
    }
  }

  const onsetRange = formatOptionalRange(
    document.getElementById('wtOnsetMin').value,
    document.getElementById('wtOnsetMax').value,
    document.getElementById('wtOnsetUnit').value
  );
  const optimalRange = formatOptionalRange(
    document.getElementById('wtOptimalMin').value,
    document.getElementById('wtOptimalMax').value,
    document.getElementById('wtOptimalUnit').value
  );

  const noteEnabled = !!document.getElementById('wtNoteEnabled')?.checked;
  const noteValue = noteEnabled ? ((document.getElementById('wtNote')?.value) || '').trim() : '';

  return {
    name,
    form,
    posologyValue,
    posologyUnit,
    intakeBlocks: normalizedBlocks,
    stockAlertEnabled,
    stockRemaining,
    stockThreshold,
    onsetRange,
    optimalRange,
    noteEnabled,
    note: noteValue,
    slots: allSlots,
    slotHours
  };
}

async function submitTreatmentEditorForm() {
  const payload = readTreatmentDataFromEditorForm();
  if (!payload) return;

  const isWizardVisible = !document.getElementById('onboardingModal')?.classList.contains('hidden');

  if (isWizardVisible) {
    if (editingTreatmentTarget?.context === 'wizard' && typeof editingTreatmentTarget.index === 'number') {
      const existing = wizardTreatmentsBuffer[editingTreatmentTarget.index];
      wizardTreatmentsBuffer[editingTreatmentTarget.index] = {
        ...existing,
        ...payload
      };
    } else {
      wizardTreatmentsBuffer.push({
        id: 't-' + Date.now(),
        ...payload
      });
    }
    await resetTreatmentEditorForm();
    renderWizardStep2TreatmentsList();
    return;
  }

  if (!activeProfileId) return;

  if (editingTreatmentTarget?.context === 'manager' && editingTreatmentTarget.id) {
    await dbPut('treatments', {
      id: editingTreatmentTarget.id,
      profileId: activeProfileId,
      ...payload
    });
    window.AppLogger?.info('wizard.js::submitTreatmentEditorForm', 'Complément modifié', { id: editingTreatmentTarget.id, name: payload.name });
  } else {
    await dbPut('treatments', {
      id: `${activeProfileId}_t-${Date.now()}`,
      profileId: activeProfileId,
      ...payload
    });
    window.AppLogger?.info('wizard.js::submitTreatmentEditorForm', 'Complément ajouté', { name: payload.name });
  }

  await resetTreatmentEditorForm();
  await renderWizardTreatmentsList();
  await refreshDashboard();
}

async function removeTreatmentFromManager(treatmentId) {
  if (editingTreatmentTarget?.context === 'manager' && editingTreatmentTarget.id === treatmentId) {
    await resetTreatmentEditorForm();
  }
  await dbDelete('treatments', treatmentId);
  await renderWizardTreatmentsList();
  await refreshDashboard();
}

async function finalizeWizard() {
  const name = document.getElementById('obName').value.trim();
  if (!name) {
    alert('Veuillez renseigner votre prénom ou pseudonyme.');
    return;
  }

  const isEditing = !!wizardEditingProfileId;
  const targetProfileId = isEditing ? wizardEditingProfileId : ('p-' + Date.now());

  const savedProfile = {
    id: targetProfileId,
    name,
    birthDate: readBirthDateValue() || null,
    weight: parseFloat(document.getElementById('obWeight').value) || null,
    notes: document.getElementById('obNotes').value.trim(),
    showDailyNotes: !!(document.getElementById('chkShowDailyNotes') && document.getElementById('chkShowDailyNotes').checked)
  };

  await dbPut('userProfiles', savedProfile);

  // Synchroniser les traitements du profil
  const existingTreatments = (await dbGetAll('treatments')).filter(t => t.profileId === targetProfileId);
  const keepTreatmentIds = new Set(wizardTreatmentsBuffer.map(t => t.id));
  for (const oldT of existingTreatments) {
    if (!keepTreatmentIds.has(oldT.id)) {
      await dbDelete('treatments', oldT.id);
    }
  }
  for (const t of wizardTreatmentsBuffer) {
    const baseId = (t && t.id) ? String(t.id) : ('t-' + Date.now() + '-' + Math.floor(Math.random() * 10000));
    const scopedId = baseId.startsWith(`${targetProfileId}_`) ? baseId : `${targetProfileId}_${baseId}`;
    await dbPut('treatments', { ...t, id: scopedId, profileId: targetProfileId });
  }

  // Synchroniser les facteurs de bien-être du profil
  const existingFactors = (await dbGetAll('factors')).filter(f => f.profileId === targetProfileId);
  const keepFactorIds = new Set(wizardFactorsBuffer.map(f => f.id));
  for (const oldF of existingFactors) {
    if (!keepFactorIds.has(oldF.id)) {
      await dbDelete('factors', oldF.id);
    }
  }
  for (const f of wizardFactorsBuffer) {
    const baseId = (f && f.id) ? String(f.id) : ('f-custom-' + Date.now() + '-' + Math.floor(Math.random() * 10000));
    const scopedId = baseId.startsWith(`${targetProfileId}_`) ? baseId : `${targetProfileId}_${baseId}`;
    await dbPut('factors', { ...f, id: scopedId, profileId: targetProfileId });
  }

  if (!activeProfileId || activeProfileId === targetProfileId) {
    activeProfileId = targetProfileId;
    const existingSettings = (await dbGet('settings', 'app_settings')) || { key: 'app_settings' };
    existingSettings.activeProfileId = activeProfileId;
    await dbPut('settings', existingSettings);
    applyActiveProfileHeader(savedProfile);
  }

  window.AppLogger?.info(
    'wizard.js::finalizeWizard',
    isEditing ? 'Profil mis à jour' : 'Profil créé',
    { profileId: targetProfileId }
  );

  mountTreatmentEditorIn('managerFormMount');
  wizardEditingProfileId = null;
  editingTreatmentTarget = null;
  document.getElementById('onboardingModal').classList.add('hidden');

  if (typeof openProfileSaveModal === 'function') {
    openProfileSaveModal(targetProfileId);
  } else if (typeof writeProfileBackupToDocuments === 'function') {
    try {
      await writeProfileBackupToDocuments(targetProfileId);
    } catch (backupErr) {
      window.AppLogger?.warn('wizard.js::finalizeWizard', 'Sauvegarde ignorée', backupErr);
    }
  }

  syncNativeDatePicker();
  renderDateBands();
  await refreshDashboard();
}

function computeAgeFromBirthDate(birthDateStr) {
  if (!birthDateStr) return null;
  const bd = new Date(birthDateStr);
  if (isNaN(bd.getTime())) return null;
  const now = new Date();
  let age = now.getFullYear() - bd.getFullYear();
  const monthDiff = now.getMonth() - bd.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && now.getDate() < bd.getDate())) age--;
  return (age >= 0 && age < 130) ? age : null;
}

async function openProfilesModal() {
  const profiles = await dbGetAll('userProfiles');
  const list = document.getElementById('profilesListContainer');
  list.innerHTML = '';

  profiles.forEach(p => {
    const isCurrent = (p.id === activeProfileId);
    const ageVal = computeAgeFromBirthDate(p.birthDate);
    const card = document.createElement('div');
    card.className = `p-2.5 rounded-xl flex items-center justify-between transition ${
      isCurrent ? 'btn-secondary theme-border-strong' : 'theme-inner theme-border'
    }`;
    card.innerHTML = `
      <div onclick="openEditProfileWizard('${p.id}')" title="Modifier les paramètres de ${p.name}" class="cursor-pointer flex-1 pr-2 hover:opacity-80 transition">
        <div class="text-xs font-bold theme-text-heading">${p.name} <span class="text-[10px] theme-text-subtle">✎</span> ${isCurrent ? '<span class="badge-status-optimal text-[10px] ml-1">(Actif)</span>' : ''}</div>
        <div class="text-[10px] theme-text-muted">${ageVal != null ? ageVal + ' ans' : ''} ${p.weight ? '• ' + p.weight + ' kg' : ''}</div>
      </div>
      <div class="flex items-center space-x-1.5">
        <button onclick="openEditProfileWizard('${p.id}')" title="Modifier ce profil" class="px-2.5 py-1 btn-secondary text-xs">
          ✎
        </button>
        <button onclick="switchActiveProfile('${p.id}')" class="px-2.5 py-1 ${isCurrent ? 'btn-secondary' : 'btn-primary'} text-xs">
          ${isCurrent ? 'Actif' : 'Basculer'}
        </button>
        <button onclick="deleteProfile('${p.id}')" title="Supprimer ce profil" class="px-2.5 py-1 btn-danger text-xs font-bold">
          ✕
        </button>
      </div>
    `;
    list.appendChild(card);
  });

  document.getElementById('profilesModal').classList.remove('hidden');
}

function closeProfilesModal() {
  document.getElementById('profilesModal').classList.add('hidden');
}

async function switchActiveProfile(profileId) {
  activeProfileId = profileId;
  const existingSettings = (await dbGet('settings', 'app_settings')) || { key: 'app_settings' };
  existingSettings.activeProfileId = activeProfileId;
  await dbPut('settings', existingSettings);
  const profile = await dbGet('userProfiles', profileId);
  applyActiveProfileHeader(profile);
  closeProfilesModal();
  await refreshDashboard();
}

async function deleteProfile(profileId) {
  const profile = await dbGet('userProfiles', profileId);
  if (!profile) return;
  if (!confirm(`Supprimer définitivement le profil « ${profile.name} » ainsi que ses compléments et son historique ?`)) {
    return;
  }

  try {
    await dbDelete('userProfiles', profileId);

    const allTreatments = await dbGetAll('treatments');
    for (const t of allTreatments) {
      if (t.profileId === profileId) await dbDelete('treatments', t.id);
    }

    const allFactors = await dbGetAll('factors');
    for (const f of allFactors) {
      if (f.profileId === profileId) await dbDelete('factors', f.id);
    }

    const allLogs = await dbGetAll('dailyLogs');
    for (const l of allLogs) {
      if (l.profileId === profileId) await dbDelete('dailyLogs', l.id);
    }

    if (typeof loadInformationsList === 'function') {
      const allInfos = await loadInformationsList();
      const remaining = allInfos.filter(inf => !inf || inf.profileId !== profileId);
      if (remaining.length !== allInfos.length) await saveInformationsList(remaining);
    }

    window.AppLogger?.warn('wizard.js::deleteProfile', 'Profil supprimé', { profileId, name: profile.name });

    const remainingProfiles = await dbGetAll('userProfiles');
    if (remainingProfiles.length === 0) {
      activeProfileId = null;
      const existingSettings = (await dbGet('settings', 'app_settings')) || { key: 'app_settings' };
      existingSettings.activeProfileId = null;
      await dbPut('settings', existingSettings);
      closeProfilesModal();
      openOnboardingWizard();
      return;
    }

    if (activeProfileId === profileId) {
      await switchActiveProfile(remainingProfiles[0].id);
    } else {
      await openProfilesModal();
    }
  } catch (err) {
    window.AppLogger?.error('wizard.js::deleteProfile', 'Erreur suppression profil', err);
    alert('Impossible de supprimer ce profil.');
  }
}

function startNewProfileWizard() {
  closeProfilesModal();
  openOnboardingWizard();
}
