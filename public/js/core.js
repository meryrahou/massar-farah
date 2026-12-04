/* MASSAR — core runtime: state, i18n, API, UI utilities, routing, header. */
'use strict';

const S = {
  lang: 'ar',
  me: null,            // { user, perms, institution, subscription, unit }
  config: null,        // public config (prices, payment, demo, vapid)
  view: null,
  bell: null,
};

// ---------------------------------------------------------------- i18n
function t(key, params) {
  const dict = I18N[S.lang] || I18N.ar;
  let s = dict[key];
  if (s === undefined) s = I18N.ar[key];
  if (s === undefined) return key;
  if (typeof s !== 'string') return s;
  if (params) s = s.replace(/\{(\w+)\}/g, (_, k) => (params[k] !== undefined && params[k] !== null ? params[k] : ''));
  return s;
}
function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
const can = p => !!S.me?.perms?.includes(p);
const subActive = () => !!S.me?.subscription?.active;
const isSuper = () => S.me?.user?.role === 'superadmin';
const fmtNum = n => Number(n || 0).toLocaleString(S.lang === 'ar' ? 'ar-DZ' : S.lang === 'fr' ? 'fr-FR' : 'en-US');
const fmtMoney = n => `${Number(n || 0).toLocaleString('fr-FR')} ${S.lang === 'ar' ? 'دج' : 'DA'}`;
/** A {ar, fr, en} text in the interface language. */
const loc = obj => (obj ? obj[S.lang] || obj.fr || obj.ar || obj.en || '' : '');
/**
 * Name of a plan in the interface language: the request's / subscription's own snapshot first (what the client
 * bought), else the offer (retired ones included), else the built-in label.
 */
function planLabel(code, snapshot) {
  let n = snapshot;
  if (typeof n === 'string') { try { n = JSON.parse(n); } catch (_) { n = null; } }
  n = (n && typeof n === 'object' ? n : null) || S.config?.planNames?.[code];
  const name = loc(n);
  if (name) return name;
  return I18N.ar[`plan_${code}`] ? t(`plan_${code}`) : String(code || '');
}
/** Platform point of contact (email + phone), edited by the platform admin in Settings. */
function contactHtml({ compact = false } = {}) {
  const c = S.config?.contact || {};
  if (!c.email && !c.phone) return '';
  const item = (href, icon, text) => `<a href="${href}" dir="ltr" class="inline-flex items-center gap-2 ${compact ? 'text-xs' : 'text-sm'} font-bold text-massar-navy hover:text-massar-teal transition-colors"><span class="w-8 h-8 rounded-xl bg-massar-tealSoft text-massar-teal flex items-center justify-center shrink-0"><i class="fa-solid ${icon} text-xs"></i></span><span class="font-latin">${esc(text)}</span></a>`;
  return `<div class="flex flex-wrap items-center gap-x-6 gap-y-2">
    ${c.email ? item(`mailto:${encodeURIComponent(c.email).replace('%40', '@')}`, 'fa-envelope', c.email) : ''}
    ${c.phone ? item(`tel:${c.phone.replace(/[^\d+]/g, '')}`, 'fa-phone', c.phone) : ''}
  </div>`;
}
/** "/ year", "/ 2 years", "/ 6 months". */
const perPeriod = months => (months % 12 === 0 ? (months === 12 ? t('perYear') : t('perNYears', { n: months / 12 })) : t('perNMonths', { n: months }));
function fmtDate(iso, withTime = false) {
  if (!iso) return t('none');
  const d = new Date(iso.length <= 10 ? iso + 'T00:00:00' : iso.replace(' ', 'T') + (iso.includes('Z') || iso.length <= 10 ? '' : 'Z'));
  if (isNaN(d)) return esc(iso);
  const pad = n => String(n).padStart(2, '0');
  const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return withTime ? `${date} ${pad(d.getHours())}:${pad(d.getMinutes())}` : date;
}

function applyStaticI18n() {
  const dict = I18N[S.lang];
  document.documentElement.lang = S.lang;
  document.documentElement.dir = dict.dir;
  document.querySelectorAll('[data-i18n]').forEach(el => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-html]').forEach(el => { el.innerHTML = t(el.dataset.i18nHtml); });
  document.querySelectorAll('[data-i18n-placeholder]').forEach(el => { el.placeholder = t(el.dataset.i18nPlaceholder); });
  document.querySelectorAll('[data-i18n-title]').forEach(el => { el.title = t(el.dataset.i18nTitle); });
  document.getElementById('langSwitcher').value = S.lang;
  document.title = t('docTitle');
}

// ---------------------------------------------------------------- theme (light / dark / system)
const isDark = () => document.documentElement.classList.contains('dark');
const logoSrc = (kind = 'full', forceLight = false) => `/assets/logo-${kind}${isDark() && !forceLight ? '-dark' : ''}.png`;
function themePref() { try { return localStorage.getItem('massar_theme') || 'system'; } catch (_) { return 'system'; } }
function applyTheme(pref = themePref()) {
  const dark = pref === 'dark' || (pref === 'system' && window.matchMedia?.('(prefers-color-scheme: dark)').matches);
  document.documentElement.classList.toggle('dark', !!dark);
  document.querySelectorAll('img[data-logo]').forEach(img => { img.src = logoSrc(img.dataset.logo); });
  const icon = document.getElementById('themeIcon');
  if (icon) icon.className = `fa-solid ${dark ? 'fa-sun' : 'fa-moon'} text-base`;
}
function setTheme(pref) {
  try { localStorage.setItem('massar_theme', pref); } catch (_) { /* ignore */ }
  applyTheme(pref);
}
function toggleTheme() { setTheme(isDark() ? 'light' : 'dark'); }
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (themePref() === 'system') applyTheme(); });

function changeLanguage(lang, announce = false) {
  if (!I18N[lang]) lang = 'ar';
  S.lang = lang;
  try { localStorage.setItem('massar_lang', lang); } catch (_) { /* ignore */ }
  applyStaticI18n();
  if (typeof renderLandingDynamic === 'function') renderLandingDynamic();
  if (S.me) {
    renderShell();
    renderCurrentModule();
    if (S.me.user.lang !== lang) { S.me.user.lang = lang; api('PUT', '/api/auth/lang', { lang }).catch(() => {}); }
  }
  if (announce) showToast(t('langToast'), 'info');
}

// ---------------------------------------------------------------- API
class ApiError extends Error {
  constructor(status, body) { super(body?.error || 'error'); this.status = status; this.body = body || {}; }
}
async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch (_) {
    throw new ApiError(0, { error: 'network' });
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && S.me && !url.includes('/auth/')) { S.me = null; enterLanding(); }
    throw new ApiError(res.status, data);
  }
  return data;
}
function errMsg(e) {
  const code = e?.body?.error || e?.message || 'generic';
  const key = `err_${code}`;
  const msg = t(key, e?.body);
  return msg === key ? t('err_generic') : msg;
}
const toastErr = e => showToast(errMsg(e), 'error');

