/* MASSAR — workspace modules. */
'use strict';

const C = () => document.getElementById('moduleContainer');
const DISP_BADGE = { permanent: 'bg-emerald-50 text-emerald-700 border border-emerald-200', eliminate: 'bg-amber-50 text-amber-800 border border-amber-200', sampling: 'bg-violet-50 text-violet-700 border border-violet-200' };
const UNIT_TYPES = ['directorate_general', 'directorate', 'department', 'service', 'office', 'branch'];
const UNIT_ROLES = ['correspondent', 'supervisor', 'approver'];
const DISPOSITIONS = ['permanent', 'eliminate', 'sampling'];
const INST_ROLES = ['admin', 'supervisor', 'approver', 'correspondent', 'viewer'];
const INPUT = 'w-full rounded-xl border border-slate-300 focus:border-massar-teal focus:ring-2 focus:ring-massar-teal/20 outline-none p-2.5 text-sm bg-white';
const LBL = 'block text-xs font-bold text-massar-navy mb-1';

let renderSeq = 0;
async function renderCurrentModule() {
  const seq = ++renderSeq;
  const pages = {
    dashboard: renderDashboard, structure: renderStructure, tgda: renderTgda, lifecycle: renderLifecycle, workflow: renderWorkflow,
    reports: renderReports, references: renderReferences, guide: renderGuide, kiosque: renderKiosque, settings: renderSettings, admin: renderAdmin, offers: renderOffers,
  };
  const fn = pages[S.view] || renderDashboard;
  if (!C().innerHTML.trim()) C().innerHTML = `<div class="p-10 text-center text-sm text-slate-400"><i class="fa-solid fa-circle-notch fa-spin"></i> ${esc(t('loading'))}</div>`;
  try {
    const html = await fn();
    if (seq === renderSeq && html !== undefined) C().innerHTML = html;
    if (seq === renderSeq && typeof afterRender[S.view] === 'function') afterRender[S.view]();
  } catch (e) {
    if (seq === renderSeq) C().innerHTML = `<div class="p-6 bg-rose-50 border border-rose-200 rounded-2xl text-sm text-rose-700">${esc(errMsg(e))}</div>`;
  }
}
const afterRender = {};

function guardWrite() {
  if (!subActive()) { showToast(t('err_subscription_expired'), 'error'); return false; }
  return true;
}

// ---------------------------------------------------------------- long lists: first 20, then "show more"
// Everything is rendered (search, counts and exports stay complete); items past the first batch are
// only hidden, and the button reveals them 20 at a time without reloading anything.
const LIST_STEP = 20;
const capped = items => items.map((h, i) => (i < LIST_STEP ? h : h.replace(/^(\s*<[a-z]+)/i, '$1 data-more hidden'))).join('');
function moreButton(listId, total) {
  if (total <= LIST_STEP) return '';
  return `<div id="${listId}-more" class="pt-4 flex flex-wrap items-center justify-center gap-2 no-print no-pdf">
    <button type="button" onclick="showMore('${listId}')" class="px-4 py-2 rounded-xl border border-slate-300 hover:border-massar-teal hover:text-massar-teal text-massar-navy text-xs font-bold flex items-center gap-2 transition-colors">
      <i class="fa-solid fa-chevron-down text-[10px]"></i><span>${esc(t('loadMore'))}</span><span data-count class="font-latin text-slate-400 font-semibold" dir="ltr">${LIST_STEP} / ${total}</span></button>
    <button type="button" onclick="showMore('${listId}', true)" class="px-3 py-2 rounded-xl text-massar-teal hover:underline text-xs font-bold">${esc(t('showAll'))}</button></div>`;
}
function showMore(listId, all = false) {
  const box = document.getElementById(listId);
  const bar = document.getElementById(listId + '-more');
  if (!box || !bar) return;
  const hidden = [...box.querySelectorAll('[data-more][hidden]')];
  hidden.slice(0, all ? hidden.length : LIST_STEP).forEach(el => el.removeAttribute('hidden'));
  const total = box.querySelectorAll('[data-more]').length + LIST_STEP;
  const shown = total - box.querySelectorAll('[data-more][hidden]').length;
  if (shown >= total) bar.remove();
  else bar.querySelector('[data-count]').textContent = `${shown} / ${total}`;
}

function pageHeader(title, desc, actions = '', descHtml = false) {
  return `<div class="bg-white p-5 rounded-2xl border border-massar-border shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
    <div class="min-w-0"><h1 class="text-xl sm:text-2xl font-extrabold text-massar-navy">${esc(title)}</h1>
    <p class="text-xs sm:text-sm text-slate-500 mt-1">${descHtml ? desc : esc(desc)}</p></div>
    ${actions ? `<div class="flex flex-wrap items-center lg:justify-end gap-2 lg:shrink-0 lg:max-w-[55%]">${actions}</div>` : ''}</div>`;
}
const btn = (onclick, icon, label, cls = 'bg-massar-teal hover:bg-massar-tealLight') =>
  `<button onclick="${onclick}" class="px-4 py-2.5 rounded-xl ${cls} text-white text-xs font-bold flex items-center gap-2 shadow-xs sm:whitespace-nowrap"><i class="fa-solid ${icon}"></i><span>${esc(label)}</span></button>`;
const formButtons = label => `<div class="flex justify-end gap-2 pt-2">
  <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold">${esc(t('cancel'))}</button>
  <button type="submit" class="px-5 py-2 rounded-xl bg-massar-teal hover:bg-massar-tealLight text-white text-xs font-bold disabled:opacity-60">${esc(label)}</button></div>`;
const options = (list, selected, labelFn) => list.map(v => `<option value="${esc(v)}" ${String(v) === String(selected ?? '') ? 'selected' : ''}>${esc(labelFn(v))}</option>`).join('');
const statusBadge = s => `<span class="inline-block whitespace-nowrap px-2.5 py-1 rounded-full text-[11px] font-bold border ${STATUS_BADGE[s]}">${esc(t('status_' + s))}</span>`;

function parseJson(s) { try { return JSON.parse(s || '{}') || {}; } catch (_) { return {}; } }

// =========================================================================
// 1. DASHBOARD
// =========================================================================
async function renderDashboard() {
  const d = await api('GET', '/api/app/dashboard');
  const total = Math.max(d.total, 1);
  const pct = n => Math.round((n / total) * 100);
  if (S.bell && typeof updateBellBadge === 'function') updateBellBadge();   // badge = what is new, not the total

  const bar = (label, value, color, phase) => `
    <button type="button" onclick="openLifecycleWith({ phase: '${phase}' })" title="${esc(t('openFiltered'))}" class="text-start w-full rounded-xl -mx-2 px-2 py-1.5 hover:bg-slate-50 transition-colors"><div class="flex justify-between text-xs font-bold mb-1 gap-2"><span class="text-massar-navy">${esc(label)}</span><span class="${color.text} whitespace-nowrap">${esc(t('cardsN', { n: value }))} (${pct(value)}%)</span></div>
    <div class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden"><div class="h-full ${color.bar} rounded-full" style="width:${pct(value)}%"></div></div></button>`;

  return `<div class="space-y-6">
    <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-massar-border shadow-xs">
      <div><div class="flex items-center gap-2 flex-wrap"><h1 class="text-xl sm:text-2xl font-extrabold text-massar-navy">${esc(t('dashTitle'))}</h1>
        <span class="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-massar-tealSoft text-massar-teal border border-massar-teal/20">${esc(t('refYear', { y: d.year }))}</span></div>
        <p class="text-xs sm:text-sm text-slate-500 mt-1">${esc(t('dashDesc'))}</p></div>
      <div class="flex flex-wrap gap-2">
        ${can('cards.write') ? btn("navigateTo('lifecycle'); setTimeout(openCardModal, 350)", 'fa-plus', t('newCard')) : ''}
        ${btn("navigateTo('reports')", 'fa-print', t('dueStatement'), 'bg-massar-navy hover:bg-massar-navyDark')}
      </div>
    </div>

    ${setupChecklistHtml(d.setup)}
    <div class="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
      <button type="button" onclick="openLifecycleWith({ status: 'active' })" title="${esc(t('openFiltered'))}" class="text-start bg-white rounded-2xl border border-massar-border p-5 shadow-xs flex items-center justify-between hover:shadow-md hover:-translate-y-0.5 hover:border-massar-teal transition-all">
        <div><div class="text-xs font-bold text-slate-500">${esc(t('kpiActive'))}</div><div class="text-3xl font-extrabold text-massar-navy mt-1">${d.kpis.active}</div><div class="text-[11px] text-emerald-600 font-semibold mt-1">${esc(t('kpiActiveSub'))}</div></div>
        <div class="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-xl"><i class="fa-solid fa-box-archive"></i></div></button>
      <button type="button" onclick="openLifecycleWith({ status: 'near' })" title="${esc(t('openFiltered'))}" class="text-start bg-white rounded-2xl border border-massar-border p-5 shadow-xs flex items-center justify-between hover:shadow-md hover:-translate-y-0.5 hover:border-massar-teal transition-all">
        <div><div class="text-xs font-bold text-slate-500">${esc(t('kpiNear'))}</div><div class="text-3xl font-extrabold text-sky-700 mt-1">${d.kpis.near}</div><div class="text-[11px] text-sky-600 font-semibold mt-1">${esc(t('kpiNearSub'))}</div></div>
        <div class="w-12 h-12 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center text-xl"><i class="fa-solid fa-hourglass-half"></i></div></button>
      <button type="button" onclick="openLifecycleWith({ status: 'due' })" title="${esc(t('openFiltered'))}" class="text-start bg-white rounded-2xl border border-amber-200 p-5 shadow-xs flex items-center justify-between hover:shadow-md hover:-translate-y-0.5 hover:border-massar-teal transition-all">
        <div><div class="text-xs font-bold text-slate-500">${esc(t('kpiDue', { y: d.year }))}</div><div class="text-3xl font-extrabold text-amber-600 mt-1">${d.kpis.due}</div><div class="text-[11px] text-amber-700 font-semibold mt-1">${esc(t('kpiDueSub'))}</div></div>
        <div class="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 flex items-center justify-center text-xl"><i class="fa-solid fa-bell"></i></div></button>
      <button type="button" onclick="openLifecycleWith({ status: 'overdue' })" title="${esc(t('openFiltered'))}" class="text-start bg-white rounded-2xl border border-rose-200 p-5 shadow-xs flex items-center justify-between hover:shadow-md hover:-translate-y-0.5 hover:border-massar-teal transition-all">
        <div><div class="text-xs font-bold text-slate-500">${esc(t('kpiOverdue'))}</div><div class="text-3xl font-extrabold text-rose-600 mt-1">${d.kpis.overdue}</div><div class="text-[11px] text-rose-600 font-semibold mt-1">${esc(t('kpiOverdueSub'))}</div></div>
        <div class="w-12 h-12 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center text-xl"><i class="fa-solid fa-triangle-exclamation"></i></div></button>
    </div>

    <div class="bg-white rounded-2xl border border-massar-border p-5 sm:p-6 shadow-xs">
      <h2 class="text-base font-extrabold text-massar-navy flex items-center gap-2 mb-1"><i class="fa-solid fa-layer-group text-massar-teal"></i><span>${esc(t('phasesTitle'))}</span></h2>
      <p class="text-xs text-slate-500 mb-5">${esc(t('phasesDesc'))}</p>
      <div class="grid grid-cols-1 lg:grid-cols-2 gap-x-10 gap-y-4">
        ${bar(t('ph_current'), d.phases.current, { text: 'text-massar-teal', bar: 'bg-massar-teal' }, 'current')}
        ${bar(t('ph_intermediate'), d.phases.intermediate, { text: 'text-massar-navyLight', bar: 'bg-massar-navyLight' }, 'intermediate')}
        ${bar(t('ph_final'), d.phases.final, { text: 'text-rose-600', bar: 'bg-rose-500' }, 'final')}
        ${bar(t('ph_permanent'), d.phases.permanent, { text: 'text-emerald-700', bar: 'bg-emerald-600' }, 'permanent')}
        ${bar(t('ph_eliminate'), d.phases.eliminate, { text: 'text-amber-700', bar: 'bg-amber-500' }, 'eliminate')}
      </div>
      <div class="mt-6 pt-4 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
        <button type="button" onclick="openLifecycleWith()" class="hover:text-massar-teal transition-colors">${esc(t('totalCards'))} <strong class="text-massar-navy">${d.total}</strong> <i class="fa-solid fa-arrow-left ltr:rotate-180 text-[10px] ms-1"></i></button>
        <span class="text-massar-teal font-bold">${esc(t('accuracy'))}</span>
      </div>
    </div>

    <div class="bg-white rounded-2xl border border-massar-border p-5 sm:p-6 shadow-xs">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
        <div><h2 class="text-base font-extrabold text-massar-navy flex items-center gap-2"><i class="fa-solid fa-bell text-amber-500"></i><span>${esc(t('alertsTitle'))}</span></h2>
        <p class="text-xs text-slate-500">${esc(t('alertsDesc'))}</p></div>
        <button onclick="navigateTo('workflow')" class="text-xs font-bold text-massar-teal hover:underline">${esc(t('gotoWorkflow'))}</button>
      </div>
      <div id="dbAlerts" class="divide-y divide-slate-100">
        ${d.alerts.length ? capped(d.alerts.map(a => `
          <div onclick="openCardFromList(${a.id})" class="py-3.5 px-2 -mx-2 rounded-xl flex items-start gap-3 cursor-pointer hover:bg-slate-50 transition-colors">
            <span class="px-2.5 py-1 rounded-lg text-[11px] font-bold border ${STATUS_BADGE[a.status]} shrink-0 mt-0.5 sm:w-36 text-center whitespace-nowrap">${esc(t('status_' + a.status))}</span>
            <div class="min-w-0"><div class="text-sm font-extrabold text-massar-navy"><span class="font-latin">${esc(a.ref_code)}</span> — ${esc(a.subject)}</div>
            <div class="text-xs text-slate-500 mt-0.5">${t('alertMeta', { unit: esc(a.unit_name), y: a.closing_year, n: a.current_years + a.intermediate_years, due: a.dueYear, disp: esc(t('disp_' + a.disposition)) })}</div></div>
          </div>`)) + moreButton('dbAlerts', d.alerts.length) : `<div class="py-6 text-center text-xs text-slate-500">${esc(t('noAlerts'))}</div>`}
      </div>
    </div>
  </div>`;
}

// =========================================================================
// 2. ORGANIZATIONAL STRUCTURE (add / edit / delete + history)
// =========================================================================
let unitsCache = [];
// Classification plan colours: directions in blue, services (and lower levels) in green.
const DIRECTION_TYPES = ['directorate_general', 'directorate'];
const isDirection = u => DIRECTION_TYPES.includes(u.type);
const PLAN_CHIP = { dir: 'bg-blue-50 text-blue-800 border border-blue-200', svc: 'bg-emerald-50 text-emerald-800 border border-emerald-200' };
const PLAN_BAR = { dir: 'border-blue-600', svc: 'border-emerald-500' };

/** Units in tree order (each parent followed by its children), with their depth. */
function planTree(units) {
  const byParent = new Map();
  units.forEach(u => { const k = units.some(p => p.id === u.parent_id) ? u.parent_id : null; if (!byParent.has(k)) byParent.set(k, []); byParent.get(k).push(u); });
  const natural = (a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true });
  const out = [];
  const walk = (pid, depth) => (byParent.get(pid) || []).sort(natural).forEach(u => { out.push({ ...u, depth }); walk(u.id, depth + 1); });
  walk(null, 0);
  return out;
}

