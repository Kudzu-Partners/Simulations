/*
 * USF runtime for the Open player. player.js fetches this file as text and injects it
 * into the sandboxed iframe of each simulation (srcdoc); it never runs in the host page.
 *
 * The simulations are written for the Express engine in Archimedes
 * (express/_api/files/js: usf-infrastructure.js, usf-state.js, usf-adapter.js,
 * usf-engine.js and vc_i18n.js). That engine cannot run here as it is: it saves through
 * log.php or localStorage (the sandbox has neither) and its dialogs need jQuery and
 * Bootstrap. This file implements the same contract and follows the engine's behaviour
 * as of December 2026: the base adapter's defaults (the written closing included),
 * window.vcI18n, the event bus and its events, the period loop (the last round is not
 * counted past maxPeriods), isRunComplete(), the history table, restoreInputValues(),
 * the input lock at the end, and the platform's labels (window.i18n* there, LABELS here,
 * copied from express/lang/lang_*.ini). It talks to the host page by postMessage only.
 *
 * Where the Open player differs from the engine, on purpose:
 * - Nothing is saved: a reload or "Play again" starts over. Undo is always on, and goes
 *   back to the moment before the round was sent (state and decisions).
 * - A round whose calculateResults() fails is not recorded and does not advance.
 * - The history table adds its round column only when the sim's first column is not
 *   already the round, and finds a bare key in the record, its results or decisions.
 * - A translation key no language has leaves the element as written (never the raw key);
 *   a value with markup is rendered as markup.
 * - Hints go to the host's bar; each round shows one toast (the engine shows two).
 * - The engine's few English-only messages are translated (LABELS); the one the sims'
 *   input guard matches ("Please complete all required decisions") still reaches
 *   showNotification() in English and is translated when it is shown.
 */
