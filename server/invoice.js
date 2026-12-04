'use strict';
/*
 * Proforma invoice (فاتورة شكلية / Facture proforma) — bilingual PDF.
 * Arabic on the right, French (or English for English-speaking clients) on the left.
 *
 * Arabic is laid out word by word from the right edge: the font engine shapes each
 * word correctly, but whole-line Arabic layout (spacing, mixed numbers) is unreliable.
 *
 * Issuer details come from .env (INVOICE_ISSUER_*); empty values are simply left out.
 */
const path = require('node:path');
const PDFDocument = require('pdfkit');
const tpl = require('./emails/templates');

const FONT = path.join(__dirname, 'assets', 'fonts');
const LOGO = path.join(__dirname, '..', 'public', 'assets', 'logo-full.png');
const NAVY = '#0D3559';
const TEAL = '#168486';
const GREY = '#64748B';
const LINE = '#CBD5E1';

// ---------- text helpers ----------
const LTR_TOKEN = /^[\p{Script=Latin}\d.,:;/@+\-_%#()'’°]+$/u;
const isLtrToken = w => LTR_TOKEN.test(w) && !/^[–—:]$/.test(w);
const money = n => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')}`;

/** Split logical text into lines that fit `width` (works for both directions). */
function wrap(doc, text, width) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (cur && doc.widthOfString(next) > width) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  return lines;
}

/** One RTL line, right-aligned at xRight (or centred in [xRight-width, xRight] when center=true). */
function rtlLine(doc, text, xRight, y, { width = 0, center = false } = {}) {
  const groups = [];
  for (const w of String(text).split(/\s+/).filter(Boolean)) {
    const ltr = isLtrToken(w);
    const g = groups[groups.length - 1];
    if (ltr && g && g.ltr) g.t.push(w); else groups.push({ ltr, t: [w] });
  }
  const sp = doc.widthOfString(' ');
  const total = groups.reduce((s, g) => s + doc.widthOfString(g.t.join(' ')), 0) + sp * Math.max(groups.length - 1, 0);
  let x = center && width ? xRight - (width - total) / 2 : xRight;
  for (const g of groups) {
    const s = g.t.join(' ');
    x -= doc.widthOfString(s);
    doc.text(s, x, y, { lineBreak: false });
    x -= sp;
  }
}

/** Wrapped RTL paragraph; returns the y after the last line. */
function rtlPara(doc, text, xRight, y, width, lineGap = 2) {
  for (const l of wrap(doc, text, width)) { rtlLine(doc, l, xRight, y); y += doc.currentLineHeight() + lineGap; }
  return y;
}

/** Wrapped LTR paragraph; returns the y after the last line. */
function ltrPara(doc, text, x, y, width, lineGap = 2) {
  for (const l of wrap(doc, text, width)) { doc.text(l, x, y, { lineBreak: false }); y += doc.currentLineHeight() + lineGap; }
  return y;
}