async function renderStructure() {
  const { units, history } = await api('GET', '/api/app/units');
  unitsCache = units;
  const w = can('units.write');
  return `<div class="space-y-6">
    ${pageHeader(t('stTitle'), t('stDesc'), w ? btn('openUnitModal()', 'fa-plus', t('addUnit')) : '')}
    <div class="bg-white rounded-2xl border border-massar-border shadow-xs overflow-hidden">
      <div class="p-4 border-b border-slate-100 bg-slate-50/70 flex items-center justify-between gap-2 flex-wrap">
        <span class="text-xs font-extrabold text-massar-navy"><i class="fa-solid fa-sitemap text-massar-teal rtl:ml-1.5 ltr:mr-1.5"></i>${esc(t('unitsTable', { n: units.length }))}</span>
        <span class="flex items-center gap-3 text-[11px] font-bold">
          <span class="flex items-center gap-1.5 text-blue-800"><span class="w-3 h-3 rounded-sm bg-blue-600"></span>${esc(t('legendDirection'))}</span>
          <span class="flex items-center gap-1.5 text-emerald-800"><span class="w-3 h-3 rounded-sm bg-emerald-500"></span>${esc(t('legendService'))}</span>
        </span>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-start border-collapse text-xs sm:text-sm">
          <thead><tr class="bg-massar-navy text-white text-xs">
            <th class="py-3 px-4 text-start">${esc(t('th_code'))}</th><th class="py-3 px-4 text-start">${esc(t('th_unitName'))}</th><th class="py-3 px-4 text-start">${esc(t('th_level'))}</th>
            <th class="py-3 px-4 text-start">${esc(t('th_parent'))}</th><th class="py-3 px-4 text-start">${esc(t('th_corr'))}</th><th class="py-3 px-4 text-start">${esc(t('th_role'))}</th>
            ${w ? `<th class="py-3 px-4 text-center">${esc(t('actions'))}</th>` : ''}</tr></thead>
          <tbody id="planBody" class="divide-y divide-slate-100">
            ${units.length ? capped(planTree(units).map(u => { const k = isDirection(u) ? 'dir' : 'svc'; return `<tr data-unit="${u.id}" class="hover:bg-slate-50 transition-colors">
              <td class="py-3 px-4 font-latin font-bold ${k === 'dir' ? 'text-blue-700' : 'text-emerald-700'} rtl:border-r-4 ltr:border-l-4 ${PLAN_BAR[k]}">${esc(u.code)}</td>
              <td class="py-3 px-4 font-bold ${k === 'dir' ? 'text-blue-900' : 'text-emerald-900'}" style="padding-inline-start:${1 + u.depth * 1.4}rem">${u.depth ? '<span class="text-slate-400">└ </span>' : ''}${esc(u.name)}</td>
              <td class="py-3 px-4"><span class="px-2 py-0.5 rounded-md text-xs font-semibold ${PLAN_CHIP[k]}">${esc(t('ut_' + u.type))}</span></td>
              <td class="py-3 px-4 text-slate-600 text-xs">${esc(u.parent_name || t('none'))}</td>
              <td class="py-3 px-4 font-semibold text-slate-800">${u.correspondent ? `<i class="fa-regular fa-user text-massar-teal rtl:ml-1 ltr:mr-1"></i>${esc(u.correspondent)}` : t('none')}</td>
              <td class="py-3 px-4"><span class="inline-block whitespace-nowrap px-2.5 py-0.5 rounded-full bg-massar-tealSoft text-massar-teal text-[11px] font-bold">${esc(t('ur_' + u.role))}</span></td>
              ${w ? `<td class="py-3 px-4"><div class="flex items-center justify-center gap-1.5">
                <button onclick="openUnitModal(${u.id})" class="px-2.5 py-1 rounded-lg border border-slate-200 hover:border-massar-teal text-massar-navy text-xs font-bold whitespace-nowrap">${esc(t('editAssign'))}</button>
                ${units.length > 1 ? `<button onclick="openMergeModal(${u.id})" class="px-2.5 py-1 rounded-lg border border-slate-200 hover:border-massar-teal text-massar-navy text-xs" title="${esc(t('mergeUnit'))}"><i class="fa-solid fa-code-merge"></i></button>` : ''}
                <button onclick="deleteUnit(${u.id})" class="px-2.5 py-1 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-bold" title="${esc(t('del'))}"><i class="fa-regular fa-trash-can"></i></button>
              </div></td>` : ''}
            </tr>`; })) : `<tr><td colspan="7" class="py-8 text-center text-xs text-slate-500">${esc(t('noUnits'))}</td></tr>`}
          </tbody>
        </table>
      </div>${moreButton('planBody', units.length)}
    </div>

    <div class="bg-white rounded-2xl border border-massar-border p-5 shadow-xs">
      <h2 class="text-base font-extrabold text-massar-navy mb-3 flex items-center gap-2"><i class="fa-solid fa-clock-rotate-left text-massar-teal"></i><span>${esc(t('histTitle'))}</span></h2>
      <div id="stHistory" class="space-y-2.5">
        ${history.length ? capped(history.map(h => {
          const note = parseJson(h.note);
          const parts = [];
          if (h.type === 'created' && note.corr) parts.push(t('corrAssigned', { c: note.corr }));
          if (note.old_name) parts.push(t('prevName', { n: note.old_name }));
          if (note.into) parts.push(t('mergedInto', { u: note.into, cards: note.moved?.cards ?? 0, rules: note.moved?.rules ?? 0 }));
          if (note.reason) parts.push(t('reasonL', { r: note.reason }));
          const tone = h.type === 'deleted' ? 'bg-rose-600' : h.type === 'merged' ? 'bg-violet-600' : 'bg-massar-navy';
          return `<div class="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
            <div><span class="px-2 py-0.5 rounded-md ${tone} text-white font-bold rtl:ml-2 ltr:mr-2">${esc(t('hist_' + h.type))}</span><strong class="text-massar-navy">${esc(h.unit_label)}</strong>
            ${parts.length ? `<p class="text-slate-600 mt-1">${esc(parts.join(' '))}</p>` : ''}</div>
            <div class="text-slate-400 shrink-0 text-[11px]"><div><i class="fa-regular fa-calendar rtl:ml-1 ltr:mr-1"></i>${fmtDate(h.created_at, true)}</div><div>${esc(t('by', { u: h.user_name }))}</div></div>
          </div>`;
        })) : `<div class="text-xs text-slate-500">${esc(t('noData'))}</div>`}
      </div>${moreButton('stHistory', history.length)}
    </div>
  </div>`;
}

function openUnitModal(id) {
  if (!guardWrite()) return;
  const u = id ? unitsCache.find(x => x.id === id) : null;
  const parents = unitsCache.filter(x => !u || x.id !== u.id);
  openModal(`<form id="unitForm" class="space-y-4">
    ${modalHeader(esc(t(u ? 'editUnitTitle' : 'addUnitTitle')))}
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('lblUnitCode'))}</label><input name="code" required maxlength="30" value="${esc(u?.code || '')}" placeholder="DSI-05" class="${INPUT} font-latin" /></div>
      <div><label class="${LBL}">${esc(t('lblUnitType'))}</label><select name="type" class="${INPUT}">${options(UNIT_TYPES, u?.type || 'directorate', v => t('ut_' + v))}</select></div>
    </div>
    <div><label class="${LBL}">${esc(t('lblUnitName'))}</label><input name="name" required maxlength="200" value="${esc(u?.name || '')}" placeholder="${esc(t('phUnitName'))}" class="${INPUT}" /></div>
    <div><label class="${LBL}">${esc(t('lblParent'))}</label><select name="parent_id" class="${INPUT}"><option value="">${esc(t('noParent'))}</option>${options(parents.map(p => p.id), u?.parent_id, v => { const p = parents.find(x => x.id === v); return `${p.code} — ${p.name}`; })}</select></div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('lblCorr'))}</label><input name="correspondent" maxlength="120" value="${esc(u?.correspondent || '')}" placeholder="${esc(t('phCorr'))}" class="${INPUT}" /></div>
      <div><label class="${LBL}">${esc(t('lblRoleLevel'))}</label><select name="role" class="${INPUT}">${options(UNIT_ROLES, u?.role || 'correspondent', v => t('ur_' + v))}</select></div>
    </div>
    ${u ? `<div><label class="${LBL}">${esc(t('lblReason'))}</label><input name="reason" required maxlength="500" value="${esc(t('defaultReason'))}" class="${INPUT}" /></div>` : ''}
    ${formButtons(t(u ? 'approveEdit' : 'saveUnit'))}
  </form>`);
  bindForm('unitForm', async d => {
    if (u) await api('PUT', `/api/app/units/${u.id}`, d); else await api('POST', '/api/app/units', d);
    closeModal(); showToast(t(u ? 'unitUpdated' : 'unitAdded')); renderCurrentModule();
  });
}

function deleteUnit(id) {
  if (!guardWrite()) return;
  const u = unitsCache.find(x => x.id === id);
  if (u.children_count || u.rules_count || u.cards_count) {
    openModal(`${modalHeader(esc(t('delUnitTitle')))}
      <div class="bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-900 flex gap-2"><i class="fa-solid fa-triangle-exclamation mt-1"></i><span>${esc(t('delUnitBlocked', { children: u.children_count, rules: u.rules_count, cards: u.cards_count }))}</span></div>
      <div class="flex justify-end gap-2 pt-4"><button onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold">${esc(t('close'))}</button>
        ${unitsCache.length > 1 ? `<button onclick="openMergeModal(${u.id})" class="px-5 py-2 rounded-xl bg-massar-navy text-white text-xs font-bold"><i class="fa-solid fa-code-merge"></i> ${esc(t('mergeUnit'))}</button>` : ''}</div>`);
    return;
  }
  confirmDialog({
    title: t('delUnitTitle'), message: esc(t('delUnitConfirm', { name: `${u.name} (${u.code})` })), confirmLabel: t('del'), reasonLabel: t('lblDelReason'),
    onConfirm: async reason => {
      try { await api('DELETE', `/api/app/units/${id}`, { reason }); closeModal(); showToast(t('unitDeleted')); renderCurrentModule(); } catch (e) { toastErr(e); }
    },
  });
}

function openMergeModal(id) {
  if (!guardWrite()) return;
  const u = unitsCache.find(x => x.id === id);
  const targets = unitsCache.filter(x => x.id !== id);
  openModal(`<form id="mergeForm" class="space-y-4">
    ${modalHeader(esc(t('mergeTitle', { n: `${u.name} (${u.code})` })))}
    <p class="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-3">${esc(t('mergeDesc', { cards: u.cards_count, rules: u.rules_count, children: u.children_count, users: u.users_count }))}</p>
    <div><label class="${LBL}">${esc(t('lblMergeTarget'))}</label><select name="target_id" required class="${INPUT}">${options(targets.map(x => x.id), targets[0]?.id, v => { const x = targets.find(y => y.id === v); return `${x.code} — ${x.name}`; })}</select></div>
    <div><label class="${LBL}">${esc(t('lblReason'))}</label><input name="reason" required maxlength="500" class="${INPUT}" /></div>
    ${formButtons(t('mergeUnit'))}
  </form>`);
  bindForm('mergeForm', async d => {
    await api('POST', `/api/app/units/${id}/merge`, d);
    closeModal(); showToast(t('merged')); renderCurrentModule();
  });
}

// =========================================================================
// 3. TGDA — official two-level header format
// =========================================================================
let rulesCache = [];
async function renderTgda() {
  const [{ rules, log }, { units }] = await Promise.all([api('GET', '/api/app/rules'), api('GET', '/api/app/units')]);
  rulesCache = rules; unitsCache = units;
  const w = can('rules.write');
  const th = 'py-2.5 px-2 text-center font-extrabold align-middle';
  return `<div class="space-y-6">
    ${pageHeader(t('tgTitle'), t('tgDesc'), `
      ${btn('generateTgdaExcel()', 'fa-file-excel', t('generateExcel'), 'bg-emerald-700 hover:bg-emerald-800')}
      ${w ? btn('openImportExcel()', 'fa-file-import', t('importExcel'), 'bg-massar-navyLight hover:bg-massar-navy') : ''}
      ${btn("exportPdf('tgdaPrintable', 'MASSAR_TGDA')", 'fa-file-pdf', t('exportTablePdf'), 'bg-massar-navy hover:bg-massar-navyDark')}
      ${w ? btn('openRuleModal()', 'fa-plus', t('addRule')) : ''}`, true)}

    <div class="bg-white rounded-2xl border border-massar-border shadow-xs overflow-hidden">
      <div class="p-4 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
        <span class="text-xs font-extrabold text-massar-navy"><i class="fa-solid fa-table-list text-massar-teal rtl:ml-1.5 ltr:mr-1.5"></i>${esc(t('rulesTable', { n: rules.length }))}</span>
        <span class="text-[11px] text-slate-500">${esc(t('formula'))}</span>
      </div>
      <div class="overflow-x-auto p-4">
        <div id="tgdaPrintable" class="bg-white">
          <h3 class="text-base font-extrabold text-massar-navy mb-3 text-center">${esc(t('tableFormTitle'))}${S.me.institution ? ` — ${esc(S.me.institution.name)}` : ''}</h3>
          <table class="tgda-grid w-full border-collapse text-xs min-w-[1000px]">
            <thead>
              <tr>
                <th rowspan="2" class="${th} w-[70px]">${esc(t('th_fileCode'))}</th>
                <th rowspan="2" class="${th}">${esc(t('th_fileTitle'))}</th>
                <th rowspan="2" class="${th}">${esc(t('th_fileDesc'))}</th>
                <th rowspan="2" class="${th} w-[80px]">${esc(t('th_medium'))}</th>
                <th colspan="2" class="${th}">${esc(t('th_holder'))}</th>
                <th colspan="2" class="${th}">${esc(t('th_retention'))}</th>
                <th rowspan="2" class="${th} w-[110px]">${esc(t('th_histValue'))}</th>
                <th rowspan="2" class="${th}">${esc(t('th_notes'))}</th>
                ${w ? `<th rowspan="2" class="${th} no-pdf no-print w-[90px]">${esc(t('actions'))}</th>` : ''}
              </tr>
              <tr>
                <th class="${th}">${esc(t('th_main'))}</th>
                <th class="${th}">${esc(t('th_secondary'))}</th>
                <th class="${th} w-[80px]">${esc(t('th_office'))}<div class="font-semibold text-[10px] text-slate-500">${esc(t('th_value1'))}</div></th>
                <th class="${th} w-[90px]">${esc(t('th_temp'))}<div class="font-semibold text-[10px] text-slate-500">${esc(t('th_value2'))}</div></th>
              </tr>
            </thead>
            <tbody id="rulesBody">
              ${rules.length ? capped(rules.map(r => `<tr data-rule="${r.id}" class="align-top hover:bg-slate-50">
                <td class="py-2.5 px-2 text-center font-latin font-extrabold text-massar-navy">${esc(r.code)}</td>
                <td class="py-2.5 px-2 font-bold text-massar-navy">${esc(r.title)}</td>
                <td class="py-2.5 px-2 text-slate-600 leading-relaxed">${esc(r.description)}</td>
                <td class="py-2.5 px-2 text-center text-slate-700">${esc(r.medium)}</td>
                <td class="py-2.5 px-2 font-semibold text-massar-navy">${esc(r.unit_name || '')}</td>
                <td class="py-2.5 px-2 text-slate-600">${esc(r.secondary_holder)}</td>
                <td class="py-2.5 px-2 text-center font-extrabold text-massar-navy">${esc(t('years', { n: r.current_years }))}</td>
                <td class="py-2.5 px-2 text-center font-extrabold text-massar-navy">${esc(t('years', { n: r.intermediate_years }))}</td>
                <td class="py-2.5 px-2 text-center"><span class="inline-block px-2 py-0.5 rounded-lg font-bold text-[11px] ${DISP_BADGE[r.disposition]}">${esc(t('disp_' + r.disposition))}</span>
                  ${r.historical_value ? `<div class="text-[10px] text-slate-500 mt-1">${esc(r.historical_value)}</div>` : ''}</td>
                <td class="py-2.5 px-2 text-slate-600">${esc(r.notes)}</td>
                ${w ? `<td class="py-2.5 px-2 no-pdf no-print"><div class="flex flex-col gap-1 items-stretch">
                  <button onclick="openRuleModal(${r.id})" class="px-2 py-1 rounded-lg border border-slate-200 hover:border-massar-teal text-massar-navy font-bold">${esc(t('edit'))}</button>
                  <button onclick="deleteRule(${r.id})" class="px-2 py-1 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600 font-bold">${esc(t('del'))}</button></div></td>` : ''}
              </tr>`)) : `<tr><td colspan="11" class="py-8 text-center text-slate-500">${esc(t('noRules'))}</td></tr>`}
            </tbody>
          </table>
        </div>${moreButton('rulesBody', rules.length)}
      </div>
    </div>

    <div class="bg-white rounded-2xl border border-massar-border p-5 shadow-xs">
      <h2 class="text-base font-extrabold text-massar-navy mb-3 flex items-center gap-2"><i class="fa-solid fa-file-signature text-massar-teal"></i><span>${esc(t('ruleLogTitle'))}</span></h2>
      <div id="ruleLog" class="space-y-2.5">
        ${log.length ? capped(log.map(l => {
          const d = parseJson(l.details);
          const change = t('rl_' + l.change_type, { title: d.title, cy: d.cy, iy: d.iy, disp: t('disp_' + d.disp), pcy: d.prev?.cy, piy: d.prev?.iy, pdisp: d.prev ? t('disp_' + d.prev.disp) : '' });
          const impact = t('impact_' + l.change_type, { code: l.rule_code, n: d.affected ?? 0 });
          return `<div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 text-xs flex flex-col md:flex-row md:items-center justify-between gap-2">
            <div class="space-y-1"><div><span class="px-2 py-0.5 rounded-md ${l.change_type === 'deleted' ? 'bg-rose-600' : 'bg-massar-teal'} text-white font-bold rtl:ml-1.5 ltr:mr-1.5">${esc(t('ruleN', { c: l.rule_code }))}</span><strong class="text-massar-navy">${esc(change)}</strong></div>
            ${l.reason ? `<div class="text-slate-600"><strong>${esc(t('rlReason'))}</strong> ${esc(l.reason)}</div>` : ''}
            <div class="text-massar-teal font-semibold"><strong>${esc(t('rlImpact'))}</strong> ${esc(impact)}</div></div>
            <div class="text-[11px] text-slate-400 shrink-0"><div>${fmtDate(l.created_at, true)}</div><div>${esc(t('rlUser', { u: l.user_name }))}</div></div>
          </div>`;
        })) : `<div class="text-xs text-slate-500">${esc(t('noData'))}</div>`}
      </div>${moreButton('ruleLog', log.length)}
    </div>
  </div>`;
}

