'use strict';
/*
 * ============================================================================
 *  MASSAR — EMAIL TEMPLATES (editable)
 * ============================================================================
 *  Every email the platform sends is defined here, in AR / FR / EN.
 *  Payment details (CCP account, cheque payee, confirmation address) and the
 *  offers (names, prices) are edited in Console → Offers; nothing here to change.
 *
 *  To change the wording, edit the strings below and restart the server.
 *  Placeholders are plain JS template values — keep the ${...} parts.
 * ============================================================================
 */

const APP_URL = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/$/, '');

// Payment details: edited in Console → Offers (fall back to .env). Offer names and prices come from the
// request's own snapshot (see server/offers.js), so an email always matches what the client was quoted.
const PAY = () => require('../offers').paymentDetails();
const planLabel_ = (lang, plan, snapshot) => require('../offers').planName(plan, lang, snapshot);

const fmtDzd = n => `${Number(n).toLocaleString('fr-FR')} DZD`;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function layout(lang, title, bodyHtml) {
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  const align = lang === 'ar' ? 'right' : 'left';
  const footer = {
    ar: 'منصة مسار — حوكمة جداول تسيير وثائق النشاط. هذه رسالة آلية، يرجى عدم الرد عليها مباشرة.',
    fr: 'MASSAR — Gouvernance des Tableaux de Gestion des Documents d’Activité. Message automatique, merci de ne pas y répondre directement.',
    en: 'MASSAR — Records retention governance. This is an automated message, please do not reply directly.',
  }[lang];
  const c = require('../offers').contactDetails();
  const contactLine = `${{ ar: 'للتواصل', fr: 'Contact', en: 'Contact' }[lang]}: <span dir="ltr">${esc(c.email)}</span>${c.phone ? ` — <span dir="ltr">${esc(c.phone)}</span>` : ''}`;
  return `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><title>${esc(title)}</title></head>
<body style="margin:0;background:#F4F7F9;font-family:Cairo,Tahoma,Arial,sans-serif;color:#1E293B;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F4F7F9;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#ffffff;border:1px solid #DCE4EC;border-radius:16px;overflow:hidden;">
<tr><td style="padding:20px 24px;border-bottom:4px solid #168486;text-align:${align};">
<img src="${APP_URL()}/assets/logo-full.png" alt="MASSAR" height="40" style="height:40px;">
</td></tr>
<tr><td dir="${dir}" style="padding:24px;text-align:${align};font-size:14px;line-height:1.8;">
<h2 style="margin:0 0 12px;color:#0D3559;font-size:19px;">${esc(title)}</h2>
${bodyHtml}
</td></tr>
<tr><td dir="${dir}" style="padding:14px 24px;background:#0D3559;color:#cbd5e1;font-size:11px;text-align:${align};">${footer}<br>${contactLine}</td></tr>
</table></td></tr></table></body></html>`;
}

const box = inner => `<div style="background:#E6F4F4;border:1px solid #9fd3d4;border-radius:12px;padding:14px 16px;margin:14px 0;">${inner}</div>`;
const btn = (href, label) => `<p style="margin:20px 0;"><a href="${href}" style="background:#0D3559;color:#fff;text-decoration:none;padding:12px 22px;border-radius:10px;font-weight:bold;display:inline-block;">${esc(label)}</a></p>`;


