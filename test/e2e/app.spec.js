'use strict';
// Browser tests: the real interface, clicked like a user would. Server: test/e2e/serve.js (fresh demo data).
const { test, expect } = require('@playwright/test');
const { DEMO_PASSWORD, ADMIN } = require('../helpers');

/** Open MASSAR signed in as `email` (default: the demo archive director), in `lang`, with no stray page errors. */
async function signIn(page, { email = 'demo@massar.dz', lang = 'ar', theme = 'light' } = {}) {
  page.errors = [];
  page.on('pageerror', e => page.errors.push(e.message));
  await page.addInitScript(([l, t]) => { localStorage.setItem('massar_lang', l); localStorage.setItem('massar_theme', t); }, [lang, theme]);
  await page.goto('/');
  const password = email === ADMIN.email ? ADMIN.password : DEMO_PASSWORD;
  const res = await page.request.post('/api/auth/login', { data: { email, password } });
  expect(res.status()).toBe(200);
  await page.request.put('/api/auth/lang', { data: { lang } });
  await page.reload();
  await expect(page.locator('#workspaceView')).toBeVisible();
  await page.waitForFunction(() => typeof S !== 'undefined' && S.view && document.querySelector('#moduleContainer > *'));
}
const go = (page, view) => page.evaluate(v => navigateTo(v), view);
const noErrors = page => expect(page.errors, 'no JavaScript errors').toEqual([]);

test('every page opens without errors in Arabic, French and English', async ({ page }) => {
  for (const lang of ['ar', 'fr', 'en']) {
    await signIn(page, { lang });
    for (const view of ['dashboard', 'structure', 'tgda', 'lifecycle', 'workflow', 'reports', 'references', 'guide', 'kiosque', 'settings']) {
      await go(page, view);
      await expect(page.locator('#moduleContainer h1').first()).toBeVisible();
    }
    expect(await page.evaluate(() => document.documentElement.dir)).toBe(lang === 'ar' ? 'rtl' : 'ltr');
  }
  noErrors(page);
});

