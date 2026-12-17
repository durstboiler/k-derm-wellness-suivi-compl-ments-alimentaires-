# Cartographie d'Architecture : k-derm-wellness 3

> Résumé structurel pour découpage modulaire et maintenance par IA.

### `Index.html`

### `analytics.js`
- **Déclarations :**
  - `openReportModal()`
  - `closeReportModal()`
  - `computePharmacokineticSeries(logs, treatmentFilterId = 'all', treatments = [])`
  - `renderPharmacokineticChart(logs, targetSvgId = 'pharmacokineticSvg', isFullscreen = false, treatmentFilterId = 'all', treatments = [])`
  - `openChartFullscreenModal()`
  - `closeChartFullscreenModal()`
  - `refreshFullscreenChart()`
  - `calculatePearson(xArr, yArr)`
  - `renderCorrelations(logs, treatments, factors)`
  - `copyReportText()`
  - `simulateCalendarAndRefreshReport()`

### `app.js`
- **Déclarations :**
  - `registerServiceWorker()`
  - `refreshDashboard()`
  - `bindGlobalEvents()`
  - `initApp()`

### `db.js`
- **Déclarations :**
  - `openDatabase()`
  - `dbPut(store, data)`
  - `dbGet(store, key)`
  - `dbGetAll(store)`
  - `dbDelete(store, key)`
  - `getProfileTreatments()`
  - `sortWellbeingFactors(factorsList)`
  - `getProfileFactors()`
  - `getProfileDailyLogs()`
  - `migrateLegacyUnscopedRecords(defaultProfileId)`
  - `getOrCreateDailyLog(dateStr)`
  - `exportDatabaseToJson()`
  - `handleImportJsonFile(event)`
  - `purgeEntireDatabase()`

### `logger.js`
- **Déclarations :**
  - `formatLine(level, source, message, details)`
  - `persist()`
  - `append(level, source, message, details)`

### `manifest.json`

### `style.css`

### `sw.js`

### `ui.js`
- **Déclarations :**
  - `getCurrentPalette()`
  - `updateThemeUI(isLight)`
  - `applyPalette(paletteName, save = true)`
  - `toggleTheme()`
  - `applyExactFontSize(pxSize, save = true)`
  - `toggleHighContrast(enabled)`
  - `showReassuringSplash(profileName, onComplete = null)`
  - `dismissSplashScreen(onComplete = null)`
  - `applyActiveProfileHeader(profile)`
  - `syncNativeDatePicker()`
  - `renderDateBands()`
  - `renderTreatmentBands(dailyLog, allTreatments)`
  - `adjustTreatmentStockOnAdherence(treatmentId, prevStatus, nextStatus)`
  - `toggleAdherence(slotKey)`
  - `getStatusClassForScore(val)`
  - `renderEvaluationFactors(dailyLog, allFactors)`
  - `updateSlider(factorId, value)`
  - `toggleOccasional(factorId, checked)`
  - `setupNotesListener()`
  - `attachStrictDragListeners(factors)`
  - `onTouchStart()`
  - `onTouchMove()`
  - `onTouchEnd()`
  - `switchSettingsTab(tabName)`
  - `updateDebugStatusIndicators()`
  - `toggleDebugMode(enabled, save = true)`
  - `toggleScreenWakeLock(enabled, save = true)`
  - `testAndroidNotificationNow()`
  - `openSettingsModal()`
  - `closeSettingsModal()`
  - `saveTimeSlotPreference(slot, val)`
  - `requestNotificationAccess()`
  - `resolveIntakeBlockForSlot(treatment, slotKey)`
  - `formatIntakeDose(treatment, slotKey)`
  - `renderScheduledReminderDoses(slotId = 'all', slotLabel = 'Rappel de prise')`
  - `openScheduledReminderModal(slotId = 'all', slotLabel = 'Rappel de prise')`
  - `closeScheduledReminderModal()`
  - `updateReminderFactorPreview(factorId, rawVal)`
  - `validateReminderDose(slotKey, modalSlotId, modalSlotLabel)`
  - `validateScheduledReminderScreen()`
  - `sendNativePhoneNotification(title, body, slotId, slotLabel)`
  - `triggerScheduledReminder(slotId, slotLabel)`
  - `parseHHMMToMinutes(hhmmStr)`
  - `isWithinTwoMinuteCatchupWindow(scheduledHHMM, nowMinutes)`
  - `startScheduledReminderChecker()`
  - `generateRealisticDemoData()`
  - `openQuickEvalModal()`
  - `closeQuickEvalModal()`
  - `openTreatmentDetailModal(treatmentId)`
  - `closeTreatmentDetailModal()`
  - `openFactorDetailModal(factorId)`
  - `closeFactorDetailModal()`
  - `openDiagnosticsModal()`
  - `closeDiagnosticsModal()`
  - `refreshDiagnosticsView()`
  - `copyDiagnosticsLogs()`

### `wizard.js`
- **Déclarations :**
  - `getConfiguredDefaultSlotHours()`
  - `getPosologyUnitForForm(form)`
  - `updateWizardPosologyUnit()`
  - `toggleWizardStockFields(enabled)`
  - `mountTreatmentEditorIn(targetMountId)`
  - `renderIntakeBlocks()`
  - `onIntakeBlockFieldChange(index, field, value)`
  - `onIntakeBlockMomentChange(index, newMoment)`
  - `addIntakeBlockRow()`
  - `removeIntakeBlockRow(index)`
  - `resetTreatmentEditorForm()`
  - `parseRangeString(rangeStr)`
  - `populateTreatmentEditorForm(treatment, targetMeta)`
  - `closeOnboardingWizard()`
  - `openOnboardingWizard()`
  - `openEditProfileWizard(profileId)`
  - `updateWizardUI()`
  - `openTreatmentsManagerModal()`
  - `closeTreatmentsManagerModal()`
  - `addCustomFactorInWizard()`
  - `removeWizardFactor(index)`
  - `renderWizardFactorsList()`
  - `updateWizardFactorCategory(index, cat)`
  - `formatOptionalRange(minVal, maxVal, unit)`
  - `formatTreatmentSlotsSummary(t)`
  - `buildTreatmentCardElement(t, onClickEditFn, onClickRemoveFn)`
  - `renderWizardStep2TreatmentsList()`
  - `renderWizardTreatmentsList()`
  - `readTreatmentDataFromEditorForm()`
  - `submitTreatmentEditorForm()`
  - `removeTreatmentFromManager(treatmentId)`
  - `finalizeWizard()`
  - `openProfilesModal()`
  - `closeProfilesModal()`
  - `switchActiveProfile(profileId)`
  - `deleteProfile(profileId)`
  - `startNewProfileWizard()`

### `.vscode\launch.json`
