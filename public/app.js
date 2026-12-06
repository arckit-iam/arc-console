// SPDX-FileCopyrightText: 2026 Dédale Solutions
// SPDX-License-Identifier: EUPL-1.2

'use strict';

/*
 * Console ARC : application monopage sans dépendance.
 * Toutes les données issues des API sont affichées via textContent (jamais innerHTML).
 * Le jeton JWT d'arc-auth est conservé dans sessionStorage (effacé à la fermeture de l'onglet).
 */

const SESSION_KEY = 'arc-console-session';
const WRITE_ROLES = ['ARC_ADMIN', 'ARC_PUBLISHER'];
const READ_ROLES = [...WRITE_ROLES, 'ARC_READER'];
const SCOPES = ['TIER0', 'TIER1', 'TIER2'];

const main = document.getElementById('main');
const nav = document.getElementById('nav');
const topbar = document.getElementById('topbar');
const messageBox = document.getElementById('message');

let session = null;
let currentView = null;

// --- Utilitaires DOM -------------------------------------------------------------------------

/** Attributs dont la valeur est un texte affiché : traduits comme les textes (voir i18n.js). */
const TRANSLATED_ATTRIBUTES = new Set(['placeholder', 'title', 'aria-label']);

/** Crée un élément ; les textes (enfants et attributs affichés) passent par `tr`, pas les données (nombres, nœuds). */
function h(tag, attributes = {}, ...children) {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on') && typeof value === 'function') {
      element.addEventListener(name.slice(2), value);
    } else if (value === true) {
      element.setAttribute(name, '');
    } else {
      element.setAttribute(name, TRANSLATED_ATTRIBUTES.has(name) ? tr(value) : value);
    }
  }
  for (const child of children.flat()) {
    if (child === undefined || child === null || child === false) continue;
    element.append(child instanceof Node ? child : document.createTextNode(typeof child === 'string' ? tr(child) : String(child)));
  }
  return element;
}

let messageTimer = null;

function show(message, kind = 'error') {
  clearTimeout(messageTimer);
  messageBox.textContent = tr(message);
  messageBox.className = kind;
  messageBox.hidden = false;
  if (kind === 'ok') messageTimer = setTimeout(clearMessage, 5000);
}

function clearMessage() {
  clearTimeout(messageTimer);
  messageBox.hidden = true;
  messageBox.textContent = '';
}

function render(...nodes) {
  main.replaceChildren(...nodes.flat(Infinity).filter((node) => node !== undefined && node !== null && node !== false));
}

/** Ouvre une fenêtre modale ; elle se retire du document à sa fermeture (bouton, Échap ou `close()`). */
function openModal(title, content) {
  const dialog = h('dialog', { class: 'modal' });
  const close = () => dialog.close();
  dialog.append(
    h('div', { class: 'modal-head' },
      h('h3', {}, title),
      h('button', { type: 'button', class: 'modal-close', 'aria-label': 'Fermer', onclick: close }, '\u00d7')),
    h('div', { class: 'modal-body' }, content));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return { close };
}

/** Affiche un panneau en bas de page ; un seul panneau à la fois (le précédent est remplacé). */
function openPanel(panel) {
  for (const previous of main.querySelectorAll('[data-panel]')) previous.remove();
  panel.setAttribute('data-panel', '');
  main.append(panel);
  panel.scrollIntoView();
}

// --- Session et appels API -------------------------------------------------------------------

function decodeJwt(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    return JSON.parse(decodeURIComponent(escape(atob(payload))));
  } catch {
    return {};
  }
}

function loadSession() {
  try {
    const stored = JSON.parse(sessionStorage.getItem(SESSION_KEY));
    if (stored && stored.token && stored.expiresAt > Date.now()) return stored;
  } catch {
    // session illisible : on repart d'une connexion
  }
  sessionStorage.removeItem(SESSION_KEY);
  return null;
}

/** Écriture sur tout le catalogue (et identity-manager) : administrateur ou gestionnaire. */
function canWrite() {
  return session.roles.some((role) => WRITE_ROLES.includes(role));
}

/** Lecture de tout le catalogue et d'identity-manager. Un responsable seul est limité à ses produits. */
function canReadAll() {
  return session.roles.some((role) => READ_ROLES.includes(role));
}

/** Produits dont l'utilisateur est responsable (claim `products`, rôle ARC_OWNER). */
function ownedProducts() {
  return session.roles.includes('ARC_OWNER') && Array.isArray(session.products) ? session.products : [];
}

/** Peut-on modifier ce produit (ou les comptes et profils qui en dépendent) ? */
function canWriteProduct(name) {
  const wanted = String(name || '').toLowerCase();
  return canWrite() || ownedProducts().some((product) => product.toLowerCase() === wanted);
}

/** Peut-on modifier ce compte ? Les comptes utilisateurs (identity-manager) restent réservés à l'écriture globale. */
function canWriteAccount(config, account) {
  return config.service === 'pm' ? canWriteProduct(account.product) : canWrite();
}

/** Un responsable ne peut rattacher un compte qu'à ses propres produits. */
function restrictedToOwnedProducts(config) {
  return config.service === 'pm' && !canWrite() && ownedProducts().length > 0;
}

/** Zone de saisie du produit d'un compte : liste fermée pour un responsable, texte libre sinon. */
function productInput(name, value, required) {
  if (!canWrite() && ownedProducts().length > 0) {
    return h('select', { name, required: true },
      ownedProducts().map((product) => h('option', { value: product, selected: product.toLowerCase() === String(value || '').toLowerCase() }, product)));
  }
  return h('input', { name, value: value || '', required });
}

/** Niveau d'accès lisible : les groupes et rôles techniques ne sont jamais affichés. */
function accessLabel() {
  if (session.roles.includes('ARC_ADMIN')) return tr('Administrateur');
  if (session.roles.includes('ARC_PUBLISHER')) return tr('Gestionnaire');
  if (session.roles.includes('ARC_READER')) return tr('Lecture seule');
  if (ownedProducts().length > 0) return tr('Responsable : {products}', { products: ownedProducts().join(', ') });
  return tr('Accès limité');
}

