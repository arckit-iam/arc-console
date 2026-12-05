// SPDX-FileCopyrightText: 2026 Dédale Solutions
// SPDX-License-Identifier: EUPL-1.2

'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const publicDir = path.join(__dirname, '..', 'public');
const read = (name) => fs.readFileSync(path.join(publicDir, name), 'utf8');

/** Charge i18n.en.js et i18n.js comme le navigateur, avec une page minimale. */
function load({ stored, browser }) {
  const html = { lang: '' };
  const document = {
    documentElement: html,
    title: 'Arckit',
    querySelectorAll: () => [],
    addEventListener: () => {},
    createElement: () => ({ setAttribute() {} }),
  };
  const window = {
    localStorage: { getItem: () => stored ?? null, setItem() {} },
    location: { reload() {} },
  };
  const context = vm.createContext({ window, document, navigator: { language: browser } });
  vm.runInContext(`${read('i18n.en.js')}\n${read('i18n.js')}\nthis.api = { tr, LANG, MESSAGES_EN };`, context);
  return { ...context.api, html };
}

const placeholders = (text) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

test('la langue du navigateur sert de défaut, le choix mémorisé prime', () => {
  assert.equal(load({ browser: 'fr-FR' }).LANG, 'fr');
  assert.equal(load({ browser: 'en-US' }).LANG, 'en');
  assert.equal(load({ browser: 'en-US', stored: 'fr' }).LANG, 'fr');
  assert.equal(load({ browser: 'fr-FR', stored: 'en' }).LANG, 'en');
  assert.equal(load({ browser: 'fr-FR', stored: 'de' }).LANG, 'fr');
});

test('le mode français renvoie le texte source et substitue les paramètres', () => {
  const { tr, html } = load({ browser: 'fr-FR' });
  assert.equal(html.lang, 'fr');
  assert.equal(tr('Produits'), 'Produits');
  assert.equal(tr('Supprimer le produit {name} ?', { name: 'wiki' }), 'Supprimer le produit wiki ?');
});

test('le mode anglais traduit, substitue les paramètres et garde le français sans traduction', () => {
  const { tr, html } = load({ browser: 'en-US' });
  assert.equal(html.lang, 'en');
  assert.equal(tr('Produits'), 'Products');
  assert.equal(tr('Supprimer le produit {name} ?', { name: 'wiki' }), 'Delete product wiki?');
  assert.equal(tr('Texte inconnu {x}', { x: 1 }), 'Texte inconnu 1');
  assert.equal(tr("Annuler l\u2019ordre en attente"), 'Cancel pending order');
  assert.equal(tr('{a} et {b}', { a: 1 }), '1 et {b}');
});

test('le dictionnaire anglais est complet et cohérent', () => {
  const { MESSAGES_EN } = load({ browser: 'en-US' });
  const entries = Object.entries(MESSAGES_EN);
  assert.ok(entries.length > 400);
  for (const [fr, en] of entries) {
    assert.ok(typeof en === 'string' && en.trim().length > 0, `traduction vide : ${fr}`);
    assert.deepEqual(placeholders(en), placeholders(fr), `marques différentes : ${fr}`);
  }
});

test('la page charge les scripts de langue avant ceux de la console', () => {
  const html = read('index.html');
  const order = ['/i18n.en.js', '/i18n.js', '/guides.js', '/app.js'].map((src) => html.indexOf(`src="${src}"`));
  assert.ok(order.every((index) => index >= 0), 'script manquant');
  assert.deepEqual([...order].sort((a, b) => a - b), order);
});
