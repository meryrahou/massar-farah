/* MASSAR — retention schedule (TGDA) ↔ Excel: import (with classification plan) and generation.
 * The spreadsheet is read in the browser; only the extracted rows are sent to the server. */
'use strict';

const XLSX_URL = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
let xlsxLoading = null;
function loadXLSX() {
  if (window.XLSX) return Promise.resolve(window.XLSX);
  if (!xlsxLoading) {
    xlsxLoading = new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = XLSX_URL;
      s.onload = () => resolve(window.XLSX);
      s.onerror = () => { xlsxLoading = null; reject(new Error('xlsx')); };
      document.head.appendChild(s);
    });
  }
  return xlsxLoading;
}

// ---------------------------------------------------------------- parsing helpers
const fold = v => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[ـ]/g, '')
  .replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim().toLowerCase();

/** Header patterns (French / Arabic / English), tested on the folded header text of a column. */
const HEADERS = {
  code: /^(code|cote|ref|رمز)/,
  title: /intitule|titre|title|عنوان/,
  desc: /descrip|وصف/,
  medium: /support|medium|وعاء/,
  main: /principal|primary|رييسي|رئيسي/,
  secondary: /secondaire|secondary|ثانوي/,
  office: /bureau|office|courant|current|مكتب|جاري/,
  inter: /pre.?archiv|intermedi|temporaire|temporary|مؤقت|وسيط/,
  final: /sort|dispos|final|مال|تاريخي/,
  notes: /observ|remarq|note|ملاحظ/,
};
const CODE_RE = /^\d+(?:[.\-]\d+)*$/;
const normCode = c => String(c ?? '').trim().replace(/\s+/g, '').replace(/-/g, '.').replace(/\.+$/, '');

/** "1- Gestion …", "1-1 Secrétariat …", "9-Gestion …" → { code: "1.1", name } */
function parseHeading(text) {
  const m = String(text ?? '').trim().match(/^(\d+(?:\s*[-.]\s*\d+)*)\s*[-.]?\s*(.*\S)\s*$/);
  if (!m || !m[2] || /^\d/.test(m[2])) return null;
  return { code: normCode(m[1].replace(/\s+/g, '')), name: m[2].replace(/\s+/g, ' ').trim() };
}

/** "7ans", "10 ANS", "05 ans", "1 an", "120 ans à partir…" → 7 / 10 / 5 / 1 / 120; text without a number → null */
const parseYears = v => { const m = String(v ?? '').match(/(\d+)/); return m ? Math.min(Number(m[1]), 200) : null; };

/** Final disposition wording → permanent / eliminate / sampling */
function parseDisposition(v) {
  const f = fold(v);
  if (!f) return null;
  if (/tri|echantillon|sampl|فرز|معاينه/.test(f)) return 'sampling';
  if (/^c\b|conserv|permanent|دايم|دائم|حفظ/.test(f)) return 'permanent';
  if (/^e\b|elimin|destr|اقصاء|اتلاف/.test(f)) return 'eliminate';
  return null;
}

/** Sheet → array of rows, with merged areas filled with their top-left value (merged sort final, holders…). */
function sheetRows(XLSX, ws) {
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '', blankrows: true });
  for (const m of ws['!merges'] || []) {
    const v = rows[m.s.r]?.[m.s.c];
    if (v === undefined || v === '') continue;
    for (let r = m.s.r; r <= m.e.r; r++) for (let c = m.s.c; c <= m.e.c; c++) {
      if (!rows[r]) rows[r] = [];
      if (rows[r][c] === '' || rows[r][c] === undefined) rows[r][c] = v;
    }
  }
  return rows;
}