function openRuleModal(id) {
  if (!guardWrite()) return;
  const r = id ? rulesCache.find(x => x.id === id) : null;
  openModal(`<form id="ruleForm" class="space-y-4">
    ${modalHeader(esc(r ? t('editRuleTitle', { c: r.code }) : t('addRuleTitle')))}
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('lblRuleCode'))}</label><input name="code" required maxlength="30" value="${esc(r?.code || '')}" placeholder="045" class="${INPUT} font-latin" /></div>
      <div class="sm:col-span-2"><label class="${LBL}">${esc(t('lblRuleTitle'))}</label><input name="title" required maxlength="250" value="${esc(r?.title || '')}" placeholder="${esc(t('phRuleTitle'))}" class="${INPUT}" /></div>
    </div>
    <div><label class="${LBL}">${esc(t('lblRuleDesc'))}</label><textarea name="description" rows="2" maxlength="2000" placeholder="${esc(t('phRuleDesc'))}" class="${INPUT}">${esc(r?.description || '')}</textarea></div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('lblMedium'))}</label><input name="medium" maxlength="100" value="${esc(r?.medium || '')}" placeholder="${esc(t('phMedium'))}" class="${INPUT}" /></div>
      <div><label class="${LBL}">${esc(t('lblMainHolder'))}</label><select name="unit_id" class="${INPUT}"><option value="">${esc(t('none'))}</option>${options(unitsCache.map(u => u.id), r?.unit_id, v => unitsCache.find(u => u.id === v).name)}</select></div>
      <div><label class="${LBL}">${esc(t('lblSecondary'))}</label><input name="secondary_holder" maxlength="200" value="${esc(r?.secondary_holder || '')}" placeholder="${esc(t('phSecondary'))}" class="${INPUT}" /></div>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('lblCurrentYears'))}</label><input name="current_years" type="number" min="0" max="100" required value="${r?.current_years ?? 2}" class="${INPUT}" /></div>
      <div><label class="${LBL}">${esc(t('lblInterYears'))}</label><input name="intermediate_years" type="number" min="0" max="200" required value="${r?.intermediate_years ?? 5}" class="${INPUT}" /></div>
      <div><label class="${LBL}">${esc(t('lblDisposition'))}</label><select name="disposition" class="${INPUT}">${options(DISPOSITIONS, r?.disposition || 'permanent', v => t('disp_' + v))}</select></div>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('lblHistValue'))}</label><input name="historical_value" maxlength="300" value="${esc(r?.historical_value || '')}" placeholder="${esc(t('phHistValue'))}" class="${INPUT}" /></div>
      <div><label class="${LBL}">${esc(t('lblNotes'))}</label><input name="notes" maxlength="1000" value="${esc(r?.notes || '')}" class="${INPUT}" /></div>
    </div>
    ${r ? `<div><label class="${LBL}">${esc(t('lblEditReason'))}</label><input name="reason" required maxlength="500" placeholder="${esc(t('phEditReason'))}" class="${INPUT}" /></div>` : ''}
    ${formButtons(t(r ? 'updateRule' : 'saveRule'))}
  </form>`, true);
  bindForm('ruleForm', async d => {
    if (r) await api('PUT', `/api/app/rules/${r.id}`, d); else await api('POST', '/api/app/rules', d);
    closeModal(); showToast(t(r ? 'ruleUpdated' : 'ruleAdded')); renderCurrentModule();
  });
}

function deleteRule(id) {
  if (!guardWrite()) return;
  const r = rulesCache.find(x => x.id === id);
  if (r.cards_count) { showToast(t('err_rule_in_use', { cards: r.cards_count }), 'error'); return; }
  confirmDialog({
    title: t('delRuleTitle'), message: esc(t('delRuleConfirm', { c: r.code, t: r.title })), confirmLabel: t('del'), reasonLabel: t('rlReason'),
    onConfirm: async reason => {
      try { await api('DELETE', `/api/app/rules/${id}`, { reason }); closeModal(); showToast(t('ruleDeleted')); renderCurrentModule(); } catch (e) { toastErr(e); }
    },
  });
}

// =========================================================================
// 4. LIFECYCLE — metadata cards
// =========================================================================
let cardsCache = [];
const FULL_SCHEDULE_ROLES = ['admin', 'supervisor', 'approver'];
/** Units the signed-in user may work with: everything, or their element of the plan and what is beneath it. */
function myScopeUnits() {
  if (FULL_SCHEDULE_ROLES.includes(S.me.user.role)) return unitsCache;
  const ids = new Set([S.me.user.unit_id]);
  let grew = true;
  while (grew) { grew = false; unitsCache.forEach(u => { if (!ids.has(u.id) && ids.has(u.parent_id)) { ids.add(u.id); grew = true; } }); }
  return unitsCache.filter(u => ids.has(u.id));
}
const lcFilter = { status: '', unit: '', q: '', phase: '', disp: '', sort: { key: '', dir: 'asc' } };

async function renderLifecycle() {
  const [{ cards, year }, { rules }, { units }] = await Promise.all([api('GET', '/api/app/cards'), api('GET', '/api/app/rules'), api('GET', '/api/app/units')]);
  cardsCache = cards; rulesCache = rules; unitsCache = units; S.year = year;
  const w = can('cards.write');
  return `<div class="space-y-6">
    ${pageHeader(t('lcTitle'), t('lcDesc'), `
      ${w ? btn('openCardModal()', 'fa-plus', t('newCard')) : ''}`)}
    <div class="bg-white rounded-2xl border border-massar-border shadow-xs overflow-hidden">
      <div class="p-4 border-b border-slate-100 bg-slate-50/70 space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <span class="text-xs font-extrabold text-massar-navy"><i class="fa-solid fa-route text-massar-teal rtl:ml-1.5 ltr:mr-1.5"></i><span id="lcCount"></span></span>
          <div class="flex flex-wrap items-center gap-2">
            <input id="lcQ" oninput="lcFilter.q=this.value; drawCards()" value="${esc(lcFilter.q)}" placeholder="${esc(t('filterSearch'))}" class="h-9 rounded-xl border border-slate-300 px-3 text-xs w-48" />
            <select id="lcStatus" onchange="lcFilter.status=this.value; drawCards()" class="h-9 rounded-xl border border-slate-300 py-0 px-2 text-xs bg-white"><option value="">${esc(t('filterStatus'))}: ${esc(t('filterAll'))}</option>${options(LC_STATUSES, lcFilter.status, v => t('status_' + v))}</select>
            <select id="lcPhase" onchange="lcFilter.phase=this.value; drawCards()" class="h-9 rounded-xl border border-slate-300 py-0 px-2 text-xs bg-white max-w-[220px]"><option value="">${esc(t('filterPhase'))}: ${esc(t('filterAll'))}</option>${options(LC_PHASES, lcFilter.phase, phaseLabel)}</select>
            <select id="lcDisp" onchange="lcFilter.disp=this.value; drawCards()" class="h-9 rounded-xl border border-slate-300 py-0 px-2 text-xs bg-white"><option value="">${esc(t('filterDisp'))}: ${esc(t('filterAll'))}</option>${options(LC_DISPS, lcFilter.disp, v => t('disp_' + v))}</select>
            ${S.me.user.role !== 'correspondent' ? `<select id="lcUnit" onchange="lcFilter.unit=this.value; drawCards()" class="h-9 rounded-xl border border-slate-300 py-0 px-2 text-xs bg-white max-w-[200px]"><option value="">${esc(t('filterUnit'))}: ${esc(t('filterAll'))}</option>${options(units.map(u => u.id), lcFilter.unit, v => units.find(u => u.id === v).name)}</select>` : ''}
          </div>
        </div>
        <div id="lcActive" class="hidden flex-wrap items-center gap-2"></div>
      </div>
      <div class="overflow-x-auto">
        <table class="w-full text-start border-collapse text-xs">
          <thead><tr id="lcHead" class="bg-massar-navy text-white"></tr></thead>
          <tbody id="cardsBody" class="divide-y divide-slate-100"></tbody>
        </table>
      </div>
      <div id="cardsMoreSlot" class="pb-4"></div>
    </div>
  </div>`;
}
afterRender.lifecycle = () => drawCards();

