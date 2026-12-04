/* MASSAR — landing page: login, activation request, password flows, Le Kiosque offers. */
'use strict';

/** Kiosk offer cards, from the offers the platform admin publishes (Console → Offers). */
function planCardsHtml({ compact = false, action = null, offers = null } = {}) {
  const list = offers || S.config?.offers || [];
  if (!list.length) return `<div class="p-4 rounded-2xl border border-dashed border-slate-300 text-xs text-slate-500 text-center">${esc(t('noOffers'))}</div>`;
  return list.map(o => {
    const featured = !!o.featured;
    const badge = loc(o.badge);
    const features = (o.features?.[S.lang] || o.features?.fr || o.features?.ar || []).slice(0, compact ? 3 : 10);
    return `
    <div class="relative rounded-2xl p-4 ${featured ? 'border-2 border-massar-teal bg-massar-tealSoft/40' : 'border border-massar-border bg-massar-bg'}">
      ${badge ? `<span class="text-[11px] font-bold ${featured ? 'text-white bg-massar-teal' : 'text-massar-navy bg-white border border-slate-200'} px-2.5 py-0.5 rounded-full">${esc(badge)}</span>` : ''}
      <div class="flex items-end justify-between gap-2 ${badge ? 'mt-2' : ''} flex-wrap">
        <h4 class="text-sm font-extrabold text-massar-navy">${esc(loc(o.names) || planLabel(o.code))}</h4>
        <div class="text-lg font-extrabold text-massar-teal whitespace-nowrap">${fmtMoney(o.price)} <span class="text-[11px] font-normal text-slate-500">${esc(perPeriod(o.months))}</span></div>
      </div>
      ${features.length ? `<ul class="text-[11px] text-slate-600 space-y-1 mt-2.5">
        ${features.map(f => `<li class="flex items-start gap-1.5"><i class="fa-solid fa-check text-massar-teal mt-0.5"></i><span>${esc(f)}</span></li>`).join('')}
      </ul>` : ''}
      ${action ? action(o.code, featured) : ''}
    </div>`;
  }).join('');
}

/** The plan list of the activation form follows the offers on sale. */
function fillPlanSelect() {
  const sel = document.getElementById('registerPlan');
  if (!sel) return;
  const keep = sel.value;
  const list = S.config?.offers || [];
  sel.innerHTML = list.map(o => `<option value="${esc(o.code)}">${esc(loc(o.names) || planLabel(o.code))} — ${esc(fmtMoney(o.price))}</option>`).join('');
  if (list.some(o => o.code === keep)) sel.value = keep;
  else { const f = list.find(o => o.featured) || list[0]; if (f) sel.value = f.code; }
}

function renderLandingDynamic() {
  const plans = document.getElementById('landingPlans');
  if (plans) {
    plans.innerHTML = planCardsHtml({
      action: (id, featured) => `<button onclick="choosePlan('${esc(id)}')" class="mt-3 w-full py-2 rounded-xl ${featured ? 'bg-massar-teal hover:bg-massar-tealLight' : 'bg-massar-navy hover:bg-massar-navyDark'} text-white text-xs font-bold transition-colors">${esc(t('c2Btn'))}</button>`,
    });
  }
  fillPlanSelect();
  const contact = document.getElementById('landingContact');
  if (contact) {
    contact.innerHTML = contactHtml();
    document.getElementById('landingContactWrap').classList.toggle('hidden', !contact.innerHTML.trim());
  }
  const step3 = document.getElementById('payStep3');
  if (step3) step3.innerHTML = t('payStep3', { email: esc(S.config?.payment?.confirmEmail || '') });
  document.getElementById('heroPrimaryLbl').textContent = t(S.config?.demo ? 'demoCta' : 'requestCta');
  const note = document.querySelector('#registerForm [data-i18n="registerNote"], #registerForm [data-i18n="registerNoteNoMail"]');
  if (note && S.config && !S.config.emailEnabled) { note.dataset.i18n = 'registerNoteNoMail'; note.textContent = t('registerNoteNoMail'); }
}

function heroPrimary() {
  if (S.config?.demo) loginDemo();
  else focusAuthBox('register');
}

function choosePlan(plan) {
  document.getElementById('registerPlan').value = plan;
  focusAuthBox('register');
}