// ---------------------------------------------------------------------------
// 1) Sent to the requester right after they submit "طلب تفعيل مؤسسة"
//    → confirms the request and explains how to pay (CCP / cheque) and
//      to send the payment proof by email so the admin can create the account.
// ---------------------------------------------------------------------------
function activationRequestReceived({ lang = 'ar', ref, orgName, plan, planName, amount: price, contactName }) {
  const p = PAY();
  const amount = fmtDzd(price ?? require('../offers').offerByCode(plan)?.price ?? 0);
  const planLabel = esc(planLabel_(lang, plan, planName));
  const T = {
    ar: {
      subject: `مسار — تأكيد استلام طلب تفعيل المؤسسة (${ref})`,
      title: 'تم استلام طلب تفعيل فضاء مؤسستكم',
      body: `
<p>${contactName ? `السيد(ة) ${esc(contactName)}،` : 'السلام عليكم،'}</p>
<p>نؤكد استلام طلب تفعيل فضاء <strong>${esc(orgName)}</strong> على منصة «مسار» تحت المرجع <strong>${ref}</strong>.</p>
${box(`<strong>الباقة المطلوبة:</strong> ${planLabel}<br><strong>المبلغ المستحق:</strong> ${amount}`)}
<p><strong>لإتمام التفعيل، يرجى تأكيد الطلب بتسديد المبلغ عبر إحدى الطريقتين:</strong></p>
<ol>
<li><strong>تحويل إلى الحساب البريدي الجاري (CCP):</strong> رقم الحساب <strong dir="ltr">${esc(p.ccpAccount)}</strong> — باسم <strong>${esc(p.ccpHolder)}</strong>.</li>
<li><strong>صك (Chèque)</strong> باسم <strong>${esc(p.chequePayee)}</strong>.</li>
${p.bankDetails ? `<li><strong>تحويل بنكي:</strong> ${esc(p.bankDetails)}</li>` : ''}
</ol>
${p.note ? `<p>${esc(p.note)}</p>` : ''}
<p>يرجى ذكر المرجع <strong>${ref}</strong> في وصل الدفع. تجدون <strong>الفاتورة الشكلية</strong> مرفقة بهذه الرسالة (PDF).</p>
${box(`بعد التسديد، أرسلوا <strong>نسخة من وصل الدفع / الصك</strong> عبر البريد الإلكتروني إلى: <strong dir="ltr">${esc(p.confirmEmail)}</strong> مع ذكر المرجع <strong>${ref}</strong>. سيقوم المشرف بإنشاء حساب المؤسسة وستصلكم رسالة لتعيين كلمة المرور.`)}
<p>مع خالص التحيات،<br>فريق منصة مسار</p>`,
    },
    fr: {
      subject: `MASSAR — Accusé de réception de votre demande d’activation (${ref})`,
      title: 'Votre demande d’activation a bien été reçue',
      body: `
<p>${contactName ? `Madame, Monsieur ${esc(contactName)},` : 'Madame, Monsieur,'}</p>
<p>Nous accusons réception de la demande d’activation de l’espace <strong>${esc(orgName)}</strong> sur MASSAR, référence <strong>${ref}</strong>.</p>
${box(`<strong>Formule :</strong> ${planLabel}<br><strong>Montant dû :</strong> ${amount}`)}
<p><strong>Pour finaliser l’activation, veuillez confirmer votre demande en réglant le montant :</strong></p>
<ol>
<li><strong>Virement CCP :</strong> compte <strong>${esc(p.ccpAccount)}</strong> — titulaire <strong>${esc(p.ccpHolder)}</strong>.</li>
<li><strong>Chèque</strong> à l’ordre de <strong>${esc(p.chequePayee)}</strong>.</li>
${p.bankDetails ? `<li><strong>Virement bancaire :</strong> ${esc(p.bankDetails)}</li>` : ''}
</ol>
${p.note ? `<p>${esc(p.note)}</p>` : ''}
<p>Merci d’indiquer la référence <strong>${ref}</strong> sur le justificatif. Vous trouverez la <strong>facture proforma</strong> en pièce jointe (PDF).</p>
${box(`Après paiement, envoyez <strong>une copie du reçu / chèque</strong> par e-mail à <strong>${esc(p.confirmEmail)}</strong> en rappelant la référence <strong>${ref}</strong>. L’administrateur créera alors le compte de votre institution et vous recevrez un lien pour définir votre mot de passe.`)}
<p>Cordialement,<br>L’équipe MASSAR</p>`,
    },
    en: {
      subject: `MASSAR — Activation request received (${ref})`,
      title: 'Your activation request has been received',
      body: `
<p>${contactName ? `Dear ${esc(contactName)},` : 'Hello,'}</p>
<p>We have received the activation request for <strong>${esc(orgName)}</strong> on MASSAR, reference <strong>${ref}</strong>.</p>
${box(`<strong>Plan:</strong> ${planLabel}<br><strong>Amount due:</strong> ${amount}`)}
<p><strong>To complete activation, please confirm your request by paying:</strong></p>
<ol>
<li><strong>CCP transfer:</strong> account <strong>${esc(p.ccpAccount)}</strong> — holder <strong>${esc(p.ccpHolder)}</strong>.</li>
<li><strong>Cheque</strong> payable to <strong>${esc(p.chequePayee)}</strong>.</li>
${p.bankDetails ? `<li><strong>Bank transfer:</strong> ${esc(p.bankDetails)}</li>` : ''}
</ol>
${p.note ? `<p>${esc(p.note)}</p>` : ''}
<p>Please quote reference <strong>${ref}</strong> on the payment. The <strong>proforma invoice</strong> is attached (PDF).</p>
${box(`After paying, email <strong>a copy of the receipt / cheque</strong> to <strong>${esc(p.confirmEmail)}</strong> quoting <strong>${ref}</strong>. The administrator will then create your institution’s account and you will receive a link to set your password.`)}
<p>Kind regards,<br>The MASSAR team</p>`,
    },
  }[lang];
  return { subject: T.subject, html: layout(lang, T.title, T.body) };
}