// ---------- labels ----------
const L = {
  ar: {
    title: 'فاتورة شكلية', no: 'رقم', date: 'التاريخ', valid: 'صالحة لمدة 30 يوماً', ref: 'مرجع الطلب',
    from: 'المورّد', to: 'العميل', type: 'طبيعة الهيئة', contact: 'المسؤول',
    designation: 'البيان', qty: 'الكمية', unit: 'سعر الوحدة', total: 'المجموع',
    item: name => `اشتراك منصة مسار — ${name}`, bank: 'تحويل بنكي:',
    renewal: 'تجديد', ht: 'المجموع دون رسوم', vat: r => `الرسم على القيمة المضافة ${r}%`, ttc: 'المبلغ الواجب دفعه', dzd: 'دج',
    payTitle: 'طريقة الدفع', ccp: 'تحويل إلى الحساب البريدي الجاري CCP:', holder: 'باسم', cheque: 'أو صك باسم', quote: r => `يرجى ذكر المرجع ${r} عند الدفع.`,
    proof: e => `بعد الدفع، أرسلوا نسخة من وصل الدفع أو الصك إلى ${e} ليتم إنشاء حساب المؤسسة.`,
    note: 'وثيقة غير نهائية — تصدر الفاتورة النهائية بعد تأكيد الدفع.',
    org: { central_admin: 'إدارة مركزية', local_authority: 'جماعة محلية', public_institution: 'مؤسسة عمومية', private_company: 'مؤسسة خاصة', multinational: 'شركة متعددة الجنسيات' },
  },
  fr: {
    title: 'Facture proforma', no: 'N°', date: 'Date', valid: 'Valable 30 jours', ref: 'Réf. demande',
    from: 'Émetteur', to: 'Client', type: 'Nature', contact: 'Responsable',
    designation: 'Désignation', qty: 'Qté', unit: 'Prix unitaire', total: 'Total',
    item: name => `Abonnement plateforme MASSAR — ${name}`, bank: 'Virement bancaire :',
    renewal: 'Renouvellement', ht: 'Total HT', vat: r => `TVA ${r} %`, ttc: 'Net à payer', dzd: 'DA',
    payTitle: 'Modalités de paiement', ccp: 'Virement CCP :', holder: 'titulaire', cheque: 'ou chèque à l’ordre de', quote: r => `Merci de rappeler la référence ${r} lors du paiement.`,
    proof: e => `Après paiement, envoyez une copie du reçu ou du chèque à ${e} pour la création du compte.`,
    note: 'Document non définitif — la facture définitive est émise après confirmation du paiement.',
    org: { central_admin: 'Administration centrale', local_authority: 'Collectivité locale', public_institution: 'Établissement public', private_company: 'Entreprise privée', multinational: 'Multinationale' },
  },
  en: {
    title: 'Proforma invoice', no: 'No.', date: 'Date', valid: 'Valid for 30 days', ref: 'Request ref.',
    from: 'Issued by', to: 'Client', type: 'Type', contact: 'Contact',
    designation: 'Description', qty: 'Qty', unit: 'Unit price', total: 'Total',
    item: name => `MASSAR platform subscription — ${name}`, bank: 'Bank transfer:',
    renewal: 'Renewal', ht: 'Total excl. VAT', vat: r => `VAT ${r}%`, ttc: 'Amount due', dzd: 'DZD',
    payTitle: 'Payment', ccp: 'CCP transfer:', holder: 'holder', cheque: 'or cheque payable to', quote: r => `Please quote reference ${r} with your payment.`,
    proof: e => `After paying, email a copy of the receipt or cheque to ${e} so the account can be created.`,
    note: 'Not a final invoice — the final invoice is issued once payment is confirmed.',
    org: { central_admin: 'Central administration', local_authority: 'Local authority', public_institution: 'Public institution', private_company: 'Private company', multinational: 'Multinational' },
  },
};

const proformaNumber = ref => String(ref).replace(/^REQ-/, 'PF-');

/**
 * @param {{ref:string, kind:'new'|'renewal', createdAt?:string, lang:'ar'|'fr'|'en', orgName:string, orgType:string,
 *          contactName?:string, email:string, phone?:string, plan:string, amount?:number, planName?:string|object}} r
 *   amount / planName: the request's snapshot (what the client was quoted); without them, the offer's current terms.
 * @returns {Promise<Buffer>}
 */