(function () {
  'use strict';

  function post(msg) {
    try {
      parent.postMessage(Object.assign({ usfPlayer: true }, msg), '*');
    } catch (e) {}
  }

  window.addEventListener('error', function (e) {
    // Chart.js resizing raises this notice in Chrome; it is not an error (the engine skips it too)
    if (e && !e.error && /^ResizeObserver loop/.test(e.message || '')) return;
    post({ type: 'error', message: String((e && e.message) || 'Script error') });
  });
  window.addEventListener('unhandledrejection', function (e) {
    var r = e && e.reason;
    post({ type: 'error', message: 'Unhandled promise rejection: ' + String((r && r.message) || r) });
  });

  function getPath(obj, path) {
    if (obj == null || path == null) return undefined;
    return String(path).split('.').reduce(function (o, k) {
      return (o == null ? undefined : o[k]);
    }, obj);
  }

  function deep(o) {
    try {
      return JSON.parse(JSON.stringify(o));
    } catch (e) {
      return o;
    }
  }

  function esc(s) {
    return String(s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  var ACTION_CODES = {
    AUTO_SAVE: 0, PERIOD_END: 1, MANUAL_SAVE: 2, INIT: 3, RESET: 4,
    DECISION_MADE: 10, DECISION_VALIDATED: 11, DECISION_CANCELLED: 12
  };

  var SUBMIT_IDS = ['nextPeriodBtn', 'submitDecisionBtn', 'submitBtn', 'submitPeriodBtn',
    'sendDecisionBtn', 'roundSubmitBtn', 'competitionSubmitBtn', 'enviarBtn', 'decisionBtn'];

  /* The labels Express prints for its engine (window.i18n* from express/lang/lang_*.ini), in
     every language the catalog ships. The titles and closing line drop the exclamation mark.
     The last group is the engine's English-only text, translated for this player. */
  var LABELS = {
    en: {
      i18nSimComplete: 'Simulation complete',
      i18nSimCompleteMsg: 'The simulation has ended. Well played.',
      i18nRoundsCompleted: 'All {n} rounds completed',
      i18nKeyTakeaways: 'Key takeaways',
      i18nPeriod: 'Period',
      i18nPeriodSubmittedOk: 'Period submitted successfully',
      i18nClose: 'Close',
      i18nUsfCalcError: 'This round could not be calculated. Reload the page, and if it happens again, tell your instructor.',
      i18nUsfCriticalError: 'The simulation hit an unexpected error. Reload the page, and if it happens again, tell your instructor.',
      playAgain: 'Play again',
      completeDecisions: 'Please complete all required decisions',
      validationError: 'Decision validation error. Please check your inputs.',
      undone: 'Period undone — you can now replay this decision',
      nothingToUndo: 'Nothing to undo',
      undoFailed: 'Undo failed',
      unexpected: 'An unexpected error occurred. Please try again.'
    },
    es: {
      i18nSimComplete: 'Simulación completada',
      i18nSimCompleteMsg: 'La simulación ha terminado. Bien jugado.',
      i18nRoundsCompleted: '{n} rondas completadas',
      i18nKeyTakeaways: 'Aprendizajes clave',
      i18nPeriod: 'Período',
      i18nPeriodSubmittedOk: 'Periodo enviado correctamente',
      i18nClose: 'Cerrar',
      i18nUsfCalcError: 'No se pudo calcular esta ronda. Recarga la página y, si vuelve a pasar, avisa a tu instructor.',
      i18nUsfCriticalError: 'La simulación tuvo un error inesperado. Recarga la página y, si vuelve a pasar, avisa a tu instructor.',
      playAgain: 'Jugar de nuevo',
      completeDecisions: 'Completa todas las decisiones obligatorias',
      validationError: 'No se pudieron validar las decisiones. Revisa tus respuestas.',
      undone: 'Periodo deshecho: puedes volver a jugar esta decisión',
      nothingToUndo: 'No hay nada que deshacer',
      undoFailed: 'No se pudo deshacer',
      unexpected: 'Ocurrió un error inesperado. Inténtalo de nuevo.'
    },
    pt: {
      i18nSimComplete: 'Simulação concluída',
      i18nSimCompleteMsg: 'A simulação terminou. Bem jogado.',
      i18nRoundsCompleted: '{n} rodadas concluídas',
      i18nKeyTakeaways: 'Principais aprendizados',
      i18nPeriod: 'Período',
      i18nPeriodSubmittedOk: 'Rodada enviada com sucesso',
      i18nClose: 'Fechar',
      i18nUsfCalcError: 'Não foi possível calcular esta rodada. Recarregue a página e, se voltar a acontecer, avise o seu instrutor.',
      i18nUsfCriticalError: 'A simulação teve um erro inesperado. Recarregue a página e, se voltar a acontecer, avise o seu instrutor.',
      playAgain: 'Jogar novamente',
      completeDecisions: 'Preencha todas as decisões obrigatórias',
      validationError: 'Não foi possível validar as decisões. Revise suas respostas.',
      undone: 'Rodada desfeita: você pode jogar esta decisão de novo',
      nothingToUndo: 'Não há nada para desfazer',
      undoFailed: 'Não foi possível desfazer',
      unexpected: 'Ocorreu um erro inesperado. Tente novamente.'
    },
    fr: {
      i18nSimComplete: 'Simulation terminée',
      i18nSimCompleteMsg: 'La simulation est terminée. Bien joué.',
      i18nRoundsCompleted: '{n} tours complétés',
      i18nKeyTakeaways: 'Points clés à retenir',
      i18nPeriod: 'Période',
      i18nPeriodSubmittedOk: 'Période envoyée avec succès',
      i18nClose: 'Fermer',
      i18nUsfCalcError: "Ce tour n'a pas pu être calculé. Veuillez recharger la page et, si cela se reproduit, prévenir votre instructeur.",
      i18nUsfCriticalError: 'La simulation a rencontré une erreur inattendue. Veuillez recharger la page et, si cela se reproduit, prévenir votre instructeur.',
      playAgain: 'Rejouer',
      completeDecisions: 'Veuillez compléter toutes les décisions obligatoires',
      validationError: 'Impossible de valider les décisions. Veuillez vérifier vos réponses.',
      undone: 'Période annulée : vous pouvez rejouer cette décision',
      nothingToUndo: 'Rien à annuler',
      undoFailed: "Impossible d'annuler",
      unexpected: "Une erreur inattendue s'est produite. Veuillez réessayer."
    },
    ca: {
      i18nSimComplete: 'Simulació completada',
      i18nSimCompleteMsg: 'La simulació ha acabat. Ben jugat.',
      i18nRoundsCompleted: '{n} rondes completades',
      i18nKeyTakeaways: 'Aprenentatges clau',
      i18nPeriod: 'Període',
      i18nPeriodSubmittedOk: 'Període enviat correctament',
      i18nClose: 'Tancar',
      i18nUsfCalcError: "No s'ha pogut calcular aquesta ronda. Torna a carregar la pàgina i, si torna a passar, avisa el teu instructor.",
      i18nUsfCriticalError: "La simulació ha tingut un error inesperat. Torna a carregar la pàgina i, si torna a passar, avisa el teu instructor.",
      playAgain: 'Tornar a jugar',
      completeDecisions: 'Completa totes les decisions obligatòries',
      validationError: "No s'han pogut validar les decisions. Revisa les teves respostes.",
      undone: 'Període desfet: pots tornar a jugar aquesta decisió',
      nothingToUndo: 'No hi ha res per desfer',
      undoFailed: "No s'ha pogut desfer",
      unexpected: "S'ha produït un error inesperat. Torna-ho a provar."
    }
  };

  // engine text that reaches showNotification() in English; translated when it is shown
  var ENGINE_TEXT = {};
  ['completeDecisions', 'validationError', 'undone', 'nothingToUndo', 'undoFailed', 'unexpected'].forEach(function (k) {
    ENGINE_TEXT[LABELS.en[k]] = k;
  });

  function curLang() {
    return String(vc._lang || document.documentElement.lang || 'en').toLowerCase().slice(0, 2);
  }

  function label(name, vars) {
    var tbl = LABELS[curLang()] || LABELS.en;
    var v = tbl[name] != null ? tbl[name] : LABELS.en[name];
    if (v == null) return name;
    if (vars) {
      v = String(v).replace(/\{(\w+)\}/g, function (m, k) {
        return vars[k] !== undefined ? vars[k] : m;
      });
    }
    return v;
  }

  /* ── window.vcI18n, as the platform defines it (vc_i18n.js) ── */
  var vc = {
    _lang: 'en',
    _translations: {},
    init: function (translations, initialLang) {
      if (translations && typeof translations === 'object') this._translations = translations;
      this._lang = String(initialLang || document.documentElement.lang || 'en').split('-')[0].toLowerCase();
      this.applyTranslations();
      if (!this._listening) {
        this._listening = true;
        var self = this;
        document.addEventListener('express:setlang', function (e) {
          if (e && e.detail) self.setLanguage(e.detail);
        });
      }
    },
    // the current language's value, else English's; undefined when neither has the key
    _value: function (key) {
      var tr = this._translations || {};
      var d = tr[this._lang] || tr.en || {};
      var v = d[key];
      if (v == null && this._lang !== 'en' && tr.en) v = tr.en[key];
      return v == null ? undefined : v;
    },
    t: function (key, vars) {
      var text = this._value(key);
      if (text === undefined) return key;
      if (vars && typeof vars === 'object') {
        text = String(text).replace(/\{(\w+)\}/g, function (m, n) {
          return vars[n] !== undefined ? vars[n] : m;
        });
      }
      return text;
    },
    applyTranslations: function () {
      var self = this;
      function each(attr, fn) {
        document.querySelectorAll('[' + attr + ']').forEach(function (el) {
          var key = el.getAttribute(attr);
          var v = key ? self._value(key) : undefined;
          if (typeof v === 'string' || typeof v === 'number') fn(el, String(v));
        });
      }
      each('data-i18n', function (el, v) {
        if (/[<&]/.test(v)) el.innerHTML = v;
        else el.textContent = v;
      });
      each('data-i18n-placeholder', function (el, v) { el.setAttribute('placeholder', v); });
      each('data-i18n-title', function (el, v) { el.setAttribute('title', v); });
      each('data-i18n-html', function (el, v) { el.innerHTML = v; });
    },
    setLanguage: function (langCode) {
      this._lang = String(langCode || 'en').split('-')[0].toLowerCase();
      this.applyTranslations();
      var active = this._lang;
      document.querySelectorAll('[data-express-lang]').forEach(function (el) {
        el.classList.toggle('active', el.getAttribute('data-express-lang') === active);
      });
      document.dispatchEvent(new CustomEvent('express:langchanged', { detail: active }));
    }
  };
  window.vcI18n = vc;

  /* The card and the toasts speak in the sim's own type: the font of the block that holds the
     round button (the body often keeps the browser's serif). Without one, the player's stack. */
  var SYSTEM_FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
  function simFont() {
    try {
      var btn = document.getElementById('nextPeriodBtn');
      var src = (btn && btn.parentElement) || document.querySelector('[class$="-container"]') || document.body;
      var f = window.getComputedStyle(src).fontFamily || '';
      if (f && !/^["']?(times new roman|times|serif)["']?(,|$)/i.test(f.trim())) return f;
    } catch (e) {}
    return SYSTEM_FONT;
  }

  /* ── toasts ── */
  function toastBox() {
    var box = document.getElementById('usf-toast-container');
    if (!box) {
      box = document.createElement('div');
      box.id = 'usf-toast-container';
      box.setAttribute('role', 'status');
      box.setAttribute('aria-live', 'polite');
      box.style.fontFamily = simFont();
      document.body.appendChild(box);
    }
    return box;
  }

  var toastSeq = 0; // toasts shown so far; submitPeriod() reads it around validateDecisions()

  function showToast(html, type) {
    toastSeq++;
    try {
      if (typeof html === 'string' && ENGINE_TEXT[html]) html = esc(label(ENGINE_TEXT[html]));
      var t = document.createElement('div');
      t.className = 'usfp-toast usfp-' + (type || 'info');
      t.innerHTML = String(html);
      var box = toastBox();
      box.appendChild(t);
      while (box.children.length > 4) box.removeChild(box.firstChild);
      var gone = function () {
        t.classList.remove('usfp-show');
        setTimeout(function () { t.remove(); }, 200);
      };
      t.addEventListener('click', gone);
      setTimeout(function () { t.classList.add('usfp-show'); }, 15);
      setTimeout(gone, 5000);
    } catch (e) {}
  }

  /* ── closing card ── */
  function removeCard() {
    var ov = document.getElementById('usfp-overlay');
    if (ov) ov.remove();
  }

  function openCard(title, bodyHtml) {
    removeCard();
    // the round toasts still up would sit on the card's title; the card says more than they do
    var toasts = document.getElementById('usf-toast-container');
    if (toasts) toasts.innerHTML = '';
    var prev = document.activeElement;
    var ov = document.createElement('div');
    ov.id = 'usfp-overlay';
    ov.innerHTML = '<div class="usfp-card" role="dialog" aria-modal="true" aria-labelledby="usfp-title" tabindex="-1">' +
      '<h2 class="usfp-title" id="usfp-title">' + esc(title) + '</h2>' +
      '<div class="usfp-body" id="usf-completion-content">' + bodyHtml + '</div>' +
      '<div class="usfp-actions">' +
      '<button type="button" class="usfp-btn usfp-btn-secondary" id="usfp-again">' + esc(label('playAgain')) + '</button>' +
      '<button type="button" class="usfp-btn usfp-btn-primary" id="usfp-close">' + esc(label('i18nClose')) + '</button>' +
      '</div></div>';
    var card = ov.firstChild;
    card.style.fontFamily = simFont();
    document.body.appendChild(ov);

    function close() {
      ov.remove();
      document.removeEventListener('keydown', onKey, true);
      try {
        if (prev && prev.isConnected && !prev.disabled && typeof prev.focus === 'function') prev.focus();
      } catch (e) {}
    }

    function onKey(e) {
      if (!ov.isConnected) {
        document.removeEventListener('keydown', onKey, true);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== 'Tab') return;
      var f = Array.prototype.filter.call(card.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ), function (el) { return el.offsetParent !== null; });
      if (!f.length) { e.preventDefault(); return; }
      var first = f[0], last = f[f.length - 1], at = document.activeElement;
      if (e.shiftKey && (at === first || at === card)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && (at === last || !card.contains(at))) { e.preventDefault(); first.focus(); }
    }

    document.addEventListener('keydown', onKey, true);
    ov.querySelector('#usfp-close').addEventListener('click', close);
    ov.querySelector('#usfp-again').addEventListener('click', function () { post({ type: 'restart' }); });
    try { card.focus({ preventScroll: true }); } catch (e) {}
    return ov;
  }

  // the engine's "show where": the first field the sim flagged as missing, in view and focused
  function revealMissing() {
    try {
      var el = Array.prototype.slice.call(
        document.querySelectorAll('.eqil-missing, .is-invalid, [aria-invalid="true"]')
      ).find(function (n) { return n.offsetParent !== null || n.getClientRects().length > 0; });
      if (el && typeof el.scrollIntoView === 'function') {
        var reduce = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
        el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' });
        if (typeof el.focus === 'function') {
          try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
        }
      }
    } catch (e) {}
  }

  /* ── event bus (usf-infrastructure.js) ── */
  class EventBus {
    constructor() {
      this.listeners = {};
    }
    on(event, callback) {
      (this.listeners[event] = this.listeners[event] || []).push(callback);
    }
    off(event, callback) {
      if (this.listeners[event]) {
        this.listeners[event] = this.listeners[event].filter(function (cb) { return cb !== callback; });
      }
    }
    emit(event, data) {
      (this.listeners[event] || []).slice().forEach(function (cb) {
        try {
          cb(data);
        } catch (e) {
          console.error('[EventBus] Error in listener for ' + event + ':', e);
        }
      });
    }
    removeAllListeners(event) {
      if (event) delete this.listeners[event];
      else this.listeners = {};
    }
  }

  /* ── base adapter: every method has the engine's default ── */
  class SimulationAdapter {
    constructor() {
      this.name = 'Generic Simulation';
      this.version = '1.0.0';
    }
    getActionCode(actionName) {
      return ACTION_CODES[actionName] !== undefined ? ACTION_CODES[actionName] : 0;
    }
    getCustomActionCodes() {
      return {};
    }
    initialize(state) {
      state.domainState = state.domainState || {};
      state.decisions = state.decisions || {};
    }
    validateDecisions() {
      return true;
    }
    calculateResults(state) {
      return { period: state.currentPeriod };
    }
    getPerformanceSummary() {
      return {};
    }
    /* The written closing the engine shows for a sim that does not write its own: the tier,
       the rounds played, the summary's message and its insights, under the sim's own labels
       (debrief_insights, debrief_periods) or the platform's. */
    formatCompletionMessage(summary) {
      summary = summary || {};
      var self = this;
      var periods = parseInt(summary.totalPeriods, 10);
      var tier = summary.performanceLabel || summary.performance || null;
      var tierHtml = tier ? '<div class="usf-debrief-tier">' + String(tier) + '</div>' : '';
      var list = summary.insights;
      if (typeof list === 'string') list = [list];
      if (!Array.isArray(list)) list = [];
      var items = list.map(function (entry) {
        if (entry === null || entry === undefined) return null;
        if (typeof entry === 'string') return entry;
        if (typeof entry === 'object') {
          var text = entry.text || entry.message || entry.insight || entry.body || entry.description || null;
          var head = entry.title || entry.label || entry.heading || null;
          if (head && text) return '<strong>' + String(head) + '</strong> — ' + String(text);
          if (text) return String(text);
          if (head) return String(head);
          return null;
        }
        return String(entry);
      }).filter(function (t) { return t !== null && String(t).trim() !== ''; });
      var insightsHtml = items.length
        ? '<h4 class="usf-debrief-h">' + esc(self._fwLabel('debrief_insights', 'Key takeaways', 'i18nKeyTakeaways')) + '</h4>' +
          '<ul class="usf-debrief-list">' + items.map(function (t) { return '<li>' + t + '</li>'; }).join('') + '</ul>'
        : '';
      var periodsHtml = (isFinite(periods) && periods > 0)
        ? '<p class="usf-debrief-periods">' + self._periodsCompletedHtml(periods) + '</p>'
        : '';
      var messageHtml = summary.message ? '<p class="usf-debrief-message">' + summary.message + '</p>' : '';
      if (!tierHtml && !insightsHtml && !messageHtml) {
        return '<div class="completion-message text-center p-4">' +
          '<p class="lead">' + self._periodsCompletedHtml(isFinite(periods) ? periods : 0) + '</p>' +
          '<hr class="my-4">' +
          '<p class="text-muted">' + esc(label('i18nSimCompleteMsg')) + '</p>' +
          '</div>';
      }
      return '<div class="completion-message usf-debrief p-4">' + tierHtml + periodsHtml + messageHtml + insightsHtml + '</div>';
    }
    // the sim's own translation of key when it has one, else the platform's label
    _fwLabel(key, fallback, platformName) {
      try {
        if (window.mySimulation && typeof window.mySimulation.t === 'function') {
          var out = window.mySimulation.t(key);
          if (typeof out === 'string' && out !== key && out.trim() !== '') return out;
        }
      } catch (e) {}
      return platformName ? label(platformName) : fallback;
    }
    _periodsCompletedHtml(periods) {
      var n = '<strong>' + (parseInt(periods, 10) || 0) + '</strong>';
      var own = this._fwLabel('debrief_periods', null);
      if (own) return esc(own) + ': ' + n;
      var tpl = label('i18nRoundsCompleted');
      if (tpl.indexOf('{n}') >= 0) return esc(tpl).replace('{n}', n);
      return 'Rounds completed: ' + n;
    }
    getChartConfig() {
      return null;
    }
    getChartData() {
      return {};
    }
    setupUI(uiManager) {
      uiManager.bind('currentDay', 'currentPeriod');
      uiManager.bind('maxPeriods', 'maxPeriods');
    }
    handleUIEvent() {}
    getHint() {
      return null;
    }
    getHistoryTableConfig() {
      return null;
    }
    getPresets() {
      return null;
    }
    getTranslations() {
      return null;
    }
  }

  /* ── UI manager (usf-adapter.js) ── */
  class UIManager {
    constructor() {
      this.bindings = new Map();
      this.charts = {};
      this.state = null;
    }
    bind(elementId, stateProperty, formatter) {
      this.bindings.set(elementId, { stateProperty: stateProperty, formatter: formatter || null });
    }
    bindDisplay(elementId, stateProperty, formatter) {
      this.bind(elementId, stateProperty, formatter);
    }
    registerStatusCard(elementId, stateProperty, formatter) {
      if (typeof stateProperty === 'string') this.bind(elementId, stateProperty, formatter);
    }
    updateFromState(state) {
      var self = this;
      state = state || this.state;
      this.bindings.forEach(function (b, id) {
        try {
          var el = document.getElementById(id);
          if (!el) return;
          var v = self.getNestedProperty(state, b.stateProperty);
          if (b.stateProperty === 'currentPeriod' && !b.formatter) {
            var maxP = parseInt(state && state.maxPeriods, 10);
            if (maxP > 0 && Number(v) > maxP) v = maxP;
          }
          if (v !== undefined) el.textContent = b.formatter ? b.formatter(v) : v;
        } catch (e) {}
      });
    }
    getNestedProperty(obj, path) {
      try {
        return getPath(obj, path);
      } catch (e) {
        return undefined;
      }
    }
    setNestedProperty(obj, path, value) {
      try {
        var parts = String(path).split('.');
        var last = parts.pop();
        var target = parts.reduce(function (cur, p) {
          if (!cur[p]) cur[p] = {};
          return cur[p];
        }, obj);
        target[last] = value;
      } catch (e) {}
    }
    showNotification(message, type) {
      showToast(message, type || 'info');
    }
    showCriticalError(error) {
      var msg = (error && error.message) || String(error);
      post({ type: 'error', message: msg });
      if (window.console) console.error('[USF] critical error:', error);
      showToast(esc(label('i18nUsfCriticalError')), 'error');
    }
    showLoading() {}
    showSaveIndicator() {}
    createChart(canvasId, chartConfig) {
      try {
        var canvas = document.getElementById(canvasId);
        if (!canvas || typeof Chart === 'undefined' || !chartConfig) return null;
        if (this.charts[canvasId]) this.charts[canvasId].destroy();
        if (!chartConfig.options) chartConfig.options = {};
        if (chartConfig.options.responsive === undefined) chartConfig.options.responsive = true;
        if (chartConfig.options.maintainAspectRatio === undefined) chartConfig.options.maintainAspectRatio = false;
        // the engine boxes every canvas at its height attribute (300px without one): a responsive
        // chart then has a height of its own and never grows with a parent sized by its content
        var parent = canvas.parentElement;
        if (parent && !parent.hasAttribute('data-usf-chart-wrap')) {
          var h = parseInt(canvas.getAttribute('height'), 10) || 300;
          var wrap = document.createElement('div');
          wrap.setAttribute('data-usf-chart-wrap', '1');
          wrap.style.cssText = 'position:relative;height:' + h + 'px;width:100%;';
          parent.insertBefore(wrap, canvas);
          wrap.appendChild(canvas);
        }
        this.charts[canvasId] = new Chart(canvas.getContext('2d'), chartConfig);
        return this.charts[canvasId];
      } catch (e) {
        post({ type: 'error', message: 'chart:' + canvasId + ': ' + String((e && e.message) || e) });
        return null;
      }
    }
    updateChart(chartId, data) {
      var ch = this.charts[chartId];
      if (!ch || !data) return;
      try {
        if (data.labels) ch.data.labels = data.labels;
        (data.datasets || []).forEach(function (ds, i) {
          if (ch.data.datasets[i]) Object.assign(ch.data.datasets[i], ds);
          else ch.data.datasets[i] = ds;
        });
        ch.update();
      } catch (e) {}
    }
    disableInputs() {
      try {
        var box = document.querySelector('[class$="-container"]') || document.body;
        box.querySelectorAll('input, select, textarea').forEach(function (el) { el.disabled = true; });
        SUBMIT_IDS.forEach(function (id) {
          var b = document.getElementById(id);
          if (b) {
            b.disabled = true;
            b.style.opacity = '0.45';
            b.style.cursor = 'not-allowed';
            b.removeAttribute('data-usf-disabled');
          }
        });
        box.querySelectorAll('button[id*="submit"], button[id*="Submit"], button[id*="next"], button[id*="Next"], button[id*="send"], button[id*="enviar"]').forEach(function (b) {
          b.disabled = true;
          b.style.opacity = '0.45';
          b.style.cursor = 'not-allowed';
        });
      } catch (e) {}
    }
    enableInputs() {
      try {
        var box = document.querySelector('[class$="-container"]') || document.body;
        box.querySelectorAll('input, select, textarea').forEach(function (el) { el.disabled = false; });
        SUBMIT_IDS.forEach(function (id) {
          var b = document.getElementById(id);
          if (b) {
            b.disabled = false;
            b.style.removeProperty('opacity');
            b.style.removeProperty('cursor');
          }
        });
        box.querySelectorAll('button[id*="submit"], button[id*="Submit"], button[id*="next"], button[id*="Next"], button[id*="send"], button[id*="enviar"]').forEach(function (b) {
          b.disabled = false;
          b.style.removeProperty('opacity');
          b.style.removeProperty('cursor');
        });
      } catch (e) {}
    }
    /* After each round: the engine's results card and its "submitted" notice, as one toast.
       Rows only for results the sim translates (at most five), as in the engine. */
    showPeriodResults(results, period, maxPeriods) {
      try {
        var sim = window.mySimulation;
        var simLabel = function (k) {
          try {
            if (sim && typeof sim.t === 'function') {
              var out = sim.t(String(k));
              if (typeof out === 'string' && out !== String(k) && out.trim() !== '') return out;
            }
          } catch (e) {}
          return null;
        };
        var locale = document.documentElement.lang || undefined;
        var skip = { period: 1, error: 1, message: 1, domainState: 1, history: 1, metadata: 1 };
        var rows = '', shown = 0;
        Object.keys(results || {}).forEach(function (k) {
          var v = results[k];
          if (shown >= 5 || skip[k] || v === null || v === undefined) return;
          if (typeof v === 'object' || typeof v === 'function' || typeof v === 'boolean') return;
          var name = simLabel(k);
          if (!name) return;
          var val = typeof v === 'number' ? v.toLocaleString(locale, { maximumFractionDigits: 2 }) : simLabel(v);
          if (!val) return;
          shown++;
          rows += '<div class="usfp-toast-row"><span>' + esc(name) + '</span><b>' + esc(val) + '</b></div>';
        });
        showToast('<div class="usfp-toast-head"><b>' + esc(label('i18nPeriodSubmittedOk')) + '</b><span>' +
          (parseInt(period, 10) || 0) + ' / ' + (parseInt(maxPeriods, 10) || 0) + '</span></div>' + rows, 'success');
      } catch (e) {}
    }
    toggleFullscreen() {
      try {
        var target = document.querySelector('[class$="-container"]') || document.getElementById('main-content') || document.documentElement;
        if (!document.fullscreenElement) (target.requestFullscreen || target.webkitRequestFullscreen).call(target);
        else (document.exitFullscreen || document.webkitExitFullscreen).call(document);
      } catch (e) {}
    }
    destroyCharts() {
      var charts = this.charts;
      Object.keys(charts).forEach(function (id) {
        try { if (charts[id]) charts[id].destroy(); } catch (e) {}
      });
      this.charts = {};
    }
    applyTranslations() {
      vc.applyTranslations();
    }
    refreshTranslations() {
      vc.applyTranslations();
    }
    translateUI() {
      vc.applyTranslations();
    }
  }

  /* ── period manager (usf-engine.js), without the save: hooks, then the round ── */
  class PeriodManager {
    constructor(state) {
      this.state = state;
      this.hooks = { beforeSubmit: [], afterSubmit: [], beforeAdvance: [], afterAdvance: [], onComplete: [] };
    }
    addHook(event, callback) {
      if (this.hooks[event] && typeof callback === 'function') this.hooks[event].push(callback);
    }
    removeHook(event, callback) {
      if (this.hooks[event]) this.hooks[event] = this.hooks[event].filter(function (cb) { return cb !== callback; });
    }
    async _run(name) {
      var list = this.hooks[name].slice();
      for (var i = 0; i < list.length; i++) {
        try {
          await list[i](this.state);
        } catch (e) {
          console.warn('[PeriodManager] ' + name + ' hook failed:', e);
        }
      }
    }
    async submitPeriod(calculate) {
      var st = this.state;
      if (typeof st.currentPeriod === 'string') st.currentPeriod = parseInt(st.currentPeriod, 10);
      if (typeof st.maxPeriods === 'string') st.maxPeriods = parseInt(st.maxPeriods, 10);
      if (this.hooks.beforeSubmit.length) await this._run('beforeSubmit');
      var global = window._USF_beforeSubmitHooks || [];
      for (var i = 0; i < global.length; i++) {
        try { await global[i](st); } catch (e) { console.warn('[PeriodManager] global beforeSubmit hook failed:', e); }
      }
      var results;
      try {
        // calculateResults() runs in the same task as the click, as in the engine
        results = await calculate(st);
      } catch (e) {
        return { complete: false, results: null, apiStatus: 'calc_failed', error: e };
      }
      st.results = results;
      st.history.push({
        period: st.currentPeriod,
        decisions: deep(st.decisions),
        results: results,
        domainState: deep(st.domainState),
        timestamp: new Date().toISOString()
      });
      if (st.currentPeriod >= st.maxPeriods) {
        await this._run('onComplete');
        return { complete: true, results: results, apiStatus: 'ok' };
      }
      await this._run('beforeAdvance');
      st.currentPeriod = parseInt(st.currentPeriod, 10) + 1;
      await this._run('afterAdvance');
      await this._run('afterSubmit');
      return { complete: false, results: results, apiStatus: 'ok' };
    }
  }

  function newState(maxPeriods) {
    return { currentPeriod: 1, maxPeriods: maxPeriods, decisions: {}, results: {}, history: [], domainState: {} };
  }

  function highestPeriod(history) {
    var top = 0;
    (history || []).forEach(function (rec) {
      rec = rec || {};
      var p = parseInt(rec.period !== undefined ? rec.period : rec.currentPeriod, 10);
      if (isFinite(p) && p > top) top = p;
    });
    return top;
  }

  // a sim's first history column that already is the round (272 sims key it 'period')
  var ROUND_COLUMN = /^(results\.)?(period|round|currentperiod|quarter|month|year|week|day|roundname|roundlabel|roundnumber|periodname|periodlabel)$/i;

  /* ── framework (usf-engine.js) ── */
  class SimulationFramework {
    constructor() {
      this.state = newState(window.__USF_MAX_PERIODS__ || 5);
      this.uiManager = new UIManager();
      this.uiManager.state = this.state;
      this.eventBus = new EventBus();
      this.periodManager = new PeriodManager(this.state);
      this.adapter = null;
      this.initialized = false;
      this.opts = {};
      this.config = {};
      this.trans = { en: {} };
      this.lang = 'en';
      this.snapshots = [];
      this._submitting = false;
      this._finished = false;
    }
    // the round records live in state.history, as in the engine (577 and 248 read them there)
    get history() {
      return this.state.history;
    }
    set history(v) {
      if (Array.isArray(v)) this.state.history = v;
    }
    get charts() {
      return this.uiManager.charts;
    }
    set charts(v) {
      if (v && typeof v === 'object') this.uiManager.charts = v;
    }

    initialize(adapter, options) {
      if (this.initialized) {
        console.warn('[Framework] Already initialized');
        return;
      }
      var self = this;
      options = options || {};
      this.opts = options;
      if (!window.mySimulation) window.mySimulation = this; // some sims keep the instance local but call window.mySimulation.t()
      this.adapter = adapter;
      this._finished = false;
      this.snapshots = [];
      this.state = newState(options.maxPeriods || window.__USF_MAX_PERIODS__ || 5);
      // the engine's state knows its framework; not enumerable, so a sim's JSON copy of the state still works
      Object.defineProperty(this.state, 'framework', { value: this, enumerable: false, configurable: true, writable: true });
      this.uiManager.state = this.state;
      this.periodManager.state = this.state;

      this._initI18n();
      try {
        adapter.initialize(this.state);
      } catch (e) {
        this._err('initialize', e);
      }
      try {
        adapter.setupUI(this.uiManager);
      } catch (e) {
        this._err('setupUI', e);
      }
      setTimeout(function () {
        try { self.initializeCharts(); } catch (e) {}
        try { self.updateCharts(); } catch (e) {}
      }, 100);
      try { this.bindEvents(); } catch (e) { this._err('bindEvents', e); }
      try { this.updateUI(); } catch (e) {}
      try { this.applyTranslations(); } catch (e) {}
      try { this.restoreInputValues(); } catch (e) {}
      try { this.renderHistoryTable(); } catch (e) {}
      this.initialized = true;
      this.eventBus.emit('framework:initialized', { state: this.state, storageMode: 'memory', adapterValid: true });

      this._postedLang = this.lang;
      post({ type: 'ready', langs: Object.keys(this.trans), lang: this.lang, maxPeriods: this.state.maxPeriods });
      this._progress(false);
    }

    /* ── i18n ── */
    _initI18n() {
      var self = this, trans = null;
      try {
        trans = this.adapter.getTranslations();
      } catch (e) {
        this._err('getTranslations', e);
      }
      if (!trans || typeof trans !== 'object') trans = { en: {} };
      this.trans = trans;
      var langs = Object.keys(trans);
      var docLang = (document.documentElement.lang || '').toLowerCase().slice(0, 2);
      this.lang = langs.indexOf(docLang) >= 0 ? docLang : (langs.indexOf('en') >= 0 ? 'en' : (langs[0] || 'en'));
      document.documentElement.lang = this.lang;
      vc.init(trans, this.lang);
      // one listener for every switch: the host's, the sim's own buttons, vcI18n.setLanguage()
      document.addEventListener('express:langchanged', function () {
        var l = vc._lang;
        self.lang = l;
        document.documentElement.lang = l;
        try { self.updateUI(); } catch (e) {}
        try { self.renderHistoryTable(); } catch (e) {}
        if (self._postedLang !== l) {
          self._postedLang = l;
          post({ type: 'lang', lang: l });
        }
      });
    }
    t(key, vars) {
      return vc.t(key, vars);
    }
    applyTranslations() {
      vc.applyTranslations();
    }
    setLanguage(langCode) {
      try {
        vc.setLanguage(langCode);
        this.renderHistoryTable();
        this.eventBus.emit('language:changed', { lang: vc._lang });
      } catch (e) {
        console.warn('[Framework] setLanguage failed:', e);
      }
    }
    // the host's language buttons offer only what the sim ships
    setLang(lang) {
      if (!this.trans[lang]) return;
      this.setLanguage(lang);
    }

    /* ── UI ── */
    bindEvents() {
      var self = this;
      SUBMIT_IDS.forEach(function (id) {
        var b = document.getElementById(id);
        if (b) b.addEventListener('click', function () { self.submitPeriod(); });
      });
      var undo = document.getElementById('undoBtn');
      if (undo) {
        undo.classList.add('usf-undo-enabled');
        undo.addEventListener('click', function () { self.undoLastPeriod(); });
      }
    }
    updateUI() {
      try { this.uiManager.updateFromState(this.state); } catch (e) {}
      try { this._periodSpans(); } catch (e) {}
      try { this.updateCharts(); } catch (e) {}
      try { this.updatePeriodIndicator(); } catch (e) {}
      var undo = document.getElementById('undoBtn');
      if (undo) undo.disabled = !this.state.history.length;
    }
    // #currentDay and #maxPeriods are filled even when the sim's setupUI() does not bind them
    _periodSpans() {
      var b = this.uiManager.bindings, s = this.state;
      var cur = document.getElementById('currentDay');
      if (cur && !b.has('currentDay')) cur.textContent = Math.min(s.currentPeriod, s.maxPeriods);
      var mx = document.getElementById('maxPeriods');
      if (mx && !b.has('maxPeriods')) mx.textContent = s.maxPeriods;
    }
    updatePeriodIndicator() {
      var maxP = parseInt(this.state.maxPeriods, 10);
      var shown = maxP > 0 ? Math.min(this.state.currentPeriod, maxP) : this.state.currentPeriod;
      var ind = document.getElementById('currentPeriodText');
      if (ind) ind.textContent = shown + ' / ' + this.state.maxPeriods;
      var bar = document.getElementById('periodProgress');
      if (bar && maxP > 0) {
        var pct = (shown / maxP) * 100;
        bar.style.width = pct + '%';
        bar.setAttribute('aria-valuenow', pct);
      }
    }
    initializeCharts() {
      if (!this.adapter || typeof Chart === 'undefined') return;
      var configs = null;
      try {
        configs = this.adapter.getChartConfig();
      } catch (e) {
        this._err('getChartConfig', e);
      }
      if (!configs || typeof configs !== 'object') return;
      var ui = this.uiManager;
      Object.keys(configs).forEach(function (id) { ui.createChart(id, configs[id]); });
    }
    updateCharts() {
      if (!this.adapter || typeof Chart === 'undefined') return;
      var data = null;
      try {
        data = this.adapter.getChartData(this.state);
      } catch (e) {
        this._err('getChartData', e);
      }
      if (!data || typeof data !== 'object') return;
      var ui = this.uiManager;
      Object.keys(data).forEach(function (id) { ui.updateChart(id, data[id]); });
    }
    restoreInputValues() {
      try {
        var d = this.state.decisions;
        if (!d || !Object.keys(d).length) return;
        Object.keys(d).forEach(function (key) {
          var value = d[key];
          var ids = [key, key + 'Input', key + 'Select', key + 'Range', key + 'Slider'];
          for (var i = 0; i < ids.length; i++) {
            var el = document.getElementById(ids[i]);
            if (el && ('value' in el)) {
              if (el.type === 'checkbox') {
                el.checked = (value === true || value === 'true' || value === 1 || value === '1' || el.value === String(value));
              } else if (el.type === 'radio') {
                el.checked = (el.value === String(value));
              } else {
                el.value = value;
              }
              break;
            }
          }
        });
      } catch (e) {}
    }
    renderHistoryTable() {
      try {
        var table = document.getElementById('usfHistoryTable');
        if (!table || !this.adapter || typeof this.adapter.getHistoryTableConfig !== 'function') return;
        var self = this, ui = this.uiManager;
        var hist = this.state.history || [];
        var cols = this.adapter.getHistoryTableConfig();
        if (!Array.isArray(cols) || !cols.length) {
          var first = hist.find(function (r) { return r.results && typeof r.results === 'object' && !r.results.error; });
          if (!first) return;
          var skip = { period: 1, error: 1, message: 1, domainState: 1, history: 1, metadata: 1 };
          cols = Object.keys(first.results).filter(function (k) {
            return !skip[k] && typeof first.results[k] !== 'object';
          }).slice(0, 6).map(function (k) {
            var own = self.t(k);
            return { key: 'results.' + k, label: (typeof own === 'string' && own !== k) ? own : k.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').trim() };
          });
          if (!cols.length) return;
        }
        var ownRound = ROUND_COLUMN.test(String(cols[0].key || ''));
        var head = this.t('period_header');
        if (typeof head !== 'string' || head === 'period_header') head = label('i18nPeriod');
        var html = '<thead><tr>' + (ownRound ? '' : '<th>' + head + '</th>');
        cols.forEach(function (c) {
          html += '<th>' + (c.i18nKey ? self.t(c.i18nKey) : (c.label || c.key || '')) + '</th>';
        });
        html += '</tr></thead><tbody>';
        hist.forEach(function (rec, i) {
          html += '<tr>' + (ownRound ? '' : '<td>' + (i + 1) + '</td>');
          cols.forEach(function (c) {
            var v = ui.getNestedProperty(rec, c.key);
            if (v === undefined && rec) v = getPath(rec.results, c.key);
            if (v === undefined && rec) v = getPath(rec.decisions, c.key);
            var cell = '—';
            if (v !== undefined && v !== null) {
              try {
                cell = c.formatter ? c.formatter(v, rec) : v;
              } catch (e) {
                cell = v;
              }
            }
            html += '<td>' + cell + '</td>';
          });
          html += '</tr>';
        });
        table.innerHTML = html + '</tbody>';
      } catch (e) {}
    }
    // kept for sims written against the earlier Open player
    renderHistory() {
      this.renderHistoryTable();
    }
    refresh() {
      this.updateUI();
    }

    /* ── period loop ── */
    isRunComplete() {
      try {
        var maxP = parseInt(this.state.maxPeriods, 10);
        if (!isFinite(maxP) || maxP <= 0) return false;
        var cur = parseInt(this.state.currentPeriod, 10);
        if (isFinite(cur) && cur > maxP) return true;
        return highestPeriod(this.state.history) >= maxP;
      } catch (e) {
        return false;
      }
    }
    async submitPeriod() {
      if (this.isRunComplete()) {
        try { this.uiManager.disableInputs(); } catch (e) {}
        try { this.showCompletion(); } catch (e) {}
        return { complete: true, results: {}, blocked: true };
      }
      if (this._submitting) return { error: 'Already submitting' };
      this._submitting = true;
      var self = this;
      SUBMIT_IDS.forEach(function (id) {
        var b = document.getElementById(id);
        if (b) {
          b.disabled = true;
          b.setAttribute('data-usf-disabled', '1');
        }
      });
      try {
        var valid = true, seenToasts = toastSeq;
        try {
          valid = this.adapter.validateDecisions(this.state.decisions);
        } catch (e) {
          this._err('validateDecisions', e);
          this.uiManager.showNotification(LABELS.en.validationError, 'error');
          return { error: 'Validation failed', details: e && e.message };
        }
        if (!valid) {
          // a sim can say its "no" is a pending save of its own, not a missing answer (2027)
          var pending = false;
          try {
            pending = !!(typeof this.adapter.isSubmitPending === 'function' && this.adapter.isSubmitPending());
          } catch (e) {}
          if (!pending) {
            // Never on top of a reason the sim already gave (the rule of the newest input guard,
            // in 15 sims). In English on purpose: that guard matches this text and says it in
            // its own words; the toast translates it otherwise.
            if (toastSeq === seenToasts) this.uiManager.showNotification(LABELS.en.completeDecisions, 'warning');
            revealMissing();
          }
          return { error: 'Invalid decisions' };
        }

        var played = parseInt(this.state.currentPeriod, 10);
        var result = await this.periodManager.submitPeriod(function (state) {
          self.snapshots.push(deep(state.domainState));
          return self.adapter.calculateResults(state);
        });
        if (result.apiStatus === 'calc_failed') {
          this.snapshots.pop();
          this._err('calculateResults', result.error);
          showToast(esc(label('i18nUsfCalcError')), 'error');
          return { error: 'Critical calculation failure', details: String((result.error && result.error.message) || result.error) };
        }

        try { this.updateUI(); } catch (e) {}
        if (parseInt(this.state.currentPeriod, 10) > played && typeof this.adapter.onPeriodStart === 'function') {
          try { this.adapter.onPeriodStart(this.state); } catch (e) { console.warn('[Framework] adapter.onPeriodStart() failed:', e); }
        }
        if (!result.complete) {
          try { this.uiManager.showPeriodResults(result.results, played, this.state.maxPeriods); } catch (e) {}
        }
        var hint = null;
        try { hint = this.adapter.getHint(this.state, result.results); } catch (e) {}
        if (hint) post({ type: 'hint', text: String(hint) });
        try { this.renderHistoryTable(); } catch (e) {}
        this._progress(!!result.complete);

        if (result.complete) {
          var over = true;
          if (typeof window.expressIsGameOver === 'function') {
            try {
              var go = window.expressIsGameOver();
              if (typeof go === 'boolean') over = go;
            } catch (e) {}
          }
          try { this.uiManager.disableInputs(); } catch (e) {}
          if (over) this._complete();
        }
        result.period = played;
        this.eventBus.emit('period:submitted', result);
        return result;
      } catch (e) {
        this._err('submitPeriod', e);
        this.uiManager.showNotification(LABELS.en.unexpected, 'error');
        return { error: 'Unexpected error', details: e && e.message };
      } finally {
        this._submitting = false;
        // never re-enabled once the run is over: that is what let the last round be scored twice
        var done = this.isRunComplete();
        SUBMIT_IDS.forEach(function (id) {
          var b = document.getElementById(id);
          if (!b) return;
          if (done) {
            b.disabled = true;
            b.removeAttribute('data-usf-disabled');
          } else if (b.getAttribute('data-usf-disabled') === '1') {
            b.disabled = false;
            b.removeAttribute('data-usf-disabled');
          }
        });
      }
    }

    undoLastPeriod() {
      try {
        var h = this.state.history;
        if (this._submitting) return;
        if (!h || !h.length) {
          this.uiManager.showNotification(LABELS.en.nothingToUndo, 'warning');
          return;
        }
        var undone = h.pop();
        var snap = this.snapshots.pop();
        var prev = h.length ? h[h.length - 1] : null;
        // back to the moment before the round was sent: the state then, and the decisions sent
        this.state.domainState = snap !== undefined ? snap : deep((prev && prev.domainState) || {});
        this.state.decisions = deep((undone && undone.decisions) || {});
        this.state.results = prev ? deep(prev.results || {}) : {};
        this.state.currentPeriod = Math.max(1, highestPeriod(h) + 1);
        this._finished = false;
        removeCard();
        if (!this.isRunComplete()) this.uiManager.enableInputs();
        this.updateUI();
        this.restoreInputValues();
        this.renderHistoryTable();
        this.uiManager.showNotification(LABELS.en.undone, 'info');
        this.eventBus.emit('period:undone', this.state);
        this._progress(false);
      } catch (e) {
        this._err('undo', e);
        this.uiManager.showNotification(LABELS.en.undoFailed, 'error');
      }
    }
    undo() {
      return this.undoLastPeriod();
    }

    /* ── completion ── */
    finalSummary() {
      var s = this.state;
      var count = Array.isArray(s.history) ? s.history.length : 0;
      var cur = parseInt(s.currentPeriod, 10) || 0, maxP = parseInt(s.maxPeriods, 10) || 0;
      var played = Math.max(count, (maxP > 0 && cur > maxP) ? maxP : cur, 0);
      var summary = {}, message = '';
      try {
        summary = this.adapter.getPerformanceSummary(s.history);
      } catch (e) {
        this._err('getPerformanceSummary', e);
        summary = {};
      }
      if (!summary || typeof summary !== 'object') summary = {};
      var sp = parseInt(summary.totalPeriods, 10);
      if (!isFinite(sp) || sp <= 0) summary.totalPeriods = played;
      try {
        message = this.adapter.formatCompletionMessage(summary);
      } catch (e) {
        this._err('formatCompletionMessage', e);
        message = '';
      }
      if (typeof message !== 'string' || !message.trim()) {
        message = SimulationAdapter.prototype.formatCompletionMessage.call(this.adapter || new SimulationAdapter(), summary);
      }
      return { summary: summary, message: message };
    }
    _complete() {
      var fs = this.finalSummary();
      this._finished = true;
      post({ type: 'finished', summary: deep(fs.summary), score: this._score(fs.summary), periods: this.state.history.length });
      this.showCompletion(fs);
    }
    showCompletion(fs) {
      try {
        if (document.getElementById('usf-results-overlay')) return; // the sim shows its own
        fs = fs || this.finalSummary();
        openCard(label('i18nSimComplete'), fs.message);
        this.eventBus.emit('simulation:complete', fs.summary);
      } catch (e) {
        this._err('showCompletion', e);
        showToast(esc(label('i18nSimComplete')), 'success');
      }
    }

    /* One comparable number for the host's benchmark: the sim's own composite.
       Sims keep it in different places (summary, domainState.performance, the
       last round's results), so take the first finite overallScore, then score. */
    _score(summary) {
      var h = this.state.history;
      var last = h.length ? h[h.length - 1].results : null;
      var perf = (this.state.domainState && this.state.domainState.performance) || null;
      var spots = [summary, perf, last];
      var keys = ['overallScore', 'score'];
      for (var k = 0; k < keys.length; k++) {
        for (var i = 0; i < spots.length; i++) {
          var v = spots[i] && typeof spots[i] === 'object' ? spots[i][keys[k]] : undefined;
          if (typeof v === 'string' && v.trim() !== '') v = Number(v);
          if (typeof v === 'number' && isFinite(v)) return v;
        }
      }
      return null;
    }

    /* ── misc ── */
    _progress(finished) {
      post({
        type: 'progress',
        period: Math.min(this.state.currentPeriod, this.state.maxPeriods),
        maxPeriods: this.state.maxPeriods,
        finished: !!finished
      });
    }
    _err(where, e) {
      post({ type: 'error', message: where + ': ' + String((e && e.message) || e) });
      if (window.console) console.error('[USF]', where, e);
    }
    toast(msg, type) {
      showToast(esc(msg), type);
    }
    getState() {
      var s = this.state;
      return deep({
        currentPeriod: s.currentPeriod, maxPeriods: s.maxPeriods, decisions: s.decisions,
        results: s.results, history: s.history, domainState: s.domainState
      });
    }
    setState(next) {
      if (!next || typeof next !== 'object') return;
      var s = this.state;
      ['currentPeriod', 'maxPeriods', 'decisions', 'results', 'history', 'domainState'].forEach(function (k) {
        if (next[k] !== undefined) s[k] = deep(next[k]);
      });
      this.updateUI();
      this.renderHistoryTable();
    }
    getConfig() {
      return deep(this.config);
    }
    setConfig(key, value) {
      if (key && typeof key === 'object') Object.assign(this.config, key);
      else this.config[key] = value;
    }
    getSession() {
      var self = this;
      return {
        exportedAt: new Date().toISOString(),
        lang: this.lang,
        maxPeriods: this.state.maxPeriods,
        periodsPlayed: this.state.history.length,
        history: deep(this.state.history),
        finalState: deep(this.state.domainState),
        summary: (function () {
          try {
            return deep(self.adapter.getPerformanceSummary(self.state.history));
          } catch (e) {
            return null;
          }
        })()
      };
    }
  }

  /* ── Utils (usf-infrastructure.js) ── */
  var Utils = {
    notify: function (message, type) { showToast(esc(message), type || 'info'); },
    label: function (name, fallback) { var v = label(name); return v === name ? fallback : v; },
    formatCurrency: function (value) {
      try {
        return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(value);
      } catch (e) {
        return '$' + Math.round(value).toLocaleString();
      }
    },
    formatPercent: function (value) {
      try {
        return new Intl.NumberFormat('en-US', { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(value / 100);
      } catch (e) {
        return Number(value).toFixed(1) + '%';
      }
    },
    formatNumber: function (value) {
      try {
        return new Intl.NumberFormat('en-US').format(value);
      } catch (e) {
        return String(value);
      }
    },
    formatTemperature: function (value, unit) { return Number(value).toFixed(1) + '°' + (unit || 'C'); },
    formatDateTime: function (date) {
      try {
        return new Intl.DateTimeFormat('en-US', { dateStyle: 'short', timeStyle: 'medium' }).format(new Date(date));
      } catch (e) {
        return new Date(date).toLocaleString();
      }
    },
    clamp: function (v, min, max) { return Math.max(min, Math.min(max, v)); },
    lerp: function (a, b, t) { return a + (b - a) * t; },
    random: function (min, max, integer) {
      var v = Math.random() * (max - min) + min;
      return integer ? Math.floor(v) : v;
    },
    deepClone: function (o) {
      try { return JSON.parse(JSON.stringify(o)); } catch (e) { return {}; }
    },
    debounce: function (fn, ms) {
      var t;
      return function () {
        var a = arguments, s = this;
        clearTimeout(t);
        t = setTimeout(function () { fn.apply(s, a); }, ms);
      };
    }
  };

  window.USF = {
    SimulationAdapter: SimulationAdapter,
    SimulationFramework: SimulationFramework,
    UIManager: UIManager,
    PeriodManager: PeriodManager,
    EventBus: EventBus,
    Utils: Utils,
    ACTION_CODES: ACTION_CODES
  };
  window.USF_ACTION_CODES = ACTION_CODES;
  window.SimulationAdapter = SimulationAdapter; // legacy alias
  window.SimulationFramework = SimulationFramework; // legacy alias

  /* host ↔ iframe protocol */
  window.addEventListener('message', function (ev) {
    var d = ev.data || {};
    var sim = window.mySimulation;
    if (!d.usfHost || !sim) return;
    if (d.type === 'setLang') sim.setLang(d.lang);
    if (d.type === 'requestSession') post({ type: 'session', session: sim.getSession() });
    if (d.type === 'requestHint') {
      var h = null;
      try {
        // before the first round there are no results to read (the engine never asks then)
        h = sim.adapter.getHint(sim.state, sim.state.history.length ? sim.state.results : null);
      } catch (e) {}
      post({ type: 'hint', text: h ? String(h) : '', empty: !h });
    }
  });

  /*
   * Closing card and toasts.
   * Subject: the end of a run in any of the catalog's simulations; the learner reads the
   *   sim's own debrief. Register: the last page of a case handout, calm and typographic.
   * Constraints: sits next to unknown sim CSS, so every rule hangs off the two ids below,
   *   and the debrief classes the engine writes keep zero specificity (:where), so a sim
   *   that styles them wins. The sims are light in this player; the card is light too, with
   *   a dark twin only under html.cyberpunk-dark, the class the sims key their dark design on.
   *   Type is the sim's own (simFont()). One accent: the player's sky blue, set to 7:1.
   * Signature: none; the card frames the sim's debrief and adds nothing of its own.
   */
  var st = document.createElement('style');
  st.textContent =
    '#usfp-overlay,#usf-toast-container{--usfp-surface:#fff;--usfp-ink:#16181d;--usfp-ink-2:#4a505c;--usfp-line:#d9dce2;--usfp-line-strong:#6b7280;' +
    '--usfp-accent:#0f5a7c;--usfp-accent-press:#0b4560;--usfp-on-accent:#fff;--usfp-danger:#a3261d;--usfp-scrim:rgba(15,18,24,.56);--usfp-shadow:0 12px 40px rgba(15,18,24,.24)}' +
    'html.cyberpunk-dark #usfp-overlay,html.cyberpunk-dark #usf-toast-container{--usfp-surface:#1a1a2e;--usfp-ink:#f0f0ff;--usfp-ink-2:#b9bdd3;--usfp-line:#33354d;--usfp-line-strong:#8c91aa;' +
    '--usfp-accent:#78aec5;--usfp-accent-press:#9cc4d6;--usfp-on-accent:#0a0e17;--usfp-danger:#ff9b8f;--usfp-scrim:rgba(0,0,0,.6);--usfp-shadow:0 12px 40px rgba(0,0,0,.5)}' +
    '#usfp-overlay{position:fixed;inset:0;z-index:99990;box-sizing:border-box;display:flex;align-items:center;justify-content:center;padding:16px;background:var(--usfp-scrim)}' +
    '#usfp-overlay .usfp-card{box-sizing:border-box;display:flex;flex-direction:column;width:100%;max-width:720px;max-height:calc(100vh - 32px);margin:0;' +
    'background:var(--usfp-surface);color:var(--usfp-ink);border-radius:8px;box-shadow:var(--usfp-shadow);font-family:inherit;font-size:16px;line-height:1.5;text-align:left}' +
    '#usfp-overlay .usfp-card:focus{outline:none}' +
    '#usfp-overlay .usfp-title{margin:0;padding:24px 24px 0;font-family:inherit;font-size:20px;font-weight:600;line-height:1.3;color:var(--usfp-ink);letter-spacing:normal;text-transform:none;background:none;border:0}' +
    '#usfp-overlay .usfp-body{min-height:0;overflow-y:auto;padding:16px 24px 24px}' +
    '#usfp-overlay .usfp-actions{display:flex;flex-wrap:wrap;justify-content:flex-end;gap:12px;padding:16px 24px;border-top:1px solid var(--usfp-line)}' +
    '#usfp-overlay .usfp-btn{box-sizing:border-box;min-width:44px;min-height:44px;margin:0;padding:0 20px;border-radius:6px;font-family:inherit;font-size:15px;font-weight:600;line-height:1;' +
    'letter-spacing:normal;text-transform:none;box-shadow:none;cursor:pointer;transition:background-color .15s ease-out,border-color .15s ease-out}' +
    '#usfp-overlay .usfp-btn-primary{background:var(--usfp-accent);border:1px solid var(--usfp-accent);color:var(--usfp-on-accent)}' +
    '#usfp-overlay .usfp-btn-primary:hover{background:var(--usfp-accent-press);border-color:var(--usfp-accent-press)}' +
    '#usfp-overlay .usfp-btn-secondary{background:var(--usfp-surface);border:1px solid var(--usfp-line-strong);color:var(--usfp-ink)}' +
    '#usfp-overlay .usfp-btn-secondary:hover{border-color:var(--usfp-ink)}' +
    '#usfp-overlay .usfp-btn:focus-visible{outline:2px solid var(--usfp-accent);outline-offset:2px}' +
    ':where(#usfp-overlay) :where(.usf-debrief-tier){margin:0 0 8px;font-size:25px;font-weight:600;line-height:1.25;color:var(--usfp-accent)}' +
    ':where(#usfp-overlay) :where(.usf-debrief-periods,.usf-debrief-message){margin:0 0 12px}' +
    ':where(#usfp-overlay) :where(.usf-debrief-periods){color:var(--usfp-ink-2)}' +
    ':where(#usfp-overlay) :where(.usf-debrief-h){margin:24px 0 8px;font-size:16px;font-weight:600}' +
    ':where(#usfp-overlay) :where(.usf-debrief-list){margin:0;padding-left:20px}' +
    ':where(#usfp-overlay) :where(.usf-debrief-list li){margin:0 0 8px}' +
    // the Bootstrap utilities of the engine's plain closing (no Bootstrap in this player)
    ':where(#usfp-overlay) :where(.completion-message.text-center){text-align:center}' +
    ':where(#usfp-overlay) :where(.completion-message .lead){margin:8px 0 16px;font-size:20px}' +
    ':where(#usfp-overlay) :where(.completion-message hr){margin:16px 0;border:0;border-top:1px solid var(--usfp-line)}' +
    ':where(#usfp-overlay) :where(.completion-message .text-muted){margin:0;color:var(--usfp-ink-2)}' +
    '#usf-toast-container{position:fixed;top:16px;right:16px;z-index:99995;display:flex;flex-direction:column;gap:8px;width:360px;max-width:calc(100vw - 32px);pointer-events:none;font-family:inherit}' +
    '#usf-toast-container .usfp-toast{box-sizing:border-box;padding:12px 16px;background:var(--usfp-surface);color:var(--usfp-ink);border:1px solid var(--usfp-line-strong);border-radius:8px;' +
    'box-shadow:var(--usfp-shadow);font-size:15px;line-height:1.45;text-align:left;cursor:pointer;pointer-events:auto;opacity:0;transition:opacity .18s ease-out}' +
    '#usf-toast-container .usfp-toast.usfp-show{opacity:1}' +
    '#usf-toast-container .usfp-toast.usfp-error{border-color:var(--usfp-danger)}' +
    '#usf-toast-container .usfp-toast-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px}' +
    '#usf-toast-container .usfp-toast-head b{font-weight:600}' +
    '#usf-toast-container .usfp-toast-head span{color:var(--usfp-ink-2);font-variant-numeric:tabular-nums;white-space:nowrap}' +
    '#usf-toast-container .usfp-toast-row{display:flex;justify-content:space-between;gap:12px;margin-top:4px}' +
    '#usf-toast-container .usfp-toast-row span{color:var(--usfp-ink-2)}' +
    '#usf-toast-container .usfp-toast-row b{font-weight:600;font-variant-numeric:tabular-nums;text-align:right}' +
    '@media (prefers-reduced-motion:reduce){#usf-toast-container .usfp-toast,#usfp-overlay .usfp-btn{transition:none}}';
  document.head.appendChild(st);
})();