async function login(username, password) {
  const response = await fetch('/auth/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  if (response.status === 401 || response.status === 403) throw new Error('Identifiant ou mot de passe incorrect.');
  if (!response.ok) throw new Error(tr('Connexion impossible (HTTP {status}).', { status: response.status }));
  const data = await response.json();
  const claims = decodeJwt(data.access_token);
  session = {
    token: data.access_token,
    expiresAt: Date.now() + (Number(data.expires_in) || 300) * 1000,
    user: claims.sub || username,
    roles: Array.isArray(claims.roles) ? claims.roles : [],
    products: Array.isArray(claims.products) ? claims.products : [],
  };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function logout(reason) {
  session = null;
  sessionStorage.removeItem(SESSION_KEY);
  for (const modal of document.querySelectorAll('dialog.modal')) modal.remove();
  showLogin();
  if (reason) show(reason);
}

/** Appelle product-manager (`pm`) ou identity-manager (`im`) avec le jeton courant. */
async function api(service, method, path, body) {
  if (!session || session.expiresAt <= Date.now()) {
    logout('Session expirée, reconnectez-vous.');
    throw new Error('session expirée');
  }
  const response = await fetch(`/api/${service}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${session.token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (response.status === 401) {
    logout('Session expirée, reconnectez-vous.');
    throw new Error('non authentifié');
  }
  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!response.ok) {
    const detail = data && (data.message || data.error || data.detail);
    const reasons = {
      400: 'requête invalide',
      403: 'droits insuffisants',
      404: 'introuvable',
      409: 'élément déjà existant',
      502: 'service injoignable',
    };
    throw new Error(`${detail || tr(reasons[response.status] || 'erreur')} (HTTP ${response.status})`);
  }
  return data;
}

let busy = false;

/**
 * Exécute une action, affiche son résultat et rafraîchit la vue (une seule action à la fois).
 * Retourne true en cas de succès ; `onError` remplace l'affichage par défaut (ex. erreur dans une modale).
 */
async function run(action, success, onError) {
  if (busy) return false;
  busy = true;
  document.body.classList.add('busy');
  clearMessage();
  try {
    await action();
    if (success) show(success, 'ok');
    await currentView();
    return true;
  } catch (error) {
    if (session) (onError || show)(error.message);
    return false;
  } finally {
    busy = false;
    document.body.classList.remove('busy');
  }
}

// --- Composants ------------------------------------------------------------------------------

function table(columns, rows, empty) {
  if (rows.length === 0) return h('p', { class: 'empty box' }, empty);
  return h(
    'div',
    { class: 'table-wrap' },
    h(
      'table',
      {},
      h('thead', {}, h('tr', {}, columns.map((c) => h('th', {}, c.label)))),
      h(
        'tbody',
        {},
        rows.map((row) => h('tr', {}, columns.map((c) => h('td', { class: c.mono ? 'mono' : undefined }, c.cell(row))))),
      ),
    ),
  );
}

function confirmThen(question, action) {
  return () => {
    if (window.confirm(tr(question))) action();
  };
}

/** Bloc repliable (formulaire de création) : fermé par défaut pour alléger la page. */
function collapsible(title, content, card = true) {
  return h('details', { class: card ? 'fold card' : 'fold' }, h('summary', {}, title), content);
}

/** Métadonnées sous forme de pastilles ; les attributs d'habilitation (groupes, rôles...) sont masqués. */
const TECHNICAL_KEYS = /^(groups?|member(s|of)?|roles?|entitlements?|rights?|permissions?)$/i;

function metadataCell(metadata) {
  const entries = Object.entries(metadata || {}).filter(([key]) => !TECHNICAL_KEYS.test(key));
  if (entries.length === 0) return '\u2014';
  return h('div', { class: 'chips' }, entries.map(([key, value]) => h('span', { class: 'chip' }, `${key} : ${value}`)));
}

// --- Temporalité (dates de début / fin, ordres planifiés) ------------------------------------

const today = () => new Date().toISOString().slice(0, 10);

/** Compte ou profil : l'ordre de création est-il encore à venir ? */
const startsLater = (entity) => Boolean(entity.startDate) && entity.startDate > today();

/** Un ordre est-il annulable (création à venir ou fin programmée non échue) ? */
const hasPending = (entity) => startsLater(entity) || (Boolean(entity.endDate) && entity.endDate >= today());

function lifecycleBadge(entity) {
  const deletion = entity.endDate ? tr(', suppression le {date}', { date: entity.endDate }) : '';
  if (startsLater(entity)) {
    const activation = entity.enableDate && entity.enableDate > entity.startDate ? tr(', activation le {date}', { date: entity.enableDate }) : '';
    return h('span', { class: 'badge warn' }, tr('création le {date}', { date: entity.startDate }) + activation);
  }
  if (entity.endDate && entity.endDate < today()) return h('span', { class: 'badge' }, tr('expiré (fin {date})', { date: entity.endDate }));
  if (entity.enableDate && entity.enableDate > today()) return h('span', { class: 'badge warn' }, tr('désactivé, activation le {date}', { date: entity.enableDate }));
  if (entity.disableDate && entity.disableDate <= today()) return h('span', { class: 'badge warn' }, tr('désactivé') + deletion);
  if (entity.disableDate) return h('span', { class: 'badge' }, tr('actif, désactivation le {date}', { date: entity.disableDate }) + deletion);
  if (entity.endDate) return h('span', { class: 'badge' }, tr('actif jusqu\'au {date}', { date: entity.endDate }));
  return h('span', { class: 'badge ok' }, 'actif');
}

/** Champs date de début / fin optionnels ; `read()` retourne `{ startDate, endDate }` (null si vide). `withState` ajoute l'activation et la désactivation du compte. */
function datesFields(values = {}, withState = false) {
  const start = h('input', { type: 'date', name: 'startDate', value: values.startDate || '' });
  const end = h('input', { type: 'date', name: 'endDate', value: values.endDate || '' });
  const enable = withState && h('input', { type: 'date', name: 'enableDate', value: values.enableDate || '' });
  const disable = withState && h('input', { type: 'date', name: 'disableDate', value: values.disableDate || '' });
  return {
    element: h('div', { class: 'form-grid' },
      h('label', {}, 'Début = création (vide : immédiat)', start),
      h('label', {}, 'Fin = suppression (vide : sans fin)', end),
      withState && h('label', {}, 'Activation (vide : à la création)', enable),
      withState && h('label', {}, 'Désactivation (vide : à la suppression)', disable)),
    read() {
      if (start.value && end.value && end.value < start.value) {
        throw new Error('La date de fin doit être postérieure à la date de début.');
      }
      if (withState) {
        if (enable.value && start.value && enable.value < start.value) throw new Error('L\'activation ne peut pas précéder la création.');
        if (disable.value && end.value && disable.value > end.value) throw new Error('La désactivation ne peut pas suivre la suppression.');
        return { startDate: start.value || null, endDate: end.value || null, enableDate: enable.value || null, disableDate: disable.value || null };
      }
      return { startDate: start.value || null, endDate: end.value || null };
    },
  };
}

/** Formulaire de modification des dates ; `path` est la route PUT .../dates de l'entité. */
function datesEditor(service, path, title, entity, withState = false) {
  const dates = datesFields(entity, withState);
  const form = h('form', { class: 'card' },
    h('h3', {}, title),
    h('p', { class: 'empty' }, 'Les ordres planifiés sont recalculés : l\'ancienne planification en attente est annulée.'),
    dates.element,
    h('div', { class: 'actions' },
      h('button', { type: 'submit' }, 'Enregistrer'),
      h('button', { type: 'button', class: 'secondary', onclick: () => form.remove() }, 'Annuler')));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    run(async () => {
      await api(service, 'PUT', path, dates.read());
    }, 'Dates mises à jour.');
  });
  openPanel(form);
}

function pendingButton(service, path, question) {
  return h('button', {
    type: 'button',
    class: 'secondary',
    onclick: confirmThen(question, () =>
      run(() => api(service, 'POST', `${path}/cancel-pending`), 'Ordre planifié annulé.')),
  }, 'Annuler l\'ordre en attente');
}

/** Champs de métadonnées d'un type de compte ; `read()` retourne l'objet typé ou lève une erreur. */
function metadataForm(type, values = {}) {
  const fields = (type && type.metadata) || [];
  const inputs = fields.map((field) => {
    const kind = field.type === 'NUMBER' ? 'number' : field.type === 'BOOLEAN' ? 'checkbox' : 'text';
    const input = h('input', { type: kind, name: field.name, step: kind === 'number' ? 'any' : undefined });
    const current = values[field.name];
    if (current !== undefined && current !== null) {
      if (kind === 'checkbox') input.checked = current === true;
      else input.value = String(current);
    }
    const label = h('label', { class: kind === 'checkbox' ? 'inline' : undefined }, `${field.name}${field.required ? ' *' : ''}`);
    if (kind === 'checkbox') label.prepend(input);
    else label.append(input);
    return { field, input, label };
  });
  return {
    element: h('div', { class: 'form-grid' }, inputs.map((i) => i.label)),
    read() {
      const result = {};
      for (const { field, input } of inputs) {
        if (field.type === 'BOOLEAN') {
          result[field.name] = input.checked;
        } else if (input.value.trim() !== '') {
          result[field.name] = field.type === 'NUMBER' ? Number(input.value) : input.value.trim();
        } else if (field.required) {
          throw new Error(tr('Le champ « {name} » est obligatoire.', { name: field.name }));
        }
      }
      return result;
    },
  };
}

// --- Vue : produits --------------------------------------------------------------------------

async function productsView() {
  const products = await api('pm', 'GET', '/products');
  const nodes = [
    h('h2', {}, 'Produits'),
    table(
      [
        { label: 'Nom', cell: (p) => p.name, mono: true },
        { label: 'Description', cell: (p) => p.description || '' },
        { label: 'Profils', cell: (p) => (p.profiles || []).map((x) => x.name).join(', ') || '—' },
        {
          label: '',
          cell: (p) => h('div', { class: 'actions' },
            h('button', { type: 'button', class: 'secondary', onclick: () => quotasPanel(p) }, 'Quotas'),
            canWriteProduct(p.name) && h('button', { type: 'button', class: 'secondary', onclick: () => profilesPanel(p) }, 'Profils'),
            canWriteProduct(p.name) && h('button', { type: 'button', class: 'secondary', onclick: () => profileForm(p) }, 'Ajouter un profil'),
            canWriteProduct(p.name) && canWrite() && h('button', {
              type: 'button',
              class: 'danger',
              onclick: confirmThen(tr('Supprimer le produit {name} ?', { name: p.name }), () =>
                run(() => api('pm', 'DELETE', `/products/${encodeURIComponent(p.name)}`), 'Produit supprimé.')),
            }, 'Supprimer')),
        },
      ],
      products,
      ownedProducts().length > 0 && !canReadAll() ? 'Aucun produit dans votre périmètre.' : 'Aucun produit.',
    ),
  ];
  if (canWrite()) {
    const form = h('form', {},
      h('div', { class: 'form-grid' },
        h('label', {}, 'Nom', h('input', { name: 'name', required: true })),
        h('label', {}, 'Description', h('input', { name: 'description' }))),
      h('button', { type: 'submit' }, 'Créer'));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(form);
      run(() => api('pm', 'POST', '/products', {
        name: data.get('name').trim(),
        description: data.get('description').trim(),
      }), 'Produit créé.');
    });
    nodes.push(collapsible('Nouveau produit', form));
  }
  render(...nodes);
}

async function profileForm(product) {
  let directories;
  try {
    directories = await api('pm', 'GET', '/directories');
  } catch (error) {
    if (session) show(error.message);
    return;
  }
  const dates = datesFields();
  const select = h('select', { name: 'scope' }, SCOPES.map((s) => h('option', { value: s, selected: s === 'TIER2' }, s)));
  const directory = h('select', { name: 'directory' },
    directories.map((d) => h('option', { value: d.id, selected: d.primary }, directoryLabel(d))));
  const form = h('form', { class: 'card' },
    h('h3', {}, tr('Nouveau profil pour {product}', { product: product.name })),
    h('p', { class: 'empty' }, 'La création du profil met en place le droit correspondant dans l\'annuaire choisi.'),
    h('div', { class: 'form-grid' },
      h('label', {}, 'Nom du profil', h('input', { name: 'name', required: true })),
      h('label', {}, 'Description', h('input', { name: 'description' })),
      h('label', {}, 'Périmètre (niveau d\'administration)', select),
      directories.length > 1 && h('label', {}, 'Annuaire cible', directory)),
    h('p', { class: 'empty' }, 'TIER0 : infrastructure d\'identité (annuaire, contrôleurs de domaine) ; TIER1 : serveurs et applications ; TIER2 : postes et utilisateurs standard.'),
    dates.element,
    h('button', { type: 'submit' }, 'Créer le profil'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(form);
    run(() => api('pm', 'POST', `/products/${encodeURIComponent(product.name)}/profiles`, {
      name: data.get('name').trim(),
      description: data.get('description').trim(),
      scope: data.get('scope'),
      ...(directories.length > 1 ? { directory: data.get('directory') } : {}),
      ...dates.read(),
    }), 'Profil créé, ordre d\'approvisionnement publié.');
  });
  openPanel(form);
}

/** Profils d'un produit : période de validité, statut, modification des dates, annulation, suppression. */
function profilesPanel(product) {
  const base = (profile) => `/products/${encodeURIComponent(product.name)}/profiles/${encodeURIComponent(profile.name)}`;
  const panel = h('div', { class: 'card' },
    h('h3', {}, tr('Profils de {product}', { product: product.name })),
    table(
      [
        { label: 'Profil', cell: (x) => (x.adopted ? h('span', {}, h('span', { class: 'mono' }, x.name), ' ', h('span', { class: 'badge', title: tr('Groupe créé hors ARC, rattaché au produit : aucun ordre de création, le groupe est conservé à la suppression du profil.') }, tr('adopté'))) : x.name), mono: false },
        { label: 'Périmètre', cell: (x) => x.scope || '' },
        { label: 'Annuaire', cell: (x) => x.directory || '\u2014', mono: true },
        { label: 'Début', cell: (x) => x.startDate || '—' },
        { label: 'Fin', cell: (x) => x.endDate || '—' },
        { label: 'Statut', cell: (x) => lifecycleBadge(x) },
        {
          label: '',
          cell: (x) =>
            h('div', { class: 'actions' },
              !x.adopted && h('button', { type: 'button', class: 'secondary', onclick: () => datesEditor('pm', `${base(x)}/dates`, tr('Dates du profil {name}', { name: x.name }), x) }, 'Dates'),
              hasPending(x) && pendingButton('pm', base(x), tr('Annuler l\'ordre planifié du profil {name} ?', { name: x.name })),
              h('button', {
                type: 'button',
                class: 'danger',
                onclick: confirmThen(tr('Supprimer le profil {name} ?', { name: x.name }), () =>
                  run(() => api('pm', 'DELETE', base(x)), 'Profil supprimé.')),
              }, 'Supprimer')),
        },
      ],
      product.profiles || [],
      'Aucun profil.',
    ),
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'secondary', onclick: () => panel.remove() }, 'Fermer')));
  openPanel(panel);
}

// --- Vue : quotas ----------------------------------------------------------------------------

/**
 * Quotas par produit : nombre maximal de comptes applicatifs (par type et annuaire) ou de groupes de sécurité (par
 * annuaire). Le critère absent élargit la règle ; la règle la plus fine s'applique. Quota atteint : plus aucune
 * création, pour personne ; l'administrateur relève le quota, le responsable peut en faire la demande.
 */
const isQuotaAdmin = () => session.roles.includes('ARC_ADMIN');

function quotaScope(quota) {
  const directory = quota.directory ? tr('annuaire {directory}', { directory: quota.directory }) : tr('tous les annuaires');
  if (quota.kind === 'GROUP') return tr('Groupes de sécurité, {directory}', { directory });
  const accounts = quota.accountType ? tr('Comptes de type {type}', { type: quota.accountType }) : tr('Comptes de tous types');
  return `${accounts}, ${directory}`;
}

function quotaQuery(quota) {
  const query = new URLSearchParams({ kind: quota.kind });
  if (quota.accountType) query.set('accountType', quota.accountType);
  if (quota.directory) query.set('directory', quota.directory);
  return query.toString();
}

function quotaMessage(notification) {
  const scope = quotaScope(notification);
  const values = { max: notification.max, scope };
  switch (notification.eventType) {
    case 'REACHED': return tr('Quota atteint ({max}) : {scope}. Plus aucune création n\'est possible ; demandez une augmentation.', values);
    case 'REFUSED': return tr('Création refusée, quota atteint ({max}) : {scope}.', values);
    case 'INCREASED': return tr('Quota relevé à {max} : {scope}.', values);
    case 'REJECTED': return tr('Demande d\'augmentation refusée (quota maintenu à {max}) : {scope}.', values);
    default: return scope;
  }
}

const REQUEST_STATUS = { PENDING: 'en attente', APPROVED: 'acceptée', REJECTED: 'refusée' };

/** Formulaire d'une règle : nature, type de compte, annuaire et limite. `onSubmit` reçoit la règle saisie. */
function quotaRuleForm(types, directories, submitLabel, onSubmit) {
  const kind = h('select', { name: 'kind' },
    h('option', { value: 'ACCOUNT' }, 'Comptes applicatifs'),
    h('option', { value: 'GROUP' }, 'Groupes de sécurité'));
  const type = h('select', { name: 'accountType' },
    h('option', { value: '' }, 'Tous les types'),
    types.map((t) => h('option', { value: t.name }, t.name)));
  const directory = h('select', { name: 'directory' },
    h('option', { value: '' }, 'Tous les annuaires'),
    directories.map((d) => h('option', { value: d.id }, directoryLabel(d))));
  const max = h('input', { name: 'max', type: 'number', min: '0', required: true });
  const syncKind = () => {
    type.disabled = kind.value === 'GROUP';
    if (type.disabled) type.value = '';
  };
  kind.addEventListener('change', syncKind);
  syncKind();
  const form = h('form', {},
    h('div', { class: 'form-grid' },
      h('label', {}, 'Quota sur', kind),
      h('label', {}, 'Type de compte', type),
      h('label', {}, 'Annuaire cible', directory),
      h('label', {}, 'Limite', max)),
    h('button', { type: 'submit' }, submitLabel));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    onSubmit({ kind: kind.value, accountType: type.value || null, directory: directory.value || null, max: Number(max.value) });
  });
  return form;
}

/** Demande d'augmentation d'un quota par le responsable du produit. */
function increaseModal(product, quota) {
  const requested = h('input', { name: 'requestedMax', type: 'number', min: String(quota.max + 1), value: String(quota.max + 1), required: true });
  const form = h('form', {});
  const footer = modalFooter('Envoyer la demande', () => modal);
  form.append(
    h('p', { class: 'empty' }, tr('{scope} : {used} utilisé(s) sur {max}.', { scope: quotaScope(quota), used: quota.used, max: quota.max })),
    h('div', { class: 'form-grid' },
      h('label', {}, 'Nouvelle limite souhaitée', requested),
      h('label', {}, 'Motif', h('input', { name: 'reason', maxlength: '500' }))),
    footer.footer);
  const modal = openModal(tr('Augmenter un quota de {product}', { product }), form);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    footer.reset();
    const data = new FormData(form);
    const done = await run(() => api('pm', 'POST', `/products/${encodeURIComponent(product)}/quota-requests`, {
      kind: quota.kind,
      accountType: quota.accountType,
      directory: quota.directory,
      requestedMax: Number(data.get('requestedMax')),
      reason: data.get('reason').trim() || null,
    }), 'Demande envoyée à l\'administrateur.', footer.fail);
    if (done) modal.close();
  });
}

/** Décision de l'administrateur sur une demande : validation (limite modifiable) ou refus. */
function decisionModal(request, approve) {
  const max = h('input', { name: 'max', type: 'number', min: '0', value: String(request.requestedMax), required: true });
  const form = h('form', {});
  const footer = modalFooter(approve ? 'Valider' : 'Refuser', () => modal);
  form.append(
    h('p', { class: 'empty' }, tr('{product} : {scope}, de {from} à {to}.', { product: request.product, scope: quotaScope(request), from: request.currentMax, to: request.requestedMax })
      + (request.reason ? ` ${tr('Motif : {reason}', { reason: request.reason })}` : '')),
    h('div', { class: 'form-grid' },
      approve && h('label', {}, 'Nouvelle limite', max),
      h('label', {}, 'Commentaire', h('input', { name: 'comment', maxlength: '500' }))),
    footer.footer);
  const modal = openModal(approve ? 'Valider la demande' : 'Refuser la demande', form);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    footer.reset();
    const data = new FormData(form);
    const body = { max: approve ? Number(data.get('max')) : null, comment: data.get('comment').trim() || null };
    const done = await run(
      () => api('pm', 'POST', `/quota-requests/${request.id}/${approve ? 'approve' : 'reject'}`, body),
      approve ? 'Quota relevé.' : 'Demande refusée.', footer.fail);
    if (done) modal.close();
  });
}

/**
 * Quotas d'un produit, ouverts depuis le catalogue : usage, suppression et ajout d'une règle (administrateur),
 * demande d'augmentation (responsable du produit).
 */
async function quotasPanel(product) {
  const base = `/products/${encodeURIComponent(product.name)}`;
  let usage;
  let requests;
  let types = [];
  let directories = [];
  try {
    [usage, requests] = await Promise.all([
      api('pm', 'GET', `${base}/quotas`),
      api('pm', 'GET', `${base}/quota-requests`),
    ]);
    if (isQuotaAdmin()) {
      [types, directories] = await Promise.all([api('pm', 'GET', '/account-types'), api('pm', 'GET', '/directories')]);
    }
  } catch (error) {
    if (session) show(error.message);
    return;
  }
  // L'action rafraîchit la vue puis rouvre le panneau, pour enchaîner plusieurs réglages.
  const change = (action, success) => run(action, success).then((done) => { if (done) quotasPanel(product); });
  const pending = (quota) => requests.some((r) => r.status === 'PENDING'
    && r.kind === quota.kind && (r.accountType || null) === (quota.accountType || null) && (r.directory || null) === (quota.directory || null));
  const panel = h('div', { class: 'card' },
    h('h3', {}, tr('Quotas de {product}', { product: product.name })),
    h('p', { class: 'empty' }, 'Quand un quota est atteint, plus aucun compte ni groupe ne peut être créé. Le critère le plus précis l\'emporte ; sans règle applicable, aucune limite.'),
    table(
      [
        { label: 'Quota', cell: (q) => quotaScope(q) },
        { label: 'Utilisé', cell: (q) => h('span', { class: `badge${q.reached ? ' warn' : ' ok'}` }, `${q.used} / ${q.max}`) },
        {
          label: '',
          cell: (q) => h('div', { class: 'actions' },
            canWriteProduct(product.name) && q.reached && !pending(q)
              && h('button', { type: 'button', class: 'secondary', onclick: () => increaseModal(product.name, q) }, 'Demander une augmentation'),
            canWriteProduct(product.name) && q.reached && pending(q)
              && h('span', { class: 'badge warn' }, 'demande en attente'),
            isQuotaAdmin() && h('button', {
              type: 'button',
              class: 'danger',
              onclick: confirmThen(tr('Supprimer ce quota ({scope}) ? Sans règle, la création n\'est plus limitée.', { scope: quotaScope(q) }), () =>
                change(() => api('pm', 'DELETE', `${base}/quotas?${quotaQuery(q)}`), 'Quota supprimé.')),
            }, 'Supprimer')),
        },
      ],
      usage,
      'Aucun quota : la création n\'est pas limitée.',
    ));
  if (isQuotaAdmin()) {
    panel.append(collapsible('Fixer un quota', quotaRuleForm(types, directories, 'Enregistrer', (rule) =>
      change(() => api('pm', 'PUT', `${base}/quotas`, rule), 'Quota enregistré.')), false));
  }
  panel.append(h('div', { class: 'actions' }, h('button', { type: 'button', class: 'secondary', onclick: () => panel.remove() }, 'Fermer')));
  openPanel(panel);
}

async function quotasView() {
  const [requests, notifications, defaults, types, directories] = await Promise.all([
    api('pm', 'GET', '/quota-requests'),
    api('pm', 'GET', '/quota-notifications?unread=true'),
    api('pm', 'GET', '/quota-defaults'),
    api('pm', 'GET', '/account-types'),
    api('pm', 'GET', '/directories'),
  ]);

  const nodes = [
    h('h2', {}, 'Quotas'),
    h('p', { class: 'lead' }, 'Le quota est porté par le produit : pour consulter ou fixer ceux d\'un produit, ouvrez le Catalogue et choisissez « Quotas ». Quand un quota est atteint, plus aucun compte ni groupe ne peut être créé ; seul l\'administrateur relève la limite, éventuellement après une demande du responsable.'),
  ];

  nodes.push(
    h('h3', {}, 'À savoir'),
    table(
      [
        { label: 'Produit', cell: (n) => n.product, mono: true },
        { label: 'Information', cell: (n) => quotaMessage(n) },
        { label: 'Date', cell: (n) => String(n.createdAt || '').slice(0, 16).replace('T', ' ') },
        {
          label: '',
          cell: (n) => canWriteProduct(n.product) && h('button', {
            type: 'button',
            class: 'secondary',
            onclick: () => run(() => api('pm', 'POST', `/products/${encodeURIComponent(n.product)}/quota-notifications/${n.id}/read`), 'Marqué comme lu.'),
          }, 'Marquer comme lu'),
        },
      ],
      notifications,
      'Aucune information de quota non lue.',
    ));

  nodes.push(
    h('h3', {}, 'Demandes d\'augmentation'),
    table(
      [
        { label: 'Produit', cell: (r) => r.product, mono: true },
        { label: 'Quota', cell: (r) => quotaScope(r) },
        { label: 'Limite', cell: (r) => `${r.currentMax} \u2192 ${r.approvedMax ?? r.requestedMax}` },
        { label: 'Motif', cell: (r) => r.reason || '\u2014' },
        { label: 'État', cell: (r) => h('span', { class: `badge${r.status === 'APPROVED' ? ' ok' : r.status === 'PENDING' ? ' warn' : ''}` }, REQUEST_STATUS[r.status] || r.status) },
        { label: 'Demandeur', cell: (r) => r.requestedBy || '\u2014' },
        {
          label: '',
          cell: (r) => isQuotaAdmin() && r.status === 'PENDING' && h('div', { class: 'actions' },
            h('button', { type: 'button', onclick: () => decisionModal(r, true) }, 'Valider'),
            h('button', { type: 'button', class: 'danger', onclick: () => decisionModal(r, false) }, 'Refuser')),
        },
      ],
      requests,
      'Aucune demande d\'augmentation.',
    ));

  const defaultsCard = h('section', { class: 'card' },
    h('h3', {}, 'Valeurs par défaut des nouveaux produits'),
    h('p', { class: 'empty' }, 'Copiées dans les quotas de chaque produit à sa création ; les produits existants ne changent pas.'),
    table(
      [
        { label: 'Quota', cell: (q) => quotaScope(q) },
        { label: 'Limite', cell: (q) => String(q.max) },
        {
          label: '',
          cell: (q) => isQuotaAdmin() && h('button', {
            type: 'button',
            class: 'danger',
            onclick: confirmThen('Supprimer cette valeur par défaut ?', () =>
              run(() => api('pm', 'DELETE', `/quota-defaults?${quotaQuery(q)}`), 'Valeur par défaut supprimée.')),
          }, 'Supprimer'),
        },
      ],
      defaults,
      'Aucune valeur par défaut : les nouveaux produits ne sont pas limités.',
    ));
  if (isQuotaAdmin()) {
    defaultsCard.append(collapsible('Ajouter une valeur par défaut', quotaRuleForm(types, directories, 'Enregistrer', (rule) =>
      run(() => api('pm', 'PUT', '/quota-defaults', rule), 'Valeur par défaut enregistrée.')), false));
  }
  nodes.push(defaultsCard);
  render(...nodes);
}

// --- Vue générique : comptes -----------------------------------------------------------------

/**
 * Comptes d'un service. `link` décrit la corrélation : champ du compte (`product` ou `identity`),
 * libellé et route de corrélation manuelle.
 */
function accountsView(config) {
  return async () => {
    const filters = accountsView.filters[config.service];
    const query = new URLSearchParams();
    if (filters.link) query.set(config.link.field, filters.link);
    if (filters.type) query.set('type', filters.type);
    if (filters.uncorrelated) query.set('uncorrelated', 'true');
    const [types, accounts] = await Promise.all([
      api(config.service, 'GET', '/account-types'),
      api(config.service, 'GET', `/accounts${query.size ? `?${query}` : ''}`),
    ]);

    const filterForm = h('form', { class: 'toolbar' },
      h('label', {}, config.link.label, h('input', { name: 'link', value: filters.link })),
      h('label', {}, 'Type', h('select', { name: 'type' },
        h('option', { value: '' }, 'Tous'),
        types.map((t) => h('option', { value: t.name, selected: t.name === filters.type }, t.name)))),
      canReadAll() && h('label', { class: 'inline' }, h('input', { type: 'checkbox', name: 'uncorrelated', checked: filters.uncorrelated }), 'Non corrélés'),
      h('button', { type: 'submit', class: 'secondary' }, 'Filtrer'),
      canWrite() && h('button', {
        type: 'button',
        onclick: () => run(async () => {
          const result = await api(config.service, 'POST', '/accounts/correlate');
          show(tr('{count} compte(s) corrélé(s).', { count: result.correlated }), 'ok');
        }),
      }, 'Rejouer la corrélation'));
    filterForm.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(filterForm);
      filters.link = data.get('link').trim();
      filters.type = data.get('type');
      filters.uncorrelated = data.get('uncorrelated') === 'on';
      currentView();
    });

    const typeByName = new Map(types.map((t) => [t.name, t]));
    const list = table(accountColumns(config, typeByName), accounts, 'Aucun compte.');

    const nodes = [h('h2', {}, config.title), filterForm, list];
    if (canWrite() || restrictedToOwnedProducts(config)) nodes.push(accountCreator(config, types));
    render(...nodes);
  };
}
accountsView.filters = {
  pm: { link: '', type: '', uncorrelated: false },
  im: { link: '', type: '', uncorrelated: false },
};

/**
 * Colonnes d'une liste de comptes. `showLink` affiche la colonne de corrélation (produit ou identité) ;
 * pour les comptes utilisateurs, l'identité ouvre sa fiche.
 */
function accountColumns(config, typeByName, showLink = true) {
  const path = (a) => `/accounts/${encodeURIComponent(a.identifier)}`;
  return [
    { label: 'Compte', cell: (a) => a.identifier, mono: true },
    { label: 'Type', cell: (a) => a.type },
    { label: 'Annuaire', cell: (a) => a.directory || '\u2014', mono: true },
    showLink && {
      label: config.link.label,
      cell: (a) => {
        const target = a[config.link.field];
        if (!target) return h('span', { class: 'badge warn' }, 'non corrélé');
        return config.service === 'im' ? identityLink(target) : target;
      },
    },
    { label: 'Origine', cell: (a) => h('span', { class: 'badge' }, a.source) },
    { label: 'Début', cell: (a) => a.startDate || '—' },
    { label: 'Fin', cell: (a) => a.endDate || '—' },
    { label: 'Statut', cell: (a) => lifecycleBadge(a) },
    { label: 'Détails', cell: (a) => metadataCell(a.metadata) },
    {
      label: '',
      cell: (a) =>
        canWriteAccount(config, a)
          ? h('div', { class: 'actions' },
              h('button', { type: 'button', class: 'secondary', onclick: () => accountEditor(config, a, typeByName.get(a.type)) }, 'Modifier'),
              h('button', {
                type: 'button',
                class: 'secondary',
                onclick: () => datesEditor(config.service, `${path(a)}/dates`, tr('Dates de {name}', { name: a.identifier }), a, config.service === 'im'),
              }, 'Dates'),
              hasPending(a) && pendingButton(config.service, path(a), tr('Annuler l\'ordre planifié du compte {name} ?', { name: a.identifier })),
              h('button', {
                type: 'button',
                class: 'danger',
                onclick: confirmThen(tr('Supprimer le compte {name} ? Un ordre de retrait sera publié.', { name: a.identifier }), () =>
                  run(() => api(config.service, 'DELETE', path(a)), 'Compte supprimé.')),
              }, 'Supprimer'))
          : '',
    },
  ].filter(Boolean);
}

/**
 * Formulaire de création d'un compte. Avec `fixedLink` (fiche d'une identité), le compte est rattaché
 * d'office à cette identité et son type est obligatoire.
 */
function accountCreator(config, types, fixedLink) {
  const typeSelect = h('select', { name: 'type', required: Boolean(fixedLink) },
    !fixedLink && h('option', { value: '' }, 'Déduit de l\'identifiant'),
    types.map((t) => h('option', { value: t.name }, t.name)));
  const metadataHost = h('div');
  const dates = datesFields();
  let metadata = metadataForm(fixedLink ? types[0] : null);
  metadataHost.replaceChildren(metadata.element);
  typeSelect.addEventListener('change', () => {
    metadata = metadataForm(types.find((t) => t.name === typeSelect.value));
    metadataHost.replaceChildren(metadata.element);
  });
  const form = h('form', {},
    h('div', { class: 'form-grid' },
      h('label', {}, config.service === 'im' ? 'Identifiant (généré si vide)' : 'Identifiant',
        h('input', { name: 'identifier', required: config.service !== 'im' })),
      h('label', {}, 'Type', typeSelect),
      !fixedLink && h('label', {}, restrictedToOwnedProducts(config) ? config.link.label : tr('{label} (optionnel)', { label: tr(config.link.label) }),
        restrictedToOwnedProducts(config) ? productInput('link', '', true) : h('input', { name: 'link' }))),
    metadataHost,
    dates.element,
    h('button', { type: 'submit' }, 'Créer le compte'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(form);
    run(async () => {
      const body = { metadata: metadata.read(), ...dates.read() };
      if (data.get('identifier').trim()) body.identifier = data.get('identifier').trim();
      if (data.get('type')) body.type = data.get('type');
      if (fixedLink) body[config.link.field] = fixedLink;
      else if (data.get('link').trim()) body[config.link.field] = data.get('link').trim();
      await api(config.service, 'POST', '/accounts', body);
    }, 'Compte créé, ordre d\'approvisionnement publié.');
  });
  return collapsible('Nouveau compte', form, !fixedLink);
}

function accountEditor(config, account, type) {
  const metadata = metadataForm(type, account.metadata || {});
  const linkInput = restrictedToOwnedProducts(config)
    ? productInput('link', account[config.link.field], true)
    : h('input', { name: 'link', value: account[config.link.field] || '' });
  const form = h('form', { class: 'card' },
    h('h3', {}, tr('Modifier {name}', { name: account.identifier })),
    h('div', { class: 'form-grid' }, h('label', {}, config.link.label, linkInput)),
    metadata.element,
    h('div', { class: 'actions' },
      h('button', { type: 'submit' }, 'Enregistrer'),
      h('button', { type: 'button', class: 'secondary', onclick: () => form.remove() }, 'Annuler')));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    run(async () => {
      const id = encodeURIComponent(account.identifier);
      await api(config.service, 'PUT', `/accounts/${id}/metadata`, metadata.read());
      const link = linkInput.value.trim();
      if (link && link !== account[config.link.field]) {
        await api(config.service, 'PUT', `/accounts/${id}/${config.link.field}`, { [config.link.field]: link });
      }
    }, 'Compte mis à jour.');
  });
  openPanel(form);
}

const serviceAccounts = { service: 'pm', title: 'Comptes applicatifs', link: { field: 'product', label: 'Produit' } };
const userAccounts = { service: 'im', title: 'Comptes utilisateurs', link: { field: 'identity', label: 'Identité (matricule)' } };

// --- Vue : identités -------------------------------------------------------------------------

async function identitiesView() {
  const identities = (await api('im', 'GET', '/identities'))
    .sort((a, b) => `${a.lastName} ${a.firstName}`.localeCompare(`${b.lastName} ${b.firstName}`));
  const columns = [
    { label: 'Matricule', cell: (i) => identityLink(i.employeeId), mono: true },
    { label: 'Prénom', cell: (i) => i.firstName || '' },
    { label: 'Nom', cell: (i) => i.lastName || '' },
    { label: 'Courriel', cell: (i) => i.email || '' },
    {
      label: '',
      cell: (i) =>
        h('div', { class: 'actions' },
          h('button', { type: 'button', class: 'secondary', onclick: () => openIdentity(i.employeeId) }, 'Détail'),
          canWrite() && h('button', {
            type: 'button',
            class: 'danger',
            onclick: confirmThen(tr('Supprimer l\'identité {id} ? Ses comptes deviendront non corrélés.', { id: i.employeeId }), () =>
              run(() => api('im', 'DELETE', `/identities/${encodeURIComponent(i.employeeId)}`), 'Identité supprimée.')),
          }, 'Supprimer')),
    },
  ];
  const holder = h('div');
  const search = h('input', { type: 'search', placeholder: 'Rechercher par matricule, nom ou courriel', 'aria-label': 'Rechercher une identité' });
  const draw = () => {
    const query = search.value.trim().toLowerCase();
    const rows = query
      ? identities.filter((i) => [i.employeeId, i.firstName, i.lastName, i.email].some((v) => (v || '').toLowerCase().includes(query)))
      : identities;
    holder.replaceChildren(table(columns, rows, query ? 'Aucune identité ne correspond.' : 'Aucune identité.'));
  };
  search.addEventListener('input', draw);
  draw();
  const nodes = [
    h('h2', {}, 'Identités'),
    h('div', { class: 'toolbar' }, h('label', {}, 'Rechercher', search)),
    holder,
  ];
  if (canWrite()) {
    const form = h('form', {},
      h('div', { class: 'form-grid' },
        h('label', {}, 'Prénom', h('input', { name: 'firstName' })),
        h('label', {}, 'Nom', h('input', { name: 'lastName' })),
        h('label', {}, 'Courriel', h('input', { name: 'email', type: 'email' }))),
      h('p', { class: 'empty' }, 'Le matricule est généré à la création.'),
      h('button', { type: 'submit' }, 'Créer'));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(form);
      run(async () => {
        const created = await api('im', 'POST', '/identities', {
          firstName: data.get('firstName').trim(),
          lastName: data.get('lastName').trim(),
          email: data.get('email').trim(),
        });
        goToIdentity(created.employeeId);
        show(tr('Identité créée : matricule {id}. Ajoutez-lui des comptes ci-dessous.', { id: created.employeeId }), 'ok');
      });
    });
    nodes.push(collapsible('Nouvelle identité', form));
  }
  render(...nodes);
}

/** Lien vers la fiche d'une identité. */
function identityLink(employeeId) {
  return h('button', { type: 'button', class: 'link', onclick: () => openIdentity(employeeId) }, employeeId);
}

/** La vue courante devient la fiche de l'identité (les actions la rafraîchissent). */
function goToIdentity(employeeId) {
  currentView = async () => {
    try {
      await identityDetail(employeeId);
    } catch (error) {
      if (session) {
        render();
        show(error.message);
      }
    }
  };
  setActiveNav('identities');
}

/** Ouvre la fiche d'une identité. */
function openIdentity(employeeId) {
  goToIdentity(employeeId);
  clearMessage();
  render(loading());
  return currentView();
}

/** Fiche d'une identité : informations, comptes (avec leurs actions) et contrats. */
async function identityDetail(employeeId) {
  const id = encodeURIComponent(employeeId);
  const [identity, accountTypes, accounts, contractTypes, contracts, assignments, rights, activities, roles, teams] = await Promise.all([
    api('im', 'GET', `/identities/${id}`),
    api('im', 'GET', '/account-types'),
    api('im', 'GET', `/identities/${id}/accounts`),
    api('im', 'GET', '/contract-types'),
    api('im', 'GET', `/identities/${id}/contracts`),
    api('im', 'GET', `/identities/${id}/assignments`),
    api('im', 'GET', `/identities/${id}/rights`),
    api('im', 'GET', '/activities'),
    api('im', 'GET', '/roles'),
    api('im', 'GET', `/identities/${id}/teams`),
  ]);
  const typeByName = new Map(accountTypes.map((t) => [t.name, t]));
  const name = [identity.firstName, identity.lastName].filter(Boolean).join(' ');

  const accountsCard = h('div', { class: 'card' },
    h('h3', {}, tr('Comptes ({count})', { count: accounts.length })),
    table(accountColumns(userAccounts, typeByName, false), accounts, 'Aucun compte pour cette identité.'));
  if (canWrite() && accountTypes.length > 0) accountsCard.append(accountCreator(userAccounts, accountTypes, identity.employeeId));

  const teamsCard = h('div', { class: 'card' },
    h('h3', {}, tr('Équipes ({count})', { count: teams.length })),
    table(
      [
        { label: 'Équipe', cell: (t) => teamLink(t.name), mono: true },
        { label: 'Rôle', cell: (t) => ((t.managers || []).includes(identity.employeeId) ? h('span', { class: 'badge ok' }, 'responsable') : 'membre') },
      ],
      teams,
      'Cette identité n\'appartient à aucune équipe.'));

  const contractsCard = h('div', { class: 'card' },
    h('h3', {}, tr('Contrats ({count})', { count: contracts.length })),
    table(
      [
        { label: 'Type', cell: (c) => c.type },
        { label: 'Début', cell: (c) => c.startDate || '' },
        { label: 'Fin', cell: (c) => c.endDate || '' },
        { label: 'Détails', cell: (c) => metadataCell(c.metadata) },
        {
          label: '',
          cell: (c) =>
            canWrite()
              ? h('button', {
                  type: 'button',
                  class: 'danger',
                  onclick: confirmThen(tr('Supprimer ce contrat {type} ?', { type: c.type }), () =>
                    run(() => api('im', 'DELETE', `/identities/${id}/contracts/${c.id}`), 'Contrat supprimé.')),
                }, 'Supprimer')
              : '',
        },
      ],
      contracts,
      'Aucun contrat pour cette identité.',
    ));
  if (canWrite() && contractTypes.length > 0) contractsCard.append(contractCreator(identity, contractTypes));

  render(
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'secondary', onclick: () => navigate('identities') }, '\u2190 Identités')),
    h('h2', {}, tr('Identité {id}', { id: identity.employeeId })),
    h('p', { class: 'empty' }, [name, identity.email].filter(Boolean).join(' \u00b7 ') || 'Sans nom ni courriel.'),
    accountsCard,
    teamsCard,
    contractsCard,
    rightsCard(identity, contracts, assignments, rights, activities, roles, accountTypes.filter((t) => t.kind === 'USER')),
  );
}

function contractCreator(identity, types) {
  const typeSelect = h('select', { name: 'type', required: true }, types.map((t) => h('option', { value: t.name }, t.name)));
  const metadataHost = h('div');
  let metadata = metadataForm(types[0]);
  metadataHost.replaceChildren(metadata.element);
  typeSelect.addEventListener('change', () => {
    metadata = metadataForm(types.find((t) => t.name === typeSelect.value));
    metadataHost.replaceChildren(metadata.element);
  });
  const form = h('form', {},
    h('div', { class: 'form-grid' },
      h('label', {}, 'Type', typeSelect),
      h('label', {}, 'Début', h('input', { name: 'startDate', type: 'date' })),
      h('label', {}, 'Fin', h('input', { name: 'endDate', type: 'date' }))),
    metadataHost,
    h('button', { type: 'submit' }, 'Ajouter le contrat'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const data = new FormData(form);
    run(() => api('im', 'POST', `/identities/${encodeURIComponent(identity.employeeId)}/contracts`, {
      type: data.get('type'),
      startDate: data.get('startDate') || null,
      endDate: data.get('endDate') || null,
      metadata: metadata.read(),
    }), 'Contrat ajouté.');
  });
  return collapsible('Nouveau contrat', form, false);
}

// --- Vue : types de compte -------------------------------------------------------------------

async function typesView() {
  const [pm, im, contractTypes] = await Promise.all([
    api('pm', 'GET', '/account-types'),
    api('im', 'GET', '/account-types'),
    api('im', 'GET', '/contract-types'),
  ]);
  const fields = (t) => (t.metadata || []).map((m) => `${m.name}:${m.type}${m.required ? '*' : ''}`).join(', ') || '—';
  const columns = [
    { label: 'Nom', cell: (t) => t.name },
    { label: 'Nature', cell: (t) => h('span', { class: `badge ${String(t.kind).toLowerCase()}` }, t.kind) },
    { label: 'Expression régulière', cell: (t) => t.pattern, mono: true },
    { label: 'Annuaire', cell: (t) => t.directory || 'par défaut', mono: true },
    { label: 'Métadonnées', cell: fields },
  ];
  const userColumns = [
    ...columns,
    { label: 'Matricule déduit', cell: (t) => t.identityTemplate || '—', mono: true },
    { label: 'Identifiant généré', cell: (t) => t.identifierTemplate || '—', mono: true },
  ];
  render(
    h('h2', {}, 'Types'),
    h('p', { class: 'empty' }, 'Définis par la configuration du déploiement ; l\'expression régulière relie un compte à son produit ou à son identité.'),
    h('h3', {}, 'Comptes applicatifs (product-manager)'),
    table(columns, pm, 'Aucun type configuré.'),
    h('h3', {}, 'Comptes utilisateurs (identity-manager)'),
    table(userColumns, im, 'Aucun type configuré.'),
    h('h3', {}, 'Contrats (identity-manager)'),
    table([{ label: 'Nom', cell: (t) => t.name }, { label: 'Métadonnées', cell: fields }], contractTypes, 'Aucun type de contrat configuré.'),
  );
}

// --- Vues : rôles et activités (écriture réservée aux administrateurs) -------------------------

/** Les rôles et activités peuvent porter des droits TIER0 : seuls les administrateurs les modifient. */
const isAdmin = () => session.roles.includes('ARC_ADMIN');

const SCOPE_LABELS = {
  TIER0: 'TIER0 \u2014 infrastructure d\'identité',
  TIER1: 'TIER1 \u2014 serveurs et applications',
  TIER2: 'TIER2 \u2014 postes et utilisateurs standard',
};

const pageHead = (title, action) => h('div', { class: 'page-head' }, h('h2', {}, title), action);

/**
 * Éditeur de liste : tableau des éléments déjà ajoutés, bouton « Retirer » par ligne et bouton d'ajout.
 * `pick(list, add)` ouvre le sélecteur d'un nouvel élément et appelle `add(item)` à sa validation.
 */
function itemsEditor({ label, items, columns, addLabel, empty, pick }) {
  const list = [...items];
  const box = h('div', { class: 'items-editor' });
  const draw = () => {
    const remove = {
      label: '',
      cell: (item) => h('button', { type: 'button', class: 'danger', onclick: () => { list.splice(list.indexOf(item), 1); draw(); } }, 'Retirer'),
    };
    box.replaceChildren(
      h('div', { class: 'items-head' },
        h('strong', {}, `${tr(label)} (${list.length})`),
        h('button', { type: 'button', class: 'secondary', onclick: () => pick(list, (item) => { list.push(item); draw(); }) }, addLabel)),
      table([...columns, remove], list, empty));
  };
  draw();
  return { element: box, items: () => [...list] };
}

/** Pied de modale : message d'erreur et boutons ; `fail(message)` affiche l'erreur dans la modale. */
function modalFooter(submitLabel, modalRef) {
  const error = h('p', { class: 'modal-error', role: 'alert', hidden: true });
  const fail = (message) => { error.textContent = tr(message); error.hidden = false; };
  const footer = h('div', {},
    error,
    h('div', { class: 'actions modal-actions' },
      h('button', { type: 'button', class: 'secondary', onclick: () => modalRef().close() }, 'Annuler'),
      h('button', { type: 'submit' }, submitLabel)));
  return { footer, fail, reset: () => { error.hidden = true; } };
}

let datalistSeq = 0;

/** Sélecteur d'habilitation : système en liste déroulante (ou saisie libre), nom avec suggestions. */
function entitlementPicker(known, current, add) {
  const OTHER = '__other__';
  const systems = [...new Set(known.map((e) => e.system))].sort();
  const select = h('select', { name: 'systemChoice' },
    systems.map((s) => h('option', { value: s }, s)),
    h('option', { value: OTHER }, 'Autre système\u2026'));
  const custom = h('input', { name: 'systemCustom', maxlength: '200', placeholder: 'ex. ldap://LDAP01' });
  const customRow = h('label', {}, 'Nom du système', custom);
  const listId = `entitlement-names-${++datalistSeq}`;
  const suggestions = h('datalist', { id: listId });
  const name = h('input', { name: 'name', required: true, list: listId, autocomplete: 'off', maxlength: '200', placeholder: 'Choisir ou saisir un nom' });
  const typed = () => systems.length === 0 || select.value === OTHER;
  const refresh = () => {
    customRow.hidden = !typed();
    custom.required = typed();
    const names = known.filter((e) => e.system === select.value).map((e) => e.name);
    suggestions.replaceChildren(...[...new Set(names)].sort().map((n) => h('option', { value: n })));
  };
  select.addEventListener('change', refresh);
  refresh();
  const form = h('form', {},
    systems.length > 0 && h('label', {}, 'Système', select),
    customRow,
    h('label', {}, 'Nom de l\'habilitation (groupe, profil\u2026)', name, suggestions),
    h('p', { class: 'empty' }, 'Les systèmes et noms proposés sont ceux déjà utilisés par les rôles existants.'));
  const { footer, fail, reset } = modalFooter('Ajouter', () => modal);
  form.append(footer);
  const modal = openModal('Ajouter une habilitation', form);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    reset();
    const item = { system: (typed() ? custom.value : select.value).trim(), name: name.value.trim() };
    if (!item.system || !item.name) return fail('Le système et le nom sont obligatoires.');
    if (current.some((e) => e.system === item.system && e.name === item.name)) return fail('Cette habilitation est déjà dans le rôle.');
    add(item);
    modal.close();
  });
}

/** Modale de création ou de modification (si `existing`) d'un rôle ; `preset` préremplit une création. */
function roleModal(existing, known, userTypes = [], preset) {
  const base = existing || preset;
  const accountType = h('select', { name: 'accountType' },
    h('option', { value: '' }, 'Aucun (précisé à chaque délivrance)'),
    userTypes.map((t) => h('option', { value: t.name, selected: Boolean(existing) && existing.accountType === t.name }, t.directory ? `${t.name} (${t.directory})` : t.name)));
  const lc = (existing && existing.lifecycle) || {};
  const days = (name, value) => h('input', { name, type: 'number', min: '0', max: '3650', step: '1', value: value == null ? '' : String(value), placeholder: 'défaut' });
  const lifecycle = h('div', { class: 'form-grid' },
    h('label', {}, 'Création x jours avant le début', days('createLeadDays', lc.createLeadDays)),
    h('label', {}, 'Activation y jours avant (≤ x, défaut x)', days('enableLeadDays', lc.enableLeadDays)),
    h('label', {}, 'Désactivation a jours après la fin', days('disableDelayDays', lc.disableDelayDays)),
    h('label', {}, 'Suppression b jours après la fin (≥ a)', days('deleteDelayDays', lc.deleteDelayDays)));
  const scope = h('select', { name: 'scope' }, SCOPES.map((s) => h('option', { value: s, selected: s === (base ? base.scope : 'TIER2') }, SCOPE_LABELS[s])));
  const entitlements = itemsEditor({
    label: 'Habilitations',
    items: base ? base.entitlements || [] : [],
    columns: [{ label: 'Système', cell: (e) => e.system, mono: true }, { label: 'Nom', cell: (e) => e.name, mono: true }],
    addLabel: '+ Ajouter une habilitation',
    empty: 'Aucune habilitation : ajoutez-en au moins une pour que le rôle délivre un droit.',
    pick: (list, add) => entitlementPicker(known, list, add),
  });
  const { footer, fail, reset } = modalFooter(existing ? 'Enregistrer' : 'Créer le rôle', () => modal);
  const form = h('form', {},
    h('div', { class: 'form-grid' },
      h('label', {}, 'Nom', h('input', { name: 'name', value: base ? base.name : '', required: true, disabled: Boolean(existing), pattern: '[a-z0-9][a-z0-9._-]*', title: 'minuscules, chiffres, point, tiret et souligné' })),
      h('label', {}, 'Périmètre', scope)),
    h('label', {}, 'Description', h('input', { name: 'description', value: base ? base.description || '' : '' })),
    h('label', {}, 'Compte délivré (type de compte, donc annuaire cible)', accountType),
    h('p', { class: 'empty' }, 'Qui reçoit ce rôle obtient le compte de ce type s\'il ne l\'a pas. Quand plus aucun rôle ne lui donne ce compte, il est désactivé puis supprimé selon la règle ci-dessous (jours calendaires, vide = défaut : x = 0, y = x, b = 0, a = b).'),
    lifecycle,
    entitlements.element,
    footer);
  const modal = openModal(existing ? tr('Modifier le rôle {name}', { name: existing.name }) : 'Nouveau rôle', form);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    reset();
    const data = new FormData(form);
    const body = {
      name: existing ? existing.name : data.get('name').trim(),
      description: data.get('description').trim() || null,
      scope: data.get('scope'),
      entitlements: entitlements.items(),
      accountType: data.get('accountType') || null,
      lifecycle: ['createLeadDays', 'enableLeadDays', 'disableDelayDays', 'deleteDelayDays'].reduce((acc, k) => {
        const v = String(data.get(k) || '').trim();
        acc[k] = v === '' ? null : Number(v);
        return acc;
      }, {}),
    };
    const done = await run(async () => {
      if (existing) await api('im', 'PUT', `/roles/${encodeURIComponent(existing.name)}`, body);
      else await api('im', 'POST', '/roles', body);
    }, existing ? 'Rôle modifié.' : 'Rôle créé.', fail);
    if (done) modal.close();
  });
}

/** Règle de cycle de vie d'un rôle, en clair. */
function lifecycleText(lc) {
  const x = lc && lc.createLeadDays != null ? lc.createLeadDays : 0;
  const y = lc && lc.enableLeadDays != null ? lc.enableLeadDays : x;
  const b = lc && lc.deleteDelayDays != null ? lc.deleteDelayDays : 0;
  const a = lc && lc.disableDelayDays != null ? lc.disableDelayDays : b;
  return tr('création J-{x}, activation J-{y} · désactivation J+{a}, suppression J+{b}', { x, y, a, b });
}

async function rolesView() {
  const [roles, allTypes, groups] = await Promise.all([
    api('im', 'GET', '/roles'),
    api('im', 'GET', '/account-types'),
    api('im', 'GET', '/entitlements').catch(() => []),
  ]);
  const userTypes = allTypes.filter((t) => t.kind === 'USER');
  const known = [...roles.flatMap((r) => r.entitlements || []), ...groups];
  const columns = [
    { label: 'Nom', cell: (r) => r.name, mono: true },
    { label: 'Description', cell: (r) => r.description || '' },
    { label: 'Périmètre', cell: (r) => h('span', { class: `badge tier-${String(r.scope).toLowerCase()}` }, r.scope) },
    { label: 'Compte', cell: (r) => (r.accountType ? h('div', {}, h('span', { class: 'badge' }, r.accountType), h('div', { class: 'empty' }, lifecycleText(r.lifecycle))) : '') },
    { label: 'Habilitations', cell: (r) => h('div', { class: 'chips' }, (r.entitlements || []).map((e) => h('span', { class: 'chip' }, `${e.system} : ${e.name}`))) },
    {
      label: '',
      cell: (r) => isAdmin() && h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'secondary', onclick: () => roleModal(r, known, userTypes) }, 'Modifier'),
        h('button', {
          type: 'button',
          class: 'danger',
          onclick: confirmThen(tr('Supprimer le rôle {name} ?', { name: r.name }), () => run(() => api('im', 'DELETE', `/roles/${encodeURIComponent(r.name)}`), 'Rôle supprimé.')),
        }, 'Supprimer')),
    },
  ];
  render(
    pageHead('Rôles', isAdmin() && h('button', { type: 'button', onclick: () => roleModal(undefined, known, userTypes) }, '+ Nouveau rôle')),
    h('p', { class: 'empty' }, 'Un rôle est un ensemble d\'habilitations avec un périmètre déclaré. Il est délivré à une identité par une activité ou une assignation directe.'),
    table(columns, roles, 'Aucun rôle.'),
  );
}

/** Sélecteur d'une ligne d'activité : rôle et type de compte en listes déroulantes. */
function linePicker(roles, accountTypes, current, add) {
  const role = h('select', { name: 'role', required: true }, roles.map((r) => h('option', { value: r.name }, `${r.name} (${r.scope})`)));
  const accountType = h('select', { name: 'accountType' }, h('option', { value: '' }, 'Celui défini par le rôle'), accountTypes.map((t) => h('option', { value: t.name }, t.name)));
  const form = h('form', {},
    roles.length === 0
      ? h('p', { class: 'empty box' }, 'Aucun rôle disponible : créez d\'abord un rôle.')
      : h('div', { class: 'form-grid' }, h('label', {}, 'Rôle', role), h('label', {}, 'Type de compte', accountType)),
    h('p', { class: 'empty' }, 'Le rôle sera délivré sur le compte de ce type porté par l\'identité.'));
  const { footer, fail, reset } = modalFooter('Ajouter', () => modal);
  form.append(footer);
  const modal = openModal('Ajouter un rôle à l\'activité', form);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    reset();
    if (roles.length === 0) return fail('Aucun rôle disponible.');
    const item = { role: role.value, ...(accountType.value ? { accountType: accountType.value } : {}) };
    if (current.some((l) => l.role === item.role && l.accountType === item.accountType)) return fail('Ce rôle est déjà délivré sur ce type de compte.');
    add(item);
    modal.close();
  });
}

/** Modale de création ou de modification (si `existing`) d'une activité. */
function activityModal(existing, roles, accountTypes) {
  const lines = itemsEditor({
    label: 'Rôles délivrés',
    items: existing ? existing.lines || [] : [],
    columns: [
      { label: 'Rôle', cell: (l) => l.role, mono: true },
      { label: 'Sur le type de compte', cell: (l) => h('span', { class: 'badge' }, l.accountType || 'selon le rôle') },
    ],
    addLabel: '+ Ajouter un rôle',
    empty: 'Aucun rôle : une activité doit délivrer au moins un rôle.',
    pick: (list, add) => linePicker(roles, accountTypes, list, add),
  });
  const { footer, fail, reset } = modalFooter(existing ? 'Enregistrer' : 'Créer l\'activité', () => modal);
  const form = h('form', {},
    h('div', { class: 'form-grid' },
      h('label', {}, 'Nom', h('input', { name: 'name', value: existing ? existing.name : '', required: true, disabled: Boolean(existing), pattern: '[a-z0-9][a-z0-9._-]*', title: 'minuscules, chiffres, point, tiret et souligné' })),
      h('label', {}, 'Description', h('input', { name: 'description', value: existing ? existing.description || '' : '' }))),
    lines.element,
    footer);
  const modal = openModal(existing ? tr('Modifier l\'activité {name}', { name: existing.name }) : 'Nouvelle activité', form);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    reset();
    if (lines.items().length === 0) return fail('Ajoutez au moins un rôle à l\'activité.');
    const data = new FormData(form);
    const body = {
      name: existing ? existing.name : data.get('name').trim(),
      description: data.get('description').trim() || null,
      lines: lines.items(),
    };
    const done = await run(async () => {
      if (existing) await api('im', 'PUT', `/activities/${encodeURIComponent(existing.name)}`, body);
      else await api('im', 'POST', '/activities', body);
    }, existing ? 'Activité modifiée : les droits de ses porteurs sont recalculés.' : 'Activité créée.', fail);
    if (done) modal.close();
  });
}

async function activitiesView() {
  const [activities, roles, accountTypes] = await Promise.all([
    api('im', 'GET', '/activities'),
    api('im', 'GET', '/roles'),
    api('im', 'GET', '/account-types'),
  ]);
  const columns = [
    { label: 'Nom', cell: (a) => a.name, mono: true },
    { label: 'Description', cell: (a) => a.description || '' },
    { label: 'Rôles délivrés', cell: (a) => h('div', { class: 'chips' }, (a.lines || []).map((l) => h('span', { class: 'chip' }, l.accountType ? tr('{role} sur {type}', { role: l.role, type: l.accountType }) : l.role))) },
    {
      label: '',
      cell: (a) => isAdmin() && h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'secondary', onclick: () => activityModal(a, roles, accountTypes) }, 'Modifier'),
        h('button', {
          type: 'button',
          class: 'danger',
          onclick: confirmThen(tr('Supprimer l\'activité {name} ?', { name: a.name }), () => run(() => api('im', 'DELETE', `/activities/${encodeURIComponent(a.name)}`), 'Activité supprimée.')),
        }, 'Supprimer')),
    },
  ];
  render(
    pageHead('Activités', isAdmin() && h('button', { type: 'button', onclick: () => activityModal(undefined, roles, accountTypes) }, '+ Nouvelle activité')),
    h('p', { class: 'empty' }, 'Une activité regroupe les rôles à délivrer, chacun sur un type de compte. Assignée à un contrat, elle donne ces droits pendant la durée du contrat.'),
    table(columns, activities, 'Aucune activité.'),
  );
}

/** Un droit effectif est en attente avant sa date de début, échu après sa date de fin. */
function rightBadge(right) {
  if (startsLater(right)) return h('span', { class: 'badge warn' }, tr('en attente (début {date})', { date: right.startDate }));
  if (right.endDate && right.endDate < today()) return h('span', { class: 'badge' }, tr('échu (fin {date})', { date: right.endDate }));
  if (right.endDate) return h('span', { class: 'badge ok' }, tr('actif jusqu\'au {date}', { date: right.endDate }));
  return h('span', { class: 'badge ok' }, 'actif');
}

/** Carte « Droits » de la fiche identité : assignations liées aux contrats et droits effectifs qui en résultent. */
function rightsCard(identity, contracts, assignments, rights, activities, roles, userTypes) {
  const id = encodeURIComponent(identity.employeeId);
  const contractLabel = (contractId) => {
    const c = contracts.find((x) => x.id === contractId);
    return c ? `${c.type} (${c.startDate || '…'} \u2192 ${c.endDate || '…'})` : `#${contractId}`;
  };
  const card = h('div', { class: 'card' },
    h('h3', {}, tr('Assignations ({count})', { count: assignments.length })),
    table(
      [
        { label: 'Contrat', cell: (a) => contractLabel(a.contractId) },
        { label: 'Délivre', cell: (a) => (a.source === 'ACTIVITY' ? tr('activité {name}', { name: a.activity }) : tr('rôle {role} sur {type}', { role: a.role, type: a.accountType })) },
        { label: 'Motif', cell: (a) => a.reason || '' },
        { label: 'Début', cell: (a) => a.startDate || '' },
        { label: 'Fin', cell: (a) => a.endDate || '' },
        {
          label: '',
          cell: (a) => canWrite() && h('div', { class: 'actions' },
            h('button', { type: 'button', class: 'secondary', onclick: () => datesEditor('im', `/identities/${id}/assignments/${a.id}`, 'Dates de l\'assignation', a) }, 'Dates'),
            h('button', {
              type: 'button',
              class: 'danger',
              onclick: confirmThen('Retirer cette assignation ? Les droits qu\'elle justifiait seuls seront retirés.', () =>
                run(() => api('im', 'DELETE', `/identities/${id}/assignments/${a.id}`), 'Assignation retirée.')),
            }, 'Retirer')),
        },
      ],
      assignments,
      'Aucune assignation.',
    ),
    h('h3', {}, tr('Droits effectifs ({count})', { count: rights.length })),
    h('p', { class: 'empty' }, 'Calculés sur tous les contrats : les périodes qui se chevauchent ou se suivent sont cumulées ; les droits d\'un contrat terminé sont retirés, ceux d\'un contrat à venir sont programmés.'),
    table(
      [
        { label: 'Rôle', cell: (r) => r.role, mono: true },
        { label: 'Compte', cell: (r) => `${r.account} (${r.accountType})`, mono: true },
        { label: 'Début', cell: (r) => r.startDate || '' },
        { label: 'Fin', cell: (r) => r.endDate || '' },
        { label: 'État', cell: rightBadge },
      ],
      rights,
      'Aucun droit effectif.',
    ));
  if (canWrite() && contracts.length > 0) card.append(assignmentCreator(identity, contracts, activities, roles, userTypes));
  return card;
}

function assignmentCreator(identity, contracts, activities, roles, userTypes) {
  const contract = h('select', { name: 'contractId', required: true },
    contracts.map((c) => h('option', { value: c.id }, `${c.type} (${c.startDate || '…'} \u2192 ${c.endDate || '…'})`)));
  const mode = h('select', { name: 'mode' },
    h('option', { value: 'activity' }, 'Une activité'),
    h('option', { value: 'role' }, 'Un rôle (exception, motif obligatoire)'));
  const activity = h('select', { name: 'activity' }, activities.map((a) => h('option', { value: a.name }, a.name)));
  const role = h('select', { name: 'role' }, roles.map((r) => h('option', { value: r.name }, `${r.name} (${r.scope})`)));
  const accountType = h('select', { name: 'accountType' },
    h('option', { value: '' }, 'Celui défini par le rôle'),
    userTypes.map((t) => h('option', { value: t.name }, t.name)));
  const reason = h('input', { name: 'reason', maxlength: '500' });
  const activityRow = h('label', {}, 'Activité', activity);
  const roleRows = h('div', { class: 'form-grid' },
    h('label', {}, 'Rôle', role), h('label', {}, 'Type de compte', accountType), h('label', {}, 'Motif', reason));
  const dates = datesFields();
  const refresh = () => {
    const direct = mode.value === 'role';
    activityRow.hidden = direct;
    roleRows.hidden = !direct;
    reason.required = direct;
  };
  mode.addEventListener('change', refresh);
  refresh();
  const form = h('form', {},
    h('div', { class: 'form-grid' }, h('label', {}, 'Contrat', contract), h('label', {}, 'Assigner', mode)),
    activityRow,
    roleRows,
    h('p', { class: 'empty' }, 'Les dates, facultatives, bornent l\'assignation à l\'intérieur du contrat.'),
    dates.element,
    h('button', { type: 'submit' }, 'Assigner'));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    run(async () => {
      const body = { contractId: Number(contract.value), ...dates.read() };
      if (mode.value === 'role') Object.assign(body, { role: role.value, reason: reason.value.trim(), ...(accountType.value ? { accountType: accountType.value } : {}) });
      else Object.assign(body, { activity: activity.value });
      await api('im', 'POST', `/identities/${encodeURIComponent(identity.employeeId)}/assignments`, body);
    }, 'Assignation créée : les droits sont planifiés.');
  });
  return collapsible('Nouvelle assignation', form, false);
}

