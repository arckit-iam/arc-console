/*
 * SPDX-FileCopyrightText: 2026 Dédale Solutions
 * SPDX-License-Identifier: EUPL-1.2
 *
 * Langue de l'interface : français ou anglais.
 * Les textes sources sont en français ; `tr(texte, paramètres)` renvoie la traduction anglaise quand la langue
 * est « en » (dictionnaire MESSAGES_EN, clé = texte français), le texte inchangé sinon ou s'il n'est pas traduit.
 * Les paramètres remplacent les marques {nom}. La langue choisie est conservée dans le navigateur ; à défaut,
 * celle du navigateur est reprise. Le changement de langue recharge la page.
 */
const LANGUAGES = { fr: 'Français', en: 'English' };
const LANGUAGE_KEY = 'arc-lang';
const SWITCH_TO = { fr: 'Passer en français', en: 'Switch to English' };

const LANG = (() => {
  let stored = null;
  try {
    stored = window.localStorage.getItem(LANGUAGE_KEY);
  } catch {
    // stockage indisponible : on se fie au navigateur
  }
  if (stored === 'fr' || stored === 'en') return stored;
  return /^fr(-|$)/i.test(navigator.language || '') ? 'fr' : 'en';
})();

function tr(text, params) {
  let out = text;
  if (LANG === 'en' && typeof text === 'string') {
    const key = text.replace(/\u2019/g, "'");
    if (Object.prototype.hasOwnProperty.call(MESSAGES_EN, key)) out = MESSAGES_EN[key];
  }
  if (!params || typeof out !== 'string') return out;
  return out.replace(/\{(\w+)\}/g, (mark, name) => (name in params ? String(params[name]) : mark));
}

/** Le bouton propose l'autre langue, nommée dans cette langue. */
function syncLanguageToggle(button) {
  const other = LANG === 'fr' ? 'en' : 'fr';
  button.textContent = LANGUAGES[other];
  button.lang = other;
  button.setAttribute('aria-label', SWITCH_TO[other]);
}

function languageToggle(className) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.setAttribute('data-lang-toggle', '');
  syncLanguageToggle(button);
  return button;
}

/** Traduit la page statique : `data-i18n` (texte) et `data-i18n-attr` (liste d'attributs). */
function translateStatic() {
  document.documentElement.lang = LANG;
  for (const element of document.querySelectorAll('[data-i18n]')) {
    element.textContent = tr(element.textContent.trim());
  }
  for (const element of document.querySelectorAll('[data-i18n-attr]')) {
    for (const attribute of element.dataset.i18nAttr.split(',')) {
      element.setAttribute(attribute, tr(element.getAttribute(attribute)));
    }
  }
  document.title = tr(document.title);
  for (const button of document.querySelectorAll('[data-lang-toggle]')) syncLanguageToggle(button);
}

document.addEventListener('click', (event) => {
  const button = event.target.closest && event.target.closest('[data-lang-toggle]');
  if (!button) return;
  try {
    window.localStorage.setItem(LANGUAGE_KEY, LANG === 'fr' ? 'en' : 'fr');
  } catch {
    return; // sans stockage, le choix ne survivrait pas au rechargement
  }
  window.location.reload();
});

translateStatic();
