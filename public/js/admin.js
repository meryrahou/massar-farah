/* MASSAR — platform owner console (superadmin). */
'use strict';

let adminTab = 'requests';
let adminData = null;
const REQ_BADGE = { awaiting_payment: 'bg-amber-50 text-amber-800 border-amber-200', payment_received: 'bg-sky-50 text-sky-700 border-sky-200', activated: 'bg-emerald-50 text-emerald-700 border-emerald-200', rejected: 'bg-slate-100 text-slate-600 border-slate-300' };
const PAY_METHODS = ['ccp', 'cheque', 'bank_transfer', 'invoice'];
const ORG_TYPES_UI = ['central_admin', 'local_authority', 'public_institution', 'private_company', 'multinational'];

async function renderAdmin() {
  adminData = await api('GET', '/api/admin/overview');
  refreshBell();
  if (adminTab === 'outbox') adminData.outbox = (await api('GET', '/api/admin/outbox')).emails;
  const pending = adminData.requests.filter(r => r.status === 'awaiting_payment' || r.status === 'payment_received').length;
  const tab = (id, label, n) => `<button onclick="adminTab='${id}'; renderCurrentModule()" class="px-4 py-2 rounded-xl text-xs font-bold ${adminTab === id ? 'bg-massar-navy text-white' : 'bg-white border border-slate-200 text-massar-navy hover:border-massar-teal'}">${esc(label)}${n ? ` <span class="ms-1 px-1.5 rounded-full bg-rose-600 text-white text-[10px]">${n}</span>` : ''}</button>`;
  return `<div class="space-y-6">
    ${pageHeader(t('adTitle'), t('adDesc'), `${S.config?.demo ? btn('resetDemo()', 'fa-rotate-left', t('resetDemo'), 'bg-amber-600 hover:bg-amber-700') : ''}${btn('openNewInstitutionModal()', 'fa-plus', t('newInstitution'))}`)}
    <div class="flex flex-wrap gap-2">${tab('requests', t('tabRequests'), pending)}${tab('institutions', t('tabInstitutions'))}${tab('outbox', t('tabOutbox'))}</div>
    ${adminTab === 'requests' ? adminRequests() : adminTab === 'institutions' ? adminInstitutions() : adminOutbox()}
  </div>`;
}

function adminRequests() {
  const rows = adminData.requests;
  return `<div class="bg-white rounded-2xl border border-massar-border shadow-xs overflow-x-auto">
    <table class="w-full text-start border-collapse text-xs">
      <thead><tr class="bg-massar-navy text-white">
        <th class="py-3 px-3 text-start">${esc(t('th_reqRef'))}</th><th class="py-3 px-3 text-start">${esc(t('th_kind'))}</th><th class="py-3 px-3 text-start">${esc(t('th_org'))}</th>
        <th class="py-3 px-3 text-start">${esc(t('th_plan'))}</th><th class="py-3 px-3 text-start">${esc(t('th_contact'))}</th><th class="py-3 px-3 text-start">${esc(t('th_date'))}</th>
        <th class="py-3 px-3 text-center">${esc(t('th_status'))}</th><th class="py-3 px-3 text-center">${esc(t('actions'))}</th></tr></thead>
      <tbody class="divide-y divide-slate-100">${rows.length ? rows.map(r => `<tr data-req="${r.id}" class="hover:bg-slate-50 align-top">
        <td class="py-3 px-3 font-latin font-bold text-massar-navy whitespace-nowrap">${esc(r.ref)}</td>
        <td class="py-3 px-3">${esc(t('kind_' + r.kind))}</td>
        <td class="py-3 px-3"><div class="font-bold text-massar-navy">${esc(r.org_name)}</div><div class="text-[11px] text-slate-500">${esc(t('org_' + r.org_type))}</div>${r.message ? `<div class="text-[11px] text-slate-500 mt-1 italic">${esc(r.message)}</div>` : ''}</td>
        <td class="py-3 px-3 whitespace-nowrap">${esc(t('plan_' + r.plan))}<div class="text-[11px] text-massar-teal font-bold">${fmtMoney(S.config.prices[r.plan])}</div></td>
        <td class="py-3 px-3"><div>${esc(r.contact_name || '')}</div><div class="font-latin text-slate-600">${esc(r.email)}</div><div class="font-latin text-slate-500">${esc(r.phone || '')}</div></td>
        <td class="py-3 px-3 font-latin whitespace-nowrap text-slate-500">${fmtDate(r.created_at, true)}</td>
        <td class="py-3 px-3 text-center"><span class="inline-block px-2.5 py-1 rounded-full text-[11px] font-bold border ${REQ_BADGE[r.status]}">${esc(t('rs_' + r.status))}</span>
          ${r.admin_notes ? `<div class="text-[10px] text-slate-500 mt-1">${esc(r.admin_notes)}</div>` : ''}</td>
        <td class="py-3 px-3"><div class="flex flex-col gap-1.5 items-stretch min-w-[150px]">
          ${r.status === 'awaiting_payment' ? `<button onclick="setRequestStatus(${r.id}, 'payment_received')" class="px-2.5 py-1.5 rounded-lg bg-sky-600 text-white font-bold">${esc(t('markPaid'))}</button>` : ''}
          ${['awaiting_payment', 'payment_received'].includes(r.status) ? `<button onclick="openActivateModal(${r.id})" class="px-2.5 py-1.5 rounded-lg bg-massar-teal text-white font-bold">${esc(t('activate'))}</button>
            <button onclick="setRequestStatus(${r.id}, 'rejected')" class="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 font-bold">${esc(t('reject'))}</button>` : ''}
          <a href="/api/admin/requests/${r.id}/invoice" target="_blank" rel="noopener" class="px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-massar-teal font-bold text-center"><i class="fa-regular fa-file-pdf text-rose-600"></i> ${esc(t('proforma'))}</a>
          ${r.status === 'rejected' ? `<button onclick="setRequestStatus(${r.id}, 'awaiting_payment')" class="px-2.5 py-1.5 rounded-lg border border-slate-200 font-bold">${esc(t('reopen'))}</button>` : ''}
        </div></td></tr>`).join('') : `<tr><td colspan="8" class="py-8 text-center text-slate-500">${esc(t('noData'))}</td></tr>`}</tbody>
    </table></div>`;
}