// --- Navigation ------------------------------------------------------------------------------

/** Thématiques du menu et de l'accueil. `primary` : domaine principal ; `soon` : pas encore disponible. */
const GROUPS = [
  { id: 'people', label: 'Collaborateurs', description: 'Identités, contrats et comptes des personnes.', primary: true },
  { id: 'products', label: 'Produits', description: 'Applications, leurs responsables et leurs comptes applicatifs.', primary: true },
  { id: 'organization', label: 'Organisation', description: 'Équipes, responsables et membres.', primary: true },
  { id: 'access', label: 'Habilitations', description: 'Rôles et activités qui délivrent les droits, et écarts constatés dans les annuaires.' },
  { id: 'settings', label: 'Configuration', description: 'Annuaires cibles, types de comptes et de contrats.' },
  { id: 'help', label: 'Aide', description: 'Un guide par profil, tiré de la documentation, et le vocabulaire.', help: true },
];

/** Guide d'un profil : parcours pas à pas, avec des liens vers les espaces auxquels l'utilisateur a accès. */
function guidePanel(guide, mine) {
  const views = visibleViews();
  const step = (item) => {
    const { text, view } = typeof item === 'string' ? { text: item } : item;
    const target = view && views.find((v) => v.id === view);
    return h('li', {}, text,
      target ? [' ', h('a', { class: 'step-link', href: `#${target.id}`, onclick: (event) => { event.preventDefault(); navigate(target.id); } }, tr('Ouvrir {label}', { label: tr(target.label) }))] : null);
  };
  return [
    h('p', { class: 'lead' }, guide.summary),
    guide.planned ? h('p', { class: 'notice', role: 'note' }, h('strong', {}, 'À venir. '), "Ce profil est conçu mais pas encore disponible dans la console : ce guide décrit le fonctionnement prévu (document 15, § 5.3 et 5.4).") : null,
    mine ? null : h('p', { class: 'empty' }, 'Ce guide décrit un autre profil que le vôtre : certains espaces cités ne vous sont pas accessibles.'),
    h('section', { class: 'card' }, h('h3', {}, 'Ce que vous pouvez faire'), h('ul', { class: 'guide-list' }, guide.can.map((item) => h('li', {}, item)))),
    guide.journeys.map((journey) => h('section', { class: 'card' }, h('h3', {}, journey.title), h('ol', { class: 'guide-steps' }, journey.steps.map(step)))),
    h('section', { class: 'card' }, h('h3', {}, 'Bon à savoir'), h('ul', { class: 'guide-list' }, guide.good.map((item) => h('li', {}, item)))),
  ];
}