// ---------------------------------------------------------------- UI utilities
function showToast(message, type = 'success') {
  const container = document.getElementById('toastContainer');
  const toast = document.createElement('div');
  const styles = { success: 'bg-massar-navy text-white border-massar-teal', error: 'bg-rose-700 text-white border-rose-900', info: 'bg-massar-teal text-white border-massar-navy' };
  const icons = { success: 'fa-circle-check text-massar-tealLight', error: 'fa-circle-exclamation text-rose-200', info: 'fa-circle-info text-white' };
  toast.className = `${styles[type] || styles.success} rtl:border-r-4 ltr:border-l-4 rounded-xl shadow-xl p-3.5 text-xs sm:text-sm font-semibold flex items-center gap-3 pointer-events-auto transition-all duration-300`;
  toast.innerHTML = `<i class="fa-solid ${icons[type] || icons.success} text-base shrink-0"></i><span class="flex-1"></span>`;
  toast.querySelector('span').textContent = message;
  container.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; setTimeout(() => toast.remove(), 300); }, 4200);
}

function openModal(html, wide = false) {
  const modal = document.getElementById('customModal');
  const content = document.getElementById('customModalContent');
  content.className = `bg-white rounded-2xl shadow-2xl border border-slate-200 ${wide ? 'max-w-4xl' : 'max-w-2xl'} w-full max-h-[90vh] overflow-y-auto p-6`;
  content.innerHTML = html;
  modal.classList.remove('hidden');
  modal.classList.add('flex');
  const first = content.querySelector('input:not([type=hidden]):not(.hidden), textarea, select');
  if (first) setTimeout(() => first.focus(), 30);
}
function closeModal() {
  const modal = document.getElementById('customModal');
  modal.classList.add('hidden');
  modal.classList.remove('flex');
  document.getElementById('customModalContent').innerHTML = '';
}
document.addEventListener('keydown', e => {
  if (e.key !== 'Escape') return;
  // one layer at a time: a dialog first, then the card panel
  if (!document.getElementById('customModal').classList.contains('hidden')) closeModal();
  else if (document.getElementById('cardDrawer') && typeof closeCardDrawer === 'function') closeCardDrawer();
});
document.getElementById('customModal').addEventListener('mousedown', e => { if (e.target.id === 'customModal') closeModal(); });

function modalHeader(title, sub) {
  return `<div class="flex items-center justify-between border-b border-slate-200 pb-3 mb-4 gap-3">
    <div><h3 class="text-lg font-extrabold text-massar-navy">${title}</h3>${sub ? `<p class="text-[11px] text-massar-teal font-bold">${sub}</p>` : ''}</div>
    <button type="button" onclick="closeModal()" class="text-slate-400 hover:text-slate-700 p-1" aria-label="${esc(t('close'))}"><i class="fa-solid fa-xmark text-lg"></i></button>
  </div>`;
}

/** Confirmation dialog built into the page. onConfirm receives the optional reason text. */
function confirmDialog({ title, message, confirmLabel, danger = true, reasonLabel = null, onConfirm }) {
  openModal(`
    <form id="confirmForm" class="space-y-4">
      ${modalHeader(esc(title))}
      <p class="text-sm text-slate-700 leading-relaxed">${message}</p>
      ${reasonLabel ? `<div><label class="block text-xs font-bold text-massar-navy mb-1">${esc(reasonLabel)}</label><input id="confirmReason" maxlength="500" class="w-full rounded-xl border border-slate-300 p-2.5 text-sm" /></div>` : ''}
      <div class="flex justify-end gap-2 pt-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold">${esc(t('cancel'))}</button>
        <button type="submit" class="px-5 py-2 rounded-xl ${danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-massar-navy hover:bg-massar-navyDark'} text-white text-xs font-bold">${esc(confirmLabel || t('confirm'))}</button>
      </div>
    </form>`);
  document.getElementById('confirmForm').addEventListener('submit', async e => {
    e.preventDefault();
    const btn = e.target.querySelector('[type=submit]');
    btn.disabled = true;
    try { await onConfirm(document.getElementById('confirmReason')?.value || ''); } finally { btn.disabled = false; }
  });
}

/** Show a login once (email + password) with a copy button. */
function showCredentials(email, password, after) {
  openModal(`
    ${modalHeader(esc(t('credsTitle')))}
    <div class="p-4 rounded-xl bg-massar-tealSoft/60 border border-massar-teal/30 space-y-2 text-sm" dir="ltr">
      <div><span class="text-slate-500">${esc(t('th_email'))}:</span> <strong class="font-latin text-massar-navy">${esc(email)}</strong></div>
      <div><span class="text-slate-500">${esc(t('lblPassword'))}:</span> <strong id="credPw" class="font-latin text-massar-navy select-all">${esc(password)}</strong></div>
    </div>
    <p class="text-[11px] text-amber-700 mt-3"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(t('credsNote'))}</p>
    <div class="flex justify-end gap-2 pt-4">
      <button id="credCopy" class="px-4 py-2 rounded-xl border border-massar-teal text-massar-teal text-xs font-bold"><i class="fa-regular fa-copy"></i> ${esc(t('copy'))}</button>
      <button id="credClose" class="px-5 py-2 rounded-xl bg-massar-navy text-white text-xs font-bold">${esc(t('close'))}</button>
    </div>`);
  document.getElementById('credCopy').onclick = () => {
    navigator.clipboard?.writeText(`${email}\n${password}`).then(() => showToast(t('copied')), () => {});
  };
  document.getElementById('credClose').onclick = () => { closeModal(); if (after) after(); };
}

/** Ask for an optional password (empty = generate), POST it, then show the resulting login. */
function openSetPasswordModal(url, email, after) {
  openModal(`<form id="setPwAdminForm" class="space-y-4">
    ${modalHeader(esc(t('setPassword')), esc(email))}
    <div><label class="block text-xs font-bold text-massar-navy mb-1">${esc(t('lblPasswordOpt'))}</label>
      <input name="password" type="text" autocomplete="off" minlength="10" class="w-full rounded-xl border border-slate-300 p-2.5 text-sm font-latin" dir="ltr" />
      <p class="text-[11px] text-slate-500 mt-1">${esc(t('spRule'))}</p></div>
    <div class="flex justify-end gap-2 pt-2">
      <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold">${esc(t('cancel'))}</button>
      <button type="submit" class="px-5 py-2 rounded-xl bg-massar-teal text-white text-xs font-bold">${esc(t('setPassword'))}</button>
    </div></form>`);
  bindForm('setPwAdminForm', async d => {
    const r = await api('POST', url, d);
    showCredentials(r.email, r.password, after);
  });
}

function formData(form) {
  const out = {};
  new FormData(form).forEach((v, k) => { out[k] = typeof v === 'string' ? v.trim() : v; });
  return out;
}

/** Wrap a form submit: disables the button, calls fn(data), shows errors. */
function bindForm(id, fn) {
  const form = document.getElementById(id);
  if (!form) return;
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    if (btn) btn.disabled = true;
    try { await fn(formData(form), form); } catch (err) { toastErr(err); } finally { if (btn) btn.disabled = false; }
  });
}

