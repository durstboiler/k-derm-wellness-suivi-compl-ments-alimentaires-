/**
 * logger.js — Module de journalisation embarqué (app.log virtuel de session)
 * Réinitialisé au démarrage de l'application pour capturer la session courante.
 */
(function () {
  const STORAGE_KEY = 'kderm_app_log';
  const sessionEntries = [];

  function formatLine(level, source, message, details) {
    const ts = new Date().toISOString();
    let detailStr = '';
    if (details !== undefined && details !== null) {
      if (details instanceof Error) {
        detailStr = ` - ${details.message}${details.stack ? '\n' + details.stack : ''}`;
      } else if (typeof details === 'object') {
        try {
          detailStr = ` - ${JSON.stringify(details)}`;
        } catch (_) {
          detailStr = ` - ${String(details)}`;
        }
      } else {
        detailStr = ` - ${String(details)}`;
      }
    }
    return `[${ts}] [${level}] [${source}] ${message}${detailStr}`;
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, sessionEntries.join('\n'));
    } catch (_) {
      // Ignore quota errors in private browsing
    }
  }

  function append(level, source, message, details) {
    const line = formatLine(level, source, message, details);
    sessionEntries.push(line);
    persist();
    if (level === 'ERROR') console.error(line);
    else if (level === 'WARN') console.warn(line);
    else console.info(line);
  }

  // Réinitialisation au boot (équivalent mode "w")
  sessionEntries.length = 0;
  append('INFO', 'logger.js::boot', 'Session app.log initialisée', {
    userAgent: navigator.userAgent,
    online: navigator.onLine
  });

  window.addEventListener('error', (event) => {
    append('ERROR', 'window::onerror', event.message || 'Erreur JS non interceptée', {
      file: event.filename,
      line: event.lineno,
      col: event.colno
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    append('ERROR', 'window::unhandledrejection', 'Promesse rejetée non interceptée', event.reason);
  });

  window.AppLogger = {
    info: (source, msg, details) => append('INFO', source, msg, details),
    warn: (source, msg, details) => append('WARN', source, msg, details),
    error: (source, msg, details) => append('ERROR', source, msg, details),
    read: () => sessionEntries.join('\n')
  };
})();
