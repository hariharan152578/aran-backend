import crypto from 'crypto';
import GstLedgerEntry from '../models/GstLedgerEntry.js';
import Gstr2bRecord from '../models/Gstr2bRecord.js';
import EInvoiceRecord from '../models/EInvoiceRecord.js';
import EWayBillRecord from '../models/EWayBillRecord.js';
import Invoice from '../../accounts/models/Invoice.js';
import PurchaseInvoice from '../../purchases/models/PurchaseInvoice.js';
import { classifySupply, formatReturnPeriod } from './gstCalculationService.js';

export async function recordInvoiceGst(invoice) {
  if (!invoice?._id) return null;
  const idempotencyKey = `GST_OUT_${invoice._id}`;
  const existing = await GstLedgerEntry.findOne({ idempotencyKey }).lean();
  if (existing) return existing;

  const taxableValue = Number(invoice.subtotal || 0) - Number(invoice.discountTotal || 0) + Number(invoice.additionalCharges || 0);
  const cgst = Number(invoice.cgstTotal || 0);
  const sgst = Number(invoice.sgstTotal || 0);
  const igst = Number(invoice.igstTotal || 0);
  const totalTax = Number((cgst + sgst + igst).toFixed(2));

  return GstLedgerEntry.create({
    entryType: 'OUTPUT_GST',
    sourceDocumentType: 'Invoice',
    sourceDocumentId: String(invoice._id),
    documentNumber: invoice.invoiceNumber,
    documentDate: invoice.invoiceDate || invoice.createdAt || new Date(),
    returnPeriod: formatReturnPeriod(invoice.invoiceDate || invoice.createdAt),
    partyName: invoice.customerName || '',
    partyGstin: invoice.customerGstin || '',
    placeOfSupply: invoice.placeOfSupply || '',
    isInterState: Boolean(invoice.isInterState),
    supplyClassification: classifySupply({
      partyGstin: invoice.customerGstin,
      grandTotal: invoice.amount,
      isInterState: invoice.isInterState
    }),
    taxableValue: Number(Math.max(0, taxableValue).toFixed(2)),
    cgst,
    sgst,
    igst,
    totalTax,
    idempotencyKey
  });
}

export async function recordPurchaseGst(bill, { isRcm = false, itcEligibility = 'Eligible' } = {}) {
  if (!bill?._id) return null;
  const idempotencyKey = `GST_IN_${bill._id}`;
  const existing = await GstLedgerEntry.findOne({ idempotencyKey }).lean();
  if (existing) return existing;

  const taxableValue = Number(bill.subtotal || 0) - Number(bill.discountTotal || 0) + Number(bill.otherCharges || 0);
  const cgst = Number(bill.cgstTotal || 0);
  const sgst = Number(bill.sgstTotal || 0);
  const igst = Number(bill.igstTotal || 0);
  const totalTax = Number((cgst + sgst + igst).toFixed(2));

  return GstLedgerEntry.create({
    entryType: isRcm ? 'RCM_LIABILITY' : 'INPUT_GST',
    sourceDocumentType: 'PurchaseInvoice',
    sourceDocumentId: String(bill._id),
    documentNumber: bill.vendorInvoiceNo || bill.billNumber,
    documentDate: bill.invoiceDate || bill.createdAt || new Date(),
    returnPeriod: formatReturnPeriod(bill.invoiceDate || bill.createdAt),
    partyName: bill.supplierName || '',
    partyGstin: bill.supplierGstin || '',
    placeOfSupply: bill.supplierState || '',
    isInterState: Boolean(bill.isInterState),
    isRcm,
    itcEligibility,
    taxableValue: Number(Math.max(0, taxableValue).toFixed(2)),
    cgst,
    sgst,
    igst,
    totalTax,
    gstr2bStatus: 'Unmatched',
    idempotencyKey
  });
}

export async function recordCreditNoteGst(cn) {
  if (!cn?._id) return null;
  const idempotencyKey = `GST_CN_${cn._id}`;
  const existing = await GstLedgerEntry.findOne({ idempotencyKey }).lean();
  if (existing) return existing;

  const amt = Number(cn.totalCreditAmount || 0);
  return GstLedgerEntry.create({
    entryType: 'CREDIT_NOTE_ADJ',
    sourceDocumentType: 'SalesCreditNote',
    sourceDocumentId: String(cn._id),
    documentNumber: cn.creditNoteNumber,
    documentDate: cn.creditNoteDate || cn.createdAt || new Date(),
    returnPeriod: formatReturnPeriod(cn.creditNoteDate || cn.createdAt),
    partyName: cn.customerName || '',
    partyGstin: '',
    taxableValue: amt,
    totalTax: 0,
    idempotencyKey
  });
}

