import express from 'express';
import Invoice from '../accounts/models/Invoice.js';
import Payment from '../accounts/models/Payment.js';
import Quotation from './models/Quotation.js';
import Order from './models/Order.js';
import SalesReturn from './models/SalesReturn.js';
import SalesCreditNote from './models/SalesCreditNote.js';
import InventoryItemBalance from '../inventory/models/InventoryItemBalance.js';
import AuditLog from '../admin/models/AuditLog.js';
import {
  createAndPostSalesInvoice,
  getCustomerLedger,
  postSalesCreditNote,
  postSalesReturn
} from './services/salesBillingService.js';
import { ensureDefaultWarehouse, releaseReservation, reserveStock } from '../inventory/stockService.js';

const router = express.Router();
const genNo = (prefix) => `${prefix}-${Date.now().toString(36).toUpperCase()}`;

const logSalesAudit = async (action, details, actor = 'System') => {
  try {
    await AuditLog.create({ action, module: 'SalesBilling', user: actor, details });
  } catch {}
};

// ── Sales & Billing Dashboard KPIs ──
router.get('/dashboard', async (req, res) => {
  try {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [quotations, orders, invoices, returns, creditNotes] = await Promise.all([
      Quotation.find().lean(),
      Order.find().lean(),
      Invoice.find({ docStatus: { $ne: 'Cancelled' } }).lean(),
      SalesReturn.find({ status: 'Posted' }).lean(),
      SalesCreditNote.find({ status: 'Posted' }).lean()
    ]);

    const todaySales = invoices
      .filter(i => new Date(i.invoiceDate || i.createdAt) >= startOfToday)
      .reduce((s, i) => s + Number(i.amount || 0), 0);

    const monthlySales = invoices
      .filter(i => new Date(i.invoiceDate || i.createdAt) >= startOfMonth)
      .reduce((s, i) => s + Number(i.amount || 0), 0);

    const totalSales = invoices.reduce((s, i) => s + Number(i.amount || 0), 0);
    const posSales = invoices
      .filter(i => i.invoiceType === 'POS_INVOICE')
      .reduce((s, i) => s + Number(i.amount || 0), 0);

    const totalReceivables = invoices.reduce((s, i) => {
      return s + Math.max(0, Number(i.amount || 0) - Number(i.amountReceived || 0) - Number(i.creditNoteApplied || 0));
    }, 0);

    const overdueInvoices = invoices.filter(i => i.dueDate && new Date(i.dueDate) < now && i.status !== 'Paid').length;

    res.json({
      todaySales: Number(todaySales.toFixed(2)),
      monthlySales: Number(monthlySales.toFixed(2)),
      totalSales: Number(totalSales.toFixed(2)),
      posSales: Number(posSales.toFixed(2)),
      totalQuotations: quotations.length,
      pendingQuotations: quotations.filter(q => ['Draft', 'Pending', 'Sent'].includes(q.status)).length,
      confirmedOrders: orders.length,
      totalInvoices: invoices.length,
      unpaidInvoices: invoices.filter(i => i.status !== 'Paid').length,
      overdueInvoices,
      totalReceivables: Number(totalReceivables.toFixed(2)),
      totalReturnsValue: Number(returns.reduce((s, r) => s + Number(r.totalReturnValue || 0), 0).toFixed(2)),
      totalCreditNotesValue: Number(creditNotes.reduce((s, c) => s + Number(c.totalCreditAmount || 0), 0).toFixed(2))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Quotation Commercial Extensions ──
router.post('/quotations/:id/duplicate', async (req, res) => {
  try {
    const src = await Quotation.findById(req.params.id).lean();
    if (!src) return res.status(404).json({ error: 'Quotation not found' });
    delete src._id;
    delete src.createdAt;
    delete src.updatedAt;
    const dup = await Quotation.create({
      ...src,
      quotationNumber: `${src.quotationNumber}-COPY-${Date.now().toString(36).slice(-3).toUpperCase()}`,
      status: 'Draft',
      revisionNumber: Number(src.revisionNumber || 1) + 1,
      orderRef: undefined,
      convertedSalesOrderId: undefined
    });
    res.status(201).json(dup);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/quotations/:id/accept', async (req, res) => {
  try {
    const q = await Quotation.findByIdAndUpdate(req.params.id, { status: 'Approved', acceptedAt: new Date() }, { new: true });
    if (!q) return res.status(404).json({ error: 'Quotation not found' });
    res.json(q);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── Sales Order Stock Reservation & Fulfilment ──
router.post('/orders/:id/reserve-stock', async (req, res) => {
  try {
    const ord = await Order.findById(req.params.id);
    if (!ord) return res.status(404).json({ error: 'Order not found' });
    const { itemId, warehouseId, qty } = req.body;
    const out = await reserveStock({
      orderId: ord._id,
      orderNo: ord.id,
      itemId,
      warehouseId,
      requiredQty: Number(qty),
      reserveQty: Number(qty)
    });
    ord.reservedStockIds = [...(ord.reservedStockIds || []), out.reservation._id];
    ord.fulfilmentStatus = 'Reserved';
    await ord.save();
    res.status(201).json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/orders/:id/release-stock', async (req, res) => {
  try {
    const ord = await Order.findById(req.params.id);
    if (!ord) return res.status(404).json({ error: 'Order not found' });
    for (const rId of ord.reservedStockIds || []) {
      await releaseReservation(rId);
    }
    ord.fulfilmentStatus = 'Unfulfilled';
    await ord.save();
    res.json(ord);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── Sales Invoices (Reuses Accounts Invoice Model) ──
router.get('/invoices', async (req, res) => {
  try {
    const list = await Invoice.find({ docStatus: { $ne: 'Cancelled' } })
      .populate('orderId', 'id orderNumber')
      .populate('warehouseId', 'code name')
      .sort({ createdAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/invoices', async (req, res) => {
  try {
    const inv = await createAndPostSalesInvoice(req.body, req.body?.createdBy || 'Sales');
    await logSalesAudit('SALES_INVOICE_CREATED', `Created ${inv.invoiceNumber} for ${inv.customerName}`);
    res.status(201).json(inv);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── Sales Returns ──
router.get('/returns', async (req, res) => {
  try {
    const list = await SalesReturn.find()
      .populate('invoiceId', 'invoiceNumber')
      .populate('warehouseId', 'code name')
      .sort({ createdAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/returns', async (req, res) => {
  try {
    const { invoiceId, warehouseId, items, reason, autoPost = true } = req.body;
    const inv = await Invoice.findById(invoiceId).lean();
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });

    const whId = warehouseId || inv.warehouseId || (await ensureDefaultWarehouse())._id;
    const totalReturnValue = (items || []).reduce((s, it) => s + Number(it.currentReturnQty || 0) * Number(it.unitPriceSnapshot || 0), 0);

    const ret = await SalesReturn.create({
      returnNumber: genNo('SRET'),
      customerId: inv.customerId,
      customerName: inv.customerName,
      invoiceId: inv._id,
      salesOrderId: inv.orderId,
      warehouseId: whId,
      reason: reason || 'Customer Return',
      items,
      totalReturnValue: Number(totalReturnValue.toFixed(2))
    });

    if (autoPost) {
      await postSalesReturn(ret._id, req.body?.createdBy || 'Sales');
    }

    const finalDoc = await SalesReturn.findById(ret._id).lean();
    await logSalesAudit('SALES_RETURN_POSTED', `Posted ${ret.returnNumber} against ${inv.invoiceNumber}`);
    res.status(201).json(finalDoc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── Sales Credit Notes ──
router.get('/credit-notes', async (req, res) => {
  try {
    const list = await SalesCreditNote.find()
      .populate('invoiceId', 'invoiceNumber')
      .sort({ createdAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/credit-notes', async (req, res) => {
  try {
    const { invoiceId, salesReturnId, totalCreditAmount, reason, autoPost = true } = req.body;
    const inv = await Invoice.findById(invoiceId).lean();
    if (!inv) return res.status(404).json({ error: 'Invoice not found' });

    const cn = await SalesCreditNote.create({
      creditNoteNumber: genNo('CN'),
      customerId: inv.customerId,
      customerName: inv.customerName,
      invoiceId: inv._id,
      salesReturnId: salesReturnId || undefined,
      reason: reason || 'Commercial Adjustment',
      totalCreditAmount: Number(totalCreditAmount),
      remainingCredit: Number(totalCreditAmount)
    });

    if (autoPost) {
      await postSalesCreditNote(cn._id, req.body?.createdBy || 'Accounts');
    }

    const finalDoc = await SalesCreditNote.findById(cn._id).lean();
    await logSalesAudit('CREDIT_NOTE_POSTED', `Posted ${cn.creditNoteNumber} of ₹${cn.totalCreditAmount}`);
    res.status(201).json(finalDoc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── Customer Ledger ──
router.get('/customers/:id/ledger', async (req, res) => {
  try {
    const data = await getCustomerLedger(req.params.id);
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── Sales Register Report ──
router.get('/reports/sales-register', async (req, res) => {
  try {
    const invoices = await Invoice.find({ docStatus: { $ne: 'Cancelled' } }).sort({ createdAt: -1 }).lean();
    res.json(invoices);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