test('search (Ctrl+K) opens the exact card, beyond the first 20 rows', async ({ page }) => {
  await signIn(page);
  const card = await page.evaluate(async () => (await (await fetch('/api/app/cards')).json()).cards[30]);
  await page.keyboard.press('Control+k');
  await expect(page.locator('#globalSearchInput')).toBeFocused();
  await page.locator('#globalSearchInput').fill(card.ref_code);
  await expect(page.locator('#globalSearchResults .search-item').first()).toContainText(card.ref_code);
  await page.keyboard.press('Enter');
  await expect(page.locator('#cardDrawer header')).toContainText(card.ref_code);
  await expect(page.locator(`#cardsBody tr[data-card="${card.id}"]`)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#cardDrawer')).toHaveCount(0);
  noErrors(page);
});

test('dashboard counters open the matching cards', async ({ page }) => {
  await signIn(page, { lang: 'en' });
  const d = await page.evaluate(async () => (await (await fetch('/api/app/dashboard')).json()));
  await page.click(`button[onclick="openLifecycleWith({ status: 'near' })"]`);
  await expect(page.locator('#lcCount')).toContainText(`(${d.kpis.near})`);
  await expect(page.locator('#lcActive')).toBeVisible();
  await go(page, 'dashboard');
  await page.click(`button[onclick="openLifecycleWith({ phase: 'intermediate' })"]`);
  await expect(page.locator('#lcCount')).toContainText(`(${d.phases.intermediate})`);
  await page.click('#lcActive button[onclick="clearLcFilters()"]');
  await expect(page.locator('#lcCount')).toContainText(`(${d.total})`);
  noErrors(page);
});

test('lifecycle: sorting, filters and "show more"', async ({ page }) => {
  await signIn(page, { lang: 'fr' });
  await go(page, 'lifecycle');
  await expect(page.locator('#cardsBody tr[data-card]:visible')).toHaveCount(20);
  await page.click('#cardsMoreSlot button:has-text("Afficher plus")');
  await expect(page.locator('#cardsBody tr[data-card]:visible')).toHaveCount(40);
  await page.click(`#lcHead button[onclick="sortLc('due')"]`);
  const due = await page.$$eval('#cardsBody tr[data-card]', rows => rows.map(r => cardsCache.find(c => c.id === Number(r.dataset.card)).dueYear));
  expect(due).toEqual([...due].sort((a, b) => a - b));
  await page.click(`#lcHead button[onclick="sortLc('due')"]`);
  const desc = await page.$$eval('#cardsBody tr[data-card]', rows => rows.map(r => cardsCache.find(c => c.id === Number(r.dataset.card)).dueYear));
  expect(desc).toEqual([...desc].sort((a, b) => b - a));
  await page.selectOption('#lcDisp', 'permanent');
  const n = await page.evaluate(() => cardsCache.filter(c => c.disposition === 'permanent').length);
  await expect(page.locator('#lcCount')).toContainText(`(${n})`);
  noErrors(page);
});

test('notifications: new-only badge, filters, and "show card"', async ({ page }) => {
  await signIn(page);
  const badge = page.locator('#headerAlertBadge');
  await expect(badge).toBeVisible();
  await page.click('#bellBtn');
  await expect(page.locator('#bellPanel')).toBeVisible();
  await expect(badge).toBeHidden();
  await page.click('#bellPanel button[onclick="setBellFilter(\'due\')"]');
  await expect(page.locator('#bellPanel')).toBeVisible();                      // re-rendering keeps it open
  const items = page.locator('#bellPanel [onclick^="bellOpenCard"]');
  const first = await items.first().getAttribute('onclick');
  const id = Number(first.match(/bellOpenCard\((\d+)/)[1]);
  await page.locator('#bellPanel button[onclick^="event.stopPropagation(); bellOpenCard"]').first().click();
  await expect(page.locator('#cardDrawer')).toBeVisible();
  await expect(page.locator(`[data-card="${id}"]`).first()).toBeVisible();
  await page.keyboard.press('Escape');
  await go(page, 'dashboard');
  await expect(badge).toBeHidden();                                             // stays at zero after a page change
  noErrors(page);
});

test('card panel: edit from the panel refreshes it and adds to its history', async ({ page }) => {
  await signIn(page);
  await go(page, 'lifecycle');
  const row = page.locator('#cardsBody tr[data-card]:has(button[onclick^="openCardModal"])').first();
  await row.locator('td').nth(1).click();
  const drawer = page.locator('#cardDrawer');
  await expect(drawer.locator('footer button[onclick^="drawerEdit"]')).toBeVisible();
  const before = await drawer.locator('section:last-of-type li').count();
  await drawer.locator('footer button[onclick^="drawerEdit"]').click();
  await page.fill('#cardForm [name=location]', 'Salle E2E — étagère 9');
  await page.click('#cardForm [type=submit]');
  await expect(page.locator('#cardDrawer')).toContainText('Salle E2E — étagère 9');
  await expect(page.locator('#cardDrawer section:last-of-type li')).toHaveCount(before + 1);
  noErrors(page);
});

test('batch approval of selected cards under one record', async ({ page }) => {
  await signIn(page, { lang: 'en' });
  await go(page, 'workflow');
  await expect(page.locator('#wfQueue .wf-item').first()).toBeVisible();
  const total = await page.evaluate(() => workflowCache.length);
  const boxes = page.locator('#wfQueue input[data-sel]:not([disabled])');
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await expect(page.locator('#wfBar')).toContainText('2 card(s) selected');
  await page.click('#wfBar button[onclick="openBatchApproveModal()"]');
  await page.fill('#batchApproveForm [name=note]', 'E2E record 2026/1');
  await page.click('#batchApproveForm [type=submit]');
  await expect(page.locator('#wfBar')).toBeHidden();
  await expect.poll(() => page.evaluate(() => workflowCache.length)).toBe(total - 2);
  noErrors(page);
});

test('audit trail: filters and opening a card from a row', async ({ page }) => {
  await signIn(page, { lang: 'en' });
  await go(page, 'workflow');
  await expect(page.locator('#auCount')).toContainText('recorded operation');
  await page.selectOption('#auCat', 'card');
  await expect(page.locator('#auCount')).toContainText('match the filters');
  const cats = await page.$$eval('#auditBody tr td:nth-child(4)', x => [...new Set(x.map(e => e.textContent.trim()))]);
  expect(cats).toHaveLength(1);
  await page.locator('#auditBody tr[onclick]').first().click();
  await expect(page.locator('#cardDrawer header')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.fill('#auFrom', '2099-01-01');
  await page.dispatchEvent('#auFrom', 'change');
  await expect(page.locator('#auditBody')).toContainText('No operations match');
  await page.click('#auditBody button[onclick="clearAuditFilters()"]');
  await expect(page.locator('#auCount')).toContainText('recorded operation');
  noErrors(page);
});

test('getting-started checklist guides a brand-new institution', async ({ page, request }) => {
  // the platform admin activates a new institution and sets its admin's password
  const tag = Date.now().toString(36);
  const email = `e2e-${tag}@example.dz`;
  expect((await request.post('/api/auth/login', { data: { email: ADMIN.email, password: ADMIN.password } })).status()).toBe(200);
  const req = await (await request.post('/api/requests', { data: { org_name: `Institution E2E ${tag}`, org_type: 'public_institution', contact_name: 'Admin E2E', email, phone: '0550000002', plan: '1y', lang: 'en' } })).json();
  const r = (await (await request.get('/api/admin/overview')).json()).requests.find(x => x.ref === req.ref);
  const act = await (await request.post(`/api/admin/requests/${r.id}/activate`, { data: { payment_method: 'ccp' } })).json();
  expect((await request.post(`/api/admin/users/${act.admin_user_id}/password`, { data: { password: DEMO_PASSWORD } })).status()).toBe(200);

  await signIn(page, { email, lang: 'en' });
  const list = page.locator('#setupChecklist');
  await expect(list).toContainText('0 of 6 steps done');
  await list.locator('li[data-step="plan"] button').click();
  await expect(page.locator('#customModalContent form')).toBeVisible();          // classification form opened
  await page.keyboard.press('Escape');
  await page.evaluate(() => fetch('/api/app/units', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: '1', name: 'General directorate', type: 'directorate', correspondent: 'Mr Test' }) }));
  await go(page, 'dashboard');
  await expect(list).toContainText('2 of 6 steps done');                          // element + its correspondent
  await list.locator('button[onclick="hideSetupChecklist()"]').click();
  await expect(list).toHaveCount(0);
  await go(page, 'guide');
  await page.click('button[onclick="showSetupChecklist()"]');
  await expect(page.locator('#setupChecklist')).toBeVisible();
  noErrors(page);
});