/** Locate the header row (single or two-level) and map each field to a column. */
function detectColumns(rows) {
  let best = null;
  for (let r = 0; r < Math.min(rows.length, 25); r++) {
    const width = Math.max(rows[r]?.length || 0, rows[r + 1]?.length || 0);
    const cols = {};
    for (let c = 0; c < width; c++) {
      const head = fold(`${rows[r]?.[c] ?? ''} ${rows[r + 1]?.[c] ?? ''}`);
      if (!head) continue;
      for (const [field, re] of Object.entries(HEADERS)) {
        if (cols[field] === undefined && re.test(head)) {
          // "SORT FINAL" must not be taken by "titre"; "DETENTEUR PRINCIPAL" not by "code"
          if (field === 'title' && HEADERS.final.test(head) && !/intitule|عنوان/.test(head)) continue;
          cols[field] = c;
          break;
        }
      }
    }
    const score = Object.keys(cols).length;
    if (score >= 4 && (!best || score > best.score)) best = { row: r, cols, score };
  }
  if (!best) return null;
  // data starts after the header (skip the second header line of a two-level header)
  const second = rows[best.row + 1] || [];
  const secondIsHeader = second.some(v => v && Object.values(HEADERS).some(re => re.test(fold(v)))) && !second.some(v => CODE_RE.test(String(v).trim()));
  best.dataStart = best.row + (secondIsHeader ? 2 : 1);
  // an unnamed column holding the detailed file codes (e.g. 1.1.1 next to CODE 1.1)
  const named = new Set(Object.values(best.cols));
  const width = Math.max(...rows.slice(best.dataStart, best.dataStart + 60).map(r => r.length), 0);
  let fileCodeCol;
  for (let c = 0; c < Math.min(width, 6); c++) {
    if (named.has(c) && c !== best.cols.code) continue;
    const vals = rows.slice(best.dataStart, best.dataStart + 200).map(r => String(r[c] ?? '').trim()).filter(Boolean);
    const codeLike = vals.filter(v => CODE_RE.test(v)).length;
    if (vals.length && codeLike / vals.length > 0.6) {
      const depth = Math.max(...vals.filter(v => CODE_RE.test(v)).map(v => normCode(v).split('.').length));
      if (fileCodeCol === undefined || depth > fileCodeCol.depth) fileCodeCol = { c, depth };
    }
  }
  best.fileCodeCol = fileCodeCol?.c;
  return best;
}

/** Parse a workbook into { plan, rules, skipped, sheetName }. */
function parseWorkbook(XLSX, wb) {
  const planSheetName = wb.SheetNames.find(n => /plan|classement|تصنيف/i.test(n));
  const plan = new Map();
  const addPlan = (p, sourceLevel) => {
    if (!p || plan.has(p.code)) return;
    const level = sourceLevel || p.code.split('.').length;
    plan.set(p.code, { code: p.code, name: p.name.slice(0, 200), level, parent: p.code.includes('.') ? p.code.split('.').slice(0, -1).join('.') : null });
  };
  if (planSheetName) {
    for (const row of sheetRows(XLSX, wb.Sheets[planSheetName])) for (const cell of row) addPlan(parseHeading(cell));
  }

  let schedule = null;
  for (const name of wb.SheetNames.filter(n => n !== planSheetName).concat(planSheetName ? [] : [])) {
    const rows = sheetRows(XLSX, wb.Sheets[name]);
    const cols = detectColumns(rows);
    if (cols && (!schedule || cols.score > schedule.cols.score)) schedule = { name, rows, cols };
  }
  const rules = [];
  const skipped = [];
  if (schedule) {
    const { rows, cols } = schedule;
    const cell = (r, f) => (cols.cols[f] === undefined ? '' : String(r[cols.cols[f]] ?? '').replace(/\s+/g, ' ').trim());
    const seen = new Set();
    let group = '';
    for (let i = cols.dataStart; i < rows.length; i++) {
      const r = rows[i] || [];
      const fileCode = cols.fileCodeCol !== undefined ? String(r[cols.fileCodeCol] ?? '').trim() : '';
      const mainCode = cell(r, 'code');
      const code = normCode(CODE_RE.test(fileCode) ? fileCode : mainCode);
      const intitule = cell(r, 'title');
      const desc = cell(r, 'desc');
      // series / sub-series heading lines inside the schedule ("1- Gestion…", "1-1 Secrétariat…")
      if (!CODE_RE.test(code) || (!desc && !cell(r, 'office') && !cell(r, 'final'))) {
        const h = parseHeading(intitule) || parseHeading(mainCode);
        if (h && !planSheetName) addPlan(h);
        if (intitule && !CODE_RE.test(code)) group = intitule;
        if (Object.values(cols.cols).some(c => String(r[c] ?? '').trim()) && !h && intitule) skipped.push(`${i + 1}`);
        continue;
      }
      if (seen.has(code)) { skipped.push(code); continue; }
      seen.add(code);
      const officeTxt = cell(r, 'office');
      const interTxt = cell(r, 'inter');
      const finalTxt = cell(r, 'final');
      const notes = [];
      let cy = parseYears(officeTxt);
      let iy = parseYears(interTxt);
      if (cy === null) { cy = 0; if (officeTxt) notes.push(`${t('th_office')}: ${officeTxt}`); }
      else if (!/^\s*\d+\s*(ans?|years?|سنه|سنوات|سنتان|سنتين)?\s*$/i.test(fold(officeTxt))) notes.push(`${t('th_office')}: ${officeTxt}`);
      if (iy === null) { iy = 0; if (interTxt) notes.push(`${t('th_temp')}: ${interTxt}`); }
      else if (!/^\s*\d+\s*(ans?|years?|سنه|سنوات|سنتان|سنتين)?\s*$/i.test(fold(interTxt))) notes.push(`${t('th_temp')}: ${interTxt}`);
      const disposition = parseDisposition(finalTxt) || 'permanent';
      const main = cell(r, 'main');
      if (main) notes.push(`${t('th_main')}: ${main}`);
      if (cell(r, 'notes')) notes.push(cell(r, 'notes'));
      const title = (desc || intitule || code).slice(0, 250);
      const description = desc && intitule ? intitule : (desc ? '' : '');
      rules.push({
        code: code.slice(0, 30), title, description: (description || group || '').slice(0, 2000),
        medium: cell(r, 'medium').slice(0, 100), secondary_holder: cell(r, 'secondary').slice(0, 200),
        current_years: cy, intermediate_years: iy, disposition,
        historical_value: finalTxt.slice(0, 300), notes: notes.join(' • ').slice(0, 1000), main_holder: main,
      });
    }
  }
  return { plan: [...plan.values()], rules, skipped, sheetName: schedule?.name, planSheetName };
}

