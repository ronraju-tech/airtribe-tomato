import type { Response } from 'express';
import { eq, sql } from 'drizzle-orm';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { getOutlet } from '../outlets/outlets.public.js';
import { db, DomainError, subscribe, withBrand } from '../platform/platform.public.js';
import { quotePriced } from '../pricing/pricing.public.js';
import { invoices, orders, type InvoiceSnapshot } from './schema.js';

const IST_MS = 330 * 60_000;
/** Indian financial year of an instant, as 2026-27 (April to March, IST). */
export function financialYear(d: Date) {
  const ist = new Date(d.getTime() + IST_MS);
  const start = ist.getUTCMonth() >= 3 ? ist.getUTCFullYear() : ist.getUTCFullYear() - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, '0')}`;
}
/** GST allows 16 characters: INV/2627/000123. */
const invoiceNumber = (fy: string, seq: number) => `INV/${fy.slice(2, 4)}${fy.slice(5)}/${String(seq).padStart(6, '0')}`;

/** Issues the order's invoice once. The order row lock keeps a DELIVERED then COMPLETED pair from using two numbers. */
export async function issueInvoice(orderId: string, now = new Date()) {
  const [o] = await db().select().from(orders).where(eq(orders.id, orderId)).for('update');
  if (!o || !['DELIVERED', 'COMPLETED'].includes(o.status)) return null;
  const [existing] = await db().select().from(invoices).where(eq(invoices.orderId, orderId));
  if (existing) return existing;

  const priced = await quotePriced(o.quoteId);
  if (!priced) throw new Error(`Quote ${o.quoteId} missing for order ${o.id}`);
  const outlet = await getOutlet(o.outletId);
  const a = o.addressSnapshot as { line1: string; line2?: string | null; landmark?: string | null; pincode?: string | null } | null;
  const snapshot: InvoiceSnapshot = {
    outlet: { name: outlet.name, address: outlet.address, gstin: outlet.gstin, fssaiNo: outlet.fssaiNo },
    orderNumber: o.number, type: o.type, paymentMethod: o.paymentMethod,
    deliverTo: a ? [a.line1, a.line2, a.landmark, a.pincode].filter(Boolean).join(', ') : null,
    lines: priced.lines.map(({ name, qty, unitPricePaise, lineTotalPaise, discountPaise, taxRateBp, taxPaise }) => ({ name, qty, unitPricePaise, lineTotalPaise, discountPaise, taxRateBp, taxPaise })),
    subtotalPaise: o.subtotalPaise, discountPaise: o.discountPaise, packagingPaise: o.packagingPaise, packagingTaxPaise: priced.packagingTaxPaise,
    deliveryFeePaise: o.deliveryFeePaise, deliveryTaxPaise: priced.deliveryTaxPaise, taxPaise: o.taxPaise, totalPaise: o.totalPaise,
  };
  const fy = financialYear(now);
  const { rows } = await db().execute<{ last_seq: number }>(sql`
    insert into orders.invoice_counters (outlet_id, fy, brand_id, last_seq) values (${o.outletId}, ${fy}, ${o.brandId}, 1)
    on conflict (outlet_id, fy) do update set last_seq = orders.invoice_counters.last_seq + 1 returning last_seq`);
  const seq = rows[0]!.last_seq;
  const [inv] = await db().insert(invoices).values({ orderId, brandId: o.brandId, outletId: o.outletId, number: invoiceNumber(fy, seq), fy, seq, snapshot, issuedAt: now }).returning();
  return inv!;
}

for (const type of ['order.delivered', 'order.completed']) {
  subscribe(type, `orders.invoice:${type}`, (e) => withBrand(e.brandId, () => issueInvoice(e.aggregateId).then(() => undefined)));
}

/** The issued invoice for an order, or NOT_FOUND (none yet, or another brand's). */
export async function findInvoice(orderId: string) {
  const [inv] = await db().select().from(invoices).where(eq(invoices.orderId, orderId));
  if (!inv) throw new DomainError('NOT_FOUND', 'No invoice for this order yet');
  return inv;
}

// shortcut: built-in Helvetica only covers Latin text, so other scripts print as '?'; embed a Unicode font (Noto Sans) for Indic menu names.
const latin = (s: string) => s.replace(/[^\x20-\x7E]/g, '?');
const rs = (paise: number) => `Rs ${(paise / 100).toFixed(2)}`;
const pct = (bp: number) => `${(bp / 100).toFixed(bp % 100 ? 1 : 0)}%`;

/** Renders the GST tax invoice (LLD 6.5) as A4 PDF bytes. Rendered on request from the stored snapshot. */
export async function invoicePdf(inv: { number: string; issuedAt: Date; snapshot: InvoiceSnapshot }) {
  const s = inv.snapshot;
  const doc = await PDFDocument.create();
  doc.setTitle(`Tax invoice ${inv.number}`);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let page = doc.addPage([595, 842]);
  let y = 800;
  const text = (p: PDFPage, t: string, x: number, size = 10, f: PDFFont = font, right = false) =>
    p.drawText(latin(t), { x: right ? x - f.widthOfTextAtSize(latin(t), size) : x, y, size, font: f, color: rgb(0, 0, 0) });
  const line = (gap = 14) => {
    y -= gap;
    if (y < 60) { page = doc.addPage([595, 842]); y = 800; }
  };

  text(page, s.outlet.name, 40, 16, bold); line(18);
  for (const part of s.outlet.address.match(/.{1,90}(\s|$)/g) ?? [s.outlet.address]) { text(page, part.trim(), 40); line(); }
  text(page, `GSTIN ${s.outlet.gstin}    FSSAI ${s.outlet.fssaiNo}`, 40); line(24);
  text(page, 'TAX INVOICE', 40, 13, bold); line(18);
  const date = new Date(inv.issuedAt.getTime() + IST_MS).toISOString().slice(0, 10);
  text(page, `Invoice ${inv.number}    Date ${date}    Order ${s.orderNumber}    ${s.type === 'delivery' ? 'Delivery' : 'Takeaway'}, ${s.paymentMethod === 'cod' ? 'cash on delivery' : 'paid online'}`, 40); line();
  if (s.deliverTo) { text(page, `Deliver to: ${s.deliverTo.slice(0, 110)}`, 40); line(); }
  line(10);

  const cols = { item: 40, qty: 330, rate: 400, gst: 460, amount: 555 };
  const head = () => {
    text(page, 'Item', cols.item, 10, bold); text(page, 'Qty', cols.qty, 10, bold, true); text(page, 'Rate', cols.rate, 10, bold, true);
    text(page, 'GST', cols.gst, 10, bold, true); text(page, 'Amount', cols.amount, 10, bold, true); line();
  };
  head();
  for (const l of s.lines) {
    text(page, l.name.slice(0, 50), cols.item); text(page, String(l.qty), cols.qty, 10, font, true); text(page, rs(l.unitPricePaise), cols.rate, 10, font, true);
    text(page, pct(l.taxRateBp), cols.gst, 10, font, true); text(page, rs(l.lineTotalPaise), cols.amount, 10, font, true); line();
  }
  line(8);

  // Intra-state supply: GST splits equally into CGST and SGST; the odd paisa goes to SGST.
  const cgst = Math.floor(s.taxPaise / 2);
  const rows: Array<[string, number, boolean?]> = [
    ['Item total', s.subtotalPaise], ...(s.discountPaise ? [['Discount', -s.discountPaise] as [string, number]] : []),
    ...(s.packagingPaise ? [['Packaging', s.packagingPaise] as [string, number]] : []),
    ...(s.deliveryFeePaise ? [['Delivery fee', s.deliveryFeePaise] as [string, number]] : []),
    ['Taxable value', s.totalPaise - s.taxPaise], ['CGST', cgst], ['SGST', s.taxPaise - cgst], ['Total', s.totalPaise, true],
  ];
  for (const [label, v, strong] of rows) {
    text(page, label, cols.gst - 120, 10, strong ? bold : font); text(page, rs(v), cols.amount, 10, strong ? bold : font, true); line();
  }
  line(20);
  text(page, 'This is a computer-generated invoice and needs no signature.', 40, 8);
  return doc.save();
}

/** Sends an invoice as an inline PDF. */
export async function sendPdf(res: Response, inv: Parameters<typeof invoicePdf>[0]) {
  const bytes = await invoicePdf(inv);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${inv.number.replaceAll('/', '-')}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.end(Buffer.from(bytes));
}