function adminInstitutions() {
  const rows = adminData.institutions;
  return `<div class="bg-white rounded-2xl border border-massar-border shadow-xs overflow-x-auto">
    <table class="w-full text-start border-collapse text-xs">
      <thead><tr class="bg-massar-navy text-white">
        <th class="py-3 px-3 text-start">#</th><th class="py-3 px-3 text-start">${esc(t('th_org'))}</th><th class="py-3 px-3 text-start">${esc(t('th_sub'))}</th>
        <th class="py-3 px-3 text-center">${esc(t('th_users'))}</th><th class="py-3 px-3 text-center">${esc(t('th_cards'))}</th><th class="py-3 px-3 text-center">${esc(t('actions'))}</th></tr></thead>
      <tbody class="divide-y divide-slate-100">${rows.length ? rows.map(i => `<tr data-inst="${i.id}" class="hover:bg-slate-50 align-top">
        <td class="py-3 px-3 font-latin text-slate-500">${i.id}</td>
        <td class="py-3 px-3"><div class="font-bold text-massar-navy">${esc(i.name)}</div><div class="text-[11px] text-slate-500">${esc(t('org_' + i.type))} • <span class="font-latin">${esc(i.email || '')}</span></div></td>
        <td class="py-3 px-3">${i.subscription.none ? t('none') : `<span class="font-bold ${i.subscription.active ? 'text-emerald-700' : 'text-rose-600'}">${esc(t(i.subscription.active ? 'subActive' : 'subExpired'))}</span>
          <div class="text-[11px] text-slate-500">${esc(t('plan_' + i.subscription.plan))} — ${esc(t('until', { d: i.subscription.end_date }))}</div>`}</td>
        <td class="py-3 px-3 text-center font-bold">${i.users_count}</td><td class="py-3 px-3 text-center font-bold">${i.cards_count}</td>
        <td class="py-3 px-3"><div class="flex flex-wrap gap-1.5 justify-center">
          <button onclick="openInstUsersModal(${i.id})" class="px-2.5 py-1.5 rounded-lg bg-massar-navy text-white font-bold"><i class="fa-solid fa-users"></i> ${esc(t('manageUsers'))}</button>
          <button onclick="openAddPeriodModal(${i.id})" class="px-2.5 py-1.5 rounded-lg bg-massar-teal text-white font-bold">${esc(t('addPeriod'))}</button>
          ${i.subscription.active ? `<button onclick="suspendInstitution(${i.id})" class="px-2.5 py-1.5 rounded-lg border border-rose-200 text-rose-600 font-bold">${esc(t('suspend'))}</button>` : ''}
          ${S.config?.emailEnabled ? `<button onclick="resendAdminInvite(${i.id})" class="px-2.5 py-1.5 rounded-lg border border-slate-200 font-bold">${esc(t('resendAdmin'))}</button>` : ''}
        </div></td></tr>`).join('') : `<tr><td colspan="6" class="py-8 text-center text-slate-500">${esc(t('noData'))}</td></tr>`}</tbody>
    </table></div>`;
}