export async function getGstr1Summary(returnPeriod) {
  const period = returnPeriod || formatReturnPeriod();
  const [entries, invoices] = await Promise.all([
    GstLedgerEntry.find({
      returnPeriod: period,
      entryType: { $in: ['OUTPUT_GST', 'CREDIT_NOTE_ADJ'] }
    }).lean(),
    Invoice.find({ docStatus: 'Posted' }).lean()
  ]);

  const b2b = entries.filter(e => e.entryType === 'OUTPUT_GST' && e.supplyClassification === 'B2B');
  const b2cLarge = entries.filter(e => e.entryType === 'OUTPUT_GST' && e.supplyClassification === 'B2C_LARGE');
  const b2cSmall = entries.filter(e => e.entryType === 'OUTPUT_GST' && e.supplyClassification === 'B2C_SMALL');
  const creditNotes = entries.filter(e => e.entryType === 'CREDIT_NOTE_ADJ');

  const hsnMap = new Map();
  for (const inv of invoices) {
    if (formatReturnPeriod(inv.invoiceDate || inv.createdAt) !== period) continue;
    for (const line of inv.items || []) {
      const hsn = line.hsnCodeSnapshot || 'UNSPECIFIED';
      const cur = hsnMap.get(hsn) || { hsnCode: hsn, qty: 0, taxableValue: 0, cgst: 0, sgst: 0, igst: 0 };
      cur.qty += Number(line.qty || 0);
      cur.taxableValue = Number((cur.taxableValue + Number(line.taxableValue || 0)).toFixed(2));
      cur.cgst = Number((cur.cgst + Number(line.cgst || 0)).toFixed(2));
      cur.sgst = Number((cur.sgst + Number(line.sgst || 0)).toFixed(2));
      cur.igst = Number((cur.igst + Number(line.igst || 0)).toFixed(2));
      hsnMap.set(hsn, cur);
    }
  }

  return {
    returnPeriod: period,
    b2bCount: b2b.length,
    b2cLargeCount: b2cLarge.length,
    b2cSmallCount: b2cSmall.length,
    creditNotesCount: creditNotes.length,
    b2b,
    b2cLarge,
    b2cSmall,
    creditNotes,
    hsnSummary: Array.from(hsnMap.values())
  };
}

export async function getGstr3bSummary(returnPeriod) {
  const period = returnPeriod || formatReturnPeriod();
  const entries = await GstLedgerEntry.find({ returnPeriod: period }).lean();

  const sumBy = (list) => ({
    taxableValue: Number(list.reduce((s, e) => s + Number(e.taxableValue || 0), 0).toFixed(2)),
    cgst: Number(list.reduce((s, e) => s + Number(e.cgst || 0), 0).toFixed(2)),
    sgst: Number(list.reduce((s, e) => s + Number(e.sgst || 0), 0).toFixed(2)),
    igst: Number(list.reduce((s, e) => s + Number(e.igst || 0), 0).toFixed(2)),
    cess: Number(list.reduce((s, e) => s + Number(e.cess || 0), 0).toFixed(2))
  });

  const outward = sumBy(entries.filter(e => e.entryType === 'OUTPUT_GST'));
  const rcm = sumBy(entries.filter(e => e.entryType === 'RCM_LIABILITY'));
  const eligibleItc = sumBy(entries.filter(e => e.entryType === 'INPUT_GST' && e.itcEligibility === 'Eligible'));

  const netPayable = {
    cgst: Number(Math.max(0, outward.cgst + rcm.cgst - eligibleItc.cgst).toFixed(2)),
    sgst: Number(Math.max(0, outward.sgst + rcm.sgst - eligibleItc.sgst).toFixed(2)),
    igst: Number(Math.max(0, outward.igst + rcm.igst - eligibleItc.igst).toFixed(2)),
    cess: Number(Math.max(0, outward.cess + rcm.cess - eligibleItc.cess).toFixed(2))
  };
  netPayable.total = Number((netPayable.cgst + netPayable.sgst + netPayable.igst + netPayable.cess).toFixed(2));

  return {
    returnPeriod: period,
    outwardSupplies: outward,
    rcmLiability: rcm,
    eligibleItc,
    netTaxPayable: netPayable
  };
}