// ---------------------------------------------------------------- shell & routing
const MENU = [
  { id: 'dashboard', icon: 'fa-chart-pie' },
  { id: 'structure', icon: 'fa-sitemap' },
  { id: 'tgda', icon: 'fa-table-list' },
  { id: 'lifecycle', icon: 'fa-route' },
  { id: 'workflow', icon: 'fa-clipboard-check' },
  { id: 'reports', icon: 'fa-file-export' },
  { id: 'references', icon: 'fa-scale-balanced' },
  { id: 'guide', icon: 'fa-book-open-reader' },
  { id: 'kiosque', icon: 'fa-store' },
  { id: 'settings', icon: 'fa-sliders' },
];
const ADMIN_MENU = [{ id: 'admin', icon: 'fa-user-shield' }, { id: 'offers', icon: 'fa-store' }, { id: 'references', icon: 'fa-scale-balanced' }, { id: 'guide', icon: 'fa-book-open-reader' }, { id: 'settings', icon: 'fa-sliders' }];

function initials(name) {
  return String(name || '?').replace(/^(د\.|أ\.|Dr\.?|M\.|Mme)\s*/i, '').split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('.').toUpperCase();
}

function renderShell() {
  const u = S.me.user;
  document.getElementById('userAvatar').textContent = initials(u.name);
  document.getElementById('userNameLbl').textContent = u.name;
  document.getElementById('userRoleLbl').textContent = u.title || t(`role_${u.role}`);
  document.getElementById('sidebarInstName').textContent = isSuper() ? 'MASSAR' : S.me.institution?.name || '';

  const badge = document.getElementById('sidebarSubBadge');
  const banner = document.getElementById('expiredSubscriptionBanner');
  if (isSuper()) {
    badge.className = 'hidden';
    banner.classList.add('hidden');
    document.getElementById('renewSoonBanner').classList.add('hidden');
  } else if (subActive()) {
    const days = S.me.subscription.daysLeft;
    const soon = document.getElementById('renewSoonBanner');
    soon.classList.toggle('hidden', !(days <= 60 && can('subscription.manage')));
    document.getElementById('renewSoonText').textContent = t('renewSoonTitle', { n: days, d: S.me.subscription.end_date });
    badge.className = 'shrink-0 whitespace-nowrap text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-bold border border-emerald-500/30';
    badge.textContent = t('subActive');
    banner.classList.add('hidden');
  } else {
    badge.className = 'shrink-0 whitespace-nowrap text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-bold border border-rose-500/30';
    badge.textContent = t('subExpired');
    banner.classList.remove('hidden');
    document.getElementById('renewSoonBanner').classList.add('hidden');
  }

  const items = isSuper() ? ADMIN_MENU : MENU;
  document.getElementById('sidebarNavList').innerHTML = items.map(m => {
    const active = S.view === m.id;
    return `<button onclick="navigateTo('${m.id}')" data-nav="${m.id}" class="nav-item w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl ${active ? 'font-bold bg-massar-teal text-white shadow-xs' : 'font-medium text-slate-200 hover:bg-white/10'} transition-all text-start">
      <i class="fa-solid ${m.icon} w-4 text-center ${active ? '' : 'text-massar-tealLight'}"></i><span>${esc(t(`menu_${m.id}`))}</span></button>`;
  }).join('');
}

function setVisible(id, on) { document.getElementById(id).classList.toggle('hidden', !on); }

/** Forget everything belonging to the previous user (bell, caches, filters, timers). */
function resetSessionState() {
  S.session = (S.session || 0) + 1;           // late responses from the old session are ignored
  S.bell = null;
  if (typeof closeCardDrawer === 'function') closeCardDrawer();
  S.bellLastCount = null; S.bellNew = null; S.bellUnreadIds = null; S.bellTab = 'deadlines';
  S.pushOn = false;
  clearInterval(S.bellTimer);
  S.bellTimer = null;
  const badge = document.getElementById('headerAlertBadge');
  badge.textContent = '0';
  badge.classList.add('hidden');
  const panel = document.getElementById('bellPanel');
  panel.innerHTML = '';
  panel.classList.add('hidden');
  document.getElementById('moduleContainer').innerHTML = '';
  if (typeof unitsCache !== 'undefined') { unitsCache = []; rulesCache = []; cardsCache = []; usersCache = []; workflowCache = []; reportRows = []; }
  if (typeof lcFilter !== 'undefined') Object.assign(lcFilter, { status: '', unit: '', q: '', phase: '', disp: '', sort: { key: '', dir: 'asc' } });
  if (typeof rpFilter !== 'undefined') rpFilter.alertsOnly = false;
  if (typeof auditFilter !== 'undefined') Object.assign(auditFilter, { q: '', user: '', category: '', from: '', to: '' });
  if (typeof wfFilter !== 'undefined') { wfFilter.disp = ''; wfSel = new Set(); }
  if (typeof adminData !== 'undefined') { adminData = null; adminTab = 'requests'; }
}

function enterLanding() {
  resetSessionState();
  setVisible('landingView', true);
  setVisible('workspaceView', false);
  setVisible('setPasswordView', false);
  setVisible('headerGuestActions', true);
  const auth = document.getElementById('headerAuthActions');
  auth.classList.add('hidden'); auth.classList.remove('flex');
  document.getElementById('globalSearchWrap').classList.add('invisible');
  document.getElementById('mobileSidebarBtn').classList.add('hidden');
  clearGlobalSearch();
  if (location.hash && !location.hash.startsWith('#/set-password')) history.replaceState(null, '', location.pathname);
}

function enterWorkspace(view) {
  resetSessionState();
  setVisible('landingView', false);
  setVisible('setPasswordView', false);
  setVisible('workspaceView', true);
  setVisible('headerGuestActions', false);
  const auth = document.getElementById('headerAuthActions');
  auth.classList.remove('hidden'); auth.classList.add('flex');
  document.getElementById('globalSearchWrap').classList.toggle('invisible', isSuper());
  document.getElementById('mobileSidebarBtn').classList.remove('hidden');
  if (S.me.user.lang && S.me.user.lang !== S.lang && !sessionStorage.getItem('massar_lang_chosen')) {
    S.lang = S.me.user.lang;
    applyStaticI18n();
  }
  routeTo(view || (isSuper() ? 'admin' : 'dashboard'));
  refreshBell();
  S.bellTimer = setInterval(refreshBell, 2 * 60 * 1000);
  if (!isSuper()) ensurePushSubscription(false);
}

function navigateTo(view) {
  const allowed = (isSuper() ? ADMIN_MENU : MENU).map(m => m.id);
  if (!allowed.includes(view)) view = allowed[0];
  S.view = view;
  if (location.hash !== `#/${view}`) history.replaceState(null, '', `#/${view}`);
  renderShell();
  const sidebar = document.getElementById('appSidebar');
  if (sidebar.classList.contains('!translate-x-0')) toggleMobileSidebar();
  closeBell();
  if (typeof closeCardDrawer === 'function') closeCardDrawer();
  const rendered = renderCurrentModule();
  window.scrollTo({ top: 0, behavior: 'smooth' });
  return rendered;
}