function guideView() {
  const mineIds = GUIDES.filter((g) => session.roles.includes(g.role)).map((g) => g.id);
  let selected = mineIds[0] || GUIDES[0].id;
  const tabs = h('div', { role: 'tablist', class: 'guide-tabs', 'aria-label': 'Guides par profil' });
  const panel = h('div', { role: 'tabpanel', class: 'guide-panel', id: 'guide-panel', tabindex: '0' });

  const draw = () => {
    const guide = GUIDES.find((g) => g.id === selected);
    for (const tab of tabs.children) {
      const active = tab.dataset.guide === selected;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    panel.setAttribute('aria-labelledby', `guide-tab-${selected}`);
    panel.replaceChildren(...guidePanel(guide, mineIds.includes(selected)).flat(Infinity).filter(Boolean));
  };
  const choose = (id, focus) => {
    selected = id;
    draw();
    if (focus) tabs.querySelector(`[data-guide="${id}"]`).focus();
  };

  tabs.append(...GUIDES.map((guide, index) => h('button', {
    type: 'button',
    role: 'tab',
    class: 'secondary',
    id: `guide-tab-${guide.id}`,
    'data-guide': guide.id,
    'aria-controls': 'guide-panel',
    onclick: () => choose(guide.id, false),
    onkeydown: (event) => {
      const last = GUIDES.length - 1;
      const moves = { ArrowRight: (index + 1) % GUIDES.length, ArrowLeft: (index + last) % GUIDES.length, Home: 0, End: last };
      if (!(event.key in moves)) return;
      event.preventDefault();
      choose(GUIDES[moves[event.key]].id, true);
    },
  }, guide.label, mineIds.includes(guide.id) ? h('span', { class: 'badge ok' }, 'Votre profil') : null, guide.planned ? h('span', { class: 'badge warn' }, 'À venir') : null)));

  const glossary = h('details', { class: 'fold card' },
    h('summary', {}, 'Vocabulaire'),
    h('dl', { class: 'glossary' }, GLOSSARY.map(([term, meaning]) => [h('dt', {}, term), h('dd', {}, meaning)])));

  render(h('h2', {}, 'Guides'), tabs, panel, glossary);
  draw();
}

// --- Vue : annuaires cibles ------------------------------------------------------------------

const DIRECTORY_TYPES = { AD: 'Active Directory', LDAP: 'LDAP', SCIM: 'SCIM', OTHER: 'Autre' };

/** Libellé d'un annuaire pour une liste de choix. */
function directoryLabel(directory) {
  const name = directory.label ? `${directory.label} (${directory.id})` : directory.id;
  return directory.primary ? `${name} \u2014 ${tr('par d\u00e9faut')}` : name;
}

async function directoriesView() {
  const [im, pm] = await Promise.all([api('im', 'GET', '/directories'), api('pm', 'GET', '/directories')]);
  const columns = [
    { label: 'Identifiant', cell: (d) => d.id, mono: true },
    { label: 'Libell\u00e9', cell: (d) => d.label || '\u2014' },
    { label: 'Type', cell: (d) => h('span', { class: 'badge' }, DIRECTORY_TYPES[d.type] || d.type) },
    { label: 'Par d\u00e9faut', cell: (d) => (d.primary ? h('span', { class: 'badge ok' }, 'oui') : '') },
  ];
  render(
    h('h2', {}, 'Annuaires'),
    h('p', { class: 'empty' }, 'Les annuaires cibles re\u00e7oivent les ordres d\'approvisionnement. Ils sont d\u00e9finis par la configuration du d\u00e9ploiement ; un type de compte (ou un profil) en d\u00e9signe un, sinon l\'annuaire par d\u00e9faut est utilis\u00e9.'),
    h('h3', {}, 'Comptes utilisateurs (identity-manager)'),
    table(columns, im, 'Aucun annuaire configur\u00e9.'),
    h('h3', {}, 'Comptes et profils applicatifs (product-manager)'),
    table(columns, pm, 'Aucun annuaire configur\u00e9.'));
}

// --- Vue : équipes ---------------------------------------------------------------------------

const personName = (identity) => [identity.firstName, identity.lastName].filter(Boolean).join(' ');

/** Lien vers la fiche d'une équipe. */
function teamLink(name) {
  return h('button', { type: 'button', class: 'link', onclick: () => openTeam(name) }, name);
}

function goToTeam(name) {
  currentView = async () => {
    try {
      await teamDetail(name);
    } catch (error) {
      if (session) {
        render();
        show(error.message);
      }
    }
  };
  setActiveNav('teams');
}

function openTeam(name) {
  goToTeam(name);
  clearMessage();
  render(loading());
  return currentView();
}

async function teamsView() {
  const teams = (await api('im', 'GET', '/teams')).sort((a, b) => a.name.localeCompare(b.name));
  const nodes = [
    h('h2', {}, '\u00c9quipes'),
    h('p', { class: 'empty' }, 'Une \u00e9quipe regroupe des collaborateurs ; ses responsables sont d\u00e9sign\u00e9s parmi les identit\u00e9s. Une \u00e9quipe peut d\u00e9pendre d\'une autre.'),
    table(
      [
        { label: '\u00c9quipe', cell: (t) => teamLink(t.name), mono: true },
        { label: 'Description', cell: (t) => t.description || '' },
        { label: 'Rattach\u00e9e \u00e0', cell: (t) => (t.parent ? teamLink(t.parent) : '\u2014') },
        { label: 'Responsables', cell: (t) => String((t.managers || []).length) },
        { label: 'Membres', cell: (t) => String((t.members || []).length) },
        {
          label: '',
          cell: (t) => h('div', { class: 'actions' },
            h('button', { type: 'button', class: 'secondary', onclick: () => openTeam(t.name) }, 'D\u00e9tail'),
            isAdmin() && h('button', {
              type: 'button',
              class: 'danger',
              onclick: confirmThen(tr('Supprimer l\'équipe {name} ?', { name: t.name }), () =>
                run(() => api('im', 'DELETE', `/teams/${encodeURIComponent(t.name)}`), '\u00c9quipe supprim\u00e9e.')),
            }, 'Supprimer')),
        },
      ],
      teams,
      'Aucune \u00e9quipe.'),
  ];
  if (isAdmin()) {
    const parent = h('select', { name: 'parent' }, h('option', { value: '' }, 'Aucune'), teams.map((t) => h('option', { value: t.name }, t.name)));
    const form = h('form', {},
      h('div', { class: 'form-grid' },
        h('label', {}, 'Nom (minuscules, chiffres, . _ -)', h('input', { name: 'name', required: true, pattern: '[a-z0-9][a-z0-9._-]{0,99}' })),
        h('label', {}, 'Description', h('input', { name: 'description', maxlength: '500' })),
        h('label', {}, 'Rattach\u00e9e \u00e0', parent)),
      h('button', { type: 'submit' }, 'Cr\u00e9er'));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(form);
      run(async () => {
        const created = await api('im', 'POST', '/teams', {
          name: data.get('name').trim(),
          description: data.get('description').trim(),
          parent: data.get('parent') || null,
        });
        goToTeam(created.name);
        show(tr('Équipe créée : {name}. Ajoutez-lui des responsables et des membres.', { name: created.name }), 'ok');
      });
    });
    nodes.push(collapsible('Nouvelle \u00e9quipe', form));
  }
  render(...nodes);
}