// 2) Sent to the platform admin when a new request arrives (in the admin's language)
const ORG_LABEL = {
  ar: { central_admin: 'إدارة مركزية', local_authority: 'جماعة محلية', public_institution: 'مؤسسة عمومية', private_company: 'مؤسسة خاصة', multinational: 'شركة متعددة الجنسيات' },
  fr: { central_admin: 'Administration centrale', local_authority: 'Collectivité locale', public_institution: 'Établissement public', private_company: 'Entreprise privée', multinational: 'Multinationale' },
  en: { central_admin: 'Central administration', local_authority: 'Local authority', public_institution: 'Public institution', private_company: 'Private company', multinational: 'Multinational' },
};
function adminNewRequest({ lang = 'fr', ref, kind, orgName, orgType, plan, planName, amount, email, phone, contactName, message }) {
  const L = {
    ar: { renewal: 'طلب <strong>تجديد</strong> اشتراك', fresh: 'طلب <strong>تفعيل</strong> جديد', org: 'المؤسسة', plan: 'الباقة', contact: 'جهة الاتصال', msg: 'الرسالة', open: 'فتح وحدة تحكم مسار', title: 'وحدة تحكم المنصة', subj: kind === 'renewal' ? 'تجديد' : 'تفعيل' },
    fr: { renewal: 'Demande de <strong>renouvellement</strong>', fresh: 'Nouvelle demande d’<strong>activation</strong>', org: 'Organisme', plan: 'Formule', contact: 'Contact', msg: 'Message', open: 'Ouvrir la console MASSAR', title: 'Console plateforme', subj: kind === 'renewal' ? 'Renouvellement' : 'Activation' },
    en: { renewal: '<strong>Renewal</strong> request', fresh: 'New <strong>activation</strong> request', org: 'Organization', plan: 'Plan', contact: 'Contact', msg: 'Message', open: 'Open the MASSAR console', title: 'Platform console', subj: kind === 'renewal' ? 'Renewal' : 'Activation' },
  }[lang];
  const body = `
<p>${kind === 'renewal' ? L.renewal : L.fresh}: <strong dir="ltr">${ref}</strong></p>
${box(`<strong>${L.org}:</strong> ${esc(orgName)} (${esc(ORG_LABEL[lang][orgType] || orgType)})<br>
<strong>${L.plan}:</strong> ${esc(planLabel_(lang, plan, planName))}${amount != null ? ` — ${fmtDzd(amount)}` : ''}<br>
<strong>${L.contact}:</strong> ${esc(contactName || '—')} — <span dir="ltr">${esc(email)}</span> — <span dir="ltr">${esc(phone || '—')}</span><br>
${message ? `<strong>${L.msg}:</strong> ${esc(message)}` : ''}`)}
${btn(`${APP_URL()}/#/admin`, L.open)}`;
  return { subject: `[MASSAR] ${L.subj} ${ref} — ${orgName}`, html: layout(lang, L.title, body) };
}