function switchAuthTab(tab) {
  const on = 'py-2.5 px-3 rounded-lg text-xs sm:text-sm font-bold bg-white text-massar-navy shadow-xs transition-all';
  const off = 'py-2.5 px-3 rounded-lg text-xs sm:text-sm font-bold text-slate-500 hover:text-massar-navy transition-all';
  document.getElementById('loginForm').classList.toggle('hidden', tab !== 'login');
  document.getElementById('registerForm').classList.toggle('hidden', tab === 'login');
  document.getElementById('tabLoginBtn').className = tab === 'login' ? on : off;
  document.getElementById('tabRegisterBtn').className = tab === 'login' ? off : on;
}

function focusAuthBox(tab) {
  if (S.me) return;
  enterLanding();
  switchAuthTab(tab);
  document.getElementById('authCardBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
  setTimeout(() => (tab === 'login' ? document.getElementById('loginEmail') : document.querySelector('#registerForm [name=org_name]'))?.focus(), 400);
}

async function handleLoginSubmit(e) {
  e.preventDefault();
  const err = document.getElementById('loginError');
  err.classList.add('hidden');
  const btn = e.target.querySelector('[type=submit]');
  btn.disabled = true;
  try {
    S.me = await api('POST', '/api/auth/login', {
      email: document.getElementById('loginEmail').value,
      password: document.getElementById('loginPassword').value,
    });
    document.getElementById('loginPassword').value = '';
    enterWorkspace();
    showToast(t('welcome'));
  } catch (ex) {
    err.textContent = errMsg(ex);
    err.classList.remove('hidden');
  } finally {
    btn.disabled = false;
  }
}

async function loginDemo() {
  try {
    S.me = await api('POST', '/api/auth/demo');
    enterWorkspace();
    showToast(t('welcome'));
  } catch (ex) { toastErr(ex); }
}

async function handleRegisterSubmit(e) {
  e.preventDefault();
  const form = e.target;
  const btn = document.getElementById('registerSubmitBtn');
  btn.disabled = true;
  try {
    const { ref, invoiceUrl } = await api('POST', '/api/requests', { ...formData(form), lang: S.lang });
    form.reset();
    openModal(`
      ${modalHeader(esc(t('tabRegister')))}
      <div class="flex items-start gap-3">
        <div class="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-xl shrink-0"><i class="fa-solid fa-envelope-circle-check"></i></div>
        <div class="space-y-3 text-sm text-slate-700">
          <p class="font-bold text-massar-navy">${esc(t(S.config?.emailEnabled ? 'registerSuccess' : 'registerSuccessNoMail', { ref }))}</p>
          <div class="bg-slate-50 border border-slate-200 rounded-xl p-3 text-xs space-y-1">
            <ol class="list-decimal rtl:pr-4 ltr:pl-4 space-y-1"><li>${t('payStep2')}</li><li>${t('payStep3', { email: esc(S.config?.payment?.confirmEmail || '') })}</li></ol>
          </div>
        </div>
      </div>
      <div class="flex flex-wrap justify-end gap-2 pt-4">
        ${invoiceUrl ? `<a href="${esc(invoiceUrl)}" target="_blank" rel="noopener" class="px-5 py-2 rounded-xl bg-massar-teal hover:bg-massar-tealLight text-white text-xs font-bold flex items-center gap-2"><i class="fa-regular fa-file-pdf"></i> ${esc(t('downloadProforma'))}</a>` : ''}
        <button onclick="closeModal()" class="px-5 py-2 rounded-xl bg-massar-navy text-white text-xs font-bold">${esc(t('close'))}</button>
      </div>`);
  } catch (ex) {
    toastErr(ex);
  } finally {
    btn.disabled = false;
  }
}

function openForgotModal() {
  if (S.config && !S.config.emailEnabled) {
    openModal(`${modalHeader(esc(t('forgotTitle')))}
      <p class="text-sm text-slate-700 leading-relaxed">${esc(t('forgotNoMail'))}</p>
      <div class="mt-4">${contactHtml()}</div>
      <div class="flex justify-end pt-4"><button onclick="closeModal()" class="px-5 py-2 rounded-xl bg-massar-navy text-white text-xs font-bold">${esc(t('close'))}</button></div>`);
    return;
  }
  openModal(`
    <form id="forgotForm" class="space-y-4">
      ${modalHeader(esc(t('forgotTitle')))}
      <p class="text-xs text-slate-600">${esc(t('forgotDesc'))}</p>
      <input name="email" type="email" required dir="ltr" value="${esc(document.getElementById('loginEmail').value)}" class="w-full rounded-xl border border-slate-300 p-2.5 text-sm rtl:text-right" />
      <div class="flex justify-end gap-2">
        <button type="button" onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold">${esc(t('cancel'))}</button>
        <button type="submit" class="px-5 py-2 rounded-xl bg-massar-navy text-white text-xs font-bold">${esc(t('forgotBtn'))}</button>
      </div>
    </form>`);
  bindForm('forgotForm', async d => {
    await api('POST', '/api/auth/forgot', { email: d.email, lang: S.lang });
    closeModal();
    showToast(t('forgotSent'), 'info');
  });
}

async function showSetPassword(token) {
  setVisible('landingView', false);
  setVisible('workspaceView', false);
  setVisible('setPasswordView', true);
  const box = document.getElementById('setPasswordBox');
  box.innerHTML = `<div class="text-center text-sm text-slate-500 py-6">${esc(t('loading'))}</div>`;
  let info;
  try {
    info = await api('GET', `/api/auth/token/${encodeURIComponent(token)}`);
  } catch (_) {
    box.innerHTML = `
      <div class="text-center space-y-4 py-4">
        <img src="${logoSrc()}" data-logo="full" alt="MASSAR" class="h-10 mx-auto" />
        <p class="text-sm font-bold text-rose-700">${esc(t('spInvalid'))}</p>
        <button onclick="history.replaceState(null,'',location.pathname); enterLanding(); openForgotModal();" class="px-5 py-2 rounded-xl bg-massar-navy text-white text-xs font-bold">${esc(t('forgotBtn'))}</button>
      </div>`;
    return;
  }
  box.innerHTML = `
    <form id="setPwForm" class="space-y-4">
      <img src="${logoSrc()}" data-logo="full" alt="MASSAR" class="h-10" />
      <h1 class="text-xl font-extrabold text-massar-navy">${esc(t('spTitle'))}</h1>
      <p class="text-xs text-slate-600">${esc(t('spWelcome', { name: info.name, email: info.email }))}</p>
      <div><label class="block text-xs font-bold text-massar-navy mb-1">${esc(t('spNew'))}</label>
        <input name="password" type="password" required minlength="10" autocomplete="new-password" class="w-full rounded-xl border border-slate-300 p-2.5 text-sm" /></div>
      <div><label class="block text-xs font-bold text-massar-navy mb-1">${esc(t('spConfirm'))}</label>
        <input name="confirm" type="password" required minlength="10" autocomplete="new-password" class="w-full rounded-xl border border-slate-300 p-2.5 text-sm" /></div>
      <p class="text-[11px] text-slate-500"><i class="fa-solid fa-circle-info text-massar-teal"></i> ${esc(t('spRule'))}</p>
      <button type="submit" class="w-full py-3 rounded-xl bg-massar-teal hover:bg-massar-tealLight text-white font-bold text-sm">${esc(t('spBtn'))}</button>
    </form>`;
  bindForm('setPwForm', async d => {
    if (d.password !== d.confirm) { showToast(t('spMismatch'), 'error'); return; }
    S.me = await api('POST', '/api/auth/set-password', { token, password: d.password });
    history.replaceState(null, '', location.pathname);
    showToast(t('spDone'));
    enterWorkspace();
  });
}

function openKiosqueView() {
  if (S.me) { navigateTo(isSuper() ? 'offers' : 'kiosque'); return; }
  enterLanding();
  document.getElementById('kiosqueSection').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function openGuideView() {
  if (S.me) { navigateTo('guide'); return; }
  openModal(`
    <div class="space-y-4">
      ${modalHeader(`<i class="fa-solid fa-book-open text-massar-teal rtl:ml-2 ltr:mr-2"></i>${esc(t('guideModalTitle'))}`)}
      ${guideStepsHtml({ compact: true })}
      <div class="space-y-3 pt-2 border-t border-slate-100">
        <h3 class="text-base font-extrabold text-massar-navy pt-3">${esc(t('refTitle'))}</h3>
        ${referencesHtml({ compact: true })}
      </div>
      <div class="flex justify-end gap-2 pt-2">
        <button onclick="closeModal()" class="px-4 py-2 rounded-xl border border-slate-300 text-xs font-bold">${esc(t('close'))}</button>
        <button onclick="closeModal(); focusAuthBox('login');" class="px-4 py-2 rounded-xl bg-massar-teal text-white text-xs font-bold">${esc(t('tabLogin'))}</button>
      </div>
    </div>`, true);
}