/** Fiche d'une équipe : informations, sous-équipes, responsables et membres. */
async function teamDetail(name) {
  const base = `/teams/${encodeURIComponent(name)}`;
  const [team, teams, identities] = await Promise.all([
    api('im', 'GET', base),
    api('im', 'GET', '/teams'),
    api('im', 'GET', '/identities'),
  ]);
  const byId = new Map(identities.map((i) => [i.employeeId, i]));

  const peopleCard = (title, kind, ids) => {
    const card = h('div', { class: 'card' },
      h('h3', {}, `${tr(title)} (${ids.length})`),
      table(
        [
          { label: 'Matricule', cell: (id) => identityLink(id), mono: true },
          { label: 'Nom', cell: (id) => (byId.has(id) ? personName(byId.get(id)) : '') },
          {
            label: '',
            cell: (id) => isAdmin() && h('button', {
              type: 'button',
              class: 'danger',
              onclick: () => run(() => api('im', 'DELETE', `${base}/${kind}/${encodeURIComponent(id)}`), 'Retir\u00e9.'),
            }, 'Retirer'),
          },
        ],
        ids,
        'Aucun.'));
    if (isAdmin()) {
      const candidates = identities.filter((i) => !ids.includes(i.employeeId));
      const select = h('select', { name: 'who', 'aria-label': tr('Ajouter parmi : {title}', { title: tr(title) }) },
        candidates.map((i) => h('option', { value: i.employeeId }, `${i.employeeId} \u2014 ${personName(i)}`)));
      card.append(h('div', { class: 'toolbar' }, select,
        h('button', {
          type: 'button',
          disabled: candidates.length === 0,
          onclick: () => run(() => api('im', 'PUT', `${base}/${kind}/${encodeURIComponent(select.value)}`), 'Ajout\u00e9.'),
        }, 'Ajouter')));
    }
    return card;
  };

  const children = teams.filter((t) => t.parent === team.name);
  const nodes = [
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'secondary', onclick: () => navigate('teams') }, '\u2190 \u00c9quipes')),
    h('h2', {}, tr('Équipe {name}', { name: team.name })),
    h('p', { class: 'empty' }, [team.description, team.parent ? tr('rattachée à {name}', { name: team.parent }) : null].filter(Boolean).join(' \u00b7 ') || 'Sans description.'),
  ];
  if (children.length > 0) {
    nodes.push(h('div', { class: 'card' }, h('h3', {}, tr('Sous-équipes ({count})', { count: children.length })),
      h('div', { class: 'chips' }, children.map((c) => h('span', { class: 'chip' }, teamLink(c.name))))));
  }
  nodes.push(peopleCard('Responsables', 'managers', team.managers || []), peopleCard('Membres', 'members', team.members || []));
  if (isAdmin()) {
    const parent = h('select', { name: 'parent' }, h('option', { value: '' }, 'Aucune'),
      teams.filter((t) => t.name !== team.name).map((t) => h('option', { value: t.name, selected: t.name === team.parent }, t.name)));
    const form = h('form', {},
      h('div', { class: 'form-grid' },
        h('label', {}, 'Description', h('input', { name: 'description', value: team.description || '', maxlength: '500' })),
        h('label', {}, 'Rattach\u00e9e \u00e0', parent)),
      h('button', { type: 'submit' }, 'Enregistrer'));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const data = new FormData(form);
      run(() => api('im', 'PUT', base, {
        name: team.name,
        description: data.get('description').trim(),
        parent: data.get('parent') || null,
      }), '\u00c9quipe mise \u00e0 jour.');
    });
    nodes.push(collapsible('Modifier l\'\u00e9quipe', form, true));
  }
  render(...nodes);
}