function adminOutbox() {
  const rows = adminData.outbox || [];
  const logMode = rows.some(r => r.status === 'logged');
  return `${logMode ? `<div class="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800"><i class="fa-solid fa-circle-info"></i> ${esc(t('mailModeLog'))}</div>` : ''}
    <div class="bg-white rounded-2xl border border-massar-border shadow-xs overflow-x-auto"><table class="w-full text-start border-collapse text-xs">
      <thead><tr class="bg-massar-navy text-white"><th class="py-3 px-3 text-start">${esc(t('th_date'))}</th><th class="py-3 px-3 text-start">${esc(t('th_to'))}</th><th class="py-3 px-3 text-start">${esc(t('th_subject2'))}</th><th class="py-3 px-3 text-center">${esc(t('th_status'))}</th><th class="py-3 px-3"></th></tr></thead>
      <tbody class="divide-y divide-slate-100">${rows.length ? rows.map(m => `<tr class="hover:bg-slate-50">
        <td class="py-2.5 px-3 font-latin whitespace-nowrap text-slate-500">${fmtDate(m.created_at, true)}</td><td class="py-2.5 px-3 font-latin">${esc(m.to_addr)}</td><td class="py-2.5 px-3">${esc(m.subject)}${m.attachments ? `<div class="text-[10px] text-slate-500"><i class="fa-solid fa-paperclip"></i> ${esc(m.attachments)}</div>` : ''}</td>
        <td class="py-2.5 px-3 text-center"><span class="font-bold ${m.status === 'failed' ? 'text-rose-600' : m.status === 'sent' ? 'text-emerald-700' : 'text-amber-700'}">${esc(t('mail_' + m.status))}</span>${m.error ? `<div class="text-[10px] text-rose-500">${esc(m.error)}</div>` : ''}</td>
        <td class="py-2.5 px-3"><button onclick="viewEmail(${m.id})" class="px-2.5 py-1 rounded-lg border border-slate-200 font-bold">${esc(t('viewEmail'))}</button></td></tr>`).join('') : `<tr><td colspan="5" class="py-8 text-center text-slate-500">${esc(t('outboxEmpty'))}</td></tr>`}</tbody>
    </table></div>`;
}