function toggleMobileSidebar() {
  const sidebar = document.getElementById('appSidebar');
  const open = sidebar.classList.toggle('!translate-x-0');
  document.getElementById('sidebarBackdrop').classList.toggle('hidden', !open);
}

function handleBrandClick() {
  if (S.me) navigateTo(isSuper() ? 'admin' : 'dashboard');
  else window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function logoutUser() {
  try { await api('POST', '/api/auth/logout'); } catch (_) { /* ignore */ }
  S.me = null;
  enterLanding();
  showToast(t('loggedOut'), 'info');
}

async function refreshMe() {
  S.me = await api('GET', '/api/auth/me');
  return S.me;
}

// ---------------------------------------------------------------- search (logged in only)
let searchTimer = null;
const SEARCH_ORDER = ['card', 'rule', 'unit', 'ref', 'term'];
const SEARCH_ICON = { card: 'fa-folder-open', rule: 'fa-table-list', unit: 'fa-sitemap', ref: 'fa-scale-balanced', term: 'fa-book' };
/** Escape, then wrap every occurrence of the query in <mark>. */
function highlight(text, q) {
  const safe = esc(text);
  if (!q) return safe;
  const rx = new RegExp(esc(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');
  return safe.replace(rx, m => `<mark class="bg-amber-200/80 text-inherit rounded px-0.5">${m}</mark>`);
}
function handleGlobalSearch(query) {
  const box = document.getElementById('globalSearchResults');
  const clearBtn = document.getElementById('clearSearchBtn');
  const q = (query || '').trim();
  clearBtn.classList.toggle('hidden', !q);
  if (!S.me || isSuper() || q.length < 2) { box.classList.add('hidden'); S.searchResults = []; return; }
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    try {
      const { results } = await api('GET', `/api/app/search?q=${encodeURIComponent(q)}`);
      if (document.getElementById('globalSearchInput').value.trim() !== q) return;   // typed further meanwhile
      const ql = q.toLowerCase();
      const has = (...v) => v.some(x => String(x || '').toLowerCase().includes(ql));
      t('refs').forEach((r, i) => { if (has(r.code, r.title, r.scope, r.def, ...(r.full || []).map(b => b.p))) results.push({ type: 'ref', id: i, title: `${r.code} — ${r.title}`, sub: r.date, view: 'references' }); });
      t('glossary').forEach((g, i) => { if (has(g.term, g.def)) results.push({ type: 'term', id: i, title: g.term, sub: g.def.slice(0, 90) + (g.def.length > 90 ? '…' : ''), view: 'guide' }); });
      results.sort((a, b) => SEARCH_ORDER.indexOf(a.type) - SEARCH_ORDER.indexOf(b.type));
      S.searchResults = results;
      S.searchIndex = results.length ? 0 : -1;
      box.classList.remove('hidden');
      if (!results.length) { box.innerHTML = `<div class="p-5 text-center text-xs text-slate-500"><i class="fa-solid fa-magnifying-glass text-slate-300 text-lg block mb-2"></i>${esc(t('noResults', { q }))}</div>`; return; }
      let html = '';
      results.forEach((m, i) => {
        if (!i || results[i - 1].type !== m.type) {
          const n = results.filter(x => x.type === m.type).length;
          html += `<div class="px-2.5 pt-2.5 pb-1 text-[10px] font-extrabold text-slate-400 uppercase tracking-wide flex items-center gap-1.5"><i class="fa-solid ${SEARCH_ICON[m.type]}"></i>${esc(t('st_' + m.type))} <span class="font-latin">(${n})</span></div>`;
        }
        const sub = m.type === 'rule' ? `${m.sub} — ${t('disp_' + m.disp)}` : m.sub;
        html += `<button type="button" data-si="${i}" onclick="selectSearchResult(${i})" onmousemove="setSearchIndex(${i})" class="search-item w-full text-start px-2.5 py-2 rounded-xl flex items-center justify-between gap-2 transition-colors">
          <div class="min-w-0"><div class="text-xs font-bold text-massar-navy truncate">${highlight(m.title, q)}</div>
          <div class="text-[11px] text-slate-500 truncate">${highlight(sub, q)}</div></div>
          ${m.type === 'card' ? statusPill(m.status) : '<i class="fa-solid fa-arrow-turn-down rtl:-scale-x-100 text-[10px] text-slate-300 shrink-0"></i>'}
        </button>`;
      });
      html += `<div class="px-2.5 pt-2 pb-1 mt-1 border-t border-slate-100 text-[10px] text-slate-400 flex items-center gap-3">
        <span><kbd class="kbd">↑</kbd> <kbd class="kbd">↓</kbd> ${esc(t('kbMove'))}</span><span><kbd class="kbd">Enter</kbd> ${esc(t('kbOpen'))}</span><span><kbd class="kbd">Esc</kbd> ${esc(t('kbClose'))}</span></div>`;
      box.innerHTML = html;
      paintSearchIndex();
    } catch (_) { /* ignore */ }
  }, 180);
}
function statusPill(status) {
  const tone = { active: 'bg-emerald-50 text-emerald-700 border-emerald-200', near: 'bg-sky-50 text-sky-700 border-sky-200', due: 'bg-amber-50 text-amber-800 border-amber-300', overdue: 'bg-rose-50 text-rose-700 border-rose-200', done: 'bg-slate-100 text-slate-700 border-slate-300' }[status] || '';
  return `<span class="text-[10px] font-bold px-2 py-0.5 rounded-full border shrink-0 whitespace-nowrap ${tone}">${esc(t('status_' + status))}</span>`;
}
function setSearchIndex(i) { if (S.searchIndex !== i) { S.searchIndex = i; paintSearchIndex(false); } }
function paintSearchIndex(scroll = true) {
  document.querySelectorAll('#globalSearchResults .search-item').forEach(el => {
    const on = Number(el.dataset.si) === S.searchIndex;
    el.classList.toggle('bg-massar-tealSoft', on);
    if (on && scroll) el.scrollIntoView({ block: 'nearest' });
  });
}
function searchKey(e) {
  const list = S.searchResults || [];
  const open = !document.getElementById('globalSearchResults').classList.contains('hidden');
  if (e.key === 'Escape') { clearGlobalSearch(); e.target.blur(); return; }
  if (!open || !list.length) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    S.searchIndex = (S.searchIndex + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
    paintSearchIndex();
  } else if (e.key === 'Enter') {
    e.preventDefault();
    selectSearchResult(Math.max(0, S.searchIndex));
  }
}
/** Open the exact item a search result is about: the page, scrolled to the row, highlighted. */
async function selectSearchResult(i) {
  const m = (S.searchResults || [])[i];
  clearGlobalSearch();
  document.getElementById('globalSearchInput').blur();
  if (!m) return;
  if (m.type === 'card') { await goToCard(m.id); return; }
  await navigateTo(m.view);
  const sel = { rule: `[data-rule="${m.id}"]`, unit: `[data-unit="${m.id}"]`, ref: `[data-ref="${m.id}"]`, term: `[data-term="${m.id}"]` }[m.type];
  if (sel) revealAndFlash(sel);
}
// Ctrl/⌘ + K focuses the search from anywhere
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && S.me && !isSuper()) {
    e.preventDefault();
    if (typeof closeCardDrawer === 'function') closeCardDrawer();   // the panel's backdrop would cover the results
    const input = document.getElementById('globalSearchInput');
    input.focus(); input.select();
  }
});
function clearGlobalSearch() {
  document.getElementById('globalSearchInput').value = '';
  document.getElementById('globalSearchResults').classList.add('hidden');
  document.getElementById('clearSearchBtn').classList.add('hidden');
}
document.addEventListener('click', e => {
  const wrap = document.getElementById('globalSearchWrap');
  if (!wrap.contains(e.target)) document.getElementById('globalSearchResults').classList.add('hidden');
  const bellWrap = document.getElementById('bellBtn').parentElement;
  if (e.target.isConnected && !bellWrap.contains(e.target)) closeBell();
});