/** Page d'accueil : un accès par thématique, avec les volumétries, limité à ce que l'utilisateur peut consulter. */
function homeView() {
  const views = visibleViews();
  const counters = [];

  /** Lien vers une vue, avec un compteur rempli de façon asynchrone (« — » si la lecture échoue). */
  const entry = (view) => {
    const counter = h('span', { class: 'count', 'aria-live': 'polite' }, view.count ? '…' : '');
    if (view.count) counters.push({ counter, load: view.count, unit: view.unit });
    const items = [h('a', { href: `#${view.id}`, onclick: (event) => { event.preventDefault(); navigate(view.id); } },
      h('span', { class: 'entry-label' }, view.label), counter)];
    if (view.pending) {
      const pending = h('a', { class: 'pending', href: `#${view.id}`, hidden: true, onclick: (event) => {
        event.preventDefault();
        view.pending.open();
        navigate(view.id);
      } });
      counters.push({ pending, load: view.pending.count, text: view.pending.label });
      items.push(pending);
    }
    return h('li', {}, items);
  };

  const tile = (group) => {
    const entries = views.filter((v) => v.group === group.id);
    if (entries.length === 0) return null;
    const titleId = `tile-${group.id}`;
    return h('section', { class: `tile${group.primary ? ' primary' : ''}${group.soon ? ' soon' : ''}`, 'aria-labelledby': titleId },
      h('h3', { id: titleId }, group.label, group.soon ? h('span', { class: 'badge warn' }, 'Bientôt') : null),
      h('p', {}, group.description),
      h('ul', {}, entries.map(entry)));
  };
  const section = (title, groups) => {
    const tiles = groups.map(tile).filter(Boolean);
    return tiles.length === 0 ? null : [h('h3', { class: 'section-title' }, title), h('div', { class: 'tiles' }, tiles)];
  };
  const domains = section('Domaines', GROUPS.filter((g) => g.primary));
  const admin = section('Administration', GROUPS.filter((g) => !g.primary && !g.help));
  const help = section('Aide', GROUPS.filter((g) => g.help));
  render(
    h('h2', {}, 'Accueil'),
    h('p', { class: 'lead' }, tr('Bonjour {user}. Choisissez un domaine pour commencer.', { user: session.user })),
    domains || admin
      ? [domains, admin, help]
      : h('p', { class: 'empty box' }, 'Aucun accès : votre compte n\'a pas de rôle sur les produits.'));

  for (const { counter, pending, load, text } of counters) {
    load().then((total) => {
      if (counter) counter.textContent = String(total);
      else if (total > 0) {
        pending.textContent = `${total} ${tr(text)}`;
        pending.hidden = false;
      }
    }, () => {
      if (counter) counter.textContent = '—';
    });
  }
}

