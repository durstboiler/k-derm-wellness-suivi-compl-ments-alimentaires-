/**
 * analytics.js — Bilan de cure, pharmacocinétique et corrélations de Pearson
 */
async function openReportModal() {
  try {
    const logs = await getProfileDailyLogs();
    const treatments = await getProfileTreatments();
    const factors = await getProfileFactors();

    let totalSlots = 0;
    let takenSlots = 0;
    let missedSlots = 0;

    logs.forEach(log => {
      if (log.adherence) {
        Object.values(log.adherence).forEach(rec => {
          const st = typeof rec === 'string' ? rec : rec.status;
          if (st === 'taken') { totalSlots++; takenSlots++; }
          else if (st === 'missed') { totalSlots++; missedSlots++; }
        });
      }
    });

    const pct = totalSlots > 0 ? Math.round((takenSlots / totalSlots) * 100) : 100;
    document.getElementById('repAdherenceRate').innerText = `${pct}%`;
    document.getElementById('repDaysCount').innerText = logs.length;
    document.getElementById('repDosesTaken').innerText = takenSlots;
    document.getElementById('repDosesMissed').innerText = missedSlots;

    const factorsContainer = document.getElementById('repFactorsProgress');
    factorsContainer.innerHTML = '';

    const numericFactors = factors.filter(f => f.category !== 'occasional');
    numericFactors.forEach(factor => {
      const sortedLogs = logs
        .filter(l => l.evaluations && l.evaluations[factor.id] !== undefined)
        .sort((a, b) => a.date.localeCompare(b.date));

      if (sortedLogs.length >= 2) {
        const firstVal = sortedLogs[0].evaluations[factor.id];
        const lastVal = sortedLogs[sortedLogs.length - 1].evaluations[factor.id];
        const diff = lastVal - firstVal;
        const diffStr = diff > 0 ? `+${diff}` : `${diff}`;
        const badgeClass = diff > 0 ? 'badge-status-optimal' : (diff < 0 ? 'badge-status-danger' : 'theme-text-muted');

        const div = document.createElement('div');
        div.className = 'flex justify-between items-center p-2 rounded-lg theme-inner-alt theme-border print-box';
        div.innerHTML = `
          <span class="theme-text-heading print-text">${factor.label}</span>
          <div class="flex items-center space-x-2">
            <span class="theme-text-subtle text-[10px] print-text">${firstVal}/10 ➔ ${lastVal}/10</span>
            <span class="font-bold ${badgeClass}">(${diffStr})</span>
          </div>
        `;
        factorsContainer.appendChild(div);
      }
    });

    if (factorsContainer.children.length === 0) {
      factorsContainer.innerHTML = `<p class="theme-text-subtle text-[10px]">Données insuffisantes (minimum 2 jours requis).</p>`;
    }

    renderPharmacokineticChart(logs, 'pharmacokineticSvg', false, 'all', treatments);
    renderCorrelations(logs, treatments, numericFactors);

    const occContainer = document.getElementById('repOccasionalSummary');
    occContainer.innerHTML = '';
    const occasionalFactors = factors.filter(f => f.category === 'occasional');
    let occEventsFound = false;

    occasionalFactors.forEach(occ => {
      const occurrences = logs.filter(l => l.occasional && l.occasional[occ.id]).length;
      if (occurrences > 0) {
        occEventsFound = true;
        const div = document.createElement('div');
        div.className = 'flex justify-between items-center text-[11px] p-1.5 badge-box-danger';
        div.innerHTML = `<span>⚠️ ${occ.label}</span><span class="font-bold">${occurrences} jour(s)</span>`;
        occContainer.appendChild(div);
      }
    });

    if (!occEventsFound) {
      occContainer.innerHTML = `<span class="badge-status-optimal text-[11px]">✓ Aucun effet indésirable récurrent consigné.</span>`;
    }

    document.getElementById('reportModal').classList.remove('hidden');
  } catch (err) {
    window.AppLogger?.error('analytics.js::openReportModal', 'Erreur génération du bilan', err);
  }
}

function closeReportModal() {
  document.getElementById('reportModal').classList.add('hidden');
}