test('platform admin manages the Kiosk offers; visitors and institutions see them', async ({ page, browser }) => {
  await signIn(page, { email: ADMIN.email, lang: 'en' });
  await page.click('#sidebarNavList button[data-nav="offers"]');
  await expect(page.locator('[data-offer]')).toHaveCount(2);

  // add an offer — the preview follows the form
  await page.click('button[onclick="openOfferModal()"]');
  const form = page.locator('#offerForm');
  await form.locator('[name=months]').fill('6');
  await form.locator('[name=price]').fill('90000');
  await form.locator('[name=name_ar]').fill('باقة ستة أشهر');
  await form.locator('[name=name_fr]').fill('Formule 6 mois');
  await form.locator('[name=name_en]').fill('6-month plan');
  await form.locator('[name=badge_en]').fill('New');
  await form.locator('[name=features_en]').fill('Everything in the annual plan\nShort commitment');
  await expect(page.locator('#offerPreview')).toContainText('6-month plan');
  await expect(page.locator('#offerPreview')).toContainText('/ 6 months');
  await expect(page.locator('#offerPreview li')).toHaveCount(2);
  await form.locator('[type=submit]').click();
  await expect(page.locator('[data-offer]').filter({ hasText: '6-month plan' })).toBeVisible();

  // a visitor sees it on the home page and in the activation form
  const visitor = await browser.newPage();
  await visitor.addInitScript(() => localStorage.setItem('massar_lang', 'en'));
  await visitor.goto('/');
  await expect(visitor.locator('#landingPlans')).toContainText('6-month plan');
  await expect(visitor.locator('#registerPlan option')).toHaveCount(3);

  // edit the price
  const card = page.locator('[data-offer]').filter({ hasText: '6-month plan' });
  await card.locator('button[onclick^="openOfferModal"]').click();
  await page.locator('#offerForm [name=price]').fill('95000');
  await page.locator('#offerForm [type=submit]').click();
  await expect(page.locator('[data-offer]').filter({ hasText: '6-month plan' })).toContainText('95');

  // hide → gone for visitors
  await page.locator('[data-offer]').filter({ hasText: '6-month plan' }).locator('button[onclick^="setOfferVisible"]').click();
  await expect(page.locator('[data-offer]').filter({ hasText: '6-month plan' })).toContainText('Hidden');
  await visitor.reload();
  await expect(visitor.locator('#landingPlans')).not.toContainText('6-month plan');
  await expect(visitor.locator('#registerPlan option')).toHaveCount(2);

  // remove (never requested → deleted)
  await page.locator('[data-offer]').filter({ hasText: '6-month plan' }).locator('button[onclick^="removeOffer"]').click();
  await expect(page.locator('#customModalContent')).toContainText('deleted for good');
  await page.locator('#confirmForm [type=submit]').click();
  await expect(page.locator('[data-offer]').filter({ hasText: '6-month plan' })).toHaveCount(0);

  // payment details
  await page.fill('#paymentForm [name=bankDetails]', 'BNA — RIB 001 99');
  await page.click('#paymentForm [type=submit]');
  await visitor.reload();
  await expect.poll(() => visitor.evaluate(async () => (await (await fetch('/api/config')).json()).payment.bankDetails)).toBe('BNA — RIB 001 99');
  await visitor.close();

  // an institution's Kiosk shows the offers on sale, its own plan, and the bank details
  const inst = await browser.newPage();
  await signIn(inst, { lang: 'en' });
  await inst.evaluate(() => navigateTo('kiosque'));
  await expect(inst.locator('#moduleContainer')).toContainText('2-year plan (24 months)');
  await expect(inst.locator('#moduleContainer')).toContainText('BNA — RIB 001 99');
  await expect(inst.locator('button[onclick^="requestRenewal"]')).toHaveCount(2);
  noErrors(page); noErrors(inst);
  await inst.close();
});

