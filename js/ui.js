/* Namespace utilities shared by the static, file://-safe IIFE modules. */
(() => {
  'use strict';
  const app = window.XmasApp = window.XmasApp || {};
  let toastTimer = 0;
  let toastHideTimer = 0;

  const storage = {
    get(key) {
      try { return localStorage.getItem('xmas-' + key); }
      catch (_) { return null; }
    },
    set(key, value) {
      try { localStorage.setItem('xmas-' + key, String(value)); }
      catch (_) {}
    }
  };

  function isCoarsePointer() {
    try { return Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); }
    catch (_) { return false; }
  }

  function toast(element, message, duration) {
    if (!element) return;
    const ms = typeof duration === 'number' && duration > 0 ? duration : 2000;
    clearTimeout(toastTimer);
    clearTimeout(toastHideTimer);
    element.textContent = message;
    element.hidden = false;
    element.classList.remove('is-visible');
    void element.offsetWidth;
    element.classList.add('is-visible');
    toastTimer = setTimeout(() => {
      element.classList.remove('is-visible');
      toastHideTimer = setTimeout(() => { element.hidden = true; }, 240);
    }, ms);
  }

  app.ui = { storage, toast, isCoarsePointer };
})();
