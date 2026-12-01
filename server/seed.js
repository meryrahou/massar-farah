'use strict';
if (require.main === module) require('dotenv').config();
const crypto = require('node:crypto');
const { get, run, tx } = require('./db');
const A = require('./auth');

/** Ensure a platform super-admin exists. Runs on every boot; idempotent. */
function bootstrap() {
  ensureSuperadmin();
  // Hosted without the launcher (e.g. Render): create the demo institution on first start.
  if (process.env.DEMO_ENABLED === 'true' && process.env.DEMO_PASSWORD &&
      !get('SELECT id FROM users WHERE email = ?', (process.env.DEMO_EMAIL || 'demo@massar.dz').toLowerCase())) {
    seedDemo();
  }
}

function ensureSuperadmin() {
  if (get("SELECT id FROM users WHERE role = 'superadmin'")) return;
  const email = (process.env.SUPERADMIN_EMAIL || 'admin@massar.dz').toLowerCase();
  const pw = process.env.SUPERADMIN_PASSWORD;
  const r = run("INSERT INTO users(email, name, role, lang, password_hash) VALUES (?, ?, 'superadmin', ?, ?)",
    email, process.env.SUPERADMIN_NAME || 'مدير منصة مسار', ['ar', 'fr', 'en'].includes(process.env.SUPERADMIN_LANG) ? process.env.SUPERADMIN_LANG : 'ar', pw ? A.hashPassword(pw) : null);
  if (pw) {
    console.log(`[seed] super-admin created: ${email} (password from SUPERADMIN_PASSWORD)`);
  } else {
    const token = A.createAuthToken(Number(r.lastInsertRowid), 'set_password', 24 * 7);
    const url = (process.env.APP_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, '');
    console.log(`[seed] super-admin created: ${email}\n[seed] set its password here (valid 7 days): ${url}/#/set-password/${token}`);
  }
}