export async function reconcileGstr2b(returnPeriod, rawRecords = []) {
  const period = returnPeriod || formatReturnPeriod();
  const booksBills = await PurchaseInvoice.find({ status: 'Posted' }).lean();
  const created = [];

  for (const r of rawRecords) {
    const gstin = String(r.supplierGstin || '').trim().toUpperCase();
    const invNo = String(r.invoiceNumber || '').trim();
    const matchBill = booksBills.find(b =>
      String(b.supplierGstin || '').trim().toUpperCase() === gstin &&
      (String(b.vendorInvoiceNo || '').trim() === invNo || String(b.billNumber || '').trim() === invNo)
    );

    let matchStatus = 'Missing in Books';
    let discrepancyReason = '';
    if (matchBill) {
      const rTax = Number((Number(r.cgst || 0) + Number(r.sgst || 0) + Number(r.igst || 0)).toFixed(2));
      const bTax = Number(matchBill.taxTotal || 0);
      if (Math.abs(rTax - bTax) <= 1) {
        matchStatus = 'Matched';
      } else {
        matchStatus = 'Mismatch';
        discrepancyReason = `Tax mismatch: 2B ₹${rTax} vs Books ₹${bTax}`;
      }
      await GstLedgerEntry.updateOne(
        { sourceDocumentType: 'PurchaseInvoice', sourceDocumentId: String(matchBill._id) },
        { $set: { gstr2bStatus: matchStatus } }
      );
    }

    const doc = await Gstr2bRecord.create({
      returnPeriod: period,
      supplierGstin: gstin,
      supplierName: r.supplierName || '',
      invoiceNumber: invNo,
      invoiceDate: new Date(r.invoiceDate || Date.now()),
      taxableValue: Number(r.taxableValue || 0),
      cgst: Number(r.cgst || 0),
      sgst: Number(r.sgst || 0),
      igst: Number(r.igst || 0),
      cess: Number(r.cess || 0),
      matchedPurchaseInvoiceId: matchBill?._id || null,
      matchStatus,
      discrepancyReason
    });
    created.push(doc);
  }

  return created;
}

export async function generateEInvoice(invoiceId, actor = 'System') {
  const existing = await EInvoiceRecord.findOne({ invoiceId }).lean();
  if (existing && existing.status === 'Generated') return existing;

  const inv = await Invoice.findById(invoiceId).lean();
  if (!inv) throw new Error('Invoice not found');
  if (!inv.customerGstin || inv.customerGstin.trim().length < 15) {
    throw new Error('Customer GSTIN (15 chars) is required for E-Invoice IRN generation');
  }

  const irn = crypto
    .createHash('sha256')
    .update(`${inv._id}-${inv.invoiceNumber}-${inv.customerGstin}-${Date.now()}`)
    .digest('hex');

  const ackNo = String(Math.floor(100000000000 + Math.random() * 900000000000));
  const qrPayload = JSON.stringify({
    Irn: irn,
    DocNo: inv.invoiceNumber,
    TotInvVal: inv.amount,
    BuyerGstin: inv.customerGstin
  });

  return EInvoiceRecord.create({
    invoiceId: inv._id,
    invoiceNumber: inv.invoiceNumber,
    irn,
    ackNo,
    ackDate: new Date(),
    signedQrCode: qrPayload,
    generatedBy: actor
  });
}

export async function generateEWayBill({ invoiceId, transporterName, transporterId, vehicleNumber, distanceKm = 50 }, actor = 'System') {
  const inv = invoiceId ? await Invoice.findById(invoiceId).lean() : null;
  const dist = Math.max(1, Number(distanceKm || 50));
  const validDays = Math.max(1, Math.ceil(dist / 200));
  const validFrom = new Date();
  const validUntil = new Date(validFrom.getTime() + validDays * 86400000);

  return EWayBillRecord.create({
    ewayBillNumber: String(Math.floor(100000000000 + Math.random() * 899999999999)),
    invoiceId: inv?._id || undefined,
    invoiceNumber: inv?.invoiceNumber || '',
    transporterName: transporterName || '',
    transporterId: transporterId || '',
    vehicleNumber: vehicleNumber || '',
    distanceKm: dist,
    totalValue: inv?.amount || 0,
    validFrom,
    validUntil,
    generatedBy: actor
  });
}