// 3) Account invitation / set password
function invitation({ lang = 'ar', name, orgName, link, roleLabel }) {
  const T = {
    ar: { s: 'مسار — تفعيل حسابكم', t: 'تم إنشاء حسابكم على منصة مسار', b: `<p>السيد(ة) ${esc(name)}،</p><p>تم إنشاء حسابكم ضمن فضاء <strong>${esc(orgName)}</strong> بصفة <strong>${esc(roleLabel)}</strong>.</p><p>يرجى تعيين كلمة المرور عبر الرابط التالي (صالح لمدة 72 ساعة):</p>${btn(link, 'تعيين كلمة المرور')}` },
    fr: { s: 'MASSAR — Activez votre compte', t: 'Votre compte MASSAR a été créé', b: `<p>Bonjour ${esc(name)},</p><p>Votre compte a été créé dans l’espace <strong>${esc(orgName)}</strong> avec le rôle <strong>${esc(roleLabel)}</strong>.</p><p>Définissez votre mot de passe via le lien ci-dessous (valable 72 heures) :</p>${btn(link, 'Définir mon mot de passe')}` },
    en: { s: 'MASSAR — Activate your account', t: 'Your MASSAR account is ready', b: `<p>Hello ${esc(name)},</p><p>Your account has been created in <strong>${esc(orgName)}</strong> with the role <strong>${esc(roleLabel)}</strong>.</p><p>Set your password using the link below (valid for 72 hours):</p>${btn(link, 'Set my password')}` },
  }[lang];
  return { subject: T.s, html: layout(lang, T.t, T.b) };
}

// 4) Password reset
function passwordReset({ lang = 'ar', name, link }) {
  const T = {
    ar: { s: 'مسار — إعادة تعيين كلمة المرور', t: 'طلب إعادة تعيين كلمة المرور', b: `<p>السيد(ة) ${esc(name)}،</p><p>تلقينا طلباً لإعادة تعيين كلمة المرور. الرابط صالح لمدة ساعتين:</p>${btn(link, 'إعادة تعيين كلمة المرور')}<p style="color:#64748b;font-size:12px;">إذا لم تطلبوا ذلك، تجاهلوا هذه الرسالة.</p>` },
    fr: { s: 'MASSAR — Réinitialisation du mot de passe', t: 'Réinitialisation du mot de passe', b: `<p>Bonjour ${esc(name)},</p><p>Nous avons reçu une demande de réinitialisation. Ce lien est valable 2 heures :</p>${btn(link, 'Réinitialiser')}<p style="color:#64748b;font-size:12px;">Si vous n’êtes pas à l’origine de cette demande, ignorez ce message.</p>` },
    en: { s: 'MASSAR — Password reset', t: 'Password reset request', b: `<p>Hello ${esc(name)},</p><p>We received a request to reset your password. This link is valid for 2 hours:</p>${btn(link, 'Reset password')}<p style="color:#64748b;font-size:12px;">If you did not request this, ignore this message.</p>` },
  }[lang];
  return { subject: T.s, html: layout(lang, T.t, T.b) };
}

// 5) Subscription activated / renewed
function subscriptionActivated({ lang = 'ar', orgName, plan, planName, endDate }) {
  const planLabel = esc(planLabel_(lang, plan, planName));
  const T = {
    ar: { s: 'مسار — تم تفعيل اشتراك مؤسستكم', t: 'تم تأكيد الدفع وتفعيل الاشتراك', b: `<p>تم تفعيل <strong>${planLabel}</strong> لفائدة <strong>${esc(orgName)}</strong> إلى غاية <strong>${endDate}</strong>.</p>${btn(APP_URL(), 'الدخول إلى المنصة')}` },
    fr: { s: 'MASSAR — Abonnement activé', t: 'Paiement confirmé, abonnement activé', b: `<p>La <strong>${planLabel}</strong> est active pour <strong>${esc(orgName)}</strong> jusqu’au <strong>${endDate}</strong>.</p>${btn(APP_URL(), 'Accéder à la plateforme')}` },
    en: { s: 'MASSAR — Subscription activated', t: 'Payment confirmed, subscription active', b: `<p>The <strong>${planLabel}</strong> is active for <strong>${esc(orgName)}</strong> until <strong>${endDate}</strong>.</p>${btn(APP_URL(), 'Open the platform')}` },
  }[lang];
  return { subject: T.s, html: layout(lang, T.t, T.b) };
}