/** Attach each rule to the deepest plan element whose code prefixes the rule code (1.1.1 → 1.1),
 *  otherwise to an element whose code or name matches the primary holder. */
function linkRulesToPlan(rules, planCodes, units) {
  const known = [...new Set([...planCodes, ...units.map(u => String(u.code))])].sort((a, b) => b.length - a.length);
  const byName = new Map(units.map(u => [fold(u.name), String(u.code)]));
  let linked = 0;
  for (const r of rules) {
    const prefix = known.find(c => r.code === c || r.code.startsWith(`${c}.`));
    r.unit_code = prefix || byName.get(fold(r.main_holder)) || known.find(c => fold(c) === fold(r.main_holder)) || null;
    if (r.unit_code) linked++;
  }
  return linked;
}

// ---------------------------------------------------------------- import UI
let importState = null;

function openImportExcel() {
  if (!guardWrite()) return;
  importState = null;
  openModal(`
    ${modalHeader(esc(t('importTitle')))}
    <p class="text-xs text-slate-600 leading-relaxed">${esc(t('importHint'))}</p>
    <label class="mt-4 flex flex-col items-center justify-center gap-2 p-6 rounded-2xl border-2 border-dashed border-massar-teal/40 bg-massar-tealSoft/40 cursor-pointer hover:bg-massar-tealSoft">
      <i class="fa-solid fa-file-excel text-3xl text-emerald-700"></i>
      <span class="text-sm font-bold text-massar-navy">${esc(t('importPick'))}</span>
      <span class="text-[11px] text-slate-500">.xlsx • .xls • .csv</span>
      <input id="importFile" type="file" accept=".xlsx,.xls,.csv" class="hidden" />
    </label>
    <div id="importPreview" class="mt-4"></div>`, true);
  document.getElementById('importFile').addEventListener('change', e => readImportFile(e.target.files[0]));
}

