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
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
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
const ADMIN_MENU = [{ id: 'admin', icon: 'fa-user-shield' }, { id: 'references', icon: 'fa-scale-balanced' }, { id: 'guide', icon: 'fa-book-open-reader' }];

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
  if (typeof lcFilter !== 'undefined') Object.assign(lcFilter, { status: '', unit: '', q: '' });
  if (typeof rpFilter !== 'undefined') rpFilter.alertsOnly = false;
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
  navigateTo(view || (isSuper() ? 'admin' : 'dashboard'));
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
  renderCurrentModule();
  window.scrollTo({ top: 0, behavior: 'smooth' });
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
function handleGlobalSearch(query) {
  const box = document.getElementById('globalSearchResults');
  const clearBtn = document.getElementById('clearSearchBtn');
  const q = (query || '').trim();
  clearBtn.classList.toggle('hidden', !q);
  if (!S.me || isSuper() || q.length < 2) { box.classList.add('hidden'); return; }
  clearTimeout(searchTimer);
  searchTimer = setTimeout(async () => {
    try {
      const { results } = await api('GET', `/api/app/search?q=${encodeURIComponent(q)}`);
      const ql = q.toLowerCase();
      const has = (...v) => v.some(x => String(x || '').toLowerCase().includes(ql));
      t('refs').forEach(r => { if (has(r.code, r.title, r.scope)) results.push({ type: 'ref', title: `${r.code} — ${r.title}`, sub: r.date, view: 'references' }); });
      t('glossary').forEach(g => { if (has(g.term, g.def)) results.push({ type: 'term', title: g.term, sub: g.def.slice(0, 90) + (g.def.length > 90 ? '…' : ''), view: 'guide' }); });
      box.classList.remove('hidden');
      if (!results.length) { box.innerHTML = `<div class="p-4 text-center text-xs text-slate-500">${esc(t('noResults', { q }))}</div>`; return; }
      box.innerHTML = results.map(m => `
        <button onclick="selectSearchResult('${m.view}')" class="w-full text-start p-2.5 hover:bg-massar-bg rounded-xl flex items-center justify-between gap-2 transition-colors border-b border-slate-100 last:border-none">
          <div><div class="text-xs font-bold text-massar-navy">${esc(m.title)}</div>
          <div class="text-[11px] text-slate-500">${esc(m.type === 'rule' ? `${m.sub} — ${t('disp_' + m.disp)}` : m.type === 'card' ? `${m.sub} • ${t('status_' + m.status)}` : m.sub)}</div></div>
          <span class="text-[10px] font-bold px-2 py-0.5 rounded-md bg-massar-tealSoft text-massar-teal shrink-0">${esc(t('st_' + m.type))}</span>
        </button>`).join('');
    } catch (_) { /* ignore */ }
  }, 180);
}
function selectSearchResult(view) { clearGlobalSearch(); navigateTo(view); }
function clearGlobalSearch() {
  document.getElementById('globalSearchInput').value = '';
  document.getElementById('globalSearchResults').classList.add('hidden');
  document.getElementById('clearSearchBtn').classList.add('hidden');
}
document.addEventListener('click', e => {
  const wrap = document.getElementById('globalSearchWrap');
  if (!wrap.contains(e.target)) document.getElementById('globalSearchResults').classList.add('hidden');
  const bellWrap = document.getElementById('bellBtn').parentElement;
  if (!bellWrap.contains(e.target)) closeBell();
});

// ---------------------------------------------------------------- bell (alerts dropdown)
const STATUS_ICON = { overdue: 'fa-triangle-exclamation text-rose-600', due: 'fa-bell text-amber-600', near: 'fa-hourglass-half text-sky-600' };
const STATUS_BADGE = {
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200', near: 'bg-sky-50 text-sky-700 border-sky-200',
  due: 'bg-amber-50 text-amber-800 border-amber-300', overdue: 'bg-rose-50 text-rose-700 border-rose-200', done: 'bg-slate-100 text-slate-700 border-slate-300',
};

async function refreshBell() {
  if (!S.me) return;
  const session = S.session;
  try {
    const data = isSuper()
      ? { admin: true, ...(await api('GET', '/api/admin/notifications')) }
      : await api('GET', '/api/app/notifications');
    if (session !== S.session) return;        // user changed meanwhile
    S.bell = data;
    const n = data.admin ? data.count : data.alerts.length;
    const badge = document.getElementById('headerAlertBadge');
    badge.textContent = n > 99 ? '99+' : n;
    badge.classList.toggle('hidden', n === 0);
  } catch (_) { /* ignore */ }
}