// ---------------------------------------------------------------- bell (deadlines & activity)
const STATUS_ICON = { overdue: 'fa-triangle-exclamation text-rose-600', due: 'fa-bell text-amber-600', near: 'fa-hourglass-half text-sky-600' };
const STATUS_BADGE = {
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200', near: 'bg-sky-50 text-sky-700 border-sky-200',
  due: 'bg-amber-50 text-amber-800 border-amber-300', overdue: 'bg-rose-50 text-rose-700 border-rose-200', done: 'bg-slate-100 text-slate-700 border-slate-300',
};
const BELL_TONE = {
  overdue: { chip: 'bg-rose-50 text-rose-700 border-rose-200', on: 'bg-rose-600 text-white border-rose-600', bar: 'bg-rose-500', text: 'text-rose-600' },
  due: { chip: 'bg-amber-50 text-amber-800 border-amber-300', on: 'bg-amber-500 text-white border-amber-500', bar: 'bg-amber-400', text: 'text-amber-700' },
  near: { chip: 'bg-sky-50 text-sky-700 border-sky-200', on: 'bg-sky-600 text-white border-sky-600', bar: 'bg-sky-400', text: 'text-sky-700' },
};
const BELL_ORDER = ['overdue', 'due', 'near'];

/* What this user has already seen in the bell (kept per user in this browser). Only what is new since the
 * last look is counted on the badge; a card that becomes more urgent (approaching → due → overdue) is new again. */
const alertKey = a => `c${a.id}:${a.status}`;
function bellKeys() {
  const b = S.bell || {};
  if (b.admin) return [...(b.requests || []).map(r => `r${r.id}:${r.status}`), ...(b.subscriptions || []).map(x => `s${x.id}:${x.expired ? 'x' : 'soon'}`), ...(b.failedEmails ? [`f${b.failedEmails}`] : [])];
  return (b.alerts || []).map(alertKey);
}
function seenSet() { try { return new Set(JSON.parse(localStorage.getItem(`massar_seen_${S.me.user.id}`) || '[]')); } catch (_) { return new Set(); } }
function markBellSeen() { try { localStorage.setItem(`massar_seen_${S.me.user.id}`, JSON.stringify(bellKeys())); } catch (_) { /* ignore */ } }
function bellNewCount() {
  const seen = seenSet();
  return bellKeys().filter(k => !seen.has(k)).length + (S.bell && !S.bell.admin ? S.bell.unread || 0 : 0);
}
function updateBellBadge() {
  const n = bellNewCount();
  const badge = document.getElementById('headerAlertBadge');
  badge.textContent = n > 99 ? '99+' : n;
  badge.classList.toggle('hidden', n === 0);
  if (S.bellLastCount != null && n > S.bellLastCount) ringBell();
  S.bellLastCount = n;
}
function ringBell() {
  const icon = document.querySelector('#bellBtn i');
  if (!icon) return;
  icon.classList.remove('bell-ring'); void icon.offsetWidth; icon.classList.add('bell-ring');
}

async function refreshBell() {
  if (!S.me) return;
  const session = S.session;
  try {
    const data = isSuper()
      ? { admin: true, ...(await api('GET', '/api/admin/notifications')) }
      : await api('GET', '/api/app/notifications');
    if (session !== S.session) return;        // user changed meanwhile
    S.bell = data;
    updateBellBadge();
  } catch (_) { /* ignore */ }
}

function closeBell() { document.getElementById('bellPanel').classList.add('hidden'); }

async function toggleBell(e) {
  e.stopPropagation();
  const panel = document.getElementById('bellPanel');
  if (!panel.classList.contains('hidden')) { closeBell(); return; }
  await refreshBell();
  // Items new at the moment the panel opens keep their "new" dot while it stays open.
  const seen = seenSet();
  S.bellNew = new Set(bellKeys().filter(k => !seen.has(k)));
  S.bellUnreadIds = new Set((S.bell?.items || []).filter(n => !n.read_at).map(n => n.id));
  S.bellFilter = 'all';
  S.bellTab = !isSuper() && !S.bell?.alerts?.length && S.bell?.unread ? 'activity' : (S.bellTab || 'deadlines');
  renderBellPanel();
  panel.classList.remove('hidden');
  markBellSeen();
  if (!isSuper() && S.bell?.unread) { S.bell.unread = 0; api('POST', '/api/app/notifications/read').catch(() => {}); }
  updateBellBadge();
}