function computePharmacokineticSeries(logs, treatmentFilterId = 'all', treatments = []) {
  const daysCount = 14;
  const series = [];
  let currentConc = 0;
  const k_elimination = 0.5;

  const base = new Date(currentDate + 'T12:00:00');
  for (let i = daysCount - 1; i >= 0; i--) {
    const d = new Date(base);
    d.setDate(base.getDate() - i);
    const iso = d.toISOString().split('T')[0];
    const shortDate = `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
    const log = logs.find(l => l.date === iso);

    let doseTaken = 0;
    let dosesCount = 0;
    let missedCount = 0;
    let scheduledCount = 0;

    if (log && log.adherence) {
      Object.entries(log.adherence).forEach(([slotKey, rec]) => {
        if (treatmentFilterId !== 'all' && !slotKey.startsWith(`${treatmentFilterId}_`)) return;
        const st = typeof rec === 'string' ? rec : rec.status;
        if (st === 'taken') {
          doseTaken += 40;
          dosesCount++;
          scheduledCount++;
        } else if (st === 'missed') {
          missedCount++;
          scheduledCount++;
        }
      });
    }

    let wellbeingSum = 0;
    let wellbeingCount = 0;
    if (log && log.evaluations) {
      Object.values(log.evaluations).forEach(v => {
        const numVal = Number(v);
        if (Number.isFinite(numVal)) {
          wellbeingSum += numVal;
          wellbeingCount++;
        }
      });
    }

    currentConc = (currentConc * Math.exp(-k_elimination)) + doseTaken;
    series.push({
      iso,
      shortDate,
      concentration: Math.round(currentConc * 10) / 10,
      dosesCount,
      missedCount,
      scheduledCount,
      adherencePct: scheduledCount > 0 ? Math.round((dosesCount / scheduledCount) * 100) : null,
      wellbeingPct: wellbeingCount > 0 ? Math.round((wellbeingSum / wellbeingCount) * 10) : null
    });
  }

  const maxRaw = Math.max(...series.map(s => s.concentration), 80);
  series.forEach(item => {
    item.saturationPct = Math.min(100, Math.round((item.concentration / maxRaw) * 100));
  });

  return { series, maxRaw };
}

function computePharmacokineticInsights(series) {
  const days = series.length || 1;
  const avgPct = Math.round(series.reduce((acc, s) => acc + s.saturationPct, 0) / days);
  const peakPct = Math.max(...series.map(s => s.saturationPct));
  const latestPct = series[series.length - 1]?.saturationPct ?? 0;
  const totalDoses = series.reduce((acc, s) => acc + s.dosesCount, 0);
  const totalMissed = series.reduce((acc, s) => acc + s.missedCount, 0);

  const avgWellbeing = list => list.length > 0
    ? Math.round(list.reduce((acc, s) => acc + s.wellbeingPct, 0) / list.length) / 10
    : null;

  const daysWithWellbeing = series.filter(s => s.wellbeingPct !== null);
  const above = daysWithWellbeing.filter(s => s.saturationPct >= 75);
  const below = daysWithWellbeing.filter(s => s.saturationPct < 75);

  return {
    avgPct,
    peakPct,
    latestPct,
    totalDoses,
    totalMissed,
    avgAbove: avgWellbeing(above),
    avgBelow: avgWellbeing(below),
    daysAbove: above.length,
    daysBelow: below.length,
    daysWithWellbeing: daysWithWellbeing.length
  };
}

function buildPharmacokineticLegendHtml() {
  return `
    <span class="flex items-center space-x-1"><span class="chart-legend-dot legend-saturation"></span><span>Saturation</span></span>
    <span class="flex items-center space-x-1"><span class="chart-legend-line"></span><span>Bien-être</span></span>
    <span class="flex items-center space-x-1"><span class="chart-legend-bar legend-doses"></span><span>Prises validées</span></span>
    <span class="flex items-center space-x-1"><span class="chart-legend-dot legend-missed"></span><span>Prise oubliée</span></span>
  `;
}

function parseTherapeuticRangeToDays(rangeStr) {
  if (!rangeStr) return null;
  const m = String(rangeStr).match(/(\d+(?:[.,]\d+)?)\s*(?:à\s*(\d+(?:[.,]\d+)?)\s*)?(jours?|semaines?|mois)/i);
  if (!m) return null;
  const min = parseFloat(String(m[1]).replace(',', '.'));
  const max = m[2] ? parseFloat(String(m[2]).replace(',', '.')) : min;
  const unit = m[3].toLowerCase();
  const factor = unit.indexOf('jour') === 0 ? 1 : (unit.indexOf('semaine') === 0 ? 7 : 30);
  return { minDays: min * factor, maxDays: max * factor, min, max, unit };
}

function buildTherapeuticRangesNotesHtml(treatments, treatmentFilterId) {
  const list = Array.isArray(treatments) ? treatments : [];
  const scoped = (treatmentFilterId && treatmentFilterId !== 'all')
    ? list.filter(t => t.id === treatmentFilterId)
    : list;
  const lines = [];

  scoped.forEach(t => {
    const parts = [];
    if (t.onsetRange) {
      const onset = parseTherapeuticRangeToDays(t.onsetRange);
      parts.push(onset
        ? `latence ${t.onsetRange} (≈ ${onset.minDays}${onset.maxDays !== onset.minDays ? '-' + onset.maxDays : ''} j)`
        : `latence ${t.onsetRange}`);
    }
    if (t.optimalRange) {
      const opt = parseTherapeuticRangeToDays(t.optimalRange);
      parts.push(opt
        ? `plateau ${t.optimalRange} (≈ ${opt.minDays}${opt.maxDays !== opt.minDays ? '-' + opt.maxDays : ''} j)`
        : `plateau ${t.optimalRange}`);
    }
    if (parts.length > 0) lines.push(`${t.name} : ${parts.join(' • ')}`);
  });

  if (lines.length === 0) return '';
  return `<p><strong>Latence & plateau thérapeutiques :</strong> ${lines.join(' ; ')}.</p>`;
}

function buildPharmacokineticNotesHtml(insights) {
  const notes = [
    `Lecture : la courbe pleine suit la saturation plasmatique estimée (élimination k = 0,5 par jour) calculée à partir des prises validées. La ligne pointillée verte marque le seuil d'équilibre visé (75 %).`,
    `Les barres indiquent les prises validées de chaque journée, les croix rouges les prises oubliées. La ligne pointillée claire suit la moyenne de vos facteurs de bien-être (0 à 10).`
  ];

  if (insights.avgAbove !== null && insights.avgBelow !== null) {
    const diff = (insights.avgAbove - insights.avgBelow).toFixed(1);
    const diffLabel = diff.charAt(0) === '-' ? diff : `+${diff}`;
    notes.push(`Croisement : bien-être moyen de ${insights.avgAbove.toFixed(1)}/10 les ${insights.daysAbove} jours au-dessus du seuil, contre ${insights.avgBelow.toFixed(1)}/10 les ${insights.daysBelow} jours en dessous (écart ${diffLabel}).`);
  } else if (insights.avgAbove !== null) {
    notes.push(`Croisement : bien-être moyen de ${insights.avgAbove.toFixed(1)}/10 sur les ${insights.daysAbove} jours où la saturation dépasse le seuil de 75 %.`);
  } else if (insights.avgBelow !== null) {
    notes.push(`Croisement : aucune journée au-dessus du seuil sur 14 jours ; bien-être moyen de ${insights.avgBelow.toFixed(1)}/10.`);
  } else {
    notes.push(`Aucune évaluation de bien-être sur la période : renseignez vos facteurs pour activer le croisement.`);
  }

  if (insights.totalMissed > 0) {
    notes.push(`À retenir : ${insights.totalMissed} prise(s) oubliée(s) sur 14 jours font chuter la saturation et retardent le retour à l'équilibre.`);
  } else if (insights.totalDoses > 0) {
    notes.push(`À retenir : aucune prise oubliée sur 14 jours, la régularité est le premier levier d'efficacité.`);
  }

  return notes.map(t => `<p>${t}</p>`).join('');
}