function closeBell() { document.getElementById('bellPanel').classList.add('hidden'); }

async function toggleBell(e) {
  e.stopPropagation();
  const panel = document.getElementById('bellPanel');
  if (!panel.classList.contains('hidden')) { closeBell(); return; }
  await refreshBell();
  renderBellPanel();
  panel.classList.remove('hidden');
  if (!isSuper() && S.bell?.unread) api('POST', '/api/app/notifications/read').catch(() => {});
}

function renderAdminBellPanel(panel) {
  const b = S.bell || { requests: [], subscriptions: [], failedEmails: 0 };
  const go = tab => `adminTab='${tab}'; navigateTo('admin'); renderCurrentModule();`;
  panel.innerHTML = `
    <div class="p-4 bg-massar-navy text-white">
      <div class="text-sm font-extrabold">${esc(t('bellAdminHeader'))}</div>
      <div class="grid grid-cols-3 gap-2 mt-3 text-center">
        <div class="bg-white/10 rounded-xl py-2"><div class="text-lg font-extrabold">${b.requests.length}</div><div class="text-[10px] text-slate-300 leading-tight px-1">${esc(t('tabRequests'))}</div></div>
        <div class="bg-white/10 rounded-xl py-2"><div class="text-lg font-extrabold">${b.subscriptions.length}</div><div class="text-[10px] text-slate-300 leading-tight px-1">${esc(t('th_sub'))}</div></div>
        <div class="bg-white/10 rounded-xl py-2"><div class="text-lg font-extrabold">${b.failedEmails}</div><div class="text-[10px] text-slate-300 leading-tight px-1">${esc(t('mail_failed'))}</div></div>
      </div>
    </div>
    <div class="max-h-80 overflow-y-auto divide-y divide-slate-100">
      ${b.requests.length ? `<div class="px-4 pt-3 pb-1 text-[11px] font-extrabold text-slate-500">${esc(t('bellPendingReq'))}</div>
        ${b.requests.map(r => `<button onclick="${go('requests')}" class="w-full text-start px-4 py-2.5 hover:bg-slate-50 flex items-start gap-3">
          <i class="fa-solid ${r.status === 'payment_received' ? 'fa-money-check-dollar text-sky-600' : 'fa-hourglass-half text-amber-600'} mt-1 shrink-0"></i>
          <div class="min-w-0"><div class="text-xs font-bold text-massar-navy truncate"><span class="font-latin">${esc(r.ref)}</span> — ${esc(r.org_name)}</div>
          <div class="text-[11px] text-slate-500">${esc(t('kind_' + r.kind))} • ${esc(t('plan_' + r.plan))} • ${esc(t('rs_' + r.status))}</div></div></button>`).join('')}` : ''}
      ${b.subscriptions.length ? `<div class="px-4 pt-3 pb-1 text-[11px] font-extrabold text-slate-500">${esc(t('bellSubs'))}</div>
        ${b.subscriptions.map(s => `<button onclick="${go('institutions')}" class="w-full text-start px-4 py-2.5 hover:bg-slate-50 flex items-start gap-3">
          <i class="fa-solid ${s.expired ? 'fa-lock text-rose-600' : 'fa-calendar-xmark text-amber-600'} mt-1 shrink-0"></i>
          <div class="min-w-0"><div class="text-xs font-bold text-massar-navy truncate">${esc(s.name)}</div>
          <div class="text-[11px] text-slate-500">${esc(s.expired ? t('subExpiredOn', { d: s.end_date }) : t('subExpiresIn', { n: s.daysLeft, d: s.end_date }))}</div></div></button>`).join('')}` : ''}
      ${b.failedEmails ? `<button onclick="${go('outbox')}" class="w-full text-start px-4 py-2.5 hover:bg-slate-50 flex items-start gap-3"><i class="fa-solid fa-envelope-circle-check text-rose-600 mt-1"></i>
        <div class="text-xs font-bold text-massar-navy">${esc(t('bellFailedMail', { n: b.failedEmails }))}</div></button>` : ''}
      ${!b.count ? `<div class="p-6 text-center text-xs text-slate-500">${esc(t('bellAdminNothing'))}</div>` : ''}
    </div>
    <div class="p-3 border-t border-slate-100 bg-slate-50 flex justify-end">
      <button onclick="${go('requests')}" class="px-3 py-2 rounded-xl bg-massar-navy text-white text-[11px] font-bold">${esc(t('menu_admin'))}</button>
    </div>`;
}