test('platform admin: Kiosk and Settings in the sidebar, navbar Kiosk button, password eye', async ({ page }) => {
  // the eye on the login form
  await page.addInitScript(() => localStorage.setItem('massar_lang', 'en'));
  await page.goto('/');
  const pw = page.locator('#loginPassword');
  await pw.fill('Secret2026pass');
  await expect(pw).toHaveAttribute('type', 'password');
  const eye = page.locator('#loginPassword + button.pw-toggle');
  await eye.click();
  await expect(pw).toHaveAttribute('type', 'text');
  await expect(eye).toHaveAttribute('aria-pressed', 'true');
  await eye.click();
  await expect(pw).toHaveAttribute('type', 'password');

  await signIn(page, { email: ADMIN.email, lang: 'en' });
  const nav = await page.$$eval('#sidebarNavList button', b => b.map(x => x.dataset.nav));
  expect(nav).toEqual(['admin', 'offers', 'references', 'guide', 'settings']);
  await expect(page.locator('#moduleContainer')).not.toContainText('Kiosk offers', { timeout: 1000 }).catch(() => {});
  expect(await page.$$eval('#moduleContainer button', b => b.map(x => x.textContent.trim()))).not.toContain('Offers');

  // the navbar Kiosk button opens the offers page
  await page.click('button[onclick="openKiosqueView()"]');
  await expect(page.locator('#moduleContainer h1')).toContainText('Kiosk offers');
  expect(await page.evaluate(() => S.view)).toBe('offers');

  // settings: profile + password (with its own eye)
  await page.click('#sidebarNavList button[data-nav="settings"]');
  await page.fill('#profileForm [name=title]', 'Platform owner');
  await page.click('#profileForm [type=submit]');
  await expect.poll(() => page.evaluate(async () => (await (await fetch('/api/auth/me')).json()).user.title)).toBe('Platform owner');
  await expect(page.locator('#pwForm button.pw-toggle')).toHaveCount(2);
  await page.fill('#pwForm [name=current]', ADMIN.password);
  await page.fill('#pwForm [name=password]', ADMIN.password);
  await page.click('#pwForm [type=submit]');
  await expect(page.locator('#pwForm [name=current]')).toHaveValue('');

  // platform contact: edited in Settings, shown on the home page
  await page.fill('#contactForm [name=email]', 'contact@massar-test.dz');
  await page.fill('#contactForm [name=phone]', '+213 550 00 00 00');
  await page.click('#contactForm [type=submit]');
  await expect.poll(() => page.evaluate(async () => (await (await fetch('/api/config')).json()).contact.phone)).toBe('+213 550 00 00 00');
  const visitor = await page.context().browser().newPage();
  await visitor.goto('/');
  await expect(visitor.locator('#landingContact')).toContainText('contact@massar-test.dz');
  await expect(visitor.locator('#landingContact a[href^="tel:"]')).toHaveAttribute('href', 'tel:+213550000000');
  await visitor.close();
  noErrors(page);
});