// 6) Weekly digest — "what needs your attention"
const STATUS_LABEL = {
  ar: { overdue: 'متأخرة', due: 'مستحقة للإجراء', near: 'قريبة من نهاية المدة' },
  fr: { overdue: 'En retard', due: 'Échues (action requise)', near: 'Proches de l’échéance' },
  en: { overdue: 'Overdue', due: 'Due for action', near: 'Approaching deadline' },
};
const STATUS_COLOR = { overdue: '#e11d48', due: '#d97706', near: '#0369a1' };

function weeklyDigest({ lang = 'ar', name, orgName, groups, counts, subscriptionNote }) {
  const L = STATUS_LABEL[lang];
  const intro = {
    ar: `<p>السيد(ة) ${esc(name)}،</p><p>إليكم ملخص الأسبوع لفضاء <strong>${esc(orgName)}</strong> — البطاقات الوصفية التي تتطلب انتباهكم:</p>`,
    fr: `<p>Bonjour ${esc(name)},</p><p>Voici le récapitulatif hebdomadaire de <strong>${esc(orgName)}</strong> — les fiches qui requièrent votre attention :</p>`,
    en: `<p>Hello ${esc(name)},</p><p>Here is this week’s summary for <strong>${esc(orgName)}</strong> — the records that need your attention:</p>`,
  }[lang];
  const kpis = `<table role="presentation" width="100%" cellpadding="0" cellspacing="6" style="margin:10px 0;"><tr>
${['overdue', 'due', 'near'].map(s => `<td width="33%" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:10px;text-align:center;">
<div style="font-size:24px;font-weight:800;color:${STATUS_COLOR[s]};">${counts[s] || 0}</div><div style="font-size:11px;color:#475569;">${L[s]}</div></td>`).join('')}
</tr></table>`;
  const sections = ['overdue', 'due', 'near'].filter(s => groups[s]?.length).map(s => `
<h3 style="color:${STATUS_COLOR[s]};font-size:15px;margin:18px 0 6px;">${L[s]} (${groups[s].length})</h3>
<ul style="padding-inline-start:18px;margin:0;">${groups[s].slice(0, 25).map(c =>
    `<li style="margin-bottom:4px;"><strong dir="ltr">${esc(c.ref_code)}</strong> — ${esc(c.subject)} <span style="color:#64748b;">(${esc(c.unit_name)} • ${c.dueYear})</span></li>`).join('')}
${groups[s].length > 25 ? `<li>… +${groups[s].length - 25}</li>` : ''}</ul>`).join('');
  const none = { ar: '<p>لا توجد بطاقات تتطلب إجراءً هذا الأسبوع. 👍</p>', fr: '<p>Aucune fiche ne requiert d’action cette semaine.</p>', en: '<p>No records need action this week.</p>' }[lang];
  const cta = { ar: 'فتح لوحة القيادة', fr: 'Ouvrir le tableau de bord', en: 'Open dashboard' }[lang];
  const subj = { ar: 'مسار — ملخص الأسبوع: ما يتطلب انتباهكم', fr: 'MASSAR — Récapitulatif hebdomadaire', en: 'MASSAR — Weekly summary' }[lang];
  const title = { ar: 'ملخص الأسبوع', fr: 'Récapitulatif hebdomadaire', en: 'Weekly summary' }[lang];
  const total = (counts.overdue || 0) + (counts.due || 0) + (counts.near || 0);
  return {
    subject: `${subj} (${total})`,
    html: layout(lang, title, intro + kpis + (sections || none) + (subscriptionNote ? box(esc(subscriptionNote)) : '') + btn(APP_URL(), cta)),
  };
}

module.exports = {
  activationRequestReceived, adminNewRequest, invitation, passwordReset, subscriptionActivated, weeklyDigest,
  planLabel: planLabel_, STATUS_LABEL, PAY, APP_URL,
};