function renderPharmacokineticChart(logs, targetSvgId = 'pharmacokineticSvg', isFullscreen = false, treatmentFilterId = 'all', treatments = []) {
  const svg = document.getElementById(targetSvgId);
  if (!svg) return;
  svg.innerHTML = '';

  const { series, maxRaw } = computePharmacokineticSeries(logs, treatmentFilterId, treatments);
  const insights = computePharmacokineticInsights(series);
  const daysCount = series.length;

  const svgRect = svg.getBoundingClientRect();
  const measuredWidth = Math.round(svgRect.width || svg.clientWidth || 0);
  const width = Math.max(measuredWidth || (isFullscreen ? 360 : 320), 260);
  const height = isFullscreen ? 230 : 120;

  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const padLeft = isFullscreen ? 34 : 26;
  const padRight = 14;
  const padTop = 16;
  const padBottom = 24;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const styles = getComputedStyle(document.body);
  const strokeColor = styles.getPropertyValue('--chart-stroke').trim() || '#dc8441';
  const secondColor = styles.getPropertyValue('--chart-stroke-2').trim() || '#38bdf8';
  const gridColor = styles.getPropertyValue('--border-subtle').trim() || 'rgba(220, 132, 65, 0.24)';
  const textColor = styles.getPropertyValue('--text-subtle').trim() || '#998369';
  const headingColor = styles.getPropertyValue('--text-heading').trim() || '#fdf7ee';
  const optimalColor = styles.getPropertyValue('--status-success').trim() || '#4ade80';
  const dangerColor = styles.getPropertyValue('--status-danger').trim() || '#f87171';

  const ns = 'http://www.w3.org/2000/svg';
  const xFor = idx => padLeft + (daysCount > 1 ? (idx / (daysCount - 1)) * plotW : plotW / 2);
  const yForPct = pct => padTop + plotH - (pct / 100) * plotH;

  // Grille horizontale + repères Y (0%, 50%, 100%)
  [0, 50, 100].forEach(pct => {
    const y = yForPct(pct);
    const line = document.createElementNS(ns, 'line');
    line.setAttribute('x1', padLeft);
    line.setAttribute('x2', width - padRight);
    line.setAttribute('y1', y);
    line.setAttribute('y2', y);
    line.setAttribute('stroke', gridColor);
    line.setAttribute('stroke-width', '1');
    svg.appendChild(line);

    const label = document.createElementNS(ns, 'text');
    label.setAttribute('x', padLeft - 4);
    label.setAttribute('y', y + 3);
    label.setAttribute('text-anchor', 'end');
    label.setAttribute('fill', textColor);
    label.setAttribute('font-size', isFullscreen ? '10' : '8');
    label.textContent = `${pct}%`;
    svg.appendChild(label);
  });

  // Ligne de seuil d'équilibre thérapeutique (75%)
  const optimalY = yForPct(75);
  const optLine = document.createElementNS(ns, 'line');
  optLine.setAttribute('x1', padLeft);
  optLine.setAttribute('x2', width - padRight);
  optLine.setAttribute('y1', optimalY);
  optLine.setAttribute('y2', optimalY);
  optLine.setAttribute('stroke', optimalColor);
  optLine.setAttribute('stroke-width', '1.2');
  optLine.setAttribute('stroke-dasharray', '4 3');
  svg.appendChild(optLine);

  // Barres des prises validées (croisement observance / temps)
  const maxDosesPerDay = Math.max(...series.map(s => s.dosesCount), 1);
  const barW = Math.max(4, Math.min(11, (plotW / Math.max(daysCount, 1)) * 0.4));
  series.forEach((item, idx) => {
    if (item.dosesCount <= 0) return;
    const barH = Math.max(3, (item.dosesCount / maxDosesPerDay) * plotH * 0.22);
    const rect = document.createElementNS(ns, 'rect');
    rect.setAttribute('x', xFor(idx) - barW / 2);
    rect.setAttribute('y', padTop + plotH - barH);
    rect.setAttribute('width', barW);
    rect.setAttribute('height', barH);
    rect.setAttribute('rx', '2');
    rect.setAttribute('fill', optimalColor);
    rect.setAttribute('fill-opacity', '0.22');
    svg.appendChild(rect);
  });

  // Croix rouges des prises oubliées
  series.forEach((item, idx) => {
    if (item.missedCount <= 0) return;
    const x = xFor(idx);
    const baseY = padTop + plotH;
    const cross = document.createElementNS(ns, 'path');
    cross.setAttribute('d', `M${x - 3},${baseY - 8} L${x + 3},${baseY - 2} M${x + 3},${baseY - 8} L${x - 3},${baseY - 2}`);
    cross.setAttribute('stroke', dangerColor);
    cross.setAttribute('stroke-width', '1.8');
    cross.setAttribute('stroke-linecap', 'round');
    cross.setAttribute('fill', 'none');
    svg.appendChild(cross);
  });

  // Courbe de bien-être (0-10 converti en pourcentage)
  const wellbeingPoints = series
    .map((item, idx) => (item.wellbeingPct !== null ? `${xFor(idx)},${yForPct(item.wellbeingPct)}` : null))
    .filter(Boolean);
  if (wellbeingPoints.length >= 2) {
    const wbLine = document.createElementNS(ns, 'polyline');
    wbLine.setAttribute('fill', 'none');
    wbLine.setAttribute('stroke', secondColor);
    wbLine.setAttribute('stroke-width', isFullscreen ? '2.2' : '1.6');
    wbLine.setAttribute('stroke-dasharray', '5 3');
    wbLine.setAttribute('stroke-linecap', 'round');
    wbLine.setAttribute('stroke-linejoin', 'round');
    wbLine.setAttribute('points', wellbeingPoints.join(' '));
    svg.appendChild(wbLine);
  }
  series.forEach((item, idx) => {
    if (item.wellbeingPct === null) return;
    const dot = document.createElementNS(ns, 'circle');
    dot.setAttribute('cx', xFor(idx));
    dot.setAttribute('cy', yForPct(item.wellbeingPct));
    dot.setAttribute('r', isFullscreen ? '2.8' : '2');
    dot.setAttribute('fill', secondColor);
    svg.appendChild(dot);
  });

  // Aire remplie sous la courbe de saturation
  const coords = series.map((item, idx) => ({
    x: xFor(idx),
    y: padTop + plotH - (item.concentration / maxRaw) * plotH,
    item
  }));
  const areaPoints = [
    `${coords[0].x},${padTop + plotH}`,
    ...coords.map(c => `${c.x},${c.y}`),
    `${coords[coords.length - 1].x},${padTop + plotH}`
  ].join(' ');
  const polygon = document.createElementNS(ns, 'polygon');
  polygon.setAttribute('points', areaPoints);
  polygon.setAttribute('fill', strokeColor);
  polygon.setAttribute('fill-opacity', '0.16');
  svg.appendChild(polygon);

  // Courbe principale de saturation
  const polyline = document.createElementNS(ns, 'polyline');
  polyline.setAttribute('fill', 'none');
  polyline.setAttribute('stroke', strokeColor);
  polyline.setAttribute('stroke-width', isFullscreen ? '3' : '2.2');
  polyline.setAttribute('stroke-linecap', 'round');
  polyline.setAttribute('stroke-linejoin', 'round');
  polyline.setAttribute('points', coords.map(c => `${c.x},${c.y}`).join(' '));
  svg.appendChild(polyline);

  // Points, dates et valeurs
  coords.forEach((pt, idx) => {
    const circle = document.createElementNS(ns, 'circle');
    circle.setAttribute('cx', pt.x);
    circle.setAttribute('cy', pt.y);
    circle.setAttribute('r', isFullscreen ? '4' : '2.6');
    circle.setAttribute('fill', pt.item.dosesCount > 0 ? optimalColor : strokeColor);
    circle.setAttribute('stroke', headingColor);
    circle.setAttribute('stroke-width', '1');
    svg.appendChild(circle);

    if (isFullscreen || idx === 0 || idx === 6 || idx === daysCount - 1) {
      const dateTxt = document.createElementNS(ns, 'text');
      dateTxt.setAttribute('x', pt.x);
      dateTxt.setAttribute('y', height - 4);
      dateTxt.setAttribute('text-anchor', 'middle');
      dateTxt.setAttribute('fill', textColor);
      dateTxt.setAttribute('font-size', isFullscreen ? '9.5' : '8');
      dateTxt.textContent = pt.item.shortDate;
      svg.appendChild(dateTxt);
    }

    if (isFullscreen && (idx % 2 === 0 || idx === daysCount - 1)) {
      const valTxt = document.createElementNS(ns, 'text');
      valTxt.setAttribute('x', pt.x);
      valTxt.setAttribute('y', Math.max(10, pt.y - 7));
      valTxt.setAttribute('text-anchor', 'middle');
      valTxt.setAttribute('fill', headingColor);
      valTxt.setAttribute('font-size', '9');
      valTxt.textContent = `${pt.item.saturationPct}%`;
      svg.appendChild(valTxt);
    }
  });

  // Légende et notes explicatives
  const legendEl = document.getElementById(isFullscreen ? 'pkFullscreenLegend' : 'pkChartLegend');
  if (legendEl) legendEl.innerHTML = buildPharmacokineticLegendHtml();

  const notesEl = document.getElementById(isFullscreen ? 'pkFullscreenNotes' : 'pkChartNotes');
  if (notesEl) notesEl.innerHTML = buildPharmacokineticNotesHtml(insights) + buildTherapeuticRangesNotesHtml(treatments, treatmentFilterId);

  // Mise à jour des métriques synthétiques
  const avgPct = insights.avgPct;
  const peakPct = insights.peakPct;
  const latestPct = insights.latestPct;
  const totalDoses = insights.totalDoses;

  if (!isFullscreen) {
    const summaryEl = document.getElementById('pkStatsSummary');
    if (summaryEl) {
      summaryEl.innerHTML = `
        <div><span class="theme-text-subtle block">Actuel</span><strong class="theme-text-heading">${latestPct}%</strong></div>
        <div><span class="theme-text-subtle block">Moyenne 14j</span><strong class="theme-text-heading">${avgPct}%</strong></div>
        <div><span class="theme-text-subtle block">Prises 14j</span><strong class="badge-status-optimal">${totalDoses}</strong></div>
      `;
    }
  } else {
    const fsStats = document.getElementById('pkFullscreenStats');
    if (fsStats) {
      fsStats.innerHTML = `
        <div class="theme-inner p-2 theme-border"><span class="text-[10px] theme-text-subtle block">Saturation actuelle</span><strong class="text-xs theme-text-heading">${latestPct}%</strong></div>
        <div class="theme-inner p-2 theme-border"><span class="text-[10px] theme-text-subtle block">Pic maximal</span><strong class="text-xs badge-status-optimal">${peakPct}%</strong></div>
        <div class="theme-inner p-2 theme-border"><span class="text-[10px] theme-text-subtle block">Moyenne 14j</span><strong class="text-xs theme-text-heading">${avgPct}%</strong></div>
        <div class="theme-inner p-2 theme-border"><span class="text-[10px] theme-text-subtle block">Prises validées</span><strong class="text-xs badge-status-optimal">${totalDoses}</strong></div>
      `;
    }
    const timeline = document.getElementById('pkFullscreenTimeline');
    if (timeline) {
      timeline.innerHTML = series.map(s => `
        <div class="flex-shrink-0 px-2 py-1.5 rounded-lg theme-inner-alt theme-border text-center min-w-[54px]">
          <div class="text-[9px] theme-text-subtle">${s.shortDate}</div>
          <div class="text-[11px] font-bold theme-text-heading">${s.saturationPct}%</div>
          <div class="text-[9px] ${s.dosesCount > 0 ? 'badge-status-optimal' : 'theme-text-muted'}">${s.dosesCount} prise(s)</div>
          <div class="text-[9px] theme-text-subtle">Bien-être ${s.wellbeingPct !== null ? (s.wellbeingPct / 10).toFixed(1) + '/10' : '—'}</div>
        </div>
      `).join('');
    }
  }
}