// ---- jumping to the exact place an alert is about
/** Scroll to an element of the current page, reveal it if it sits beyond a "show more" cut, and flash it. */
function revealAndFlash(selector, quiet = false) {
  const el = document.querySelector(`#moduleContainer ${selector}`);
  if (!el) { if (!quiet) showToast(t('bellNotFound'), 'info'); return false; }
  if (el.hasAttribute('hidden') && el.parentElement?.id && typeof showMore === 'function') showMore(el.parentElement.id, true);
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  // On a fresh page load the layout may still move (fonts, styles): check again once it has settled.
  [700, 1500].forEach(ms => setTimeout(() => {
    const r = el.getBoundingClientRect();
    if (el.isConnected && (r.top < 64 || r.bottom > innerHeight)) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, ms));
  el.classList.remove('flash-target'); void el.offsetWidth; el.classList.add('flash-target');
  setTimeout(() => el.classList.remove('flash-target'), 3000);
  return true;
}
/** Open a record card where it can be acted on: the approval queue for approvers, otherwise the lifecycle list. */
async function goToCard(id, inWorkflow = false, open = true) {
  if (inWorkflow && can('workflow.approve')) {
    await navigateTo('workflow');
    if (revealAndFlash(`[data-card="${id}"]`, true)) { if (open) openCardDrawer(id); return true; }
  }
  if (typeof lcFilter !== 'undefined') Object.assign(lcFilter, { status: '', unit: '', q: '', phase: '', disp: '' });
  await navigateTo('lifecycle');
  const found = revealAndFlash(`[data-card="${id}"]`);
  if (found && open) openCardDrawer(id);
  return found;
}
/** Internal links ("#/view" or "#/view/card/<id>"), used by notifications, push messages and pasted URLs. */
function routeTo(path) {
  const m = String(path || '').match(/^(\w+)\/card\/(\d+)$/);
  if (m && S.me && !isSuper()) return goToCard(Number(m[2]), m[1] === 'workflow');
  return navigateTo(String(path || '').split('/')[0]);
}
function followLink(link) { closeBell(); routeTo(String(link || '').replace(/^#\/?/, '') || 'dashboard'); }
function bellOpenCard(id, inWorkflow) { closeBell(); goToCard(id, inWorkflow); }
async function bellApprove(id) {
  closeBell();
  await navigateTo('workflow');
  if (revealAndFlash(`[data-card="${id}"]`) && typeof openApproveModal === 'function') openApproveModal(id);
}
async function adminGo(tab, selector) {
  closeBell();
  if (typeof adminTab !== 'undefined') adminTab = tab;
  await navigateTo('admin');
  if (selector) revealAndFlash(selector);
}
function setBellTab(tab) { S.bellTab = tab; renderBellPanel(); }
function setBellFilter(f) { S.bellFilter = f; renderBellPanel(); }
function markAllBellRead() {
  S.bellNew = new Set(); S.bellUnreadIds = new Set();
  markBellSeen(); updateBellBadge(); renderBellPanel();
}

/** "3 hours ago" in the interface language (Latin digits, like the rest of the platform). */
function relTime(iso) {
  if (!iso) return '';
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : String(iso).replace(' ', 'T') + 'Z');
  const sec = (d - Date.now()) / 1000;
  const rtf = new Intl.RelativeTimeFormat(S.lang === 'ar' ? 'ar-u-nu-latn' : S.lang, { numeric: 'auto' });
  for (const [unit, size] of [['second', 60], ['minute', 60], ['hour', 24], ['day', 7]]) {
    const v = unit === 'second' ? sec : unit === 'minute' ? sec / 60 : unit === 'hour' ? sec / 3600 : sec / 86400;
    if (Math.abs(v) < size) return rtf.format(Math.round(v), unit);
  }
  return fmtDate(iso);
}
const newDot = on => (on ? `<span class="w-2 h-2 rounded-full bg-rose-500 shrink-0" title="${esc(t('bellNew'))}"></span>` : '');

function bellAlertItem(a) {
  const tone = BELL_TONE[a.status];
  const approve = can('workflow.approve') && a.status !== 'near';
  const yr = a.yearsRemaining;
  const when = yr < 0 ? t('bellLateBy', { n: -yr }) : yr === 0 ? t('bellDueNow') : t('bellDueIn', { n: yr });
  return `<div onclick="bellOpenCard(${a.id}, ${approve})" class="relative px-4 py-3 hover:bg-slate-50 cursor-pointer transition-colors">
    <span class="absolute top-3 bottom-3 rtl:right-1 ltr:left-1 w-1 rounded-full ${tone.bar}"></span>
    <div class="flex items-start gap-3">
      <span class="w-8 h-8 rounded-xl border ${tone.chip} flex items-center justify-center shrink-0"><i class="fa-solid ${STATUS_ICON[a.status]} text-xs"></i></span>
      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-1.5"><span class="font-latin text-xs font-extrabold text-massar-navy">${esc(a.ref_code)}</span>${newDot(S.bellNew?.has(alertKey(a)))}
          <span class="ms-auto text-[10px] font-extrabold ${tone.text} whitespace-nowrap">${esc(when)}</span></div>
        <div class="text-xs text-slate-700 truncate mt-0.5">${esc(a.subject)}</div>
        <div class="text-[11px] text-slate-500 truncate">${esc(a.unit_name)} • ${esc(t('disp_' + a.disposition))}</div>
        <div class="flex flex-wrap gap-1.5 mt-2">
          <button onclick="event.stopPropagation(); bellOpenCard(${a.id}, false)" class="px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:border-massar-teal hover:text-massar-teal text-[11px] font-bold text-massar-navy transition-colors"><i class="fa-solid fa-location-crosshairs"></i> ${esc(t('bellLocate'))}</button>
          ${approve ? `<button onclick="event.stopPropagation(); bellApprove(${a.id})" class="px-2.5 py-1 rounded-lg bg-massar-teal hover:bg-massar-tealLight text-white text-[11px] font-bold transition-colors"><i class="fa-solid fa-stamp"></i> ${esc(t('bellApprove'))}</button>` : ''}
        </div>
      </div>
    </div></div>`;
}

function activityContent(n) {
  let a = null;
  try { a = JSON.parse(n.title); } catch (_) { /* plain text (weekly summary) */ }
  if (a && a.k) {
    const p = { ...(a.p || {}) };
    if (p.disp) p.disp = t('disp_' + p.disp);
    if ('note' in p && !p.note) p.note = '—';
    return { icon: /approved$/.test(a.k) ? 'fa-stamp text-emerald-600 bg-emerald-50 border-emerald-200' : 'fa-circle-info text-massar-teal bg-massar-tealSoft border-massar-teal/20',
      title: t(`n_${a.k}_title`, p), body: t(`n_${a.k}_body`, p) };
  }
  return { icon: 'fa-envelope-open-text text-massar-teal bg-massar-tealSoft border-massar-teal/20', title: n.title, body: n.body || '' };
}
function bellActivityItem(n) {
  const c = activityContent(n);
  const [ico, ...tone] = c.icon.split(' ');
  return `<div onclick="followLink('${esc(n.link || '#/dashboard')}')" class="px-4 py-3 hover:bg-slate-50 cursor-pointer transition-colors flex items-start gap-3">
    <span class="w-8 h-8 rounded-xl border ${tone.join(' ')} flex items-center justify-center shrink-0"><i class="fa-solid ${ico} text-xs"></i></span>
    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-1.5"><span class="text-xs font-extrabold text-massar-navy truncate">${esc(c.title)}</span>${newDot(S.bellUnreadIds?.has(n.id))}
        <span class="ms-auto text-[10px] text-slate-400 whitespace-nowrap" title="${esc(fmtDate(n.created_at, true))}">${esc(relTime(n.created_at))}</span></div>
      ${c.body ? `<div class="text-[11px] text-slate-500 mt-0.5 line-clamp-2">${esc(c.body)}</div>` : ''}
    </div></div>`;
}

function renderBellPanel() {
  const panel = document.getElementById('bellPanel');
  if (isSuper()) { renderAdminBellPanel(panel); return; }
  const alerts = S.bell?.alerts || [];
  const items = S.bell?.items || [];
  const counts = { all: alerts.length };
  BELL_ORDER.forEach(s => { counts[s] = alerts.filter(a => a.status === s).length; });
  const tab = S.bellTab === 'activity' ? 'activity' : 'deadlines';
  const filter = S.bellFilter || 'all';
  const shown = filter === 'all' ? alerts : alerts.filter(a => a.status === filter);
  const unreadActivity = S.bellUnreadIds?.size || 0;
  const anyNew = (S.bellNew?.size || 0) + unreadActivity > 0;
  const tabBtn = (id, label, n, dot) => `<button onclick="setBellTab('${id}')" class="flex-1 py-2.5 text-xs font-extrabold border-b-2 transition-colors flex items-center justify-center gap-1.5 ${tab === id ? 'border-massar-teal text-white' : 'border-transparent text-slate-300 hover:text-white'}">
    ${esc(label)}${n != null ? ` <span class="px-1.5 rounded-full bg-white/15 text-[10px] font-latin">${n}</span>` : ''}${dot ? '<span class="w-1.5 h-1.5 rounded-full bg-rose-400"></span>' : ''}</button>`;
  const chip = (id, label) => {
    const on = filter === id;
    const tone = id === 'all' ? (on ? 'bg-massar-navy text-white border-massar-navy' : 'bg-white text-massar-navy border-slate-200') : (on ? BELL_TONE[id].on : BELL_TONE[id].chip);
    return `<button onclick="setBellFilter('${id}')" ${!counts[id] && id !== 'all' ? 'disabled' : ''} class="px-2.5 py-1 rounded-full border text-[11px] font-bold whitespace-nowrap transition-colors disabled:opacity-40 ${tone}">${esc(label)} <span class="font-latin">${counts[id]}</span></button>`;
  };
  const pushState = pushStatus();
  panel.innerHTML = `
    <div class="bg-massar-navy text-white">
      <div class="px-4 pt-3.5 pb-1 flex items-center justify-between gap-2">
        <div class="text-sm font-extrabold flex items-center gap-2"><i class="fa-regular fa-bell"></i>${esc(t('bellHeader'))}</div>
        ${anyNew ? `<button onclick="markAllBellRead()" class="text-[11px] font-bold text-massar-tealLight hover:underline"><i class="fa-solid fa-check-double"></i> ${esc(t('bellMarkRead'))}</button>` : ''}
      </div>
      <div class="flex px-2">${tabBtn('deadlines', t('bellTabDeadlines'), alerts.length, S.bellNew?.size)}${tabBtn('activity', t('bellTabActivity'), null, unreadActivity)}</div>
    </div>
    ${tab === 'deadlines' ? `
      ${alerts.length ? `<div class="px-3 py-2.5 flex flex-wrap gap-1.5 border-b border-slate-100 bg-slate-50">${chip('all', t('bellAll'))}${BELL_ORDER.map(s => chip(s, t('status_' + s))).join('')}</div>` : ''}
      <div class="max-h-[26rem] overflow-y-auto divide-y divide-slate-100">
        ${shown.length ? shown.map(bellAlertItem).join('') : `<div class="p-8 text-center"><div class="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-2"><i class="fa-solid fa-circle-check text-xl"></i></div><div class="text-xs text-slate-500">${esc(t('noAlerts'))}</div></div>`}
      </div>` : `
      <div class="max-h-[26rem] overflow-y-auto divide-y divide-slate-100">
        ${items.length ? items.map(bellActivityItem).join('') : `<div class="p-8 text-center"><div class="w-12 h-12 mx-auto rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mb-2"><i class="fa-regular fa-bell-slash text-xl"></i></div><div class="text-xs text-slate-500">${esc(t('bellNoActivity'))}</div></div>`}
      </div>
      <p class="px-4 py-2 text-[11px] text-slate-500 border-t border-slate-100"><i class="fa-regular fa-envelope text-massar-teal"></i> ${esc(t('bellWeekly'))}</p>`}
    <div class="p-3 border-t border-slate-100 bg-slate-50 flex items-center gap-2">
      ${pushState === 'on'
        ? `<span class="flex-1 text-[11px] font-bold text-emerald-700"><i class="fa-solid fa-desktop"></i> ${esc(t('bellPushOn'))}</span>`
        : pushState === 'off' ? `<button onclick="ensurePushSubscription(true).then(renderBellPanel)" class="flex-1 px-3 py-2 rounded-xl bg-massar-tealSoft text-massar-teal text-[11px] font-bold border border-massar-teal/30"><i class="fa-solid fa-desktop"></i> ${esc(t('bellEnablePush'))}</button>`
        : '<span class="flex-1"></span>'}
      ${can('workflow.approve') && counts.overdue + counts.due
        ? `<button onclick="closeBell(); navigateTo('workflow')" class="px-3 py-2 rounded-xl bg-massar-navy text-white text-[11px] font-bold"><i class="fa-solid fa-clipboard-check"></i> ${esc(t('bellOpenWorkflow'))}</button>`
        : `<button onclick="closeBell(); navigateTo('dashboard')" class="px-3 py-2 rounded-xl bg-massar-navy text-white text-[11px] font-bold">${esc(t('bellSeeAll'))}</button>`}
    </div>`;
}

function renderAdminBellPanel(panel) {
  const b = S.bell || { requests: [], subscriptions: [], failedEmails: 0 };
  const isNew = k => S.bellNew?.has(k);
  const row = (onclick, icon, tone, title, meta, dot) => `<div onclick="${onclick}" class="px-4 py-3 hover:bg-slate-50 cursor-pointer transition-colors flex items-start gap-3">
    <span class="w-8 h-8 rounded-xl border ${tone} flex items-center justify-center shrink-0"><i class="fa-solid ${icon} text-xs"></i></span>
    <div class="min-w-0 flex-1"><div class="flex items-center gap-1.5"><span class="text-xs font-bold text-massar-navy truncate">${title}</span>${newDot(dot)}</div>
    <div class="text-[11px] text-slate-500">${meta}</div></div></div>`;
  const section = label => `<div class="px-4 pt-3 pb-1 text-[11px] font-extrabold text-slate-500">${esc(label)}</div>`;
  panel.innerHTML = `
    <div class="p-4 bg-massar-navy text-white">
      <div class="text-sm font-extrabold flex items-center gap-2"><i class="fa-regular fa-bell"></i>${esc(t('bellAdminHeader'))}</div>
      <div class="grid grid-cols-3 gap-2 mt-3 text-center">
        <button onclick="adminGo('requests')" class="bg-white/10 hover:bg-white/20 rounded-xl py-2 transition-colors"><div class="text-lg font-extrabold">${b.requests.length}</div><div class="text-[10px] text-slate-300 leading-tight px-1">${esc(t('tabRequests'))}</div></button>
        <button onclick="adminGo('institutions')" class="bg-white/10 hover:bg-white/20 rounded-xl py-2 transition-colors"><div class="text-lg font-extrabold">${b.subscriptions.length}</div><div class="text-[10px] text-slate-300 leading-tight px-1">${esc(t('th_sub'))}</div></button>
        <button onclick="adminGo('outbox')" class="bg-white/10 hover:bg-white/20 rounded-xl py-2 transition-colors"><div class="text-lg font-extrabold">${b.failedEmails}</div><div class="text-[10px] text-slate-300 leading-tight px-1">${esc(t('mail_failed'))}</div></button>
      </div>
    </div>
    <div class="max-h-[26rem] overflow-y-auto divide-y divide-slate-100">
      ${b.requests.length ? section(t('bellPendingReq')) + b.requests.map(r => row(`adminGo('requests', '[data-req=&quot;${r.id}&quot;]')`,
          r.status === 'payment_received' ? 'fa-money-check-dollar' : 'fa-hourglass-half',
          r.status === 'payment_received' ? 'bg-sky-50 text-sky-600 border-sky-200' : 'bg-amber-50 text-amber-600 border-amber-200',
          `<span class="font-latin">${esc(r.ref)}</span> — ${esc(r.org_name)}`,
          `${esc(t('kind_' + r.kind))} • ${esc(planLabel(r.plan, r.plan_name))} • ${esc(t('rs_' + r.status))} • ${esc(relTime(r.created_at))}`, isNew(`r${r.id}:${r.status}`))).join('') : ''}
      ${b.subscriptions.length ? section(t('bellSubs')) + b.subscriptions.map(x => row(`adminGo('institutions', '[data-inst=&quot;${x.id}&quot;]')`,
          x.expired ? 'fa-lock' : 'fa-calendar-xmark', x.expired ? 'bg-rose-50 text-rose-600 border-rose-200' : 'bg-amber-50 text-amber-600 border-amber-200',
          esc(x.name), esc(x.expired ? t('subExpiredOn', { d: x.end_date }) : t('subExpiresIn', { n: x.daysLeft, d: x.end_date })), isNew(`s${x.id}:${x.expired ? 'x' : 'soon'}`))).join('') : ''}
      ${b.failedEmails ? row("adminGo('outbox')", 'fa-envelope-circle-check', 'bg-rose-50 text-rose-600 border-rose-200', esc(t('bellFailedMail', { n: b.failedEmails })), '', isNew(`f${b.failedEmails}`)) : ''}
      ${!b.count ? `<div class="p-8 text-center"><div class="w-12 h-12 mx-auto rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-2"><i class="fa-solid fa-circle-check text-xl"></i></div><div class="text-xs text-slate-500">${esc(t('bellAdminNothing'))}</div></div>` : ''}
    </div>
    <div class="p-3 border-t border-slate-100 bg-slate-50 flex justify-end">
      <button onclick="adminGo('requests')" class="px-3 py-2 rounded-xl bg-massar-navy text-white text-[11px] font-bold">${esc(t('menu_admin'))}</button>
    </div>`;
}

// ---------------------------------------------------------------- desktop push
const pushSupported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function pushStatus() {
  if (!pushSupported()) return 'unsupported';
  if (Notification.permission === 'denied') return 'denied';
  return S.pushOn ? 'on' : 'off';
}
function b64ToUint8(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}
/** interactive=true asks for permission; false only syncs an existing subscription. */
async function ensurePushSubscription(interactive) {
  if (!pushSupported() || !S.config?.vapidPublicKey) return false;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    if (Notification.permission !== 'granted' && !interactive) return false; // silent sync at login: never prompt or warn
    if (Notification.permission !== 'granted') {
      const p = await Notification.requestPermission();
      if (p !== 'granted') { showToast(t('notifPushDenied'), 'error'); return false; }
    }
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToUint8(S.config.vapidPublicKey) });
    await api('POST', '/api/app/push/subscribe', sub.toJSON());
    S.pushOn = true;
    if (interactive) showToast(t('notifPushEnabled'));
    return true;
  } catch (e) {
    if (interactive) toastErr(e);
    return false;
  }
}