async function openInstUsersModal(id) {
  let data;
  try { data = await api('GET', `/api/admin/institutions/${id}/users`); } catch (e) { toastErr(e); return; }
  const { institution, users, units } = data;
  openModal(`
    ${modalHeader(esc(t('manageUsers')), esc(institution.name))}
    <div class="overflow-x-auto border border-slate-200 rounded-xl"><table class="w-full text-xs">
      <thead><tr class="bg-slate-100 text-massar-navy"><th class="p-2 text-start">${esc(t('lblName'))}</th><th class="p-2 text-start">${esc(t('th_email'))}</th><th class="p-2 text-start">${esc(t('th_role'))}</th><th class="p-2 text-center">${esc(t('th_status'))}</th><th class="p-2"></th></tr></thead>
      <tbody class="divide-y divide-slate-100">${users.map(u => `<tr>
        <td class="p-2 font-bold text-massar-navy">${esc(u.name)}</td><td class="p-2 font-latin">${esc(u.email)}</td>
        <td class="p-2">${esc(t('role_' + u.role))}${u.unit_name ? `<div class="text-[10px] text-slate-500">${esc(u.unit_name)}</div>` : ''}</td>
        <td class="p-2 text-center">${!u.active ? `<span class="text-rose-600 font-bold">${esc(t('userInactive'))}</span>` : u.activated ? `<span class="text-emerald-700 font-bold">${esc(t('userActive'))}</span>` : `<span class="text-amber-700 font-bold">${esc(t('userPending'))}</span>`}</td>
        <td class="p-2 text-end"><button data-uid="${u.id}" data-email="${esc(u.email)}" class="setpw px-2.5 py-1 rounded-lg border border-slate-200 hover:border-massar-teal font-bold whitespace-nowrap"><i class="fa-solid fa-key"></i> ${esc(t('setPassword'))}</button></td>
      </tr>`).join('') || `<tr><td colspan="5" class="p-4 text-center text-slate-500">${esc(t('noData'))}</td></tr>`}</tbody></table></div>

    <form id="instUserForm" class="mt-5 p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
      <div class="text-sm font-extrabold text-massar-navy"><i class="fa-solid fa-user-plus text-massar-teal"></i> ${esc(t('addUser'))}</div>
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
        <div><label class="${LBL}">${esc(t('lblName'))}</label><input name="name" required maxlength="120" class="${INPUT}" /></div>
        <div><label class="${LBL}">${esc(t('th_email'))}</label><input name="email" type="email" required dir="ltr" class="${INPUT}" /></div>
      </div>
      <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
        <div><label class="${LBL}">${esc(t('lblUserRole'))}</label><select name="role" class="${INPUT}">${options(['admin', 'supervisor', 'approver', 'correspondent', 'viewer'], 'admin', v => t('role_' + v))}</select></div>
        <div><label class="${LBL}">${esc(t('lblUserUnit'))}</label><select name="unit_id" class="${INPUT}"><option value="">${esc(t('none'))}</option>${options(units.map(u => u.id), '', v => units.find(u => u.id === v).name)}</select></div>
        <div><label class="${LBL}">${esc(t('lblLang'))}</label><select name="lang" class="${INPUT}">${options(['ar', 'fr', 'en'], S.lang, v => ({ ar: 'العربية', fr: 'Français', en: 'English' }[v]))}</select></div>
      </div>
      <div><label class="${LBL}">${esc(t('lblPasswordOpt'))}</label><input name="password" type="text" autocomplete="off" dir="ltr" class="${INPUT} font-latin" /></div>
      <div class="flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold">${esc(t('close'))}</button>
        <button type="submit" class="px-5 py-2 rounded-xl bg-massar-teal text-white text-xs font-bold">${esc(t('addUser'))}</button>
      </div>
    </form>`, true);
  document.querySelectorAll('#customModalContent .setpw').forEach(b => {
    b.onclick = () => openSetPasswordModal(`/api/admin/users/${b.dataset.uid}/password`, b.dataset.email, () => openInstUsersModal(id));
  });
  bindForm('instUserForm', async d => {
    const r = await api('POST', `/api/admin/institutions/${id}/users`, d);
    showCredentials(r.email, r.password, () => { renderCurrentModule(); openInstUsersModal(id); });
  });
}

function resetDemo() {
  confirmDialog({
    title: t('resetDemo'), message: esc(t('resetDemoConfirm')), confirmLabel: t('resetDemo'),
    onConfirm: async () => { try { await api('POST', '/api/admin/demo/reset'); closeModal(); showToast(t('demoReset')); renderCurrentModule(); } catch (e) { toastErr(e); } },
  });
}

async function setRequestStatus(id, status) {
  try { await api('PUT', `/api/admin/requests/${id}`, { status }); renderCurrentModule(); } catch (e) { toastErr(e); }
}

function openActivateModal(id) {
  const r = adminData.requests.find(x => x.id === id);
  openModal(`<form id="activateForm" class="space-y-4">
    ${modalHeader(esc(t('activateTitle', { r: r.ref })), esc(`${r.org_name} — ${t('plan_' + r.plan)}`))}
    <p class="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl p-2.5">${esc(t(S.config?.emailEnabled ? 'activateNote' : 'activateNoteNoMail'))}</p>
    <div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('lblPaymentMethod'))}</label><select name="payment_method" class="${INPUT}">${options(PAY_METHODS, 'ccp', v => t('pay_' + v))}</select></div>
      <div><label class="${LBL}">${esc(t('lblInvoiceRef'))}</label><input name="invoice_ref" maxlength="60" class="${INPUT} font-latin" /></div>
    </div>
    ${r.kind === 'new' ? `<div class="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('lblAdminName'))}</label><input name="admin_name" required maxlength="120" value="${esc(r.contact_name || '')}" class="${INPUT}" /></div>
      <div><label class="${LBL}">${esc(t('lblAdminEmail'))}</label><input name="admin_email" type="email" required dir="ltr" value="${esc(r.email)}" class="${INPUT}" /></div>
    </div>` : ''}
    ${formButtons(t('activate'))}
  </form>`);
  bindForm('activateForm', async d => {
    const res = await api('POST', `/api/admin/requests/${id}/activate`, d);
    showToast(t('activated', { d: res.end }));
    renderCurrentModule();
    // no email service: set the new administrator's password right away
    if (!S.config?.emailEnabled && res.admin_user_id) openSetPasswordModal(`/api/admin/users/${res.admin_user_id}/password`, res.admin_email);
    else closeModal();
  });
}