async function openChartFullscreenModal() {
  const modal = document.getElementById('chartFullscreenModal');
  if (!modal) return;
  const treatments = await getProfileTreatments();
  const select = document.getElementById('fsTreatmentFilter');
  if (select) {
    select.innerHTML = `<option value="all">Tous les compléments cumulés</option>` +
      treatments.map(t => `<option value="${t.id}">${t.name}</option>`).join('');
  }
  modal.classList.remove('hidden');
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  await refreshFullscreenChart();
}

window.addEventListener('resize', () => {
  const fsModal = document.getElementById('chartFullscreenModal');
  if (fsModal && !fsModal.classList.contains('hidden')) {
    refreshFullscreenChart();
  }
});

function closeChartFullscreenModal() {
  document.getElementById('chartFullscreenModal')?.classList.add('hidden');
}

async function refreshFullscreenChart() {
  const logs = await getProfileDailyLogs();
  const treatments = await getProfileTreatments();
  const filterId = document.getElementById('fsTreatmentFilter')?.value || 'all';
  renderPharmacokineticChart(logs, 'pharmacokineticFullscreenSvg', true, filterId, treatments);
}

function calculatePearson(xArr, yArr) {
  const n = xArr.length;
  if (n < 3) return null;

  const avgX = xArr.reduce((a, b) => a + b, 0) / n;
  const avgY = yArr.reduce((a, b) => a + b, 0) / n;

  let num = 0;
  let denX = 0;
  let denY = 0;

  for (let i = 0; i < n; i++) {
    const dx = xArr[i] - avgX;
    const dy = yArr[i] - avgY;
    num += dx * dy;
    denX += dx * dx;
    denY += dy * dy;
  }

  if (denX === 0 || denY === 0) return 0;
  return num / Math.sqrt(denX * denY);
}