function buildProforma(r) {
  const A = L.ar;
  const B = r.lang === 'en' ? L.en : L.fr;
  const p = tpl.PAY();
  const offers = require('./offers');
  const ht = Number(r.amount ?? offers.offerByCode(r.plan)?.price ?? 0);
  const nameAr = offers.planName(r.plan, 'ar', r.planName);
  const nameB = offers.planName(r.plan, r.lang === 'en' ? 'en' : 'fr', r.planName);
  const vatRate = Number(process.env.INVOICE_VAT_RATE || 0);
  const vat = Math.round(ht * vatRate / 100);
  const ttc = ht + vat;
  const date = (r.createdAt ? new Date(r.createdAt.replace(' ', 'T') + (r.createdAt.includes('Z') ? '' : 'Z')) : new Date()).toISOString().slice(0, 10);
  const issuer = {
    name: process.env.INVOICE_ISSUER_NAME || 'MASSAR',
    lines: [
      process.env.INVOICE_ISSUER_ADDRESS,
      (process.env.INVOICE_ISSUER_PHONE || require('./offers').contactDetails().phone) && `Tél : ${process.env.INVOICE_ISSUER_PHONE || require('./offers').contactDetails().phone}`,
      p.confirmEmail,
      process.env.INVOICE_ISSUER_RC && `RC : ${process.env.INVOICE_ISSUER_RC}`,
      process.env.INVOICE_ISSUER_NIF && `NIF : ${process.env.INVOICE_ISSUER_NIF}`,
      process.env.INVOICE_ISSUER_NIS && `NIS : ${process.env.INVOICE_ISSUER_NIS}`,
      process.env.INVOICE_ISSUER_AI && `AI : ${process.env.INVOICE_ISSUER_AI}`,
    ].filter(Boolean),
  };

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `${B.title} ${proformaNumber(r.ref)}`, Author: 'MASSAR' } });
    const chunks = [];
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    doc.registerFont('R', path.join(FONT, 'Amiri-Regular.ttf'));
    doc.registerFont('B', path.join(FONT, 'Amiri-Bold.ttf'));

    const X0 = 40;
    const X1 = 555;
    const W = X1 - X0;
    const MID = X0 + W / 2;

    // ---- header: logo + issuer (left), title (right)
    try { doc.image(LOGO, X0, 36, { height: 34 }); } catch (_) { /* logo optional */ }
    doc.fillColor(NAVY).font('B').fontSize(11).text(issuer.name, X0, 78, { lineBreak: false });
    doc.font('R').fontSize(8.5).fillColor(GREY);
    let iy = 93;
    issuer.lines.forEach(l => { doc.text(l, X0, iy, { lineBreak: false }); iy += 11; });

    doc.fillColor(NAVY).font('B').fontSize(20);
    rtlLine(doc, A.title, X1, 34);
    doc.fontSize(13).fillColor(TEAL);
    doc.text(B.title, X1 - doc.widthOfString(B.title), 62, { lineBreak: false });
    doc.font('R').fontSize(9.5).fillColor(NAVY);
    const meta = [
      [`${A.no}: ${proformaNumber(r.ref)}`, `${B.no} ${proformaNumber(r.ref)}`],
      [`${A.date}: ${date}`, `${B.date} : ${date}`],
      [`${A.ref}: ${r.ref}`, `${B.ref} : ${r.ref}`],
      [A.valid, B.valid],
    ];
    let my = 84;
    meta.forEach(([ar, fr]) => {
      rtlLine(doc, ar, X1, my);
      doc.fillColor(GREY).text(fr, X1 - 150 - doc.widthOfString(fr), my, { lineBreak: false }).fillColor(NAVY);
      my += 13;
    });

    let y = Math.max(iy, my) + 14;
    doc.moveTo(X0, y).lineTo(X1, y).lineWidth(2).strokeColor(TEAL).stroke();
    y += 14;

    // ---- client block
    const boxH = 74;
    doc.roundedRect(X0, y, W, boxH, 6).lineWidth(0.8).strokeColor(LINE).stroke();
    doc.font('B').fontSize(10).fillColor(TEAL);
    rtlLine(doc, A.to, X1 - 10, y + 8);
    doc.text(B.to, X0 + 10, y + 8, { lineBreak: false });
    doc.font('B').fontSize(11).fillColor(NAVY);
    const nameIsArabic = /[؀-ۿ]/.test(r.orgName);
    if (nameIsArabic) rtlLine(doc, r.orgName, X1 - 10, y + 24); else doc.text(r.orgName, X0 + 10, y + 24, { width: W - 20, lineBreak: false });
    doc.font('R').fontSize(9.5).fillColor(NAVY);
    rtlLine(doc, `${A.type}: ${A.org[r.orgType] || r.orgType}`, X1 - 10, y + 41);
    if (r.contactName) rtlLine(doc, `${A.contact}: ${r.contactName}`, X1 - 10, y + 55);
    doc.fillColor(GREY);
    doc.text(`${B.type} : ${B.org[r.orgType] || r.orgType}`, X0 + 10, y + 41, { lineBreak: false });
    doc.text([r.email, r.phone].filter(Boolean).join('  •  '), X0 + 10, y + 55, { lineBreak: false });
    y += boxH + 18;

    // ---- items table
    const cols = [
      { key: 'des', w: 0.52 }, { key: 'qty', w: 0.1 }, { key: 'unit', w: 0.19 }, { key: 'total', w: 0.19 },
    ];
    let cx = X1;
    cols.forEach(c => { c.w *= W; c.right = cx; c.left = cx - c.w; cx = c.left; }); // RTL column order: first column on the right
    const headH = 34;
    doc.rect(X0, y, W, headH).fill(NAVY);
    doc.fillColor('#FFFFFF').font('B').fontSize(9.5);
    const heads = { des: [A.designation, B.designation], qty: [A.qty, B.qty], unit: [A.unit, B.unit], total: [A.total, B.total] };
    cols.forEach(c => {
      rtlLine(doc, heads[c.key][0], c.right - 6, y + 4, { width: c.w - 12, center: c.key !== 'des' });
      doc.font('R').fontSize(8.5);
      const t2 = heads[c.key][1];
      const tx = c.key === 'des' ? c.right - 6 - doc.widthOfString(t2) : c.left + (c.w - doc.widthOfString(t2)) / 2;
      doc.text(t2, tx, y + 19, { lineBreak: false });
      doc.font('B').fontSize(9.5);
    });
    y += headH;

    const desc = cols[0];
    doc.font('B').fontSize(10).fillColor(NAVY);
    let dy = rtlPara(doc, `${r.kind === 'renewal' ? `${A.renewal} — ` : ''}${A.item(nameAr)}`, desc.right - 6, y + 8, desc.w - 12);
    doc.font('R').fontSize(9).fillColor(GREY);
    dy = ltrPara(doc, `${r.kind === 'renewal' ? `${B.renewal} — ` : ''}${B.item(nameB)}`, desc.left + 6, dy + 2, desc.w - 12);
    const rowH = dy - y + 8;
    doc.font('R').fontSize(10).fillColor(NAVY);
    const cell = (c, s) => doc.text(s, c.left + (c.w - doc.widthOfString(s)) / 2, y + rowH / 2 - 6, { lineBreak: false });
    cell(cols[1], '1');
    cell(cols[2], money(ht));
    cell(cols[3], money(ht));
    doc.rect(X0, y, W, rowH).lineWidth(0.8).strokeColor(LINE).stroke();
    cols.slice(1).forEach(c => doc.moveTo(c.right, y - headH).lineTo(c.right, y + rowH).strokeColor(LINE).stroke());
    y += rowH + 12;

    // ---- totals (left side)
    const tW = 250;
    const totals = [[A.ht, B.ht, ht]];
    if (vatRate > 0) totals.push([A.vat(vatRate), B.vat(vatRate), vat]);
    totals.push([A.ttc, B.ttc, ttc]);
    totals.forEach(([ar, fr, v], i) => {
      const last = i === totals.length - 1;
      const h = 30;
      if (last) doc.rect(X0, y, tW, h).fill(TEAL); else doc.rect(X0, y, tW, h).lineWidth(0.8).strokeColor(LINE).stroke();
      doc.fillColor(last ? '#FFFFFF' : NAVY).font(last ? 'B' : 'R').fontSize(last ? 11 : 9.5);
      const amount = `${money(v)} ${B.dzd}`;
      doc.text(amount, X0 + 8, y + 9, { lineBreak: false });
      doc.fontSize(9);
      rtlLine(doc, ar, X0 + tW - 8, y + 3);
      doc.font('R').fontSize(8);
      doc.text(fr, X0 + tW - 8 - doc.widthOfString(fr), y + 17, { lineBreak: false });
      y += h;
    });
    y += 20;

    // ---- payment instructions (bilingual box)
    const boxTop = y;
    doc.font('R').fontSize(9.5);
    const arLines = [
      `${A.ccp} ${p.ccpAccount} — ${A.holder} ${p.ccpHolder}`,
      `${A.cheque} ${p.chequePayee}`,
      ...(p.bankDetails ? [`${A.bank} ${p.bankDetails}`] : []),
      A.quote(r.ref),
      A.proof(p.confirmEmail),
    ];
    const frLines = [
      `${B.ccp} ${p.ccpAccount} — ${B.holder} ${p.ccpHolder}`,
      `${B.cheque} ${p.chequePayee}`,
      ...(p.bankDetails ? [`${B.bank} ${p.bankDetails}`] : []),
      B.quote(r.ref),
      B.proof(p.confirmEmail),
    ];
    let ay = boxTop + 26;
    doc.fillColor(NAVY);
    arLines.forEach(l => { ay = rtlPara(doc, l, X1 - 10, ay, W - 20, 1); });
    ay += 4;
    doc.fillColor(GREY).fontSize(8.8);
    frLines.forEach(l => { ay = ltrPara(doc, l, X0 + 10, ay, W - 20, 1); });
    const boxH2 = ay - boxTop + 8;
    doc.roundedRect(X0, boxTop, W, boxH2, 6).lineWidth(1).strokeColor(TEAL).stroke();
    doc.font('B').fontSize(10.5).fillColor(TEAL);
    rtlLine(doc, A.payTitle, X1 - 10, boxTop + 7);
    doc.text(B.payTitle, X0 + 10, boxTop + 8, { lineBreak: false });
    y = boxTop + boxH2 + 18;

    // ---- footer note
    doc.font('R').fontSize(8.5).fillColor(GREY);
    rtlLine(doc, A.note, X1, y, { width: W, center: true });
    doc.text(B.note, X0, y + 14, { width: W, align: 'center' });
    doc.end();
  });
}

module.exports = { buildProforma, proformaNumber };