function openAddPeriodModal(id) {
  const i = adminData.institutions.find(x => x.id === id);
  openModal(`<form id="periodForm" class="space-y-4">
    ${modalHeader(esc(t('addPeriod')), esc(i.name))}
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('th_plan'))}</label><select name="plan" class="${INPUT}">${options(['1y', '2y'], '1y', v => t('plan_' + v))}</select></div>
      <div><label class="${LBL}">${esc(t('lblPaymentMethod'))}</label><select name="payment_method" class="${INPUT}">${options(PAY_METHODS, 'ccp', v => t('pay_' + v))}</select></div>
      <div><label class="${LBL}">${esc(t('lblInvoiceRef'))}</label><input name="invoice_ref" maxlength="60" class="${INPUT} font-latin" /></div>
    </div>
    ${formButtons(t('confirm'))}
  </form>`);
  bindForm('periodForm', async d => {
    const res = await api('POST', `/api/admin/institutions/${id}/subscription`, d);
    closeModal(); showToast(t('activated', { d: res.end })); renderCurrentModule();
  });
}

function suspendInstitution(id) {
  const i = adminData.institutions.find(x => x.id === id);
  confirmDialog({
    title: t('suspend'), message: esc(t('suspendConfirm', { n: i.name })), confirmLabel: t('suspend'),
    onConfirm: async () => { try { await api('POST', `/api/admin/institutions/${id}/suspend`); closeModal(); renderCurrentModule(); } catch (e) { toastErr(e); } },
  });
}

async function resendAdminInvite(id) {
  try { const r = await api('POST', `/api/admin/institutions/${id}/resend-invite`); showToast(`${t('inviteSent')} (${r.email})`); } catch (e) { toastErr(e); }
}

async function viewEmail(id) {
  try {
    const m = await api('GET', `/api/admin/outbox/${id}`);
    openModal(`${modalHeader(esc(m.subject), esc(m.to_addr))}<iframe id="mailFrame" sandbox="" class="w-full h-[60vh] border border-slate-200 rounded-xl"></iframe>`, true);
    document.getElementById('mailFrame').srcdoc = m.html;
  } catch (e) { toastErr(e); }
}

function openNewInstitutionModal() {
  openModal(`<form id="newInstForm" class="space-y-4">
    ${modalHeader(esc(t('newInstitution')))}
    <div><label class="${LBL}">${esc(t('lblOrgName'))}</label><input name="org_name" required maxlength="200" class="${INPUT}" /></div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('lblOrgType'))}</label><select name="org_type" class="${INPUT}">${options(ORG_TYPES_UI, 'public_institution', v => t('org_' + v))}</select></div>
      <div><label class="${LBL}">${esc(t('th_plan'))}</label><select name="plan" class="${INPUT}">${options(['1y', '2y'], '1y', v => t('plan_' + v))}</select></div>
      <div><label class="${LBL}">${esc(t('lblLang'))}</label><select name="lang" class="${INPUT}">${options(['ar', 'fr', 'en'], 'ar', v => ({ ar: 'العربية', fr: 'Français', en: 'English' }[v]))}</select></div>
    </div>
    <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
      <div><label class="${LBL}">${esc(t('lblContactName'))}</label><input name="contact_name" maxlength="120" class="${INPUT}" /></div>
      <div><label class="${LBL}">${esc(t('th_email'))}</label><input name="email" type="email" required dir="ltr" class="${INPUT}" /></div>
      <div><label class="${LBL}">${esc(t('lblPhone'))}</label><input name="phone" maxlength="40" dir="ltr" class="${INPUT}" /></div>
    </div>
    ${formButtons(t('save'))}
  </form>`);
  bindForm('newInstForm', async d => {
    const res = await api('POST', '/api/admin/institutions', d);
    closeModal(); adminTab = 'requests'; await renderCurrentModule(); openActivateModal(res.id);
  });
}
