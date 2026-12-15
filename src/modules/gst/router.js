import express from 'express';
import GstRegistration from './models/GstRegistration.js';
import HsnSacMaster from './models/HsnSacMaster.js';
import GstLedgerEntry from './models/GstLedgerEntry.js';
import Gstr2bRecord from './models/Gstr2bRecord.js';
import EInvoiceRecord from './models/EInvoiceRecord.js';
import EWayBillRecord from './models/EWayBillRecord.js';
import GstTaxRate from './models/GstTaxRate.js';
import GstReturn from './models/GstReturn.js';
import Invoice from '../accounts/models/Invoice.js';
import {
  attachAccountingUser,
  requireAccountingRole,
  logAccountingAudit
} from '../accounting/middleware/accountingAuth.js';
import {
  getGstr1Summary,
  getGstr3bSummary,
  reconcileGstr2b,
  generateEInvoice,
  generateEWayBill
} from './services/gstComplianceService.js';
import {
  formatReturnPeriod,
  calculateGstLine,
  isInterStateSupply,
  classifySupply
} from './services/gstCalculationService.js';

const router = express.Router();
router.use(attachAccountingUser);

const getActor = (req) => req?.user?.name || req?.user?.username || req?.body?.createdBy || 'Admin';

// 1. Dashboard & Summary
router.get('/dashboard', async (req, res) => {
  try {
    const period = req.query.returnPeriod || formatReturnPeriod();
    const [gstr3b, registrations, hsnCount, eInvoicesCount, eWayBillsCount, unmatched2b] = await Promise.all([
      getGstr3bSummary(period),
      GstRegistration.find({}).lean(),
      HsnSacMaster.countDocuments({ isActive: true }),
      EInvoiceRecord.countDocuments({ status: 'Generated' }),
      EWayBillRecord.countDocuments({ status: 'Active' }),
      Gstr2bRecord.countDocuments({ returnPeriod: period, matchStatus: { $in: ['Mismatch', 'Missing in Books'] } })
    ]);
    res.json({
      returnPeriod: period,
      gstr3b,
      registrations,
      hsnCount,
      eInvoicesCount,
      eWayBillsCount,
      unmatched2b
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 2. GST Registrations
router.get('/registrations', async (req, res) => {
  try {
    const list = await GstRegistration.find({}).sort({ isDefault: -1, createdAt: -1 }).lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/registrations', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const { gstin, legalName, tradeName, stateCode, stateName, registrationType, eInvoiceEnabled, eWayBillThreshold, isDefault } = req.body;
    if (!gstin || !legalName || !stateCode || !stateName) {
      return res.status(400).json({ error: 'gstin, legalName, stateCode, and stateName are required' });
    }
    if (isDefault) {
      await GstRegistration.updateMany({}, { isDefault: false });
    }
    const created = await GstRegistration.create({
      gstin: String(gstin).toUpperCase().trim(),
      legalName,
      tradeName: tradeName || legalName,
      stateCode,
      stateName,
      registrationType: registrationType || 'Regular',
      eInvoiceEnabled: Boolean(eInvoiceEnabled),
      eWayBillThreshold: Number(eWayBillThreshold || 50000),
      isDefault: isDefault !== false,
      createdBy: getActor(req)
    });
    await logAccountingAudit('CREATE_GST_REGISTRATION', created.gstin, req);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 3. HSN & SAC Master
router.get('/hsn-sac', async (req, res) => {
  try {
    const list = await HsnSacMaster.find({}).sort({ code: 1 }).lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/hsn-sac', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant', 'Manager'), async (req, res) => {
  try {
    const { code, codeType, description, gstRate, cessRate, taxPreference } = req.body;
    if (!code || !description) return res.status(400).json({ error: 'code and description are required' });
    const created = await HsnSacMaster.create({
      code: String(code).trim(),
      codeType: codeType || 'HSN',
      description,
      gstRate: Number(gstRate ?? 18),
      cessRate: Number(cessRate ?? 0),
      taxPreference: taxPreference || 'Taxable'
    });
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 4. Registers (Sales GST, Purchase GST, RCM)
router.get('/registers', async (req, res) => {
  try {
    const filter = {};
    if (req.query.entryType) filter.entryType = req.query.entryType;
    if (req.query.returnPeriod) filter.returnPeriod = req.query.returnPeriod;
    const entries = await GstLedgerEntry.find(filter).sort({ documentDate: -1 }).limit(200).lean();
    res.json(entries);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 5. GSTR-1 & GSTR-3B
router.get('/returns/gstr1', async (req, res) => {
  try {
    const data = await getGstr1Summary(req.query.returnPeriod);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/returns/gstr3b', async (req, res) => {
  try {
    const data = await getGstr3bSummary(req.query.returnPeriod);
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// 6. GSTR-2B Reconciliation
router.get('/gstr2b', async (req, res) => {
  try {
    const filter = req.query.returnPeriod ? { returnPeriod: req.query.returnPeriod } : {};
    const rows = await Gstr2bRecord.find(filter).sort({ createdAt: -1 }).limit(200).lean();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/gstr2b/reconcile', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const { returnPeriod, records = [] } = req.body;
    if (!Array.isArray(records) || records.length === 0) {
      return res.status(400).json({ error: 'Non-empty records array is required' });
    }
    const created = await reconcileGstr2b(returnPeriod, records);
    await logAccountingAudit('RECONCILE_GSTR2B', `${returnPeriod || 'current'} (${created.length} records)`, req);
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 7. E-Invoice & E-Way Bill
router.get('/e-invoices', async (req, res) => {
  try {
    const [records, eligibleInvoices] = await Promise.all([
      EInvoiceRecord.find({}).sort({ createdAt: -1 }).limit(100).lean(),
      Invoice.find({ docStatus: 'Posted' }).sort({ createdAt: -1 }).limit(50).lean()
    ]);
    res.json({ records, eligibleInvoices });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/e-invoices/generate', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant', 'Manager'), async (req, res) => {
  try {
    const rec = await generateEInvoice(req.body.invoiceId, getActor(req));
    await logAccountingAudit('GENERATE_EINVOICE', `${rec.invoiceNumber} -> ${rec.irn}`, req);
    res.status(201).json(rec);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/e-invoices/:id/cancel', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const rec = await EInvoiceRecord.findById(req.params.id);
    if (!rec) return res.status(404).json({ error: 'E-Invoice not found' });
    rec.status = 'Cancelled';
    rec.cancelReason = req.body.reason || 'Cancelled by user';
    rec.cancelledAt = new Date();
    await rec.save();
    res.json(rec);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/e-way-bills', async (req, res) => {
  try {
    const list = await EWayBillRecord.find({}).sort({ createdAt: -1 }).limit(100).lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/e-way-bills/generate', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant', 'Manager'), async (req, res) => {
  try {
    const ewb = await generateEWayBill(req.body, getActor(req));
    await logAccountingAudit('GENERATE_EWAYBILL', ewb.ewayBillNumber, req);
    res.status(201).json(ewb);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/e-way-bills/:id/cancel', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const ewb = await EWayBillRecord.findById(req.params.id);
    if (!ewb) return res.status(404).json({ error: 'E-Way Bill not found' });
    ewb.status = 'Cancelled';
    ewb.cancelReason = req.body.reason || 'Cancelled';
    await ewb.save();
    res.json(ewb);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 8. Tax Rate Master & Centralized Tax Calculator
const DEFAULT_TAX_RATES = [
  { taxCode: 'GST0', taxName: 'GST 0% (Nil Rated)', taxCategory: 'Nil Rated', totalRate: 0, cgstRate: 0, sgstRate: 0, igstRate: 0 },
  { taxCode: 'GST5', taxName: 'GST 5%', taxCategory: 'Taxable', totalRate: 5, cgstRate: 2.5, sgstRate: 2.5, igstRate: 5 },
  { taxCode: 'GST12', taxName: 'GST 12%', taxCategory: 'Taxable', totalRate: 12, cgstRate: 6, sgstRate: 6, igstRate: 12 },
  { taxCode: 'GST18', taxName: 'GST 18%', taxCategory: 'Taxable', totalRate: 18, cgstRate: 9, sgstRate: 9, igstRate: 18 },
  { taxCode: 'GST28', taxName: 'GST 28%', taxCategory: 'Taxable', totalRate: 28, cgstRate: 14, sgstRate: 14, igstRate: 28 }
];

router.get('/tax-rates', async (req, res) => {
  try {
    const count = await GstTaxRate.countDocuments();
    if (count === 0) {
      await GstTaxRate.insertMany(DEFAULT_TAX_RATES, { ordered: false }).catch(() => {});
    }
    const rates = await GstTaxRate.find({}).sort({ totalRate: 1 }).lean();
    res.json(rates);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/tax-rates', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const totalRate = Number(req.body.totalRate ?? 18);
    const half = Number((totalRate / 2).toFixed(2));
    const created = await GstTaxRate.create({
      taxCode: req.body.taxCode,
      taxName: req.body.taxName,
      taxCategory: req.body.taxCategory || 'Taxable',
      totalRate,
      cgstRate: req.body.cgstRate ?? half,
      sgstRate: req.body.sgstRate ?? Number((totalRate - half).toFixed(2)),
      igstRate: req.body.igstRate ?? totalRate,
      cessRate: Number(req.body.cessRate || 0),
      effectiveFrom: req.body.effectiveFrom ? new Date(req.body.effectiveFrom) : new Date(),
      createdBy: getActor(req)
    });
    res.status(201).json(created);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/tax/calculate', async (req, res) => {
  try {
    const {
      qty = 1,
      unitPrice = 0,
      discount = 0,
      taxRate = 18,
      cessRate = 0,
      taxPreference = 'Taxable',
      sellerStateCode = '',
      buyerGstin = '',
      buyerStateCode = '',
      isInterState
    } = req.body;

    const inter = typeof isInterState === 'boolean'
      ? isInterState
      : isInterStateSupply({ sellerStateCode, buyerGstin, buyerStateCode });

    const calc = calculateGstLine({ qty, unitPrice, discount, taxRate, cessRate, taxPreference, isInterState: inter });
    res.json({
      ...calc,
      isInterState: inter,
      supplyClassification: classifySupply({
        partyGstin: buyerGstin,
        grandTotal: calc.lineTotal,
        taxPreference,
        isInterState: inter
      })
    });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 9. ITC Approval, Reversal & Reclaim
router.get('/itc/summary', async (req, res) => {
  try {
    const entries = await GstLedgerEntry.find({ entryType: { $in: ['INPUT_GST', 'RCM_LIABILITY'] } }).lean();
    const sum = (list) => Number(list.reduce((s, e) => s + Number(e.totalTax || 0), 0).toFixed(2));
    res.json({
      eligibleItc: sum(entries.filter(e => e.itcEligibility === 'Eligible')),
      pendingItc: sum(entries.filter(e => e.itcEligibility === 'Pending')),
      ineligibleItc: sum(entries.filter(e => e.itcEligibility === 'Ineligible')),
      entries
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/itc/:id/approve', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const entry = await GstLedgerEntry.findByIdAndUpdate(
      req.params.id,
      { $set: { itcEligibility: 'Eligible' } },
      { new: true }
    );
    if (!entry) return res.status(404).json({ error: 'GST ledger entry not found' });
    await logAccountingAudit('APPROVE_ITC', entry.documentNumber, req);
    res.json(entry);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/itc/:id/reverse', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const entry = await GstLedgerEntry.findByIdAndUpdate(
      req.params.id,
      { $set: { itcEligibility: 'Ineligible' } },
      { new: true }
    );
    if (!entry) return res.status(404).json({ error: 'GST ledger entry not found' });
    await logAccountingAudit('REVERSE_ITC', entry.documentNumber, req);
    res.json(entry);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// 10. Return Snapshots & Compliance Calendar
router.post('/returns/:type/generate', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const returnType = String(req.params.type || '').toUpperCase();
    if (!['GSTR1', 'GSTR3B'].includes(returnType)) {
      return res.status(400).json({ error: 'Return type must be GSTR1 or GSTR3B' });
    }
    const period = req.body.returnPeriod || formatReturnPeriod();
    const snapshot = returnType === 'GSTR1'
      ? await getGstr1Summary(period)
      : await getGstr3bSummary(period);

    const doc = await GstReturn.create({
      gstRegistrationId: req.body.gstRegistrationId || null,
      returnType,
      returnPeriod: period,
      filingStatus: 'Draft',
      summarySnapshot: snapshot,
      generatedBy: getActor(req)
    });
    await logAccountingAudit(`GENERATE_${returnType}`, period, req);
    res.status(201).json(doc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/returns/:id/mark-filed', requireAccountingRole('Admin', 'SuperAdmin', 'Accountant'), async (req, res) => {
  try {
    const ret = await GstReturn.findById(req.params.id);
    if (!ret) return res.status(404).json({ error: 'GST Return not found' });
    if (ret.filingStatus === 'Filed') return res.status(400).json({ error: 'Return is already filed and immutable' });
    ret.filingStatus = 'Filed';
    ret.ackNumber = req.body.ackNumber || `ACK-${Date.now()}`;
    ret.filedAt = new Date();
    await ret.save();
    await logAccountingAudit('FILE_GST_RETURN', `${ret.returnType} ${ret.returnPeriod} (${ret.ackNumber})`, req);
    res.json(ret);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/compliance/calendar', async (req, res) => {
  try {
    const returns = await GstReturn.find({}).sort({ returnPeriod: -1, createdAt: -1 }).limit(50).lean();
    res.json(returns);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;