async function readImportFile(file) {
  const box = document.getElementById('importPreview');
  if (!file) return;
  box.innerHTML = `<div class="p-4 text-center text-sm text-slate-500"><i class="fa-solid fa-circle-notch fa-spin"></i> ${esc(t('loading'))}</div>`;
  try {
    const XLSX = await loadXLSX();
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const parsed = parseWorkbook(XLSX, wb);
    if (!unitsCache.length) unitsCache = (await api('GET', '/api/app/units')).units;
    const linked = linkRulesToPlan(parsed.rules, parsed.plan.map(p => p.code), unitsCache);
    importState = { ...parsed, linked, fileName: file.name };
    renderImportPreview();
  } catch (e) {
    console.error('[import]', e);
    box.innerHTML = `<div class="p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">${esc(t('importBadFile'))}</div>`;
  }
}

function renderImportPreview() {
  const s = importState;
  const box = document.getElementById('importPreview');
  const existingUnit = new Set(unitsCache.map(u => String(u.code)));
  const newPlan = s.plan.filter(p => !existingUnit.has(p.code));
  const dirs = newPlan.filter(p => p.level <= 1).length;
  const existingRule = new Set(rulesCache.map(r => String(r.code)));
  const newRules = s.rules.filter(r => !existingRule.has(r.code));
  if (!s.rules.length && !newPlan.length) {
    box.innerHTML = `<div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm text-amber-900">${esc(t('importNothing'))}</div>`;
    return;
  }
  const canPlan = can('units.write') && newPlan.length;
  const disp = d => `<span class="inline-block px-1.5 py-0.5 rounded text-[10px] font-bold ${DISP_BADGE[d]}">${esc(t('disp_' + d))}</span>`;
  box.innerHTML = `
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 text-center">
      <div class="p-3 rounded-xl bg-blue-50 border border-blue-200"><div class="text-2xl font-extrabold text-blue-800">${newPlan.length}</div><div class="text-[11px] text-blue-800 font-bold">${esc(t('importPlanCount', { d: dirs, s: newPlan.length - dirs }))}</div></div>
      <div class="p-3 rounded-xl bg-emerald-50 border border-emerald-200"><div class="text-2xl font-extrabold text-emerald-800">${newRules.length}</div><div class="text-[11px] text-emerald-800 font-bold">${esc(t('importRulesCount'))}</div></div>
      <div class="p-3 rounded-xl bg-slate-50 border border-slate-200"><div class="text-2xl font-extrabold text-massar-navy">${s.linked}/${s.rules.length}</div><div class="text-[11px] text-slate-600 font-bold">${esc(t('importLinked'))}</div></div>
    </div>
    ${s.rules.length - newRules.length || s.skipped.length ? `<p class="text-[11px] text-slate-500 mt-2">${esc(t('importSkipped', { n: (s.rules.length - newRules.length) + s.skipped.length }))}</p>` : ''}
    <div class="overflow-x-auto mt-3 border border-slate-200 rounded-xl max-h-64">
      <table class="w-full text-[11px]"><thead class="bg-slate-100 text-massar-navy sticky top-0"><tr>
        <th class="p-2 text-start">${esc(t('th_fileCode'))}</th><th class="p-2 text-start">${esc(t('th_fileTitle'))}</th><th class="p-2">${esc(t('th_office'))}</th><th class="p-2">${esc(t('th_temp'))}</th><th class="p-2">${esc(t('th_disp'))}</th><th class="p-2 text-start">${esc(t('menu_structure'))}</th></tr></thead>
      <tbody class="divide-y divide-slate-100">${newRules.slice(0, 40).map(r => `<tr>
        <td class="p-2 font-latin font-bold">${esc(r.code)}</td><td class="p-2">${esc(r.title)}</td>
        <td class="p-2 text-center">${r.current_years}</td><td class="p-2 text-center">${r.intermediate_years}</td><td class="p-2 text-center">${disp(r.disposition)}</td>
        <td class="p-2 font-latin ${r.unit_code ? 'text-emerald-700' : 'text-slate-400'}">${esc(r.unit_code || '—')}</td></tr>`).join('')}
      ${newRules.length > 40 ? `<tr><td colspan="6" class="p-2 text-center text-slate-500">… +${newRules.length - 40}</td></tr>` : ''}</tbody></table>
    </div>
    <div class="mt-3 space-y-1.5 text-xs">
      ${canPlan ? `<label class="flex items-center gap-2 font-bold text-massar-navy"><input id="impPlan" type="checkbox" checked class="rounded text-massar-teal" />${esc(t('importPlanOpt'))}</label>` : ''}
      <label class="flex items-center gap-2 font-bold text-massar-navy"><input id="impRules" type="checkbox" ${newRules.length ? 'checked' : 'disabled'} class="rounded text-massar-teal" />${esc(t('importRulesOpt'))}</label>
    </div>
    <div class="flex justify-end gap-2 pt-4">
      <button onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold">${esc(t('cancel'))}</button>
      <button id="impGo" onclick="confirmImport()" class="px-5 py-2 rounded-xl bg-massar-teal hover:bg-massar-tealLight text-white text-xs font-bold">${esc(t('importConfirm'))}</button>
    </div>`;
}