const LC_STATUSES = ['active', 'near', 'due', 'overdue', 'done'];
const LC_PHASES = ['current', 'intermediate', 'final', 'permanent', 'eliminate'];
const LC_DISPS = ['eliminate', 'sampling', 'permanent'];
const phaseLabel = v => t('ph_' + v).replace(/^\d+\.\s*/, '');
const phaseOf = c => (c.phase === 'done_permanent' || c.phase === 'done_sampling' ? 'permanent' : c.phase === 'done_eliminate' ? 'eliminate' : c.phase);
const URGENCY = { overdue: 0, due: 1, near: 2, active: 3, done: 4 };
const LC_COLS = [
  { key: 'ref', label: 'th_ref', get: c => c.ref_code },
  { key: 'subject', label: 'th_subject', get: c => c.subject },
  { key: 'rule', label: 'th_ruleUnit', get: c => c.rule_code, num: false },
  { key: 'closing', label: 'th_closing', get: c => c.closing_year, num: true, center: true },
  { key: 'transition', label: 'th_transition', get: c => c.transitionYear, num: true, center: true, shade: true },
  { key: 'due', label: 'th_due', get: c => c.dueYear, num: true, center: true, shade: true },
  { key: 'location', label: 'th_location', get: c => c.location || '' },
  { key: 'status', label: 'th_stageStatus', get: c => URGENCY[c.status], num: true, center: true },
];
// ---- getting-started checklist (dashboard, archive director and archivists)
const setupKey = () => `massar_setup_hidden_${S.me.institution?.id}`;
function setupHidden() { try { return localStorage.getItem(setupKey()) === '1'; } catch (_) { return false; } }
function hideSetupChecklist() {
  try { localStorage.setItem(setupKey(), '1'); } catch (_) { /* ignore */ }
  const el = document.getElementById('setupChecklist');
  if (el) { el.style.transition = 'opacity .2s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 200); }
  showToast(t('suHidden'), 'info');
}
function showSetupChecklist() {
  try { localStorage.removeItem(setupKey()); } catch (_) { /* ignore */ }
  navigateTo('dashboard');
}
function setupSteps(su) {
  const steps = [
    { id: 'plan', icon: 'fa-sitemap', done: su.units > 0, detail: t('suPlanDetail', { n: su.units }), action: t('addUnit'), go: "setupGo('structure', 'openUnitModal')" },
    { id: 'corr', icon: 'fa-user-tie', done: su.units > 0 && su.unitsWithCorrespondent === su.units, detail: t('suCorrDetail', { n: su.unitsWithCorrespondent, m: su.units }), action: t('suCorrAction'), go: "setupGo('structure')" },
    { id: 'rules', icon: 'fa-table-list', done: su.rules > 0, detail: t('suRulesDetail', { n: su.rules }), action: t('importExcel'), go: "setupGo('tgda', 'openImportExcel')", alt: t('suRulesManual'), altGo: "setupGo('tgda', 'openRuleModal')" },
    { id: 'link', icon: 'fa-link', done: su.rules > 0 && su.rulesLinked === su.rules, detail: t('suLinkDetail', { n: su.rulesLinked, m: su.rules }), action: t('suLinkAction'), go: "setupGo('tgda')" },
    { id: 'cards', icon: 'fa-folder-plus', done: su.cards > 0, detail: t('suCardsDetail', { n: su.cards }), action: t('newCard'), go: "setupGo('lifecycle', 'openCardModal')" },
  ];
  if (can('users.manage')) steps.push({ id: 'team', icon: 'fa-users', done: su.team > 0, detail: t('suTeamDetail', { n: su.team }), action: t('inviteUser'), go: "setupGo('settings', 'openUserModal')" });
  return steps;
}
/** Open the page of a step, then (when asked) its form. */
async function setupGo(view, fn) {
  await navigateTo(view);
  if (fn && typeof window[fn] === 'function') window[fn]();
}
function setupChecklistHtml(su) {
  if (!su || setupHidden()) return '';
  const steps = setupSteps(su);
  const done = steps.filter(x => x.done).length;
  if (done === steps.length) return '';
  const next = steps.find(x => !x.done);
  const writable = subActive() && can('units.write');
  return `<section id="setupChecklist" class="bg-white rounded-2xl border-2 border-massar-teal/30 p-5 sm:p-6 shadow-xs no-print">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div><h2 class="text-base font-extrabold text-massar-navy flex items-center gap-2"><i class="fa-solid fa-flag-checkered text-massar-teal"></i>${esc(t('suTitle'))}</h2>
        <p class="text-xs text-slate-500 mt-1">${esc(t('suDesc'))}</p></div>
      <div class="flex items-center gap-3">
        <span class="text-xs font-extrabold text-massar-teal">${esc(t('suProgress', { n: done, m: steps.length }))}</span>
        <button type="button" onclick="hideSetupChecklist()" title="${esc(t('suHide'))}" class="w-8 h-8 rounded-lg hover:bg-slate-100 text-slate-400 hover:text-slate-600 flex items-center justify-center"><i class="fa-solid fa-xmark"></i></button>
      </div>
    </div>
    <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden mt-4"><div class="h-full bg-massar-teal rounded-full transition-all" style="width:${Math.round((done / steps.length) * 100)}%"></div></div>
    <ol class="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 mt-5">
      ${steps.map((x, i) => {
        const isNext = x === next;
        return `<li data-step="${x.id}" class="p-4 rounded-xl border ${x.done ? 'border-emerald-200 bg-emerald-50/50' : isNext ? 'border-massar-teal bg-massar-tealSoft/40 ring-2 ring-massar-teal/20' : 'border-slate-200 bg-slate-50/60'} flex gap-3">
          <span class="w-8 h-8 rounded-full shrink-0 flex items-center justify-center text-xs font-extrabold ${x.done ? 'bg-emerald-500 text-white' : isNext ? 'bg-massar-teal text-white' : 'bg-white border-2 border-slate-200 text-slate-400'}">${x.done ? '<i class="fa-solid fa-check"></i>' : i + 1}</span>
          <div class="min-w-0 flex-1">
            <div class="text-sm font-extrabold ${x.done ? 'text-emerald-800' : 'text-massar-navy'} flex items-center gap-1.5"><i class="fa-solid ${x.icon} text-xs opacity-60"></i>${esc(t('su_' + x.id))}</div>
            <div class="text-[11px] text-slate-500 mt-0.5">${esc(x.detail)}</div>
            ${x.done ? `<div class="text-[11px] font-bold text-emerald-700 mt-2"><i class="fa-solid fa-circle-check"></i> ${esc(t('suDone'))}</div>`
              : writable ? `<div class="flex flex-wrap gap-1.5 mt-2.5">
                <button type="button" onclick="${x.go}" class="px-3 py-1.5 rounded-lg ${isNext ? 'bg-massar-teal hover:bg-massar-tealLight text-white' : 'bg-white border border-slate-200 hover:border-massar-teal text-massar-navy'} text-[11px] font-bold">${esc(x.action)}</button>
                ${x.alt ? `<button type="button" onclick="${x.altGo}" class="px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-massar-teal text-massar-navy text-[11px] font-bold">${esc(x.alt)}</button>` : ''}</div>` : ''}
          </div></li>`;
      }).join('')}
    </ol>
  </section>`;
}

/** Open one card (dashboard alerts, workflow, lifecycle rows). */
function openCardFromList(id) { openCardDrawer(id); }

/** Open the lifecycle list with a given filter (used by the dashboard). */
function openLifecycleWith(f = {}) {
  Object.assign(lcFilter, { status: '', unit: '', q: '', phase: '', disp: '' }, f);
  navigateTo('lifecycle');
}
function clearLcFilters() {
  Object.assign(lcFilter, { status: '', unit: '', q: '', phase: '', disp: '' });
  ['lcQ', 'lcStatus', 'lcPhase', 'lcDisp', 'lcUnit'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  drawCards();
}
function sortLc(key) {
  if (lcFilter.sort.key !== key) lcFilter.sort = { key, dir: 'asc' };
  else if (lcFilter.sort.dir === 'asc') lcFilter.sort = { key, dir: 'desc' };
  else lcFilter.sort = { key: '', dir: 'asc' };      // third click: back to the default order
  drawCards();
}
function lcSorted(list) {
  const col = LC_COLS.find(x => x.key === lcFilter.sort.key);
  if (!col) return list;
  const dir = lcFilter.sort.dir === 'desc' ? -1 : 1;
  const coll = new Intl.Collator(S.lang, { numeric: true, sensitivity: 'base' });
  return [...list].sort((a, b) => {
    const x = col.get(a), y = col.get(b);
    const r = col.num ? x - y : coll.compare(String(x), String(y));
    return r * dir || coll.compare(a.ref_code, b.ref_code);
  });
}
function drawLcHead(w) {
  const head = document.getElementById('lcHead');
  if (!head) return;
  head.innerHTML = LC_COLS.map(col => {
    const on = lcFilter.sort.key === col.key;
    const icon = on ? (lcFilter.sort.dir === 'asc' ? 'fa-sort-up' : 'fa-sort-down') : 'fa-sort opacity-40';
    return `<th class="py-0 px-0 ${col.shade ? 'bg-massar-navyLight' : ''}" aria-sort="${on ? (lcFilter.sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}">
      <button type="button" onclick="sortLc('${col.key}')" title="${esc(t('sortBy'))}" class="w-full py-3 px-3 flex items-center gap-1.5 ${col.center ? 'justify-center' : 'justify-start'} font-bold hover:bg-white/10 transition-colors ${on ? 'text-massar-tealLight' : ''}">
        <span>${esc(t(col.label))}</span><i class="fa-solid ${icon} text-[10px]"></i></button></th>`;
  }).join('') + (w ? `<th class="py-3 px-3 text-center">${esc(t('actions'))}</th>` : '');
}
function drawLcActive() {
  const box = document.getElementById('lcActive');
  if (!box) return;
  const chips = [];
  const chip = (label, clear) => chips.push(`<span class="inline-flex items-center gap-1.5 ps-2.5 pe-1.5 py-1 rounded-full bg-massar-tealSoft text-massar-teal border border-massar-teal/20 text-[11px] font-bold">${esc(label)}
    <button type="button" onclick="${clear}; drawCards()" class="w-4 h-4 rounded-full hover:bg-massar-teal hover:text-white flex items-center justify-center" title="${esc(t('clearFilter'))}"><i class="fa-solid fa-xmark text-[9px]"></i></button></span>`);
  if (lcFilter.q) chip(`"${lcFilter.q}"`, "lcFilter.q=''; document.getElementById('lcQ').value=''");
  if (lcFilter.status) chip(`${t('filterStatus')}: ${t('status_' + lcFilter.status)}`, "lcFilter.status=''; document.getElementById('lcStatus').value=''");
  if (lcFilter.phase) chip(`${t('filterPhase')}: ${phaseLabel(lcFilter.phase)}`, "lcFilter.phase=''; document.getElementById('lcPhase').value=''");
  if (lcFilter.disp) chip(`${t('filterDisp')}: ${t('disp_' + lcFilter.disp)}`, "lcFilter.disp=''; document.getElementById('lcDisp').value=''");
  if (lcFilter.unit) chip(`${t('filterUnit')}: ${(unitsCache.find(u => String(u.id) === String(lcFilter.unit)) || {}).name || ''}`, "lcFilter.unit=''; const u=document.getElementById('lcUnit'); if (u) u.value=''");
  box.innerHTML = chips.length ? chips.join('') + `<button type="button" onclick="clearLcFilters()" class="text-[11px] font-bold text-rose-600 hover:underline">${esc(t('clearFilters'))}</button>` : '';
  box.classList.toggle('hidden', !chips.length);
  box.classList.toggle('flex', !!chips.length);
}

function drawCards() {
  const body = document.getElementById('cardsBody');
  if (!body) return;
  const q = lcFilter.q.trim().toLowerCase();
  const list = lcSorted(cardsCache.filter(c => (!lcFilter.status || c.status === lcFilter.status) && (!lcFilter.unit || String(c.unit_id) === String(lcFilter.unit))
    && (!lcFilter.phase || phaseOf(c) === lcFilter.phase) && (!lcFilter.disp || c.disposition === lcFilter.disp)
    && (!q || [c.ref_code, c.subject, c.location, c.unit_name, c.rule_code].some(v => String(v || '').toLowerCase().includes(q)))));
  document.getElementById('lcCount').textContent = t('cardsTable', { n: list.length }) + (list.length !== cardsCache.length ? ` ${t('ofTotal', { n: cardsCache.length })}` : '');
  const w = can('cards.write');
  const del = can('cards.delete');
  drawLcHead(w);
  drawLcActive();
  body.innerHTML = list.length ? capped(list.map(c => {
    const act = c.stage === 'approved' ? parseJson(c.action_taken) : null;
    return `<tr data-card="${c.id}" onclick="if (!event.target.closest('button')) openCardDrawer(${c.id})" class="hover:bg-slate-50 transition-colors align-top cursor-pointer">
    <td class="py-3 px-3 font-latin font-extrabold text-massar-navy whitespace-nowrap">${esc(c.ref_code)}</td>
    <td class="py-3 px-3 font-bold text-slate-800 min-w-[200px]">${esc(c.subject)}</td>
    <td class="py-3 px-3"><span class="px-2 py-0.5 rounded bg-massar-tealSoft text-massar-teal font-bold text-[11px]">${esc(t('ruleN', { c: c.rule_code }))}</span><div class="text-slate-600 mt-1">${esc(c.unit_name)}</div></td>
    <td class="py-3 px-3 text-center font-extrabold text-massar-navy">${c.closing_year}</td>
    <td class="py-3 px-3 text-center font-bold text-sky-700 bg-slate-50/60">${c.transitionYear}</td>
    <td class="py-3 px-3 text-center font-extrabold text-massar-navy bg-slate-50/60">${c.dueYear}<div class="text-[10px] text-massar-teal font-bold">(${esc(t('disp_' + c.disposition))})</div></td>
    <td class="py-3 px-3 text-slate-600 text-[11px] min-w-[160px]">${c.location ? `<i class="fa-solid fa-location-dot text-massar-teal rtl:ml-1 ltr:mr-1"></i>${esc(c.location)}` : t('none')}</td>
    <td class="py-3 px-3 text-center">${statusBadge(c.status)}<div class="text-[10px] text-slate-500 mt-1 font-semibold">${esc(t('phase_' + c.phase))}</div>
      ${act ? `<div class="text-[10px] text-slate-400 mt-0.5">${esc(t('approvedBy', { u: c.approved_by }))}${act.note ? ` — ${esc(act.note)}` : ''}</div>` : ''}</td>
    ${w ? `<td class="py-3 px-3 text-center">${c.stage === 'approved' ? `<span class="text-[10px] text-slate-400" title="${esc(t('locked'))}"><i class="fa-solid fa-lock"></i></span>` : `<div class="flex items-center justify-center gap-1.5">
      <button onclick="openCardModal(${c.id})" class="px-2 py-1 rounded-lg border border-slate-200 hover:border-massar-teal text-massar-navy" title="${esc(t('edit'))}"><i class="fa-regular fa-pen-to-square"></i></button>
      ${del ? `<button onclick="deleteCard(${c.id})" class="px-2 py-1 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-600" title="${esc(t('del'))}"><i class="fa-regular fa-trash-can"></i></button>` : ''}</div>`}</td>` : ''}
  </tr>`;
  })) : `<tr><td colspan="9" class="py-10 text-center text-slate-500">${cardsCache.length ? `${esc(t('noMatch'))} <button type="button" onclick="clearLcFilters()" class="font-bold text-massar-teal hover:underline">${esc(t('clearFilters'))}</button>` : esc(t('noCards'))}</td></tr>`;
  const slot = document.getElementById('cardsMoreSlot');
  if (slot) slot.innerHTML = moreButton('cardsBody', list.length);
}

function computePreview(closingYear, rule) {
  const transitionYear = Number(closingYear) + Number(rule.current_years);
  return { transitionYear, dueYear: transitionYear + Number(rule.intermediate_years) };
}

async function openCardModal(id) {
  if (!guardWrite()) return;
  if (!rulesCache.length || !unitsCache.length) {
    const [{ rules }, { units }] = await Promise.all([api('GET', '/api/app/rules'), api('GET', '/api/app/units')]);
    rulesCache = rules; unitsCache = units;
  }
  if (!rulesCache.length || !unitsCache.length) { showToast(t('needRulesFirst'), 'error'); return; }
  const c = id ? cardsCache.find(x => x.id === id) : null;
  const unitOpts = myScopeUnits();
  openModal(`<form id="cardForm" class="space-y-4">
    ${modalHeader(esc(c ? t('editCardTitle', { r: c.ref_code }) : t('addCardTitle')), esc(t('addCardSub')))}
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('lblRef'))}</label><input name="ref_code" required maxlength="60" value="${esc(c?.ref_code || '')}" placeholder="DEC-2021-104" class="${INPUT} font-latin" /></div>
      <div><label class="${LBL}">${esc(t('lblClosing'))}</label><input name="closing_year" type="number" min="1900" max="${new Date().getFullYear() + 5}" required value="${c?.closing_year || new Date().getFullYear() - 1}" oninput="drawCardPreview()" class="${INPUT}" /></div>
    </div>
    <div><label class="${LBL}">${esc(t('lblSubject'))}</label><input name="subject" required maxlength="300" value="${esc(c?.subject || '')}" placeholder="${esc(t('phSubject'))}" class="${INPUT}" /></div>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('lblRule'))}</label><select name="rule_id" onchange="drawCardPreview()" class="${INPUT}">${options(rulesCache.map(r => r.id), c?.rule_id, v => { const r = rulesCache.find(x => x.id === v); return `${r.code} — ${r.title} (${r.current_years}+${r.intermediate_years})`; })}</select></div>
      <div><label class="${LBL}">${esc(t('lblUnit'))}</label><select name="unit_id" class="${INPUT}">${options(unitOpts.map(u => u.id), c?.unit_id, v => unitOpts.find(u => u.id === v).name)}</select></div>
    </div>
    <div><label class="${LBL}">${esc(t('lblLocation'))}</label><input name="location" maxlength="300" value="${esc(c?.location || '')}" placeholder="${esc(t('phLocation'))}" class="${INPUT}" /></div>
    <div id="liveCalcPreviewBox" class="p-3.5 rounded-xl bg-massar-tealSoft/70 border border-massar-teal/30 text-xs text-massar-navy"></div>
    ${formButtons(t(c ? 'save' : 'saveCard'))}
  </form>`);
  drawCardPreview();
  bindForm('cardForm', async d => {
    if (c) await api('PUT', `/api/app/cards/${c.id}`, d); else await api('POST', '/api/app/cards', d);
    closeModal(); showToast(t(c ? 'cardUpdated' : 'cardAdded'));
    if (c && S.reopenCard === c.id) { await renderCurrentModule(); reopenCardDrawer(); }
    else if (S.view === 'lifecycle') renderCurrentModule(); else navigateTo('lifecycle');
    refreshBell();
  });
}

function drawCardPreview() {
  const f = document.getElementById('cardForm');
  const box = document.getElementById('liveCalcPreviewBox');
  if (!f || !box) return;
  const rule = rulesCache.find(r => String(r.id) === f.rule_id.value);
  if (!rule) return;
  const p = computePreview(f.closing_year.value || 0, rule);
  box.innerHTML = `<div class="font-extrabold text-massar-navy mb-1"><i class="fa-solid fa-calculator text-massar-teal rtl:ml-1 ltr:mr-1"></i>${esc(t('previewTitle'))}</div>
    <div class="grid grid-cols-3 gap-2 text-center mt-2">
      <div class="bg-white p-2 rounded-lg border border-slate-200"><div class="text-[10px] text-slate-500">${esc(t('prevTransition'))}</div><div class="font-extrabold text-sm text-sky-700">${p.transitionYear}</div></div>
      <div class="bg-white p-2 rounded-lg border border-slate-200"><div class="text-[10px] text-slate-500">${esc(t('prevDue'))}</div><div class="font-extrabold text-sm text-massar-navy">${p.dueYear}</div></div>
      <div class="bg-white p-2 rounded-lg border border-slate-200"><div class="text-[10px] text-slate-500">${esc(t('prevDisp'))}</div><div class="font-extrabold text-xs text-massar-teal">${esc(t('disp_' + rule.disposition))}</div></div>
    </div>`;
}

function deleteCard(id) {
  if (!guardWrite()) return;
  const c = cardsCache.find(x => x.id === id);
  confirmDialog({
    title: t('delCardTitle'), message: esc(t('delCardConfirm', { r: c.ref_code })), confirmLabel: t('del'),
    onConfirm: async () => {
      try {
        await api('DELETE', `/api/app/cards/${id}`); closeModal(); showToast(t('cardDeleted'));
        if (drawerCardId === id) closeCardDrawer();
        cardsCache = cardsCache.filter(x => x.id !== id);
        renderCurrentModule(); refreshBell();
      } catch (e) { toastErr(e); }
    },
  });
}

// =========================================================================
// CARD DETAIL PANEL — everything about one record card, with its history
// =========================================================================
const AUDIT_ICON = {
  'card.created': 'fa-plus text-massar-teal bg-massar-tealSoft', 'card.updated': 'fa-pen text-sky-700 bg-sky-50',
  'card.approved': 'fa-stamp text-emerald-700 bg-emerald-50', 'card.deleted': 'fa-trash-can text-rose-600 bg-rose-50',
};
let drawerCardId = null;

function closeCardDrawer() {
  const root = document.getElementById('cardDrawer');
  if (!root) return;
  drawerCardId = null;
  root.id = '';                                   // a panel opened right away gets a fresh element
  root.querySelector('[data-panel]').classList.add('rtl:-translate-x-full', 'ltr:translate-x-full');
  root.querySelector('[data-backdrop]').classList.add('opacity-0');
  setTimeout(() => root.remove(), 200);
}

async function openCardDrawer(id) {
  drawerCardId = id;
  let root = document.getElementById('cardDrawer');
  if (!root) {
    root = document.createElement('div');
    root.id = 'cardDrawer';
    root.className = 'fixed inset-0 z-40 no-print';
    root.innerHTML = `<div data-backdrop onclick="closeCardDrawer()" class="absolute inset-0 bg-slate-900/40 opacity-0 transition-opacity duration-200"></div>
      <aside data-panel role="dialog" aria-modal="true" class="absolute top-0 bottom-0 rtl:left-0 ltr:right-0 w-full max-w-[560px] bg-white shadow-2xl flex flex-col transition-transform duration-200 rtl:-translate-x-full ltr:translate-x-full">
        <div class="flex-1 flex items-center justify-center text-sm text-slate-400"><i class="fa-solid fa-circle-notch fa-spin"></i></div></aside>`;
    document.body.appendChild(root);
    requestAnimationFrame(() => {
      root.querySelector('[data-backdrop]').classList.remove('opacity-0');
      root.querySelector('[data-panel]').classList.remove('rtl:-translate-x-full', 'ltr:translate-x-full');
    });
  }
  let data;
  try { data = await api('GET', `/api/app/cards/${id}`); } catch (e) {
    if (drawerCardId === id) { closeCardDrawer(); toastErr(e); }
    return;
  }
  if (drawerCardId !== id) return;                       // another card was opened meanwhile
  // keep the page caches aware of this card so edit / approve / delete work from any page
  const i = cardsCache.findIndex(x => x.id === id);
  if (i >= 0) cardsCache[i] = { ...cardsCache[i], ...data.card }; else cardsCache.push(data.card);
  root.querySelector('[data-panel]').innerHTML = cardDrawerHtml(data);
  root.querySelector('[data-close]')?.focus();
}

function cardDrawerHtml({ card: c, rule, unit, history, year }) {
  const approved = c.stage === 'approved';
  const act = approved ? parseJson(c.action_taken) : null;
  const canEdit = can('cards.write') && !approved && subActive();
  const canDel = can('cards.delete') && !approved && subActive();
  const canApprove = can('workflow.approve') && !approved && c.yearsRemaining <= 0 && subActive();
  const yr = c.yearsRemaining;
  const when = approved ? t('cdApprovedOn', { d: fmtDate(c.approved_at) }) : yr < 0 ? t('bellLateBy', { n: -yr }) : yr === 0 ? t('bellDueNow') : t('cdYearsLeft', { n: yr });
  const created = history.find(h => parseJson(h.action).k === 'card.created');
  const author = c.author_name || created?.user_name || t('none');

  // lifecycle steps: closing → intermediate → final due → disposition
  const steps = [
    { label: t('cdStepClosed'), y: c.closing_year, done: year >= c.closing_year, icon: 'fa-folder-closed' },
    { label: t('cdStepIntermediate'), y: c.transitionYear, done: year >= c.transitionYear, icon: 'fa-boxes-stacked' },
    { label: t('cdStepDue'), y: c.dueYear, done: year >= c.dueYear, icon: 'fa-hourglass-end', warn: !approved && year >= c.dueYear },
    { label: t('disp_' + c.disposition), y: approved ? String(c.approved_at || '').slice(0, 4) : '—', done: approved, icon: c.disposition === 'permanent' ? 'fa-landmark' : c.disposition === 'sampling' ? 'fa-filter' : 'fa-recycle' },
  ];
  const stepper = `<ol class="grid grid-cols-4 gap-1 relative">
    ${steps.map((st, i) => `<li class="relative flex flex-col items-center text-center">
      ${i < steps.length - 1 ? `<span class="absolute top-4 rtl:right-1/2 ltr:left-1/2 w-full h-0.5 ${steps[i + 1].done ? 'bg-massar-teal' : 'bg-slate-200'}"></span>` : ''}
      <span class="relative z-10 w-8 h-8 rounded-full flex items-center justify-center text-xs ${st.warn ? 'bg-rose-500 text-white ring-4 ring-rose-100' : st.done ? 'bg-massar-teal text-white' : 'bg-white border-2 border-slate-200 text-slate-400'}"><i class="fa-solid ${st.icon}"></i></span>
      <span class="mt-1.5 text-[10px] font-bold text-slate-500 leading-tight">${esc(st.label)}</span>
      <span class="text-xs font-extrabold font-latin ${st.warn ? 'text-rose-600' : 'text-massar-navy'}">${esc(st.y)}</span></li>`).join('')}
  </ol>`;

  const row = (label, value) => `<div class="py-2.5 grid grid-cols-[9rem_1fr] gap-3 text-xs"><dt class="text-slate-500 font-semibold">${esc(label)}</dt><dd class="text-massar-navy font-bold min-w-0">${value}</dd></div>`;
  const linkBtn = (onclick, label) => `<button type="button" onclick="${onclick}" class="text-massar-teal hover:underline font-bold text-start">${label}</button>`;

  const hist = history.length ? `<ol class="relative space-y-4 before:absolute before:top-2 before:bottom-2 rtl:before:right-[15px] ltr:before:left-[15px] before:w-px before:bg-slate-200">
    ${history.map(h => {
      const k = parseJson(h.action).k;
      const [ic, ...tone] = (AUDIT_ICON[k] || 'fa-circle-info text-slate-500 bg-slate-100').split(' ');
      return `<li class="relative flex gap-3">
        <span class="relative z-10 w-8 h-8 rounded-full ${tone.join(' ')} flex items-center justify-center text-[11px] shrink-0 ring-4 ring-white"><i class="fa-solid ${ic}"></i></span>
        <div class="min-w-0 pt-0.5"><div class="text-xs text-slate-700">${auditText(h.action)}</div>
          <div class="text-[11px] text-slate-400 mt-0.5"><span class="font-bold text-slate-500">${esc(h.user_name || 'MASSAR')}</span> • <span title="${esc(fmtDate(h.created_at, true))}">${esc(relTime(h.created_at))}</span></div></div></li>`;
    }).join('')}</ol>` : `<p class="text-xs text-slate-500">${esc(t('cdNoHistory'))}</p>`;

  return `
    <header class="p-5 border-b border-slate-100 flex items-start gap-3">
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2"><span class="font-latin text-lg font-extrabold text-massar-navy">${esc(c.ref_code)}</span>${statusBadge(c.status)}
          ${approved ? `<span class="text-[11px] text-slate-500"><i class="fa-solid fa-lock"></i> ${esc(t('locked'))}</span>` : ''}</div>
        <h2 class="text-sm font-bold text-slate-700 mt-1">${esc(c.subject)}</h2>
        <div class="text-[11px] font-bold mt-1 ${approved ? 'text-emerald-700' : yr < 0 ? 'text-rose-600' : yr === 0 ? 'text-amber-700' : 'text-slate-500'}">${esc(t('phase_' + c.phase))} • ${esc(when)}</div>
      </div>
      <button type="button" onclick="copyCardLink(${c.id})" title="${esc(t('cdCopyLink'))}" class="w-9 h-9 rounded-xl border border-slate-200 hover:border-massar-teal hover:text-massar-teal text-slate-500 flex items-center justify-center"><i class="fa-solid fa-link text-xs"></i></button>
      <button type="button" data-close onclick="closeCardDrawer()" title="${esc(t('close'))}" class="w-9 h-9 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-500 flex items-center justify-center"><i class="fa-solid fa-xmark"></i></button>
    </header>
    <div class="flex-1 overflow-y-auto p-5 space-y-6">
      <section class="p-4 rounded-2xl bg-slate-50 border border-slate-200/80">
        <h3 class="text-xs font-extrabold text-massar-navy mb-4 flex items-center gap-2"><i class="fa-solid fa-route text-massar-teal"></i>${esc(t('cdLifecycle'))}</h3>
        ${stepper}
        <p class="text-[11px] text-slate-500 mt-4 text-center">${esc(t('cdFormula', { y: c.closing_year, cy: c.current_years, iy: c.intermediate_years, due: c.dueYear }))}</p>
      </section>
      ${approved ? `<section class="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs space-y-1">
        <div class="font-extrabold text-emerald-800 flex items-center gap-2"><i class="fa-solid fa-stamp"></i>${esc(t('cdApproval'))}</div>
        <div class="text-emerald-900">${esc(t('approve_' + c.disposition))} — ${esc(t('cdApprovedBy', { u: c.approved_by || '', d: fmtDate(c.approved_at, true) }))}</div>
        ${act?.note ? `<div class="text-emerald-900"><strong>${esc(t('cdPv'))}</strong> ${esc(act.note)}</div>` : ''}
      </section>` : ''}
      <section>
        <h3 class="text-xs font-extrabold text-massar-navy mb-1 flex items-center gap-2"><i class="fa-solid fa-circle-info text-massar-teal"></i>${esc(t('cdDetails'))}</h3>
        <dl class="divide-y divide-slate-100">
          ${row(t('cdRule'), rule ? `${linkBtn(`closeCardDrawer(); jumpTo('tgda', '[data-rule=&quot;${rule.id}&quot;]')`, `<span class="font-latin">${esc(rule.code)}</span> — ${esc(rule.title)}`)}` : t('none'))}
          ${row(t('cdDurations'), esc(t('cdDurationsVal', { cy: c.current_years, iy: c.intermediate_years, n: c.current_years + c.intermediate_years })))}
          ${row(t('th_disp'), esc(t('disp_' + c.disposition)))}
          ${rule?.historical_value ? row(t('th_histValue'), esc(rule.historical_value)) : ''}
          ${row(t('cdUnit'), unit ? `${linkBtn(`closeCardDrawer(); jumpTo('structure', '[data-unit=&quot;${unit.id}&quot;]')`, `${esc(unit.name)} <span class="font-latin text-slate-400">(${esc(unit.code)})</span>`)}${unit.parent_name ? `<div class="text-[11px] text-slate-500 font-semibold mt-0.5">${esc(t('cdUnder', { p: unit.parent_name }))}</div>` : ''}${unit.correspondent ? `<div class="text-[11px] text-slate-500 font-semibold"><i class="fa-regular fa-user"></i> ${esc(unit.correspondent)}</div>` : ''}` : t('none'))}
          ${row(t('th_location'), c.location ? `<i class="fa-solid fa-location-dot text-massar-teal"></i> ${esc(c.location)}` : esc(t('none')))}
          ${row(t('cdCreated'), `${esc(author)} <span class="text-slate-400 font-semibold">• ${esc(fmtDate(c.created_at))}</span>`)}
          ${c.updated_at && c.updated_at !== c.created_at ? row(t('cdUpdated'), `<span title="${esc(fmtDate(c.updated_at, true))}">${esc(relTime(c.updated_at))}</span>`) : ''}
        </dl>
      </section>
      <section>
        <h3 class="text-xs font-extrabold text-massar-navy mb-3 flex items-center gap-2"><i class="fa-solid fa-clock-rotate-left text-massar-teal"></i>${esc(t('cdHistory'))} <span class="font-latin text-slate-400">(${history.length})</span></h3>
        ${hist}
      </section>
    </div>
    <footer class="p-4 border-t border-slate-100 bg-slate-50 flex flex-wrap items-center gap-2">
      ${canApprove ? `<button type="button" onclick="drawerApprove(${c.id})" class="px-4 py-2 rounded-xl bg-massar-teal hover:bg-massar-tealLight text-white text-xs font-bold flex items-center gap-1.5"><i class="fa-solid fa-stamp"></i>${esc(t('approve_' + c.disposition))}</button>` : ''}
      ${canEdit ? `<button type="button" onclick="drawerEdit(${c.id})" class="px-4 py-2 rounded-xl bg-massar-navy hover:bg-massar-navyDark text-white text-xs font-bold flex items-center gap-1.5"><i class="fa-regular fa-pen-to-square"></i>${esc(t('edit'))}</button>` : ''}
      <button type="button" onclick="closeCardDrawer(); goToCard(${c.id}, false, false)" class="px-4 py-2 rounded-xl border border-slate-300 hover:border-massar-teal text-massar-navy text-xs font-bold flex items-center gap-1.5"><i class="fa-solid fa-location-crosshairs"></i>${esc(t('cdShowInList'))}</button>
      ${canDel ? `<button type="button" onclick="deleteCard(${c.id})" class="ms-auto px-3 py-2 rounded-xl border border-rose-200 hover:bg-rose-50 text-rose-600 text-xs font-bold flex items-center gap-1.5"><i class="fa-regular fa-trash-can"></i>${esc(t('del'))}</button>` : ''}
    </footer>`;
}

async function jumpTo(view, selector) { await navigateTo(view); revealAndFlash(selector); }
function copyCardLink(id) {
  const url = `${location.origin}/#/lifecycle/card/${id}`;
  (navigator.clipboard?.writeText(url) || Promise.reject()).then(() => showToast(t('cdLinkCopied'))).catch(() => window.prompt(t('cdCopyLink'), url));
}
function drawerEdit(id) { S.reopenCard = id; openCardModal(id); }
function drawerApprove(id) {
  const c = cardsCache.find(x => x.id === id);
  if (c && !workflowCache.some(x => x.id === id)) workflowCache.push(c);
  S.reopenCard = id;
  openApproveModal(id);
}
/** After an edit or approval made from the panel, show the panel again with fresh data. */
function reopenCardDrawer() {
  const id = S.reopenCard; S.reopenCard = null;
  if (id && document.getElementById('cardDrawer')) openCardDrawer(id);
}

// =========================================================================
// 5. WORKFLOW & AUDIT
// =========================================================================
let auditCursor = null;
let workflowCache = [];
async function renderWorkflow() {
  const { pending } = await api('GET', '/api/app/workflow');
  workflowCache = pending;
  if (can('audit.read')) auditFacets = await api('GET', '/api/app/audit/facets');
  return `<div class="space-y-6">
    ${pageHeader(t('wfTitle'), t('wfDesc'))}
    <div class="bg-white rounded-2xl border border-massar-border p-5 sm:p-6 shadow-xs">
      <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
        <h2 class="text-base font-extrabold text-massar-navy flex items-center gap-2"><i class="fa-solid fa-clipboard-check text-massar-teal"></i><span>${esc(t('wfQueue', { n: pending.length }))}</span></h2>
        <div id="wfChips" class="flex flex-wrap items-center gap-1.5"></div>
      </div>
      <div id="wfToolbar"></div>
      <div id="wfQueueBox"></div>
    </div>
    <div id="wfBar" class="hidden sticky bottom-4 z-30"></div>

    <div class="bg-white rounded-2xl border border-massar-border shadow-xs overflow-hidden">
      <div class="p-4 border-b border-slate-200 bg-massar-navy text-white flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2"><i class="fa-solid fa-lock text-massar-tealLight"></i><span class="text-sm font-extrabold">${esc(t('auditTitle'))}</span></div>
        <div class="flex items-center gap-2 flex-wrap"><span class="text-[11px] bg-white/10 px-2.5 py-1 rounded-lg text-teal-200 font-semibold">${esc(t('auditBadge'))}</span>
        ${can('audit.read') ? `<button onclick="exportAuditCsv(true)" class="text-[11px] bg-massar-teal hover:bg-massar-tealLight px-2.5 py-1 rounded-lg text-white font-bold"><i class="fa-solid fa-file-csv"></i> ${esc(t('exportAuditCsv'))}</button>` : ''}</div>
      </div>
      ${can('audit.read') ? `<div class="p-4 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-end gap-2">
          <div class="flex-1 min-w-[200px]"><label class="block text-[11px] font-bold text-slate-500 mb-1">${esc(t('auSearch'))}</label>
            <input id="auQ" value="${esc(auditFilter.q)}" oninput="auditFilter.q=this.value; clearTimeout(auditTimer); auditTimer=setTimeout(loadAudit, 300)" placeholder="${esc(t('auSearchPh'))}" class="h-9 w-full rounded-xl border border-slate-300 px-3 text-xs" /></div>
          <div><label class="block text-[11px] font-bold text-slate-500 mb-1">${esc(t('th_user'))}</label>
            <select id="auUser" onchange="auditFilter.user=this.value; loadAudit()" class="h-9 rounded-xl border border-slate-300 py-0 px-2 text-xs bg-white max-w-[200px]"><option value="">${esc(t('filterAll'))}</option>${options(auditFacets.users, auditFilter.user, v => v)}</select></div>
          <div><label class="block text-[11px] font-bold text-slate-500 mb-1">${esc(t('th_category'))}</label>
            <select id="auCat" onchange="auditFilter.category=this.value; loadAudit()" class="h-9 rounded-xl border border-slate-300 py-0 px-2 text-xs bg-white"><option value="">${esc(t('filterAll'))}</option>${options(auditFacets.categories, auditFilter.category, v => t('cat_' + v))}</select></div>
          <div><label class="block text-[11px] font-bold text-slate-500 mb-1">${esc(t('auFrom'))}</label>
            <input id="auFrom" type="date" value="${esc(auditFilter.from)}" max="${esc(auditFilter.to || '')}" onchange="auditFilter.from=this.value; document.getElementById('auTo').min=this.value; loadAudit()" class="h-9 rounded-xl border border-slate-300 px-2 text-xs font-latin" /></div>
          <div><label class="block text-[11px] font-bold text-slate-500 mb-1">${esc(t('auTo'))}</label>
            <input id="auTo" type="date" value="${esc(auditFilter.to)}" min="${esc(auditFilter.from || '')}" onchange="auditFilter.to=this.value; document.getElementById('auFrom').max=this.value; loadAudit()" class="h-9 rounded-xl border border-slate-300 px-2 text-xs font-latin" /></div>
          <button id="auClear" type="button" onclick="clearAuditFilters()" class="h-9 px-3 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 hidden">${esc(t('clearFilters'))}</button>
        </div>
        <div class="px-4 py-2 text-[11px] font-bold text-slate-500 border-b border-slate-100" id="auCount"></div>
        <div class="overflow-x-auto"><table class="w-full text-start border-collapse text-xs">
        <thead><tr class="bg-slate-100 text-massar-navy border-b border-slate-200">
          <th class="py-2.5 px-4 text-start">${esc(t('th_logId'))}</th><th class="py-2.5 px-4 text-start">${esc(t('th_datetime'))}</th><th class="py-2.5 px-4 text-start">${esc(t('th_user'))}</th>
          <th class="py-2.5 px-4 text-start">${esc(t('th_category'))}</th><th class="py-2.5 px-4 text-start">${esc(t('th_details'))}</th></tr></thead>
        <tbody id="auditBody" class="divide-y divide-slate-100"><tr><td colspan="5" class="py-6 text-center text-slate-400"><i class="fa-solid fa-circle-notch fa-spin"></i></td></tr></tbody></table></div>
        <div id="auditMore" class="p-3 text-center hidden"><button onclick="loadMoreAudit()" class="text-xs font-bold text-massar-teal hover:underline">${esc(t('loadMore'))}</button></div>`
      : `<div class="p-6 text-center text-xs text-slate-500">${esc(t('auditNoPerm'))}</div>`}
    </div>
  </div>`;
}

// ---- approval queue: filtering by disposition, selection, batch approval
const wfFilter = { disp: '' };
let wfSel = new Set();
const wfApprovable = x => x.yearsRemaining <= 0 && x.stage !== 'approved';
const wfVisible = () => workflowCache.filter(x => !wfFilter.disp || x.disposition === wfFilter.disp);
afterRender.workflow = () => { wfSel = new Set([...wfSel].filter(id => workflowCache.some(x => x.id === id && wfApprovable(x)))); drawWorkflowQueue(); };

function setWfFilter(d) { wfFilter.disp = d; wfSel.clear(); drawWorkflowQueue(); }
function toggleWfSel(id, on) { if (on) wfSel.add(id); else wfSel.delete(id); drawWfSelection(); }
function toggleWfAll(on) {
  wfVisible().filter(wfApprovable).forEach(x => (on ? wfSel.add(x.id) : wfSel.delete(x.id)));
  drawWfSelection();
  document.querySelectorAll('#wfQueue input[data-sel]').forEach(cb => { cb.checked = wfSel.has(Number(cb.dataset.sel)); });
}
function clearWfSel() { toggleWfAll(false); }

function drawWorkflowQueue() {
  const box = document.getElementById('wfQueueBox');
  if (!box) return;
  const approver = can('workflow.approve') && subActive();
  const list = wfVisible();
  // disposition chips
  const counts = {}; workflowCache.forEach(x => { counts[x.disposition] = (counts[x.disposition] || 0) + 1; });
  const chip = (d, label, n) => `<button type="button" onclick="setWfFilter('${d}')" class="px-2.5 py-1 rounded-full border text-[11px] font-bold transition-colors ${wfFilter.disp === d ? 'bg-massar-navy text-white border-massar-navy' : 'bg-white text-massar-navy border-slate-200 hover:border-massar-teal'}">${esc(label)} <span class="font-latin">${n}</span></button>`;
  document.getElementById('wfChips').innerHTML = workflowCache.length ? chip('', t('bellAll'), workflowCache.length) + LC_DISPS.filter(d => counts[d]).map(d => chip(d, t('disp_' + d), counts[d])).join('') : '';
  box.innerHTML = list.length ? `<div id="wfQueue" class="space-y-3">${capped(list.map(item => {
    const ok = wfApprovable(item);
    return `
        <div data-card="${item.id}" class="wf-item p-4 rounded-xl border border-slate-200 bg-slate-50/70 flex flex-col lg:flex-row lg:items-center justify-between gap-4 transition-colors">
          <div class="flex items-start gap-3 min-w-0">
            ${approver ? `<label class="pt-0.5 shrink-0 ${ok ? 'cursor-pointer' : 'opacity-40 cursor-not-allowed'}" title="${esc(ok ? t('wfSelect') : t('notDueYet', { y: item.dueYear }))}" onclick="event.stopPropagation()">
              <input type="checkbox" data-sel="${item.id}" ${ok ? '' : 'disabled'} ${wfSel.has(item.id) ? 'checked' : ''} onchange="toggleWfSel(${item.id}, this.checked)" class="w-4 h-4 rounded border-slate-300 text-massar-teal focus:ring-massar-teal/30" /></label>` : ''}
            <div class="space-y-1 cursor-pointer min-w-0" onclick="openCardDrawer(${item.id})" title="${esc(t('cdOpen'))}">
              <div class="flex flex-wrap items-center gap-2"><span class="font-latin font-extrabold text-sm text-massar-navy">${esc(item.ref_code)}</span>${statusBadge(item.status)}
                <span class="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-massar-navy text-white">${esc(t('wfDisp', { d: t('disp_' + item.disposition) }))}</span></div>
              <div class="text-sm font-bold text-slate-800">${esc(item.subject)}</div>
              <div class="text-xs text-slate-500">${t('wfMeta', { unit: esc(item.unit_name), loc: esc(item.location || t('none')), due: item.dueYear })}</div>
            </div>
          </div>
          <div class="shrink-0">
            ${item.yearsRemaining > 0 ? `<span class="px-3 py-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-500 inline-block">${esc(t('notDueYet', { y: item.dueYear }))}</span>`
              : approver ? `<button onclick="openApproveModal(${item.id})" class="px-4 py-2.5 rounded-xl bg-massar-teal hover:bg-massar-tealLight text-white text-xs font-bold flex items-center gap-1.5 shadow-xs"><i class="fa-solid fa-stamp"></i><span>${esc(t('approve_' + item.disposition))}</span></button>`
              : `<span class="px-3 py-2 rounded-xl bg-white border border-slate-200 text-[11px] font-bold text-slate-500 inline-block">${esc(t('noApprovePerm'))}</span>`}
          </div>
        </div>`;
  }))}</div>${moreButton('wfQueue', list.length)}` : `<div class="p-6 text-center bg-slate-50 rounded-xl text-xs text-slate-500">${esc(t('wfEmpty'))}</div>`;
  // "select all" toolbar (approvers, when something can be approved)
  const selectable = list.filter(wfApprovable).length;
  document.getElementById('wfToolbar').innerHTML = approver && selectable ? `<label class="mb-3 inline-flex items-center gap-2 text-xs font-bold text-massar-navy cursor-pointer select-none">
      <input id="wfAll" type="checkbox" onchange="toggleWfAll(this.checked)" class="w-4 h-4 rounded border-slate-300 text-massar-teal focus:ring-massar-teal/30" />
      ${esc(t('wfSelectAll', { n: selectable }))}</label>` : '';
  drawWfSelection();
}

function drawWfSelection() {
  const bar = document.getElementById('wfBar');
  if (!bar) return;
  document.querySelectorAll('#wfQueue .wf-item').forEach(el => {
    const on = wfSel.has(Number(el.dataset.card));
    el.classList.toggle('ring-2', on); el.classList.toggle('ring-massar-teal', on); el.classList.toggle('bg-massar-tealSoft/50', on);
  });
  const selectable = wfVisible().filter(wfApprovable).length;
  const all = document.getElementById('wfAll');
  if (all) { all.checked = selectable > 0 && wfSel.size === selectable; all.indeterminate = wfSel.size > 0 && wfSel.size < selectable; }
  const n = wfSel.size;
  bar.classList.toggle('hidden', !n);
  if (!n) { bar.innerHTML = ''; return; }
  const disps = new Set(workflowCache.filter(x => wfSel.has(x.id)).map(x => x.disposition));
  bar.innerHTML = `<div class="mx-auto max-w-3xl bg-massar-navy text-white rounded-2xl shadow-2xl px-4 py-3 flex flex-wrap items-center gap-3">
    <span class="w-8 h-8 rounded-xl bg-white/15 flex items-center justify-center font-latin font-extrabold">${n}</span>
    <div class="min-w-0 flex-1"><div class="text-sm font-extrabold">${esc(t('wfSelected', { n }))}</div>
      ${disps.size > 1 ? `<div class="text-[11px] text-amber-200"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(t('wfMixed'))}</div>` : `<div class="text-[11px] text-slate-300">${esc(t('approve_' + [...disps][0]))}</div>`}</div>
    <button type="button" onclick="clearWfSel()" class="px-3 py-2 rounded-xl text-xs font-bold text-slate-200 hover:bg-white/10">${esc(t('wfClearSel'))}</button>
    <button type="button" onclick="openBatchApproveModal()" class="px-4 py-2 rounded-xl bg-massar-teal hover:bg-massar-tealLight text-white text-xs font-bold flex items-center gap-1.5"><i class="fa-solid fa-stamp"></i>${esc(t('wfApproveN', { n }))}</button>
  </div>`;
}

function openBatchApproveModal() {
  if (!guardWrite()) return;
  const items = workflowCache.filter(x => wfSel.has(x.id));
  if (!items.length) return;
  const groups = {};
  items.forEach(x => { (groups[x.disposition] = groups[x.disposition] || []).push(x); });
  openModal(`<form id="batchApproveForm" class="space-y-4">
    ${modalHeader(esc(t('wfBatchTitle', { n: items.length })), esc(t('wfBatchSub')))}
    ${Object.keys(groups).length > 1 ? `<div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900"><i class="fa-solid fa-triangle-exclamation"></i> ${esc(t('wfMixedLong'))}</div>` : ''}
    <div class="space-y-3 max-h-64 overflow-y-auto">
      ${Object.entries(groups).map(([d, list]) => `<div class="rounded-xl border border-slate-200">
        <div class="px-3 py-2 bg-slate-50 rounded-t-xl text-xs font-extrabold text-massar-navy flex items-center justify-between"><span><i class="fa-solid fa-stamp text-massar-teal"></i> ${esc(t('approve_' + d))}</span><span class="font-latin">${list.length}</span></div>
        <ul class="divide-y divide-slate-100">${list.map(x => `<li class="px-3 py-1.5 text-xs flex items-center gap-2"><span class="font-latin font-bold text-massar-navy">${esc(x.ref_code)}</span><span class="text-slate-600 truncate">${esc(x.subject)}</span><span class="ms-auto">${statusBadge(x.status)}</span></li>`).join('')}</ul></div>`).join('')}
    </div>
    <div><label class="${LBL}">${esc(t('wfBatchNote'))}</label><input name="note" maxlength="500" placeholder="${esc(t('phApproveNote'))}" class="${INPUT}" />
      <p class="text-[11px] text-slate-500 mt-1">${esc(t('wfBatchNoteHelp'))}</p></div>
    ${formButtons(t('wfApproveN', { n: items.length }))}
  </form>`);
  bindForm('batchApproveForm', async d => {
    const res = await api('POST', '/api/app/workflow/approve-batch', { ids: items.map(x => x.id), note: d.note });
    closeModal();
    wfSel.clear();
    showToast(t('wfBatchDone', { n: res.approved.length }) + (res.skipped.length ? ` ${t('wfBatchSkipped', { n: res.skipped.length })}` : ''), res.skipped.length ? 'info' : 'success');
    await renderCurrentModule(); refreshBell();
  });
}

function auditText(raw) {
  const a = parseJson(raw);
  if (!a.k) return esc(raw);
  const p = { ...(a.p || {}) };
  if (p.disp) p.disp = t('disp_' + p.disp);
  if (p.role) p.role = t('role_' + p.role);
  if (p.plan) p.plan = planLabel(p.plan);
  if (a.k === 'batch.approved' && !p.note) p.note = '—';
  Object.keys(p).forEach(k => { p[k] = esc(Array.isArray(p[k]) ? p[k].join(', ') : p[k]); });
  return t('a_' + a.k, p);
}
function auditRows(logs) {
  return logs.map(l => `<tr class="hover:bg-slate-50 ${l.card_id ? 'cursor-pointer' : ''}" ${l.card_id ? `onclick="openCardDrawer(${l.card_id})" title="${esc(t('cdOpen'))}"` : ''}>
    <td class="py-2.5 px-4 font-latin font-bold text-slate-500">AUD-${String(l.id).padStart(5, '0')}</td>
    <td class="py-2.5 px-4 font-latin text-slate-600 whitespace-nowrap">${fmtDate(l.created_at, true)}</td>
    <td class="py-2.5 px-4 font-bold text-massar-navy whitespace-nowrap">${esc(l.user_name)}</td>
    <td class="py-2.5 px-4"><span class="px-2 py-0.5 rounded bg-massar-tealSoft text-massar-teal font-bold text-[11px] whitespace-nowrap">${esc(t('cat_' + l.category))}</span></td>
    <td class="py-2.5 px-4 text-slate-700">${auditText(l.action)}</td></tr>`).join('');
}
let auditFacets = { users: [], categories: [] };
const auditFilter = { q: '', user: '', category: '', from: '', to: '' };
let auditTimer = null;
let auditSeq = 0;
const auditQuery = () => Object.entries(auditFilter).filter(([, v]) => v).map(([k, v]) => `&${k}=${encodeURIComponent(v)}`).join('');
afterRender.workflow = (prev => () => { prev(); if (can('audit.read')) loadAudit(); })(afterRender.workflow);

/** First page of the audit trail with the current filters (newest first). */
async function loadAudit() {
  const body = document.getElementById('auditBody');
  if (!body) return;
  const seq = ++auditSeq;
  let res;
  try { res = await api('GET', `/api/app/audit?limit=50${auditQuery()}`); } catch (e) { toastErr(e); return; }
  if (seq !== auditSeq || !document.getElementById('auditBody')) return;       // a newer search replaced this one
  const { logs, total } = res;
  const filtered = Object.values(auditFilter).some(Boolean);
  body.innerHTML = logs.length ? auditRows(logs)
    : `<tr><td colspan="5" class="py-8 text-center text-slate-500">${esc(t(filtered ? 'auNoMatch' : 'noData'))}${filtered ? ` <button type="button" onclick="clearAuditFilters()" class="font-bold text-massar-teal hover:underline">${esc(t('clearFilters'))}</button>` : ''}</td></tr>`;
  auditCursor = logs.length === 50 ? logs[logs.length - 1].id : null;
  document.getElementById('auditMore').classList.toggle('hidden', !auditCursor);
  document.getElementById('auCount').textContent = t(filtered ? 'auCountFiltered' : 'auCount', { n: total });
  document.getElementById('auClear').classList.toggle('hidden', !filtered);
}
function clearAuditFilters() {
  Object.assign(auditFilter, { q: '', user: '', category: '', from: '', to: '' });
  ['auQ', 'auUser', 'auCat', 'auFrom', 'auTo'].forEach(id => { const el = document.getElementById(id); if (el) { el.value = ''; el.removeAttribute('min'); el.removeAttribute('max'); } });
  loadAudit();
}
async function loadMoreAudit() {
  if (!auditCursor) return;
  const { logs } = await api('GET', `/api/app/audit?limit=100&before=${auditCursor}${auditQuery()}`);
  document.getElementById('auditBody').insertAdjacentHTML('beforeend', auditRows(logs));
  auditCursor = logs.length === 100 ? logs[logs.length - 1].id : null;
  document.getElementById('auditMore').classList.toggle('hidden', !auditCursor);
}

function openApproveModal(id) {
  if (!guardWrite()) return;
  const item = workflowCache.find(x => x.id === id);
  if (!item) return;
  const ref = item.ref_code;
  const disp = item.disposition;
  openModal(`<form id="approveForm" class="space-y-4">
    ${modalHeader(esc(t('approveTitle', { r: ref })))}
    <div class="p-3 rounded-xl bg-massar-tealSoft/60 border border-massar-teal/30 text-sm font-bold text-massar-navy"><i class="fa-solid fa-stamp text-massar-teal"></i> ${esc(t('approve_' + disp))}</div>
    <div><label class="${LBL}">${esc(t('approveNote'))}</label><input name="note" maxlength="500" placeholder="${esc(t('phApproveNote'))}" class="${INPUT}" /></div>
    ${formButtons(t('approveConfirm'))}
  </form>`);
  bindForm('approveForm', async d => {
    await api('POST', `/api/app/workflow/${id}/approve`, d);
    closeModal(); showToast(t('approved', { r: ref }));
    await renderCurrentModule(); refreshBell();
    if (S.reopenCard === id) reopenCardDrawer();
  });
}

// =========================================================================
// 6. REPORTS — CSV + PDF + print
// =========================================================================
let reportRows = [];
const rpFilter = { alertsOnly: false };
async function renderReports() {
  const { cards, year } = await api('GET', '/api/app/cards');
  reportRows = cards; S.year = year;
  return `<div class="space-y-6">
    ${pageHeader(t('rpTitle'), t('rpDesc'), `
      ${btn('exportCsv()', 'fa-file-csv', t('exportCsv'))}
      ${btn("exportPdf('reportPrintable', 'MASSAR_Etat_Suivi_' + S.year, reportVisibleRows().length)", 'fa-file-pdf', t('exportPdf'), 'bg-rose-700 hover:bg-rose-800')}
      ${btn('window.print()', 'fa-print', t('print'), 'bg-massar-navy hover:bg-massar-navyDark')}
      ${can('audit.read') ? btn('exportAuditCsv()', 'fa-clipboard-list', t('exportAuditCsv'), 'bg-slate-600 hover:bg-slate-700') : ''}`)}
    <div class="flex items-center gap-3 text-xs no-print">
      <span class="font-bold text-massar-navy">${esc(t('reportFilter'))}</span>
      <label class="flex items-center gap-1.5 cursor-pointer"><input type="checkbox" ${rpFilter.alertsOnly ? 'checked' : ''} onchange="rpFilter.alertsOnly=this.checked; drawReport()" class="rounded text-massar-teal" /> ${esc(t('onlyAlerts'))}</label>
    </div>
    <div id="reportPrintable" class="bg-white rounded-2xl border border-massar-border p-6 sm:p-8 shadow-xs print-area"></div>
  </div>`;
}
afterRender.reports = () => drawReport();

function reportVisibleRows() {
  return rpFilter.alertsOnly ? reportRows.filter(c => ['near', 'due', 'overdue'].includes(c.status)) : reportRows;
}
function drawReport() {
  const el = document.getElementById('reportPrintable');
  if (!el) return;
  const rows = reportVisibleRows();
  const td = 'py-2 px-3 border border-slate-300';
  el.innerHTML = `
    <div class="border-b-2 border-massar-navy pb-4 mb-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div><div class="text-xs font-bold text-slate-500">${esc(t('republic'))}</div>
        <div class="text-base font-extrabold text-massar-navy mt-0.5">${esc(S.me.institution?.name || '')}</div>
        <div class="text-xs text-massar-teal font-bold mt-0.5">${esc(t('stmtTitle', { y: S.year }))}</div></div>
      <div class="text-xs text-slate-500 sm:text-end">
        <img src="${logoSrc()}" data-logo="full" alt="MASSAR" class="h-7 mb-1 sm:ms-auto" />
        <div>${t('stmtRef', { r: `ETAT-MASSAR-${S.year}-${String(S.me.institution?.id || 0).padStart(3, '0')}` })}</div>
        <div>${esc(t('stmtDate', { d: fmtDate(new Date().toISOString()) }))}</div><div>${esc(t('stmtSource'))}</div></div>
    </div>
    <div class="overflow-x-auto"><table class="w-full text-start border-collapse text-xs border border-slate-300">
      <thead><tr class="bg-slate-100 text-massar-navy">
        <th class="${td} text-start">${esc(t('th_ref'))}</th><th class="${td} text-start">${esc(t('th_subject'))}</th><th class="${td} text-start">${esc(t('th_unitProd'))}</th>
        <th class="${td} text-center">${esc(t('th_rule'))}</th><th class="${td} text-center">${esc(t('th_closing'))}</th><th class="${td} text-center">${esc(t('th_dueShort'))}</th>
        <th class="${td} text-center">${esc(t('th_disp'))}</th><th class="${td} text-start">${esc(t('th_location'))}</th><th class="${td} text-center">${esc(t('th_status'))}</th></tr></thead>
      <tbody id="reportBody">${rows.length ? capped(rows.map(c => `<tr>
        <td class="${td} font-latin font-bold whitespace-nowrap">${esc(c.ref_code)}</td><td class="${td}">${esc(c.subject)}</td><td class="${td}">${esc(c.unit_name)}</td>
        <td class="${td} text-center font-latin">${esc(c.rule_code)}</td><td class="${td} text-center">${c.closing_year}</td><td class="${td} text-center font-bold">${c.dueYear}</td>
        <td class="${td} text-center font-bold">${esc(t('disp_' + c.disposition))}</td><td class="${td}">${esc(c.location)}</td><td class="${td} text-center font-bold">${esc(t('status_' + c.status))}</td>
      </tr>`)) : `<tr><td colspan="9" class="${td} text-center text-slate-500">${esc(t('noCards'))}</td></tr>`}</tbody>
    </table></div>${moreButton('reportBody', rows.length)}
    <div class="mt-10 pt-4 border-t border-slate-200 flex justify-between text-xs text-slate-600"><div>${esc(t('signArchive'))}</div><div>${esc(t('signDg'))}</div></div>`;
}

function exportCsv() {
  const rows = reportVisibleRows();
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const headers = ['th_ref', 'th_subject', 'th_unitProd', 'th_rule', 'th_closing', 'th_transition', 'th_dueShort', 'th_disp', 'th_location', 'th_status'].map(k => q(t(k)));
  const lines = rows.map(c => [c.ref_code, c.subject, c.unit_name, c.rule_code, c.closing_year, c.transitionYear, c.dueYear, t('disp_' + c.disposition), c.location, t('status_' + c.status)].map(q).join(','));
  const blob = new Blob(['﻿' + [headers.join(','), ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `MASSAR_Etat_Suivi_${S.year}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  api('POST', '/api/app/reports/exported', { format: 'csv', rows: rows.length }).catch(() => {});
  showToast(t('exported'));
}

/** Operations report: the full audit log as CSV, in the interface language. */
async function exportAuditCsv(withFilters = false) {
  try {
    const { logs } = await api('GET', `/api/app/audit?export=1&limit=20000${withFilters ? auditQuery() : ''}`);
    const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const plain = html => { const d = document.createElement('div'); d.innerHTML = html; return d.textContent; };
    const head = ['th_logId', 'th_datetime', 'th_user', 'th_category', 'th_details'].map(k => q(t(k))).join(',');
    const lines = logs.map(l => [`AUD-${String(l.id).padStart(5, '0')}`, fmtDate(l.created_at, true), l.user_name, t('cat_' + l.category), plain(auditText(l.action))].map(q).join(','));
    const blob = new Blob(['\uFEFF' + [head, ...lines].join('\r\n')], { type: 'text/csv;charset=utf-8;' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `MASSAR_Journal_Operations_${fmtDate(new Date().toISOString())}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    api('POST', '/api/app/reports/exported', { format: 'audit', rows: logs.length }).catch(() => {});
    showToast(t('exported'));
  } catch (e) { toastErr(e); }
}

/**
 * PDF export: the block is cloned at a fixed A4-landscape width, rendered by the browser's own
 * text engine (html2canvas foreignObject mode keeps Arabic shaping, spacing and RTL exactly as on
 * screen), then sliced into A4 landscape pages with jsPDF.
 */
async function buildPdf(elementId) {
  const W = 1040;
  const clone = document.getElementById(elementId).cloneNode(true);
  clone.querySelectorAll('[data-more][hidden]').forEach(el => el.removeAttribute('hidden'));   // exports are always complete
  clone.removeAttribute('id');
  clone.classList.add('pdf-mode');
  clone.style.cssText = `width:${W}px;padding:24px;background:#fff;box-sizing:border-box;`;
  clone.querySelectorAll('.overflow-x-auto').forEach(e => { e.style.overflow = 'visible'; });
  clone.querySelectorAll('table').forEach(e => { e.style.minWidth = '0'; });
  // foreignObject rendering only shows images that are inlined as data URLs
  await Promise.all([...clone.querySelectorAll('img')].map(async img => {
    try {
      if (img.dataset.logo) img.src = logoSrc(img.dataset.logo, true);
      const blob = await (await fetch(img.src)).blob();
      img.src = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
    } catch (_) { img.remove(); }
  }));
  // White full-screen overlay; the clone sits on top of it at the document origin so that what is
  // painted there is exactly the export (foreignObject rendering captures the painted region).
  const overlay = document.createElement('div');
  overlay.style.cssText = 'position:fixed;inset:0;background:#fff;z-index:2147483646;display:flex;align-items:flex-end;justify-content:center;padding:24px;font:600 13px Cairo,Inter,sans-serif;color:#0D3559;';
  overlay.innerHTML = `<span><i class="fa-solid fa-circle-notch fa-spin"></i> ${esc(t('generatingPdf'))}</span>`;
  const holder = document.createElement('div');
  holder.dir = document.documentElement.dir;
  holder.style.cssText = `position:absolute;top:0;left:0;width:${W}px;z-index:2147483647;background:#fff;`;
  holder.appendChild(clone);
  document.body.append(overlay, holder);
  const prevScroll = window.scrollY;
  const wasDark = isDark();
  document.documentElement.classList.remove('dark'); // exports always use the light official layout
  window.scrollTo(0, 0);
  try {
    const canvas = await window.html2canvas(clone, { scale: 2, backgroundColor: '#ffffff', foreignObjectRendering: true, logging: false });
    const pdf = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4', orientation: 'landscape' });
    const margin = 8;
    const pageW = pdf.internal.pageSize.getWidth() - margin * 2;
    const pageH = pdf.internal.pageSize.getHeight() - margin * 2;
    const pxPerMm = canvas.width / pageW;
    const slicePx = Math.floor(pageH * pxPerMm);
    for (let y = 0, page = 0; y < canvas.height; y += slicePx, page++) {
      const h = Math.min(slicePx, canvas.height - y);
      const part = document.createElement('canvas');
      part.width = canvas.width; part.height = h;
      part.getContext('2d').drawImage(canvas, 0, y, canvas.width, h, 0, 0, canvas.width, h);
      if (page) pdf.addPage();
      pdf.addImage(part.toDataURL('image/jpeg', 0.95), 'JPEG', margin, margin, pageW, h / pxPerMm);
    }
    return pdf;
  } finally {
    holder.remove();
    overlay.remove();
    document.documentElement.classList.toggle('dark', wasDark);
    window.scrollTo(0, prevScroll);
  }
}

async function exportPdf(elementId, filename, rows) {
  if (!document.getElementById(elementId) || !window.html2canvas || !window.jspdf) { showToast(t('err_generic'), 'error'); return; }
  showToast(t('generatingPdf'), 'info');
  try {
    const pdf = await buildPdf(elementId);
    pdf.save(`${filename}.pdf`);
    if (rows !== undefined) api('POST', '/api/app/reports/exported', { format: 'pdf', rows }).catch(() => {});
    showToast(t('exported'));
  } catch (e) {
    console.error('[pdf]', e);
    showToast(t('err_generic'), 'error');
  }
}

// =========================================================================
// 7. REFERENCES  &  8. GUIDE
// =========================================================================
/** Legal texts open their PDF; international standards open their definition. */
function referencesHtml({ compact = false } = {}) {
  const refs = t('refs');
  const laws = refs.map((r, i) => ({ ...r, i })).filter(r => r.kind === 'law');
  const isos = refs.map((r, i) => ({ ...r, i })).filter(r => r.kind === 'iso');
  const card = 'bg-white rounded-2xl border border-massar-border p-4 sm:p-5 shadow-xs hover:border-massar-teal transition-colors';
  return `
    <h2 class="text-base font-extrabold text-massar-navy flex items-center gap-2"><i class="fa-solid fa-scale-balanced text-massar-teal"></i>${esc(t('refLegal'))}</h2>
    <div class="grid grid-cols-1 ${compact ? '' : 'md:grid-cols-3'} gap-4">
      ${laws.map(r => `<a data-ref="${r.i}" href="${esc(r.pdf)}" target="_blank" rel="noopener" class="${card} block group">
        <div class="flex items-center justify-between gap-2 mb-2"><span class="px-3 py-1 rounded-lg bg-massar-navy text-white text-xs font-extrabold">${esc(r.code)}</span><span class="text-xs font-semibold text-massar-teal">${esc(r.date)}</span></div>
        <h3 class="text-sm font-extrabold text-massar-navy group-hover:text-massar-teal">${esc(r.title)}</h3>
        ${compact ? '' : `<p class="text-xs text-slate-600 leading-relaxed mt-2">${esc(r.scope)}</p>`}
        <span class="inline-flex items-center gap-1.5 mt-3 text-xs font-bold text-rose-700"><i class="fa-regular fa-file-pdf"></i>${esc(t('openPdf'))}</span>
      </a>`).join('')}
    </div>
    <h2 class="text-base font-extrabold text-massar-navy flex items-center gap-2 pt-2"><i class="fa-solid fa-globe text-massar-teal"></i>${esc(t('refStandards'))}</h2>
    <div class="grid grid-cols-1 ${compact ? '' : 'md:grid-cols-2'} gap-4">
      ${isos.map(r => `<button data-ref="${r.i}" type="button" onclick="showStandard(${r.i})" class="${card} text-start w-full group">
        <div class="flex items-center justify-between gap-2 mb-2"><span class="px-3 py-1 rounded-lg bg-massar-teal text-white text-xs font-extrabold font-latin">${esc(r.code)}</span><span class="text-xs font-semibold text-massar-teal">${esc(r.date)}</span></div>
        <h3 class="text-sm font-extrabold text-massar-navy group-hover:text-massar-teal">${esc(r.title)}</h3>
        <span class="inline-flex items-center gap-1.5 mt-3 text-xs font-bold text-massar-teal"><i class="fa-solid fa-book-open"></i>${esc(t('seeDefinition'))}</span>
      </button>`).join('')}
    </div>`;
}

function showStandard(i) {
  const r = t('refs')[i];
  if (!r) return;
  const parts = list => `<ul class="my-3 space-y-1.5">${list.map(([code, title]) => `<li class="p-2.5 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-baseline gap-x-2 gap-y-0.5" dir="ltr">
    <span class="px-2 py-0.5 rounded-md bg-massar-teal text-white text-[11px] font-extrabold font-latin shrink-0">${esc(code)}</span><span class="text-xs text-slate-700 font-latin">${esc(title)}</span></li>`).join('')}</ul>`;
  const body = (r.full || []).map(b => `${b.p ? `<p class="text-sm text-slate-700 leading-loose">${esc(b.p)}</p>` : ''}${b.h ? `<p class="text-sm font-bold text-massar-navy">${esc(b.h)}</p>` : ''}${b.parts ? parts(b.parts) : ''}`).join('');
  openModal(`${modalHeader(`<span class="font-latin">${esc(r.code)}</span> — ${esc(r.title)}`, esc(r.date))}
    <div class="p-3.5 rounded-xl bg-massar-tealSoft/60 border border-massar-teal/30 text-sm text-massar-navy font-semibold leading-relaxed">${esc(r.def)}</div>
    ${body ? `<div class="mt-4 space-y-3">${body}</div>` : ''}
    <div class="flex justify-end pt-4"><button onclick="closeModal()" class="px-5 py-2 rounded-xl bg-massar-navy text-white text-xs font-bold">${esc(t('close'))}</button></div>`, true);
}

/** The 3 steps of the practical guide. */
function guideStepsHtml({ compact = false } = {}) {
  return `<div class="grid grid-cols-1 ${compact ? '' : 'md:grid-cols-3'} gap-4">
    ${[1, 2, 3].map(i => `<div class="p-4 rounded-xl bg-massar-bg border border-massar-border">
      <div class="flex items-center gap-2 mb-2"><span class="w-7 h-7 rounded-lg ${i === 1 ? 'bg-massar-navy' : 'bg-massar-teal'} text-white text-xs font-extrabold flex items-center justify-center">${i}</span>
        <span class="text-[11px] font-bold text-slate-500 uppercase">${esc(t('stepLabel', { n: i }))}</span></div>
      <h3 class="${i === 1 ? 'text-lg' : 'text-sm'} font-extrabold text-massar-navy">${esc(t(`step${i}T`))}</h3>
      <p class="text-xs text-slate-600 mt-1 leading-relaxed">${esc(t(`step${i}D`))}</p></div>`).join('')}
  </div>`;
}

async function renderReferences() {
  return `<div class="space-y-6">
    ${pageHeader(t('refTitle'), t('refDesc'))}
    ${referencesHtml()}
  </div>`;
}

async function renderGuide() {
  return `<div class="space-y-6">
    ${pageHeader(t('guideTitle'), t('guideDesc'))}
    <div class="bg-white rounded-2xl border border-massar-border p-5 sm:p-6 shadow-xs">
      <div class="flex flex-wrap items-center justify-between gap-2 mb-4"><h2 class="text-base font-extrabold text-massar-navy flex items-center gap-2"><i class="fa-solid fa-list-ol text-massar-teal"></i><span>${esc(t('onboardTitle'))}</span></h2>
        ${['admin', 'supervisor'].includes(S.me.user.role) && setupHidden() ? `<button type="button" onclick="showSetupChecklist()" class="text-xs font-bold text-massar-teal hover:underline"><i class="fa-solid fa-list-check"></i> ${esc(t('suShowAgain'))}</button>` : ''}</div>
      ${guideStepsHtml()}
    </div>
    <div class="bg-white rounded-2xl border border-massar-border p-5 sm:p-6 shadow-xs space-y-4">
      <h2 class="text-lg font-extrabold text-massar-navy">${esc(t('refTitle'))}</h2>
      ${referencesHtml()}
    </div>
    <div class="bg-white rounded-2xl border border-massar-border p-5 sm:p-6 shadow-xs">
      <h2 class="text-base font-extrabold text-massar-navy mb-4 flex items-center gap-2"><i class="fa-solid fa-spell-check text-massar-teal"></i><span>${esc(t('glossTitle'))}</span></h2>
      <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
        ${t('glossary').map((g, gi) => `<div data-term="${gi}" class="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80"><div class="text-sm font-extrabold text-massar-navy">${esc(g.term)}</div><p class="text-xs text-slate-600 mt-1 leading-relaxed">${esc(g.def)}</p></div>`).join('')}
      </div>
    </div>
    <div class="bg-white rounded-2xl border border-massar-border p-5 sm:p-6 shadow-xs">
      <h2 class="text-base font-extrabold text-massar-navy mb-4 flex items-center gap-2"><i class="fa-solid fa-circle-question text-massar-teal"></i><span>${esc(t('faqTitle'))}</span></h2>
      <div class="space-y-2">
        ${t('faq').map(f => `<details class="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 group"><summary class="text-sm font-extrabold text-massar-navy cursor-pointer">${esc(f.q)}</summary><p class="text-xs text-slate-600 mt-2 leading-relaxed">${esc(f.a)}</p></details>`).join('')}
      </div>
    </div>
    ${contactHtml() ? `<div class="bg-white rounded-2xl border border-massar-border p-5 sm:p-6 shadow-xs">
      <h2 class="text-base font-extrabold text-massar-navy flex items-center gap-2"><i class="fa-solid fa-headset text-massar-teal"></i><span>${esc(t('contactTitle'))}</span></h2>
      <p class="text-xs text-slate-500 mt-1 mb-4">${esc(t('contactDesc'))}</p>
      ${contactHtml()}
    </div>` : ''}
  </div>`;
}

// =========================================================================
// 9. LE KIOSQUE (own page)
// =========================================================================
async function renderKiosque() {
  const [{ current, history, requests }] = await Promise.all([api('GET', '/api/app/subscription'), refreshMe()]);
  renderShell();
  const pay = S.config?.payment || {};
  const admin = can('subscription.manage');
  return `<div class="space-y-6">
    ${pageHeader(t('kqTitle'), t('kqDesc'))}
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-6">
      <div class="lg:col-span-5 bg-white rounded-2xl border border-massar-border p-5 sm:p-6 shadow-xs space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <h2 class="text-base font-extrabold text-massar-navy flex items-center gap-2"><i class="fa-solid fa-receipt text-massar-teal"></i>${esc(t('kqCurrent'))}</h2>
          <span class="px-3 py-1 rounded-full text-xs font-extrabold ${current.active ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-rose-50 text-rose-700 border border-rose-200'}">${esc(t(current.active ? 'kqActive' : 'kqExpired'))}</span>
        </div>
        ${current.none ? `<p class="text-xs text-slate-500">${esc(t('kqNoSub'))}</p>` : `<div class="grid grid-cols-1 gap-3 text-xs">
          <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200"><span class="text-slate-500">${esc(t('kqPlan'))}</span><div class="font-extrabold text-massar-navy text-sm mt-0.5">${esc(planLabel(current.plan, current.plan_name))}</div></div>
          <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200"><span class="text-slate-500">${esc(t('kqPeriod'))}</span><div class="font-extrabold text-massar-navy text-sm mt-0.5 font-latin"><span dir="ltr">${esc(current.start_date)} ➔ ${esc(current.end_date)}</span></div>
            ${current.active ? `<div class="text-[11px] font-bold ${current.daysLeft <= 60 ? 'text-amber-700' : 'text-emerald-700'} mt-1">${esc(t('kqDaysLeft', { n: current.daysLeft }))}</div>` : ''}</div>
          <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200"><span class="text-slate-500">${esc(t('kqPayment'))}</span><div class="font-bold text-massar-teal mt-0.5">${esc(t('pay_' + current.payment_method))}</div></div>
          <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-200"><span class="text-slate-500">${esc(t('kqInvoice'))}</span><div class="font-latin font-bold text-massar-navy mt-0.5">${esc(current.invoice_ref)}</div></div>
        </div>`}
        <div class="p-3.5 rounded-xl bg-massar-tealSoft/60 border border-massar-teal/30 text-xs space-y-1.5">
          <div class="font-bold text-massar-navy"><i class="fa-solid fa-building-columns text-massar-teal rtl:ml-1 ltr:mr-1"></i>${esc(t('kqPayDetails'))}</div>
          <div>${esc(t('kqCcp'))} <strong class="font-latin" dir="ltr">${esc(pay.ccpAccount)}</strong> — ${esc(t('kqHolder'))} <strong>${esc(pay.ccpHolder)}</strong></div>
          <div>${esc(t('kqCheque'))} <strong>${esc(pay.chequePayee)}</strong></div>
          ${pay.bankDetails ? `<div>${esc(t('kqBank'))} <strong>${esc(pay.bankDetails)}</strong></div>` : ''}
          <div>${esc(t('kqConfirmTo'))} <strong class="font-latin" dir="ltr">${esc(pay.confirmEmail)}</strong></div>
          ${pay.note ? `<div class="text-slate-600 pt-1 border-t border-massar-teal/20">${esc(pay.note)}</div>` : ''}
        </div>
      </div>

      <div class="lg:col-span-7 bg-white rounded-2xl border border-massar-border p-5 sm:p-6 shadow-xs space-y-4">
        <h2 class="text-base font-extrabold text-massar-navy flex items-center gap-2"><i class="fa-solid fa-store text-massar-teal"></i>${esc(t('kqOffers'))}</h2>
        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
          ${planCardsHtml({ action: (id, featured) => admin
            ? `<button onclick="requestRenewal('${esc(id)}')" class="mt-3 w-full py-2 rounded-xl ${featured ? 'bg-massar-teal hover:bg-massar-tealLight' : 'bg-massar-navy hover:bg-massar-navyDark'} text-white text-xs font-bold">${esc(t('kqRequestRenew'))}</button>`
            : '' })}
        </div>
        ${admin ? '' : `<p class="text-[11px] text-slate-500"><i class="fa-solid fa-circle-info"></i> ${esc(t('kqOnlyAdmin'))}</p>`}
        ${contactHtml() ? `<div class="pt-3 border-t border-slate-100"><div class="text-[11px] font-bold text-slate-500 mb-2">${esc(t('kqHelp'))}</div>${contactHtml({ compact: true })}</div>` : ''}
        <p class="text-[11px] text-slate-500">${esc(t('payExpiry'))}</p>
      </div>
    </div>

    <div class="bg-white rounded-2xl border border-massar-border p-5 shadow-xs">
      <h2 class="text-base font-extrabold text-massar-navy mb-3 flex items-center gap-2"><i class="fa-solid fa-clock-rotate-left text-massar-teal"></i>${esc(t('kqHistory'))}</h2>
      <div class="space-y-2 text-xs">
        ${requests.map(r => `<div class="p-3 rounded-xl bg-amber-50/60 border border-amber-200/70 flex flex-wrap justify-between gap-2"><span><strong class="font-latin">${esc(r.ref)}</strong> — ${esc(planLabel(r.plan, r.plan_name))}${r.amount != null ? ` <span class="font-latin text-slate-500">• ${fmtMoney(r.amount)}</span>` : ''}</span><span class="font-bold flex items-center gap-2">${esc(t('rs_' + r.status))} • ${fmtDate(r.created_at)}
          <a href="/api/app/subscription/invoice/${encodeURIComponent(r.ref)}" target="_blank" rel="noopener" class="px-2 py-0.5 rounded-lg border border-slate-200 hover:border-massar-teal text-massar-navy"><i class="fa-regular fa-file-pdf text-rose-600"></i> ${esc(t('proforma'))}</a></span></div>`).join('')}
        ${history.map(h => `<div class="p-3 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap justify-between gap-2"><span><strong>${esc(planLabel(h.plan, h.plan_name))}</strong> — <span class="font-latin" dir="ltr">${esc(h.start_date)} ➔ ${esc(h.end_date)}</span></span><span class="font-latin text-slate-500">${esc(h.invoice_ref || '')} • ${fmtMoney(h.amount)}</span></div>`).join('')}
        ${!requests.length && !history.length ? `<div class="text-slate-500">${esc(t('noData'))}</div>` : ''}
      </div>
    </div>
  </div>`;
}

async function requestRenewal(plan) {
  confirmDialog({
    title: t('kqRequestRenew'), message: `<strong>${esc(planLabel(plan))}</strong> — ${fmtMoney((S.config.offers || []).find(o => o.code === plan)?.price)}<br><span class="text-xs text-slate-500">${t('payStep2')}</span>`, danger: false,
    onConfirm: async () => {
      try { const { ref } = await api('POST', '/api/app/subscription/renew', { plan }); closeModal(); showToast(t(S.config?.emailEnabled ? 'kqRenewSent' : 'kqRenewSentNoMail', { ref })); renderCurrentModule(); } catch (e) { toastErr(e); }
    },
  });
}

// =========================================================================
// 10. SETTINGS — profile, notifications, password, institution, users
// =========================================================================
let usersCache = [];
async function renderSettings() {
  if (isSuper()) return renderPlatformSettings();
  await refreshMe();
  const u = S.me.user;
  const admin = can('users.manage');
  let users = [];
  if (admin) { users = (await api('GET', '/api/app/users')).users; usersCache = users; if (!unitsCache.length) unitsCache = (await api('GET', '/api/app/units')).units; }
  if ('serviceWorker' in navigator && navigator.serviceWorker.getRegistration) {
    const reg = await navigator.serviceWorker.getRegistration();
    S.pushOn = !!(reg && (await reg.pushManager?.getSubscription()) && Notification.permission === 'granted');
  }
  const ps = pushStatus();
  const card = (icon, title, inner, extra = '') => `<div class="bg-white rounded-2xl border border-massar-border p-5 sm:p-6 shadow-xs space-y-4 ${extra}"><h2 class="text-base font-extrabold text-massar-navy flex items-center gap-2"><i class="fa-solid ${icon} text-massar-teal"></i><span>${esc(title)}</span></h2>${inner}</div>`;

  return `<div class="space-y-6">
    ${pageHeader(t('setTitle'), t('setDesc'))}
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      ${card('fa-id-badge', t('profileTitle'), `<form id="profileForm" class="space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div><label class="${LBL}">${esc(t('lblName'))}</label><input name="name" required maxlength="120" value="${esc(u.name)}" class="${INPUT}" /></div>
          <div><label class="${LBL}">${esc(t('lblTitle'))}</label><input name="title" maxlength="120" value="${esc(u.title || '')}" class="${INPUT}" /></div>
        </div>
        <div><label class="${LBL}">${esc(t('lblLang'))}</label><select name="lang" class="${INPUT}">
          <option value="ar" ${S.lang === 'ar' ? 'selected' : ''}>العربية</option><option value="fr" ${S.lang === 'fr' ? 'selected' : ''}>Français</option><option value="en" ${S.lang === 'en' ? 'selected' : ''}>English</option></select></div>
        <div><label class="${LBL}">${esc(t('lblTheme'))}</label><select onchange="setTheme(this.value)" class="${INPUT}">${options(['system', 'light', 'dark'], themePref(), v => t('theme_' + v))}</select></div>
        <div class="text-xs text-slate-500"><span class="font-bold text-massar-navy">${esc(t('lblEmail'))}:</span> <span class="font-latin">${esc(u.email)}</span> • ${esc(t('role_' + u.role))}${S.me.unit ? ` • ${esc(S.me.unit.name)}` : ''}</div>
        <div class="flex justify-end"><button type="submit" class="px-5 py-2 rounded-xl bg-massar-navy text-white text-xs font-bold">${esc(t('save'))}</button></div>
      </form>`)}

      ${card('fa-bell', t('notifTitle'), `<p class="text-xs text-slate-500">${esc(t('notifDesc'))}</p>
        <label class="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
          <span class="text-xs font-bold text-massar-navy"><i class="fa-regular fa-envelope text-massar-teal rtl:ml-1 ltr:mr-1"></i>${esc(t('notifWeeklyEmail'))}</span>
          <input type="checkbox" ${u.digest_email ? 'checked' : ''} onchange="savePref('digest_email', this.checked)" class="w-4 h-4 rounded text-massar-teal" /></label>
        <div class="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
          <label class="text-xs font-bold text-massar-navy flex items-center gap-2 cursor-pointer"><input type="checkbox" ${u.digest_push ? 'checked' : ''} onchange="savePref('digest_push', this.checked)" class="w-4 h-4 rounded text-massar-teal" /><i class="fa-solid fa-desktop text-massar-teal"></i>${esc(t('notifPush'))}</label>
          ${ps === 'on' ? `<span class="text-[11px] font-bold text-emerald-700"><i class="fa-solid fa-check"></i> ${esc(t('notifPushEnabled'))}</span>`
            : ps === 'denied' ? `<span class="text-[11px] font-bold text-rose-600">${esc(t('notifPushDenied'))}</span>`
            : ps === 'unsupported' ? `<span class="text-[11px] text-slate-500">${esc(t('notifPushUnsupported'))}</span>`
            : `<button onclick="ensurePushSubscription(true).then(ok => ok && renderCurrentModule())" class="px-3 py-1.5 rounded-lg bg-massar-teal text-white text-[11px] font-bold">${esc(t('notifPushEnable'))}</button>`}
        </div>
        <div class="flex flex-wrap gap-2 justify-end">
          <button onclick="sendDigest('me')" class="px-4 py-2 rounded-xl border border-massar-teal text-massar-teal text-xs font-bold"><i class="fa-solid fa-paper-plane"></i> ${esc(t('sendTestDigest'))}</button>
          ${can('digest.send') ? `<button onclick="sendDigest('all')" class="px-4 py-2 rounded-xl bg-massar-navy text-white text-xs font-bold"><i class="fa-solid fa-users"></i> ${esc(t('sendAllDigest'))}</button>` : ''}
        </div>`)}

      ${card('fa-key', t('pwTitle'), `<form id="pwForm" class="space-y-3">
        <div><label class="${LBL}">${esc(t('lblCurrentPw'))}</label><input name="current" type="password" required autocomplete="current-password" class="${INPUT}" /></div>
        <div><label class="${LBL}">${esc(t('lblNewPw'))}</label><input name="password" type="password" required minlength="10" autocomplete="new-password" class="${INPUT}" /><p class="text-[11px] text-slate-500 mt-1">${esc(t('spRule'))}</p></div>
        <div class="flex justify-end"><button type="submit" class="px-5 py-2 rounded-xl bg-massar-navy text-white text-xs font-bold">${esc(t('changePw'))}</button></div>
      </form>`)}

      ${card('fa-building-lock', t('instTitle'), `${admin ? `<form id="instForm" class="space-y-3">
          <div><label class="${LBL}">${esc(t('lblInstName'))}</label><input name="name" required maxlength="200" value="${esc(S.me.institution.name)}" class="${INPUT}" /></div>
          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div><label class="${LBL}">${esc(t('lblInstPhone'))}</label><input name="phone" maxlength="40" value="${esc(S.me.institution.phone || '')}" class="${INPUT}" dir="ltr" /></div>
            <div><label class="${LBL}">${esc(t('lblInstAddress'))}</label><input name="address" maxlength="300" value="${esc(S.me.institution.address || '')}" class="${INPUT}" /></div>
          </div>
          <div class="flex justify-end"><button type="submit" class="px-5 py-2 rounded-xl bg-massar-navy text-white text-xs font-bold">${esc(t('saveInst'))}</button></div>
        </form>` : `<div class="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs"><div class="text-slate-500">${esc(t('lblInstName'))}</div><div class="font-extrabold text-massar-navy text-sm mt-0.5">${esc(S.me.institution.name)}</div></div>`}
        <div class="p-3 rounded-xl bg-massar-tealSoft/60 border border-massar-teal/30 text-xs">
          <div class="font-bold text-massar-navy mb-1"><i class="fa-solid fa-shield-halved text-massar-teal rtl:ml-1 ltr:mr-1"></i>${esc(t('isoTitle'))}</div>
          <ul class="space-y-1 text-slate-700"><li>${esc(t('iso1'))}</li><li>${esc(t('iso2'))}</li><li>${esc(t('iso3'))}</li></ul>
        </div>`)}
    </div>

    ${admin ? `<div class="bg-white rounded-2xl border border-massar-border shadow-xs overflow-hidden">
      <div class="p-4 border-b border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-2">
        <span class="text-sm font-extrabold text-massar-navy"><i class="fa-solid fa-users-gear text-massar-teal rtl:ml-1.5 ltr:mr-1.5"></i>${esc(t('usersTitle'))} (${users.length})</span>
        ${btn('openUserModal()', 'fa-user-plus', t('inviteUser'))}
      </div>
      <div class="overflow-x-auto"><table class="w-full text-start border-collapse text-xs">
        <thead><tr class="bg-massar-navy text-white">
          <th class="py-3 px-4 text-start">${esc(t('lblName'))}</th><th class="py-3 px-4 text-start">${esc(t('th_email'))}</th><th class="py-3 px-4 text-start">${esc(t('th_role'))}</th>
          <th class="py-3 px-4 text-start">${esc(t('th_unit'))}</th><th class="py-3 px-4 text-center">${esc(t('th_status'))}</th><th class="py-3 px-4 text-start">${esc(t('th_lastLogin'))}</th><th class="py-3 px-4 text-center">${esc(t('actions'))}</th></tr></thead>
        <tbody class="divide-y divide-slate-100">${users.map(x => `<tr class="hover:bg-slate-50">
          <td class="py-3 px-4 font-bold text-massar-navy">${esc(x.name)}${x.title ? `<div class="text-[11px] text-slate-500 font-normal">${esc(x.title)}</div>` : ''}</td>
          <td class="py-3 px-4 font-latin text-slate-600">${esc(x.email)}</td>
          <td class="py-3 px-4"><span class="inline-block px-2.5 py-0.5 rounded-full bg-massar-tealSoft text-massar-teal text-[11px] font-bold leading-snug">${esc(t('role_' + x.role))}</span></td>
          <td class="py-3 px-4 text-slate-600">${esc(x.unit_name || t('none'))}</td>
          <td class="py-3 px-4 text-center">${!x.active ? `<span class="text-rose-600 font-bold">${esc(t('userInactive'))}</span>` : x.activated ? `<span class="text-emerald-700 font-bold">${esc(t('userActive'))}</span>` : `<span class="text-amber-700 font-bold">${esc(t('userPending'))}</span>`}</td>
          <td class="py-3 px-4 font-latin text-slate-500 whitespace-nowrap">${fmtDate(x.last_login, true)}</td>
          <td class="py-3 px-4"><div class="flex items-center justify-center gap-1.5">
            <button onclick="openUserModal(${x.id})" class="px-2.5 py-1 rounded-lg border border-slate-200 hover:border-massar-teal text-massar-navy font-bold">${esc(t('edit'))}</button>
            <button onclick="openSetPasswordModal('/api/app/users/${x.id}/password', '${esc(x.email).replace(/'/g, '')}', renderCurrentModule)" class="px-2.5 py-1 rounded-lg border border-slate-200 hover:border-massar-teal text-massar-navy font-bold whitespace-nowrap"><i class="fa-solid fa-key"></i> ${esc(t('setPassword'))}</button>
            ${!x.activated && S.config?.emailEnabled ? `<button onclick="resendInvite(${x.id})" class="px-2.5 py-1 rounded-lg border border-slate-200 hover:border-massar-teal text-massar-teal font-bold whitespace-nowrap">${esc(t('resendInvite'))}</button>` : ''}
          </div></td></tr>`).join('')}</tbody>
      </table></div>
    </div>` : ''}
  </div>`;
}
afterRender.settings = () => {
  const base = isSuper() ? '/api/admin/me' : '/api/app/me';
  bindForm('profileForm', async d => {
    await api('PUT', base, d);
    showToast(t('saved'));
    try { sessionStorage.setItem('massar_lang_chosen', '1'); } catch (_) { /* ignore */ }
    await refreshMe();
    if (d.lang !== S.lang) changeLanguage(d.lang); else renderShell();
  });
  bindForm('pwForm', async (d, form) => { await api('POST', `${base}/password`, d); form.reset(); showToast(t('pwChanged')); });
  bindForm('contactForm', async d => {
    await api('PUT', '/api/admin/contact', d);
    S.config = await api('GET', '/api/config');
    showToast(t('contactSaved'));
  });
  bindForm('instForm', async d => { await api('PUT', '/api/app/institution', d); await refreshMe(); renderShell(); showToast(t('saved')); });
};

/** Settings of the platform admin: profile, language, theme, password (no institution, no digest). */
async function renderPlatformSettings() {
  await refreshMe();
  const u = S.me.user;
  const card = (icon, title, inner) => `<div class="bg-white rounded-2xl border border-massar-border p-5 sm:p-6 shadow-xs space-y-4"><h2 class="text-base font-extrabold text-massar-navy flex items-center gap-2"><i class="fa-solid ${icon} text-massar-teal"></i><span>${esc(title)}</span></h2>${inner}</div>`;
  return `<div class="space-y-6">
    ${pageHeader(t('setTitle'), t('setDescPlatform'))}
    <div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      ${card('fa-id-badge', t('profileTitle'), `<form id="profileForm" class="space-y-3">
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div><label class="${LBL}">${esc(t('lblName'))}</label><input name="name" required maxlength="120" value="${esc(u.name)}" class="${INPUT}" /></div>
          <div><label class="${LBL}">${esc(t('lblTitle'))}</label><input name="title" maxlength="120" value="${esc(u.title || '')}" class="${INPUT}" /></div>
        </div>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div><label class="${LBL}">${esc(t('lblLang'))}</label><select name="lang" class="${INPUT}">${options(['ar', 'fr', 'en'], S.lang, v => ({ ar: 'العربية', fr: 'Français', en: 'English' }[v]))}</select></div>
          <div><label class="${LBL}">${esc(t('lblTheme'))}</label><select onchange="setTheme(this.value)" class="${INPUT}">${options(['system', 'light', 'dark'], themePref(), v => t('theme_' + v))}</select></div>
        </div>
        <div class="text-xs text-slate-500"><span class="font-bold text-massar-navy">${esc(t('lblEmail'))}:</span> <span class="font-latin">${esc(u.email)}</span> • ${esc(t('role_superadmin'))}</div>
        <p class="text-[11px] text-slate-500"><i class="fa-solid fa-circle-info"></i> ${esc(t('setEmailEnvNote'))}</p>
        <div class="flex justify-end"><button type="submit" class="px-5 py-2 rounded-xl bg-massar-navy text-white text-xs font-bold">${esc(t('save'))}</button></div>
      </form>`)}
      ${card('fa-key', t('pwTitle'), `<form id="pwForm" class="space-y-3">
        <div><label class="${LBL}">${esc(t('lblCurrentPw'))}</label><input name="current" type="password" required autocomplete="current-password" class="${INPUT}" /></div>
        <div><label class="${LBL}">${esc(t('lblNewPw'))}</label><input name="password" type="password" required minlength="10" autocomplete="new-password" class="${INPUT}" /><p class="text-[11px] text-slate-500 mt-1">${esc(t('spRule'))}</p></div>
        <p class="text-[11px] text-slate-500"><i class="fa-solid fa-circle-info"></i> ${esc(t('setPwEnvNote'))}</p>
        <div class="flex justify-end"><button type="submit" class="px-5 py-2 rounded-xl bg-massar-navy text-white text-xs font-bold">${esc(t('changePw'))}</button></div>
      </form>`)}
      ${card('fa-headset', t('setContactTitle'), `<form id="contactForm" class="space-y-3">
        <p class="text-xs text-slate-500">${esc(t('setContactDesc'))}</p>
        <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div><label class="${LBL}">${esc(t('contactEmail'))}</label><input name="email" type="email" required maxlength="120" dir="ltr" value="${esc(S.config?.contact?.email || '')}" class="${INPUT} font-latin" /></div>
          <div><label class="${LBL}">${esc(t('contactPhone'))}</label><input name="phone" type="tel" maxlength="40" dir="ltr" value="${esc(S.config?.contact?.phone || '')}" placeholder="+213 …" class="${INPUT} font-latin" /></div>
        </div>
        <div class="flex justify-end"><button type="submit" class="px-5 py-2 rounded-xl bg-massar-navy text-white text-xs font-bold">${esc(t('save'))}</button></div>
      </form>`)}
    </div>
  </div>`;
}

async function savePref(key, value) {
  try { await api('PUT', '/api/app/me', { [key]: value }); S.me.user[key] = value ? 1 : 0; showToast(t('saved')); } catch (e) { toastErr(e); }
}
async function sendDigest(scope) {
  try { await api('POST', '/api/app/digest/send', { scope }); showToast(t('testDigestSent')); refreshBell(); } catch (e) { toastErr(e); }
}

function openUserModal(id) {
  if (!guardWrite()) return;
  const x = id ? usersCache.find(u => u.id === id) : null;
  openModal(`<form id="userForm" class="space-y-4">
    ${modalHeader(esc(t(x ? 'editUserTitle' : 'inviteTitle')))}
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('lblName'))}</label><input name="name" required maxlength="120" value="${esc(x?.name || '')}" class="${INPUT}" /></div>
      <div><label class="${LBL}">${esc(t('lblTitle'))}</label><input name="title" maxlength="120" value="${esc(x?.title || '')}" class="${INPUT}" /></div>
    </div>
    <div><label class="${LBL}">${esc(t('th_email'))}</label><input name="email" type="email" ${x ? 'disabled' : 'required'} dir="ltr" value="${esc(x?.email || '')}" class="${INPUT} rtl:text-right ${x ? 'bg-slate-100' : ''}" /></div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('lblUserRole'))}</label><select name="role" class="${INPUT}">${options(INST_ROLES, x?.role || 'correspondent', v => t('role_' + v))}</select></div>
      <div><label class="${LBL}">${esc(t('lblUserUnit'))}</label><select name="unit_id" class="${INPUT}"><option value="">${esc(t('none'))}</option>${options(unitsCache.map(u => u.id), x?.unit_id, v => unitsCache.find(u => u.id === v).name)}</select></div>
      <div><label class="${LBL}">${esc(t('lblLang'))}</label><select name="lang" class="${INPUT}">${options(['ar', 'fr', 'en'], x?.lang || S.lang, v => ({ ar: 'العربية', fr: 'Français', en: 'English' }[v]))}</select></div>
    </div>
    ${x ? `<label class="flex items-center gap-2 text-xs font-bold text-massar-navy"><input type="checkbox" name="active" value="1" ${x.active ? 'checked' : ''} class="rounded text-massar-teal" />${esc(t('lblActive'))}</label>` : ''}
    <p class="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-xl p-2.5"><i class="fa-solid fa-circle-info text-massar-teal"></i> ${esc(t('roleHelp'))}</p>
    ${formButtons(t(x ? 'save' : 'inviteUser'))}
  </form>`);
  bindForm('userForm', async d => {
    if (x) { d.active = !!d.active; await api('PUT', `/api/app/users/${x.id}`, d); showToast(t('saved')); }
    else {
      const r = await api('POST', '/api/app/users', d);
      if (!S.config?.emailEnabled) { renderCurrentModule(); openSetPasswordModal(`/api/app/users/${r.id}/password`, r.email, renderCurrentModule); return; }
      showToast(t('inviteSent'));
    }
    closeModal(); renderCurrentModule();
  });
}
async function resendInvite(id) {
  try { await api('POST', `/api/app/users/${id}/resend`); showToast(t('inviteSent')); } catch (e) { toastErr(e); }
}