/** Demo institution with the sample data from the original mockup. */
function seedDemo() {
  const email = (process.env.DEMO_EMAIL || 'demo@massar.dz').toLowerCase();
  if (get('SELECT id FROM users WHERE email = ?', email)) {
    console.log('[seed] demo already present');
    return;
  }
  const pw = process.env.DEMO_PASSWORD || crypto.randomBytes(9).toString('base64url') + '1a';
  const year = new Date().getFullYear();
  const today = new Date().toISOString().slice(0, 10);
  const end = new Date(Date.now() + 365 * 864e5).toISOString().slice(0, 10);

  tx(() => {
    const instId = Number(run("INSERT INTO institutions(name, type, email) VALUES (?, 'central_admin', ?)",
      'المديرية العامة للتحديث والتطوير الإداري', email).lastInsertRowid);
    run("INSERT INTO subscriptions(institution_id, plan, start_date, end_date, payment_method, invoice_ref, amount) VALUES (?, '1y', ?, ?, 'bank_transfer', 'FAC-MASSAR-DEMO', 180000)",
      instId, today, end);

    const unit = (code, name, type, parent, corr, role) =>
      Number(run('INSERT INTO org_units(institution_id, code, name, type, parent_id, correspondent, role) VALUES (?,?,?,?,?,?,?)',
        instId, code, name, type, parent, corr, role).lastInsertRowid);
    const dg = unit('DG-00', 'الإدارة العامة', 'directorate_general', null, 'أ. كريم بوزيد', 'approver');
    const dec = unit('DEC-01', 'مديرية المبادلات والتطوير', 'directorate', dg, 'د. مريم بن علي', 'supervisor');
    const drh = unit('DRH-02', 'مديرية الموارد البشرية والتكوين', 'directorate', dg, 'أ. سليم قاسمي', 'correspondent');
    const dfc = unit('DFC-03', 'مديرية المالية والمحاسبة والصفقات', 'directorate', dg, 'أ. نادية منصوري', 'correspondent');
    const daj = unit('DAJ-04', 'مصلحة المنازعات والشؤون القانونية', 'service', dg, 'أ. طارق لعريبي', 'correspondent');

    const rule = (code, title, desc, medium, unitId, sec, cy, iy, disp, hv) =>
      Number(run(`INSERT INTO tgda_rules(institution_id, code, title, description, medium, unit_id, secondary_holder, current_years, intermediate_years, disposition, historical_value)
                  VALUES (?,?,?,?,?,?,?,?,?,?,?)`, instId, code, title, desc, medium, unitId, sec, cy, iy, disp, hv).lastInsertRowid);
    const r001 = rule('001', 'المبادلات والتعاون الدولي', 'ملفات المهمات، اتفاقيات تبادل الخبرات، التربص بالخارج وتقارير المشاركين.', 'ورقي / سجل مرجعي', dec, 'الإدارة العامة / السلطة الوصية', 2, 5, 'permanent', 'قيمة تاريخية (1) (2)');
    const r014 = rule('014', 'الصفقات العمومية وعقود التوريد', 'دفاتر الشروط، محاضر فتح الأظرفة، عقود التوريد وملحقاتها.', 'ورقي', dfc, 'مصلحة الأرشيف الوسيط', 2, 3, 'eliminate', 'قيمة إدارية ومالية مؤقتة');
    const r022 = rule('022', 'المسار المهني للموظفين والقرارات الفردية', 'التعيين، الترسيم، الترقية، والوضعيات الإدارية للمستخدمين.', 'ورقي', drh, 'الأرشيف المركزي للمؤسسة', 5, 45, 'permanent', 'حفظ طويل المدى / قيمة إثباتية');
    const r035 = rule('035', 'ملفات المنازعات القضائية والأحكام', 'القضايا المرفوعة، المذكرات الجوابية، والأحكام النهائية.', 'ورقي', daj, 'الأرشيف المركزي للمؤسسة', 3, 7, 'permanent', 'قيمة قانونية وتاريخية');

    const card = (ref, subj, ruleId, unitId, cy, loc) =>
      run('INSERT INTO cards(institution_id, ref_code, subject, rule_id, unit_id, closing_year, location) VALUES (?,?,?,?,?,?,?)', instId, ref, subj, ruleId, unitId, cy, loc);
    card(`DFC-${year - 5}-089`, 'عقود اقتناء تجهيزات الشبكة المعلوماتية', r014, dfc, year - 5, 'قاعة الأرشيف B - الرف 04 - العلبة 12');
    card(`DEC-${year - 7}-014`, 'اتفاقيات التعاون وتبادل الخبرات مع هيئات دولية', r001, dec, year - 7, 'مخزن الأرشيف التاريخي A - الرف 01 - العلبة 03');
    card(`DEC-${year - 6}-042`, 'تقارير التربصات بالخارج وبعثات التكوين', r001, dec, year - 6, 'مكتب الأمانة - خزانة 02 - ملف 07');
    card(`DRH-${year - 4}-115`, 'قرارات الترسيم والترقية الدورية لموظفي الإدارة', r022, drh, year - 4, 'مصلحة المستخدمين - الخزانة المؤمنة 05');
    card(`DAJ-${year - 11}-009`, 'ملف النزاع الإداري رقم 44 - حكم نهائي', r035, daj, year - 11, 'الأرشيف الوسيط C - الرف 09 - العلبة 02');
    card(`DFC-${year - 4}-031`, 'كشوفات التسوية المالية وملاحق عقود الصيانة', r014, dfc, year - 4, 'الأرشيف الوسيط B - الرف 02 - العلبة 19');

    run("INSERT INTO users(institution_id, email, name, title, role, lang, password_hash) VALUES (?,?,?,?, 'admin', 'ar', ?)",
      instId, email, 'د. مريم بن علي', 'مديرة الأرشيف والتوثيق', A.hashPassword(pw));
    run("INSERT INTO org_history(institution_id, type, unit_label, note, user_name) VALUES (?, 'created', ?, ?, 'MASSAR')", instId, 'الإدارة العامة (DG-00)', '{}');
    run("INSERT INTO audit_log(institution_id, user_name, category, action) VALUES (?, 'MASSAR', 'subscription', ?)",
      instId, JSON.stringify({ k: 'sub.activated', p: { plan: '1y', end, invoice: 'FAC-MASSAR-DEMO' } }));
  });
  console.log(`[seed] demo institution created — login: ${email} / ${pw}`);
}

/**
 * Remove an institution and everything it owns, in dependency order.
 * The audit log is append-only per institution; it goes only together with the institution itself.
 */
function deleteInstitution(id) {
  tx(() => {
    run('DELETE FROM cards WHERE institution_id = ?', id);
    run('DELETE FROM tgda_rules WHERE institution_id = ?', id);
    run('DELETE FROM users WHERE institution_id = ?', id);          // sessions, tokens, notifications, push cascade
    run('DELETE FROM org_history WHERE institution_id = ?', id);
    run('DELETE FROM rule_log WHERE institution_id = ?', id);
    run('DELETE FROM subscriptions WHERE institution_id = ?', id);
    run('UPDATE activation_requests SET institution_id = NULL WHERE institution_id = ?', id);
    run('UPDATE org_units SET parent_id = NULL WHERE institution_id = ?', id);
    run('DELETE FROM org_units WHERE institution_id = ?', id);
    run('DELETE FROM institutions WHERE id = ?', id);                // audit_log cascades with it
  });
}

/** Wipe the demo institution and recreate it with fresh sample data (same demo login). */
function resetDemo() {
  const email = (process.env.DEMO_EMAIL || 'demo@massar.dz').toLowerCase();
  const u = get('SELECT institution_id FROM users WHERE email = ?', email);
  if (u && u.institution_id) deleteInstitution(u.institution_id);
  seedDemo();
}

module.exports = { bootstrap, seedDemo, resetDemo, deleteInstitution };

if (require.main === module && process.argv.includes('--demo')) {
  bootstrap();
  seedDemo();
}