function renderBellPanel() {
  const panel = document.getElementById('bellPanel');
  if (isSuper()) { renderAdminBellPanel(panel); return; }
  const alerts = S.bell?.alerts || [];
  const groups = { overdue: [], due: [], near: [] };
  alerts.forEach(a => groups[a.status]?.push(a));
  const pushState = pushStatus();
  panel.innerHTML = `
    <div class="p-4 bg-massar-navy text-white">
      <div class="text-sm font-extrabold">${esc(t('bellHeader'))}</div>
      <div class="grid grid-cols-3 gap-2 mt-3 text-center">
        ${['overdue', 'due', 'near'].map(s => `<div class="bg-white/10 rounded-xl py-2"><div class="text-lg font-extrabold">${groups[s].length}</div><div class="text-[10px] text-slate-300 leading-tight px-1">${esc(t('status_' + s))}</div></div>`).join('')}
      </div>
    </div>
    <div class="max-h-80 overflow-y-auto divide-y divide-slate-100">
      ${alerts.length ? ['overdue', 'due', 'near'].filter(s => groups[s].length).map(s => `
        <div class="px-4 pt-3 pb-1 text-[11px] font-extrabold text-slate-500 uppercase">${esc(t('status_' + s))}</div>
        ${groups[s].map(a => `
          <button onclick="navigateTo('${can('workflow.approve') && s !== 'near' ? 'workflow' : 'lifecycle'}')" class="w-full text-start px-4 py-2.5 hover:bg-slate-50 flex items-start gap-3">
            <i class="fa-solid ${STATUS_ICON[s]} mt-1 shrink-0"></i>
            <div class="min-w-0"><div class="text-xs font-bold text-massar-navy truncate"><span class="font-latin">${esc(a.ref_code)}</span> — ${esc(a.subject)}</div>
            <div class="text-[11px] text-slate-500">${esc(a.unit_name)} • ${a.dueYear} • ${esc(t('disp_' + a.disposition))}</div></div>
          </button>`).join('')}`).join('')
      : `<div class="p-6 text-center text-xs text-slate-500">${esc(t('noAlerts'))}</div>`}
      ${S.bell?.items?.length ? `<div class="px-4 pt-3 pb-1 text-[11px] font-extrabold text-slate-500">${esc(t('bellRecent'))}</div>
        ${S.bell.items.slice(0, 5).map(n => `<div class="px-4 py-2 text-[11px] ${n.read_at ? 'text-slate-500' : 'text-massar-navy font-semibold'}"><div>${esc(n.title)}</div><div class="text-slate-500 font-normal">${esc(n.body || '')} • ${fmtDate(n.created_at, true)}</div></div>`).join('')}` : ''}
    </div>
    <div class="p-3 border-t border-slate-100 bg-slate-50 space-y-2">
      <p class="text-[11px] text-slate-500"><i class="fa-regular fa-envelope text-massar-teal"></i> ${esc(t('bellWeekly'))}</p>
      <div class="flex items-center gap-2">
        ${pushState === 'on'
          ? `<span class="flex-1 text-[11px] font-bold text-emerald-700"><i class="fa-solid fa-desktop"></i> ${esc(t('bellPushOn'))}</span>`
          : pushState === 'unsupported' ? `<span class="flex-1"></span>`
          : `<button onclick="ensurePushSubscription(true).then(renderBellPanel)" class="flex-1 px-3 py-2 rounded-xl bg-massar-tealSoft text-massar-teal text-[11px] font-bold border border-massar-teal/30"><i class="fa-solid fa-desktop"></i> ${esc(t('bellEnablePush'))}</button>`}
        <button onclick="navigateTo('dashboard')" class="px-3 py-2 rounded-xl bg-massar-navy text-white text-[11px] font-bold">${esc(t('bellSeeAll'))}</button>
      </div>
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

  try { S.config = await api('GET', '/api/config'); } catch (_) { S.config = { prices: { '1y': 180000, '2y': 320000 }, payment: {} }; }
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
  if (S.me && view && view !== S.view) navigateTo(view);
});