// ---------------------------------------------------------------- boot
async function boot() {
  let lang = 'ar';
  try { lang = localStorage.getItem('massar_lang') || (navigator.language || 'ar').slice(0, 2); } catch (_) { /* ignore */ }
  S.lang = I18N[lang] ? lang : 'ar';
  applyTheme();
  applyStaticI18n();
  document.getElementById('langSwitcher').addEventListener('change', () => { try { sessionStorage.setItem('massar_lang_chosen', '1'); } catch (_) { /* ignore */ } });

  try { S.config = await api('GET', '/api/config'); } catch (_) { S.config = { offers: [], planNames: {}, prices: {}, payment: {} }; }
  renderLandingDynamic();

  const hash = location.hash || '';
  const sp = hash.match(/^#\/set-password\/([\w-]+)/);
  if (sp) { showSetPassword(sp[1]); return; }

  try { await refreshMe(); } catch (_) { S.me = null; }
  if (S.me) enterWorkspace(hash.replace(/^#\//, '') || null);
  else enterLanding();
}

// Links opened in an already-loaded tab (e.g. an emailed set-password link) only change the hash.
window.addEventListener('hashchange', () => {
  const h = location.hash || '';
  const sp = h.match(/^#\/set-password\/([\w-]+)/);
  if (sp) { showSetPassword(sp[1]); return; }
  const view = h.replace(/^#\//, '');
  if (S.me && view && view !== S.view) routeTo(view);
});

// ---------------------------------------------------------------- show / hide password
// Every password field gets an eye button (login, set / change password, admin forms), including fields added later.
function addPasswordToggle(input) {
  if (input.dataset.pwToggle) return;
  input.dataset.pwToggle = '1';
  const wrap = document.createElement('span');
  wrap.className = 'relative block';
  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);
  input.style.paddingInlineEnd = '2.6rem';
  const b = document.createElement('button');
  b.type = 'button';
  b.tabIndex = 0;
  b.className = 'pw-toggle absolute top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-massar-teal hover:bg-slate-100 transition-colors';
  b.style.insetInlineEnd = '0.35rem';
  const paint = () => {
    const shown = input.type === 'text';
    b.innerHTML = `<i class="fa-regular ${shown ? 'fa-eye-slash' : 'fa-eye'} text-sm"></i>`;
    b.title = t(shown ? 'pwHide' : 'pwShow');
    b.setAttribute('aria-label', b.title);
    b.setAttribute('aria-pressed', String(shown));
  };
  b.addEventListener('mousedown', e => e.preventDefault());          // keep the cursor in the field
  b.addEventListener('click', () => { input.type = input.type === 'password' ? 'text' : 'password'; paint(); input.focus(); });
  // a submitted / re-rendered form goes back to hidden
  input.form?.addEventListener('submit', () => { input.type = 'password'; paint(); });
  paint();
  wrap.appendChild(b);
}
function enhancePasswords(root = document) {
  root.querySelectorAll?.('input[type="password"]').forEach(addPasswordToggle);
}
new MutationObserver(list => {
  for (const m of list) m.addedNodes.forEach(n => { if (n.nodeType === 1) { if (n.matches?.('input[type="password"]')) addPasswordToggle(n); else enhancePasswords(n); } });
}).observe(document.documentElement, { childList: true, subtree: true });
document.addEventListener('DOMContentLoaded', () => enhancePasswords());
enhancePasswords();