/** Écarts entre l'annuaire et ARC : modifications faites hors de la plateforme (groupes, appartenances). */
const DRIFT_KINDS = {
  UNMANAGED_ENTITLEMENT: 'Groupe créé hors ARC',
  DELETED_ENTITLEMENT: 'Groupe supprimé hors ARC',
  UNJUSTIFIED_MEMBERSHIP: 'Appartenance non justifiée',
  REMOVED_MEMBERSHIP: 'Appartenance retirée hors ARC',
};

/** Nom de rôle proposé pour un groupe : minuscules, chiffres, point, tiret et souligné. */
const roleNameFor = (group) => String(group).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^[^a-z0-9]+/, '');

/** Ouvre la création d'un rôle délivrant le groupe `entitlement` ({ system, name }), avec le profil comme base. */
async function createRoleFrom(entitlement, description, scope) {
  const [roles, allTypes, groups] = await Promise.all([
    api('im', 'GET', '/roles'),
    api('im', 'GET', '/account-types'),
    api('im', 'GET', '/entitlements').catch(() => []),
  ]);
  const known = [...roles.flatMap((r) => r.entitlements || []), ...groups];
  roleModal(undefined, known, allTypes.filter((t) => t.kind === 'USER'), {
    name: roleNameFor(entitlement.name),
    description: description || '',
    scope: scope || 'TIER2',
    entitlements: [{ system: entitlement.system, name: entitlement.name }],
  });
}

