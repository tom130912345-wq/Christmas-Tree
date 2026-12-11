/* Namespace utilities shared by the static, file://-safe IIFE modules. */
(() => {
  'use strict';
  const app = window.XmasApp = window.XmasApp || {};
  let toastTimer = 0;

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

  function toast(element, message) {
    if (!element) return;
    element.textContent = message;
    element.hidden = false;
    element.classList.remove('is-visible');
    void element.offsetWidth;
    element.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      element.classList.remove('is-visible');
      setTimeout(() => { element.hidden = true; }, 250);
    }, 1700);
  }

  app.ui = { storage, toast };
})();