async function confirmImport() {
  const s = importState;
  if (!s) return;
  const btnEl = document.getElementById('impGo');
  btnEl.disabled = true;
  btnEl.innerHTML = `<i class="fa-solid fa-circle-notch fa-spin"></i> ${esc(t('loading'))}`;
  const withPlan = document.getElementById('impPlan')?.checked;
  const withRules = document.getElementById('impRules')?.checked;
  try {
    const r = await api('POST', '/api/app/rules/import', {
      plan: withPlan ? s.plan : [],
      rules: withRules ? s.rules.map(({ main_holder, ...x }) => x) : [],
    });
    closeModal();
    showToast(t('importDone', { r: r.rules_created, p: r.plan_created }));
    renderCurrentModule();
  } catch (e) {
    toastErr(e);
    btnEl.disabled = false;
    btnEl.textContent = t('importConfirm');
  }
}

// ---------------------------------------------------------------- generation (official two-level layout)
async function generateTgdaExcel() {
  let XLSX;
  try { XLSX = await loadXLSX(); } catch (_) { showToast(t('err_generic'), 'error'); return; }
  const rules = [...rulesCache].sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
  const inst = S.me.institution?.name || '';
  const head1 = [t('th_fileCode'), t('th_fileTitle'), t('th_fileDesc'), t('th_medium'), t('th_holder'), '', t('th_retention'), '', t('th_histValue'), t('th_notes')];
  const head2 = ['', '', '', '', t('th_main'), t('th_secondary'), `${t('th_office')} (${t('th_value1')})`, `${t('th_temp')} (${t('th_value2')})`, '', ''];
  const aoa = [[`${t('tableFormTitle')}${inst ? ` — ${inst}` : ''}`], [], head1, head2,
    ...rules.map(r => [r.code, r.title, r.description || '', r.medium || '', r.unit_name || '', r.secondary_holder || '',
      t('years', { n: r.current_years }), t('years', { n: r.intermediate_years }),
      [t('disp_' + r.disposition), r.historical_value].filter(Boolean).join(' — '), r.notes || ''])];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: 9 } },
    ...[0, 1, 2, 3, 8, 9].map(c => ({ s: { r: 2, c }, e: { r: 3, c } })),
    { s: { r: 2, c: 4 }, e: { r: 2, c: 5 } },
    { s: { r: 2, c: 6 }, e: { r: 2, c: 7 } },
  ];
  ws['!cols'] = [10, 34, 40, 12, 26, 26, 16, 18, 24, 30].map(wch => ({ wch }));

  const plan = planTree(unitsCache);
  const ws2 = XLSX.utils.aoa_to_sheet([[t('menu_structure')], [], [t('lblUnitCode'), t('lblUnitName'), t('lblUnitType'), t('th_corr')],
    ...plan.map(u => [u.code, `${'   '.repeat(u.depth)}${u.name}`, isDirection(u) ? t('legendDirection') : t('legendService'), u.correspondent || ''])]);
  ws2['!cols'] = [12, 50, 26, 26].map(wch => ({ wch }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, safeSheetName(t('menu_tgda')));
  XLSX.utils.book_append_sheet(wb, ws2, safeSheetName(t('menu_structure')));
  if (S.lang === 'ar') wb.Workbook = { Views: [{ RTL: true }] };
  XLSX.writeFile(wb, `MASSAR_TGDA_${new Date().toISOString().slice(0, 10)}.xlsx`);
  showToast(t('exported'));
}
const safeSheetName = n => String(n).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31);