/**
 * Traite un groupe orphelin : rattaché à un produit (il devient un profil « adopté » du produit, sans ordre de
 * création) ou déclaré transverse (entité de l'entreprise sans produit). Option : créer ensuite un rôle (administrateur).
 */
async function treatModal(drift) {
  let products;
  try {
    products = await api('pm', 'GET', '/products');
  } catch (error) {
    if (session) show(error.message);
    return;
  }
  const kind = h('select', { name: 'kind' },
    h('option', { value: 'PRODUCT' }, 'Rattacher à un produit (il devient un profil du produit)'),
    h('option', { value: 'TRANSVERSAL' }, 'Entité transverse de l\'entreprise (sans produit)'));
  const product = h('select', { name: 'product' }, products.map((p) => h('option', { value: p.name }, p.name)));
  const scope = h('select', { name: 'scope' }, SCOPES.map((s) => h('option', { value: s, selected: s === 'TIER2' }, SCOPE_LABELS[s])));
  const productFields = h('div', { class: 'form-grid' },
    h('label', {}, 'Produit', product),
    h('label', {}, 'Périmètre du profil', scope));
  const description = h('input', { name: 'description', maxlength: '500' });
  const withRole = h('input', { type: 'checkbox', name: 'withRole' });
  const refresh = () => { productFields.hidden = kind.value !== 'PRODUCT'; };
  kind.addEventListener('change', refresh);
  refresh();
  const { footer, fail, reset } = modalFooter('Traiter', () => modal);
  const form = h('form', {},
    h('p', {}, tr('Groupe {name} sur {system}.', { name: drift.entitlement, system: drift.system })),
    h('label', {}, 'Traitement', kind),
    products.length === 0 && h('p', { class: 'empty' }, 'Aucun produit : créez d\'abord un produit pour y rattacher ce groupe.'),
    productFields,
    h('label', {}, 'Description', description),
    h('p', { class: 'empty' }, 'Rattaché à un produit, le groupe est conservé tel quel dans l\'annuaire : aucun ordre de création n\'est émis et sa suppression du profil ne le supprime pas. Il consomme le quota de groupes du produit.'),
    isAdmin() && h('label', { class: 'check' }, withRole, ' ', tr('Créer ensuite un rôle délivrant ce groupe')),
    footer);
  const modal = openModal('Traiter un groupe orphelin', form);
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    reset();
    const treatment = kind.value;
    if (treatment === 'PRODUCT' && !product.value) return fail('Choisissez un produit.');
    const done = await run(async () => {
      if (treatment === 'PRODUCT') {
        await api('pm', 'POST', `/products/${encodeURIComponent(product.value)}/profiles/adopt`, {
          name: drift.entitlement,
          description: description.value.trim(),
          scope: scope.value,
          directory: drift.system,
        });
      }
      await api('im', 'PUT', '/entitlements/treatment', {
        system: drift.system,
        name: drift.entitlement,
        treatment,
        ...(treatment === 'PRODUCT' ? { product: product.value } : {}),
      });
    }, treatment === 'PRODUCT' ? 'Groupe rattaché au produit.' : 'Groupe déclaré transverse.', fail);
    if (!done) return;
    modal.close();
    if (isAdmin() && withRole.checked) {
      await createRoleFrom({ system: drift.system, name: drift.entitlement }, description.value.trim(), treatment === 'PRODUCT' ? scope.value : 'TIER2');
    }
  });
}

/** Groupes déjà traités : rattachés à un produit ou transverses ; on peut en tirer un rôle ou annuler le traitement. */
function treatedPanel(groups) {
  const columns = [
    { label: 'Système', cell: (g) => g.system, mono: true },
    { label: 'Groupe', cell: (g) => g.name, mono: true },
    { label: 'Traitement', cell: (g) => h('span', { class: 'badge' }, g.treatment === 'PRODUCT' ? tr('Produit {product}', { product: g.product }) : tr('Transverse')) },
    { label: 'Traité le', cell: (g) => String(g.treatedAt || '').slice(0, 16).replace('T', ' ') },
    {
      label: '',
      cell: (g) => h('div', { class: 'actions' },
        isAdmin() && h('button', { type: 'button', class: 'secondary', onclick: () => createRoleFrom({ system: g.system, name: g.name }, '', 'TIER2') }, 'Créer un rôle'),
        canWrite() && h('button', {
          type: 'button',
          class: 'danger',
          onclick: confirmThen(
            tr('Annuler le traitement du groupe {name} ? Il redevient un écart. Le profil créé sur le produit n\'est pas supprimé.', { name: g.name }),
            () => run(() => api('im', 'DELETE', `/entitlements/treatment?system=${encodeURIComponent(g.system)}&name=${encodeURIComponent(g.name)}`), 'Traitement annulé.')),
        }, 'Annuler le traitement')),
    },
  ];
  return [h('h3', {}, 'Groupes traités'), table(columns, groups, 'Aucun groupe traité.')];
}

async function driftsView() {
  const [drifts, entitlements] = await Promise.all([
    api('im', 'GET', '/drifts'),
    api('im', 'GET', '/entitlements').catch(() => []),
  ]);
  const columns = [
    { label: 'Écart', cell: (d) => h('span', { class: 'badge warn' }, tr(DRIFT_KINDS[d.kind] || d.kind)) },
    { label: 'Système', cell: (d) => d.system || '\u2014', mono: true },
    { label: 'Groupe', cell: (d) => d.entitlement, mono: true },
    { label: 'Membre', cell: (d) => d.account || d.member || '\u2014', mono: true },
    { label: 'Identité', cell: (d) => (d.employeeId ? identityLink(d.employeeId) : '\u2014') },
    { label: 'Rôles', cell: (d) => (d.roles && d.roles.length ? h('div', { class: 'chips' }, d.roles.map((r) => h('span', { class: 'chip' }, r))) : '\u2014') },
    { label: 'Origine', cell: (d) => (d.origin ? h('span', { class: 'badge' }, d.origin) : tr('inconnue')) },
    { label: 'Détecté', cell: (d) => String(d.detectedAt || '').slice(0, 16).replace('T', ' ') },
    {
      label: '',
      cell: (d) => d.kind === 'UNMANAGED_ENTITLEMENT' && canWrite() && h('button', { type: 'button', onclick: () => treatModal(d) }, 'Traiter'),
    },
  ];
  const treated = entitlements.filter((g) => g.treatment);
  render(
    h('h2', {}, 'Écarts'),
    h('p', { class: 'lead' }, 'Modifications faites directement dans l\'annuaire, sans passer par ARC. Les écritures d\'ARC et les rattrapages ne sont pas des écarts.'),
    h('p', { class: 'empty' }, 'Un groupe créé hors ARC se traite : rattachez-le à un produit (il devient un profil) ou déclarez-le transverse, puis créez au besoin un rôle à partir de lui.'),
    table(columns, drifts, 'Aucun écart constaté.'),
    treated.length > 0 && treatedPanel(treated));
}

const countOf = (service, path) => async () => (await api(service, 'GET', path)).length;
const sumOf = (...counts) => async () => (await Promise.all(counts.map((count) => count()))).reduce((a, b) => a + b, 0);

/** Comptes non corrélés : le lien d'accueil pré-régle le filtre de la vue des comptes. */
const uncorrelated = (service) => ({
  label: 'compte(s) non corrélé(s)',
  count: countOf(service, '/accounts?uncorrelated=true'),
  open: () => { accountsView.filters[service].uncorrelated = true; },
});

const VIEWS = [
  { id: 'home', label: 'Accueil', render: homeView, visible: () => true },
  { id: 'identities', group: 'people', label: 'Identités', render: identitiesView, visible: canReadAll, count: countOf('im', '/identities') },
  { id: 'user-accounts', group: 'people', label: 'Comptes utilisateurs', render: accountsView(userAccounts), visible: canReadAll, count: countOf('im', '/accounts'), pending: uncorrelated('im') },
  { id: 'products', group: 'products', label: 'Catalogue', render: productsView, visible: () => canReadAll() || ownedProducts().length > 0, count: countOf('pm', '/products') },
  { id: 'service-accounts', group: 'products', label: 'Comptes applicatifs', render: accountsView(serviceAccounts), visible: () => canReadAll() || ownedProducts().length > 0, count: countOf('pm', '/accounts'), pending: uncorrelated('pm') },
  { id: 'quotas', group: 'products', label: 'Quotas', render: quotasView, visible: () => canReadAll() || ownedProducts().length > 0, count: countOf('pm', '/quota-requests?status=PENDING'), pending: { label: 'information(s) de quota', count: countOf('pm', '/quota-notifications?unread=true'), open: () => {} } },
  { id: 'teams', group: 'organization', label: 'Équipes', render: teamsView, visible: canReadAll, count: countOf('im', '/teams') },
  { id: 'roles', group: 'access', label: 'Rôles', render: rolesView, visible: canReadAll, count: countOf('im', '/roles') },
  { id: 'activities', group: 'access', label: 'Activités', render: activitiesView, visible: canReadAll, count: countOf('im', '/activities') },
  { id: 'drifts', group: 'access', label: 'Écarts', render: driftsView, visible: canReadAll, count: countOf('im', '/drifts') },
  { id: 'directories', group: 'settings', label: 'Annuaires', render: directoriesView, visible: canReadAll, count: countOf('im', '/directories') },
  { id: 'types', group: 'settings', label: 'Types', render: typesView, visible: canReadAll, count: sumOf(countOf('pm', '/account-types'), countOf('im', '/account-types'), countOf('im', '/contract-types')) },
  { id: 'guide', group: 'help', label: 'Guides', render: guideView, visible: () => true },
];

/** Vues accessibles : un responsable de produits n'a pas accès à identity-manager. */
const visibleViews = () => VIEWS.filter((v) => v.visible());

function loading() {
  return h('p', { class: 'empty' }, 'Chargement\u2026');
}

/** Met en évidence l'entrée de menu `id` et l'inscrit dans l'adresse. */
function setActiveNav(id) {
  for (const button of nav.querySelectorAll('button')) {
    if (button.dataset.view === id) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (window.location.hash !== `#${id}`) history.replaceState(null, '', `#${id}`);
}

async function navigate(id) {
  const views = visibleViews();
  const view = views.find((v) => v.id === id) || views[0];
  if (!view) {
    render(h('p', { class: 'empty box' }, 'Aucun accès : votre compte n\'a pas de rôle sur les produits.'));
    return;
  }
  currentView = async () => {
    try {
      await view.render();
    } catch (error) {
      if (session) {
        render();
        show(error.message);
      }
    }
  };
  setActiveNav(view.id);
  clearMessage();
  render(loading());
  await currentView();
}

function showApp() {
  topbar.hidden = false;
  document.getElementById('whoami').textContent = session.user;
  document.getElementById('roles').textContent = accessLabel();
  document.getElementById('avatar').textContent = String(session.user).charAt(0);
  const views = visibleViews();
  const navButton = (v) => h('button', { type: 'button', 'data-view': v.id, onclick: () => navigate(v.id) }, v.label);
  nav.replaceChildren(
    ...views.filter((v) => !v.group).map(navButton),
    ...GROUPS.map((group) => {
      const entries = views.filter((v) => v.group === group.id);
      if (entries.length === 0) return null;
      return h('div', { class: 'nav-group', role: 'group', 'aria-labelledby': `nav-${group.id}` },
        h('p', { class: 'nav-title', id: `nav-${group.id}` }, group.label),
        entries.map(navButton));
    }));
  navigate(window.location.hash.slice(1));
}

function showLogin() {
  topbar.hidden = true;
  const form = h('form', { id: 'login', class: 'card', autocomplete: 'on' },
    h('div', { class: 'login-brand' },
      h('img', { class: 'logo', src: '/logo.svg', alt: '', width: 36, height: 36, 'aria-hidden': 'true' }),
      h('div', {}, h('h2', {}, 'ARCKIT'), h('p', {}, 'Connectez-vous pour continuer'))),
    h('label', {}, 'Identifiant', h('input', { name: 'username', type: 'text', autocomplete: 'username', required: true })),
    h('label', {}, 'Mot de passe', h('input', { name: 'password', type: 'password', autocomplete: 'current-password', required: true })),
    h('button', { type: 'submit' }, 'Se connecter'),
    h('button', { type: 'button', class: 'secondary theme-toggle', 'data-theme-toggle': '', 'aria-pressed': String(document.documentElement.dataset.theme === 'cyber') }, 'Mode cyber'),
    languageToggle('secondary lang-toggle'));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    clearMessage();
    const data = new FormData(form);
    try {
      await login(data.get('username').trim(), data.get('password'));
      showApp();
    } catch (error) {
      show(error.message);
    }
  });
  render(form);
}

document.getElementById('logout').addEventListener('click', () => logout());

session = loadSession();
if (session) showApp();
else showLogin();