function renderCorrelations(logs, treatments, factors) {
  const container = document.getElementById('repCorrelationsList');
  container.innerHTML = '';
  let correlationsFound = 0;

  treatments.forEach(t => {
    factors.forEach(f => {
      const pairsX = [];
      const pairsY = [];

      logs.forEach(l => {
        if (l.adherence && l.evaluations && l.evaluations[f.id] !== undefined) {
          let takenScore = 0;
          t.slots.forEach(slot => {
            const rec = l.adherence[`${t.id}_${slot}`];
            const st = typeof rec === 'string' ? rec : rec?.status;
            if (st === 'taken') takenScore += 1;
          });
          pairsX.push(takenScore);
          pairsY.push(l.evaluations[f.id]);
        }
      });

      const r = calculatePearson(pairsX, pairsY);
      if (r !== null && Math.abs(r) >= 0.35) {
        correlationsFound++;
        const isPos = r > 0;
        const badgeColor = isPos ? 'badge-status-optimal' : 'badge-status-warning';
        const label = isPos ? 'Impact favorable' : 'Impact négatif ou inverse';

        const div = document.createElement('div');
        div.className = 'flex justify-between items-center p-2 rounded-lg theme-inner-alt theme-border text-[11px] print-box';
        div.innerHTML = `
          <div>
            <span class="theme-text-heading font-medium print-text">${t.name}</span>
            <span class="theme-text-subtle"> ➔ ${f.label}</span>
          </div>
          <div class="text-right">
            <span class="font-bold ${badgeColor}">r = ${r.toFixed(2)}</span>
            <span class="text-[9px] theme-text-subtle block">${label}</span>
          </div>
        `;
        container.appendChild(div);
      }
    });
  });

  if (correlationsFound === 0) {
    container.innerHTML = `<p class="theme-text-subtle text-[10px]">Pas de corrélation statistique significative pour le moment.</p>`;
  }
}

async function copyReportText() {
  const rate = document.getElementById('repAdherenceRate').innerText;
  const days = document.getElementById('repDaysCount').innerText;
  const profile = await dbGet('userProfiles', activeProfileId);

  const text = `BILAN DE CURE - SUIVI BIEN-ÊTRE
Patient / Profil : ${profile?.name || 'Utilisateur'}
Observance globale : ${rate} sur ${days} jours enregistrés.
Rapport généré le : ${new Date().toLocaleDateString('fr-FR')} via application souveraine locale.`;

  navigator.clipboard.writeText(text).then(() => {
    alert('Synthèse médicale copiée dans votre presse-papiers !');
  });
}

async function simulateCalendarAndRefreshReport() {
  await generateRealisticDemoData();
  await openReportModal();
}
