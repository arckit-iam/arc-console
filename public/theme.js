/*
 * SPDX-FileCopyrightText: 2026 Dédale Solutions
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Thème de l'interface : « classic » (clair ou sombre selon le système) ou « cyber » (style SOC, sombre).
 * Chargé avant la feuille de style pour éviter tout flash ; le choix est conservé dans le navigateur.
 */
(function () {
  var KEY = 'arc-theme';
  var root = document.documentElement;

  function read() {
    try { return window.localStorage.getItem(KEY); } catch (e) { return null; }
  }

  function sync() {
    var pressed = root.getAttribute('data-theme') === 'cyber' ? 'true' : 'false';
    document.querySelectorAll('[data-theme-toggle]').forEach(function (button) {
      button.setAttribute('aria-pressed', pressed);
    });
  }

  root.setAttribute('data-theme', read() === 'cyber' ? 'cyber' : 'classic');

  document.addEventListener('click', function (event) {
    var button = event.target.closest && event.target.closest('[data-theme-toggle]');
    if (!button) return;
    var next = root.getAttribute('data-theme') === 'cyber' ? 'classic' : 'cyber';
    root.setAttribute('data-theme', next);
    try { window.localStorage.setItem(KEY, next); } catch (e) { /* stockage indisponible : le choix vaut pour la page */ }
    sync();
  });

  document.addEventListener('DOMContentLoaded', sync);
}());
