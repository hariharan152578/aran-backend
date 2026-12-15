import express from 'express';
import Customer from '../crm/models/Customer.js';
import Item from '../item-master/models/Item.js';
import InventoryItemBalance from '../inventory/models/InventoryItemBalance.js';
import Payment from '../accounts/models/Payment.js';
import PurchaseRequisition from './models/PurchaseRequisition.js';
import PurchaseOrder from './models/PurchaseOrder.js';
import GoodsReceipt from './models/GoodsReceipt.js';
import PurchaseInvoice from './models/PurchaseInvoice.js';
import PurchaseReturn from './models/PurchaseReturn.js';
import PurchaseDebitNote from './models/PurchaseDebitNote.js';
import { attachPurchaseUser, requirePurchaseRole, logPurchaseAudit } from './middleware/purchaseAuth.js';
import {
  calculatePurchaseLines,
  computePendingPoQty,
  postGoodsReceipt,
  postPurchaseInvoice,
  postPurchaseReturn,
  recordSupplierPayment,
  deletePurchaseInvoice,
  deleteSupplierPayment,
  deletePurchaseOrder
} from './services/purchaseService.js';
import { ensureDefaultWarehouse } from '../inventory/stockService.js';

const router = express.Router();
router.use(attachPurchaseUser);

const genDocNo = (prefix) => `${prefix}-${Date.now().toString(36).toUpperCase()}`;

// ══════════════════════════════════════════════════════════════════
// 1. SUPPLIER MANAGEMENT (Reuses CRM Customer with partyType='Vendor')
// ══════════════════════════════════════════════════════════════════
router.get('/suppliers', async (req, res) => {
  try {
    const { search, includeInactive } = req.query;
    const filter = { partyType: { $in: ['Vendor', 'Supplier', 'Both'] } };
    if (includeInactive !== 'true') filter.status = { $ne: 'Inactive' };
    if (search && search.trim()) {
      const rx = new RegExp(search.trim(), 'i');
      filter.$or = [{ name: rx }, { company: rx }, { gstin: rx }, { phone: rx }, { supplierCode: rx }];
    }
    const suppliers = await Customer.find(filter).sort({ name: 1 }).lean();

    // Attach outstanding payable per supplier
    const invoices = await PurchaseInvoice.find({ status: 'Posted' }).lean();
    const payableMap = new Map();
    for (const inv of invoices) {
      const sid = String(inv.supplierId);
      const out = Math.max(0, Number(inv.grandTotal || 0) - Number(inv.amountPaid || 0) - Number(inv.debitNoteApplied || 0));
      payableMap.set(sid, (payableMap.get(sid) || 0) + out);
    }

    const enriched = suppliers.map(s => ({
      ...s,
      supplierCode: s.supplierCode || `SUP-${String(s._id).slice(-5).toUpperCase()}`,
      outstandingPayable: Number(((s.balanceType === 'To Pay' ? Number(s.openingBalance || 0) : 0) + (payableMap.get(String(s._id)) || 0)).toFixed(2))
    }));

    res.json(enriched);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/suppliers', requirePurchaseRole('Admin', 'Management', 'Accounts', 'Store', 'Sales'), async (req, res) => {
  try {
    const payload = {
      ...req.body,
      partyType: req.body.partyType || 'Supplier',
      balanceType: 'To Pay',
      supplierCode: req.body.supplierCode || `SUP-${Date.now().toString(36).slice(-5).toUpperCase()}`
    };
    const supplier = await Customer.create(payload);
    await logPurchaseAudit('SUPPLIER_CREATED', `Created supplier ${supplier.name} (${supplier.supplierCode})`, req);
    res.status(201).json(supplier);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/suppliers/:id', async (req, res) => {
  try {
    const supplier = await Customer.findById(req.params.id).lean();
    if (!supplier) return res.status(404).json({ error: 'Supplier not found' });
    res.json(supplier);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/suppliers/:id', requirePurchaseRole('Admin', 'Management', 'Accounts', 'Store'), async (req, res) => {
  try {
    const updated = await Customer.findByIdAndUpdate(
      req.params.id,
      { ...req.body, partyType: req.body.partyType || 'Supplier' },
      { new: true }
    );
    if (!updated) return res.status(404).json({ error: 'Supplier not found' });
    await logPurchaseAudit('SUPPLIER_UPDATED', `Updated supplier ${updated.name}`, req);
    res.json(updated);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/suppliers/:id', requirePurchaseRole('Admin', 'Management'), async (req, res) => {
  try {
    const archived = await Customer.findByIdAndUpdate(req.params.id, { status: 'Inactive' }, { new: true });
    if (!archived) return res.status(404).json({ error: 'Supplier not found' });
    await logPurchaseAudit('SUPPLIER_ARCHIVED', `Archived supplier ${archived.name}`, req);
    res.json({ message: 'Supplier archived', supplier: archived });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/suppliers/:id/ledger', async (req, res) => {
  try {
    const supplier = await Customer.findById(req.params.id).lean();
    if (!supplier) return res.status(404).json({ error: 'Supplier not found' });

    const [bills, payments, debitNotes] = await Promise.all([
      PurchaseInvoice.find({ supplierId: req.params.id, status: 'Posted' }).lean(),
      Payment.find({ customerId: req.params.id, paymentDirection: 'OUT' }).lean(),
      PurchaseDebitNote.find({ supplierId: req.params.id, status: 'Posted' }).lean()
    ]);

    const entries = [];
    if (Number(supplier.openingBalance || 0) > 0) {
      entries.push({
        date: supplier.createdAt,
        docType: 'Opening Balance',
        docNo: 'OPENING',
        credit: supplier.balanceType === 'To Pay' ? Number(supplier.openingBalance) : 0,
        debit: supplier.balanceType === 'To Collect' ? Number(supplier.openingBalance) : 0
      });
    }
    bills.forEach(b => entries.push({
      date: b.invoiceDate || b.createdAt,
      docType: 'Purchase Invoice',
      docNo: b.billNumber,
      ref: b.vendorInvoiceNo,
      credit: Number(b.grandTotal || 0),
      debit: 0
    }));
    payments.forEach(p => entries.push({
      date: p.paymentDate || p.createdAt,
      docType: 'Supplier Payment',
      docNo: p.paymentNumber,
      ref: p.paymentMode,
      credit: 0,
      debit: Number(p.amountPaid || p.amountReceived || 0)
    }));
    debitNotes.forEach(dn => entries.push({
      date: dn.noteDate || dn.createdAt,
      docType: 'Debit Note',
      docNo: dn.debitNoteNumber,
      ref: dn.reason,
      credit: 0,
      debit: Number(dn.totalAmount || 0)
    }));

    entries.sort((a, b) => new Date(a.date) - new Date(b.date));
    let runningBalance = 0;
    const ledger = entries.map(e => {
      runningBalance = Number((runningBalance + e.credit - e.debit).toFixed(2));
      return { ...e, runningPayable: runningBalance };
    });

    res.json({ supplier, closingPayable: runningBalance, ledger });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/suppliers/:id/transactions', async (req, res) => {
  try {
    const [orders, grns, invoices, returns, debitNotes, payments] = await Promise.all([
      PurchaseOrder.find({ supplierId: req.params.id }).sort({ createdAt: -1 }).lean(),
      GoodsReceipt.find({ supplierId: req.params.id }).sort({ createdAt: -1 }).lean(),
      PurchaseInvoice.find({ supplierId: req.params.id }).sort({ createdAt: -1 }).lean(),
      PurchaseReturn.find({ supplierId: req.params.id }).sort({ createdAt: -1 }).lean(),
      PurchaseDebitNote.find({ supplierId: req.params.id }).sort({ createdAt: -1 }).lean(),
      Payment.find({ customerId: req.params.id, paymentDirection: 'OUT' }).sort({ createdAt: -1 }).lean()
    ]);
    res.json({ orders, grns, invoices, returns, debitNotes, payments });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════
// 2. PURCHASE DASHBOARD & PROCUREMENT RECOMMENDATIONS
// ══════════════════════════════════════════════════════════════════
router.get('/dashboard', async (req, res) => {
  try {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    const [orders, grns, invoices, returns] = await Promise.all([
      PurchaseOrder.find().lean(),
      GoodsReceipt.find().lean(),
      PurchaseInvoice.find({ status: 'Posted' }).lean(),
      PurchaseReturn.find({ status: 'Posted' }).lean()
    ]);

    const todayPurchase = invoices
      .filter(i => new Date(i.invoiceDate || i.createdAt) >= startOfToday)
      .reduce((s, i) => s + Number(i.grandTotal || 0), 0);

    const monthlyPurchase = invoices
      .filter(i => new Date(i.invoiceDate || i.createdAt) >= startOfMonth)
      .reduce((s, i) => s + Number(i.grandTotal || 0), 0);

    const totalPurchaseValue = invoices.reduce((s, i) => s + Number(i.grandTotal || 0), 0);
    const totalPayables = invoices.reduce((s, i) => {
      return s + Math.max(0, Number(i.grandTotal || 0) - Number(i.amountPaid || 0) - Number(i.debitNoteApplied || 0));
    }, 0);
    const overduePayables = invoices
      .filter(i => i.dueDate && new Date(i.dueDate) < now && i.paymentStatus !== 'Paid')
      .reduce((s, i) => s + Math.max(0, Number(i.grandTotal || 0) - Number(i.amountPaid || 0) - Number(i.debitNoteApplied || 0)), 0);

    const pendingPOs = orders.filter(o => !['Fully Received', 'Closed', 'Cancelled'].includes(o.status)).length;
    const pendingGRNs = grns.filter(g => !g.stockPosted && g.status !== 'Cancelled').length;
    const pendingInvoices = invoices.filter(i => i.paymentStatus !== 'Paid').length;
    const totalReturnsValue = returns.reduce((s, r) => s + Number(r.grandTotal || 0), 0);

    res.json({
      todayPurchase: Number(todayPurchase.toFixed(2)),
      monthlyPurchase: Number(monthlyPurchase.toFixed(2)),
      totalPurchaseValue: Number(totalPurchaseValue.toFixed(2)),
      pendingPOs,
      pendingGRNs,
      pendingInvoices,
      totalPayables: Number(totalPayables.toFixed(2)),
      overduePayables: Number(overduePayables.toFixed(2)),
      totalReturnsValue: Number(totalReturnsValue.toFixed(2))
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/recommendations/low-stock', async (req, res) => {
  try {
    const items = await Item.find({ isActive: true, trackInventory: true, minStockLevel: { $gt: 0 } }).lean();
    const balances = await InventoryItemBalance.find().lean();
    const availByItem = new Map();
    for (const b of balances) {
      const k = String(b.itemId);
      availByItem.set(k, (availByItem.get(k) || 0) + Number(b.availableQty || 0));
    }

    const recommendations = items
      .map(it => {
        const availableQty = availByItem.get(String(it._id)) || 0;
        const suggestedQty = Math.max(0, Number(it.minStockLevel) - availableQty);
        return {
          itemId: it._id,
          sku: it.sku,
          itemName: it.name,
          unit: it.baseUnit,
          minStockLevel: it.minStockLevel,
          availableQty,
          suggestedQty,
          purchasePrice: it.purchasePrice
        };
      })
      .filter(r => r.suggestedQty > 0);

    res.json(recommendations);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════
// 3. PURCHASE REQUISITIONS (PR)
// ══════════════════════════════════════════════════════════════════
router.get('/requisitions', async (req, res) => {
  try {
    const list = await PurchaseRequisition.find()
      .populate('warehouseId', 'code name')
      .sort({ createdAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/requisitions', async (req, res) => {
  try {
    const whId = req.body.warehouseId || (await ensureDefaultWarehouse())._id;
    const pr = await PurchaseRequisition.create({
      ...req.body,
      prNumber: req.body.prNumber || genDocNo('PR'),
      warehouseId: whId
    });
    await logPurchaseAudit('PR_CREATED', `Created PR ${pr.prNumber}`, req);
    res.status(201).json(pr);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/requisitions/:id/approve', requirePurchaseRole('Admin', 'Management', 'Production', 'Store'), async (req, res) => {
  try {
    const pr = await PurchaseRequisition.findByIdAndUpdate(
      req.params.id,
      { status: 'Approved', approvedBy: req.user?.name || req.body?.approvedBy || 'Manager', approvedAt: new Date() },
      { new: true }
    );
    if (!pr) return res.status(404).json({ error: 'Requisition not found' });
    await logPurchaseAudit('PR_APPROVED', `Approved PR ${pr.prNumber}`, req);
    res.json(pr);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/requisitions/:id/reject', requirePurchaseRole('Admin', 'Management'), async (req, res) => {
  try {
    const pr = await PurchaseRequisition.findByIdAndUpdate(
      req.params.id,
      { status: 'Rejected', rejectionReason: req.body?.reason || 'Rejected' },
      { new: true }
    );
    if (!pr) return res.status(404).json({ error: 'Requisition not found' });
    await logPurchaseAudit('PR_REJECTED', `Rejected PR ${pr.prNumber}`, req);
    res.json(pr);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/requisitions/:id/convert-to-po', async (req, res) => {
  try {
    const pr = await PurchaseRequisition.findById(req.params.id);
    if (!pr) return res.status(404).json({ error: 'Requisition not found' });
    if (pr.status === 'Rejected') return res.status(400).json({ error: 'Rejected requisition cannot be converted' });

    const { supplierId, supplierName, items: overrideItems } = req.body;
    if (!supplierId) return res.status(400).json({ error: 'supplierId is required to create PO' });

    const sourceItems = Array.isArray(overrideItems) && overrideItems.length > 0
      ? overrideItems
      : pr.items.map(i => ({
          itemId: i.itemId,
          sku: i.sku,
          description: i.itemName,
          unit: i.unit,
          orderedQty: Math.max(0, Number(i.requestedQty) - Number(i.convertedQty || 0)),
          rate: 0,
          taxRate: 18
        })).filter(i => i.orderedQty > 0);

    if (!sourceItems.length) return res.status(400).json({ error: 'No remaining quantity to convert' });

    const calc = calculatePurchaseLines(sourceItems, false);
    const po = await PurchaseOrder.create({
      poNumber: genDocNo('PO'),
      supplierId,
      supplierName: supplierName || '',
      warehouseId: pr.warehouseId || (await ensureDefaultWarehouse())._id,
      requisitionId: pr._id,
      ...calc,
      status: 'Draft'
    });

    pr.items.forEach(pi => {
      const matched = sourceItems.find(si => String(si.itemId) === String(pi.itemId));
      if (matched) pi.convertedQty = Number(pi.convertedQty || 0) + Number(matched.orderedQty || 0);
    });
    const allConverted = pr.items.every(pi => pi.convertedQty >= pi.requestedQty);
    pr.status = allConverted ? 'Converted to Purchase Order' : 'Partially Converted';
    await pr.save();

    await logPurchaseAudit('PR_CONVERTED_TO_PO', `Converted PR ${pr.prNumber} to PO ${po.poNumber}`, req);
    res.status(201).json(po);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════
// 4. PURCHASE ORDERS (PO)
// ══════════════════════════════════════════════════════════════════
router.get('/orders', async (req, res) => {
  try {
    const list = await PurchaseOrder.find()
      .populate('supplierId', 'name company phone gstin')
      .populate('warehouseId', 'code name')
      .sort({ createdAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/orders', async (req, res) => {
  try {
    const { supplierId, warehouseId, items, isInterState, additionalCharges = 0, extraDiscount = 0, overallTaxRate = 0, ...rest } = req.body;
    if (!supplierId) return res.status(400).json({ error: 'supplierId is required' });
    const supplier = await Customer.findById(supplierId).lean();
    const whId = warehouseId || (await ensureDefaultWarehouse())._id;
    const calc = calculatePurchaseLines(items, Boolean(isInterState), additionalCharges, { overallTaxRate, extraDiscount });

    const po = await PurchaseOrder.create({
      ...rest,
      poNumber: req.body.poNumber || genDocNo('PO'),
      supplierId,
      supplierName: supplier?.name || req.body.supplierName || '',
      warehouseId: whId,
      ...calc
    });
    await logPurchaseAudit('PO_CREATED', `Created PO ${po.poNumber} for ${po.supplierName}`, req);
    res.status(201).json(po);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/orders/:id', async (req, res) => {
  try {
    const result = await deletePurchaseOrder(req.params.id, req.user?.name || 'System');
    await logPurchaseAudit('PO_DELETED', `Deleted PO ${result.deletedPoNumber} and related records`, req);
    res.json({ message: `Deleted Purchase Order ${result.deletedPoNumber}`, ...result });
  } catch (err) {
    res.status(err.message === 'Purchase Order not found' ? 404 : 400).json({ error: err.message });
  }
});

router.get('/orders/:id', async (req, res) => {
  try {
    const po = await PurchaseOrder.findById(req.params.id)
      .populate('supplierId', 'name company phone gstin billingAddress')
      .populate('warehouseId', 'code name')
      .lean();
    if (!po) return res.status(404).json({ error: 'PO not found' });
    res.json(po);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/orders/:id/pending-items', async (req, res) => {
  try {
    const po = await PurchaseOrder.findById(req.params.id).lean();
    if (!po) return res.status(404).json({ error: 'PO not found' });
    const pending = po.items.map(i => ({
      ...i,
      pendingQty: computePendingPoQty(i.orderedQty, i.receivedQty)
    })).filter(i => i.pendingQty > 0);
    res.json(pending);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put('/orders/:id', async (req, res) => {
  try {
    const existing = await PurchaseOrder.findById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'PO not found' });
    if (['Cancelled', 'Closed'].includes(existing.status)) {
      return res.status(400).json({ error: `Cannot edit a ${existing.status} Purchase Order` });
    }
    const { additionalCharges = 0, extraDiscount = 0, overallTaxRate = 0, supplierId } = req.body;
    if (supplierId && String(supplierId) !== String(existing.supplierId)) {
      const sup = await Customer.findById(supplierId).lean();
      if (sup) existing.supplierName = sup.name;
    }
    const calc = calculatePurchaseLines(
      req.body.items || existing.items,
      Boolean(req.body.isInterState),
      additionalCharges,
      { overallTaxRate, extraDiscount }
    );
    Object.assign(existing, req.body, calc);
    await existing.save();
    await logPurchaseAudit('PO_UPDATED', `Updated PO ${existing.poNumber}`, req);
    res.json(existing);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/orders/:id/approve', requirePurchaseRole('Admin', 'Management', 'Store'), async (req, res) => {
  try {
    const po = await PurchaseOrder.findByIdAndUpdate(
      req.params.id,
      { status: 'Approved', approvedBy: req.user?.name || 'Manager', approvedAt: new Date() },
      { new: true }
    );
    if (!po) return res.status(404).json({ error: 'PO not found' });
    await logPurchaseAudit('PO_APPROVED', `Approved PO ${po.poNumber}`, req);
    res.json(po);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/orders/:id/cancel', async (req, res) => {
  try {
    const po = await PurchaseOrder.findById(req.params.id);
    if (!po) return res.status(404).json({ error: 'PO not found' });
    if (po.receiptStatus !== 'Pending') {
      return res.status(400).json({ error: 'Cannot cancel a PO that already has Goods Receipts' });
    }
    po.status = 'Cancelled';
    await po.save();
    await logPurchaseAudit('PO_CANCELLED', `Cancelled PO ${po.poNumber}`, req);
    res.json(po);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════
// 5. GOODS RECEIPT NOTES (GRN)
// ══════════════════════════════════════════════════════════════════
router.get('/grn', async (req, res) => {
  try {
    const list = await GoodsReceipt.find()
      .populate('supplierId', 'name company')
      .populate('purchaseOrderId', 'poNumber')
      .populate('warehouseId', 'code name')
      .sort({ createdAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/grn', async (req, res) => {
  try {
    const { supplierId, purchaseOrderId, warehouseId, items, autoPost = true, ...rest } = req.body;
    const whId = warehouseId || (await ensureDefaultWarehouse())._id;
    const supplier = supplierId ? await Customer.findById(supplierId).lean() : null;

    const grn = await GoodsReceipt.create({
      ...rest,
      grnNumber: req.body.grnNumber || genDocNo('GRN'),
      supplierId,
      supplierName: supplier?.name || req.body.supplierName || '',
      purchaseOrderId: purchaseOrderId || undefined,
      warehouseId: whId,
      items
    });

    if (autoPost) {
      await postGoodsReceipt(grn._id, req.user?.name || 'System');
    }

    const finalDoc = await GoodsReceipt.findById(grn._id).lean();
    await logPurchaseAudit('GRN_CREATED', `Created GRN ${grn.grnNumber} (autoPost=${autoPost})`, req);
    res.status(201).json(finalDoc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/grn/:id/post', requirePurchaseRole('Admin', 'Management', 'Store'), async (req, res) => {
  try {
    const posted = await postGoodsReceipt(req.params.id, req.user?.name || 'System');
    await logPurchaseAudit('GRN_POSTED', `Posted GRN ${posted.grnNumber} to Inventory`, req);
    res.json(posted);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════
// 6. PURCHASE INVOICES (SUPPLIER BILLS)
// ══════════════════════════════════════════════════════════════════
router.get('/invoices', async (req, res) => {
  try {
    const list = await PurchaseInvoice.find()
      .populate('supplierId', 'name company gstin')
      .populate('warehouseId', 'code name')
      .populate('grnId', 'grnNumber')
      .populate('purchaseOrderId', 'poNumber')
      .sort({ createdAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/invoices', async (req, res) => {
  try {
    const { supplierId, vendorInvoiceNo, warehouseId, items, isInterState, otherCharges = 0, autoPost = true, ...rest } = req.body;
    if (!supplierId || !vendorInvoiceNo) {
      return res.status(400).json({ error: 'supplierId and vendorInvoiceNo are required' });
    }

    const dup = await PurchaseInvoice.findOne({ supplierId, vendorInvoiceNo: vendorInvoiceNo.trim(), status: { $ne: 'Cancelled' } });
    if (dup) {
      return res.status(409).json({ error: `Duplicate supplier invoice number "${vendorInvoiceNo}" for this supplier` });
    }

    const supplier = await Customer.findById(supplierId).lean();
    const whId = warehouseId || (await ensureDefaultWarehouse())._id;
    let resolvedPoId = rest.purchaseOrderId || undefined;
    if (!resolvedPoId && rest.grnId) {
      const linkedGrn = await GoodsReceipt.findById(rest.grnId).select('purchaseOrderId').lean();
      if (linkedGrn?.purchaseOrderId) resolvedPoId = linkedGrn.purchaseOrderId;
    }
    const calc = calculatePurchaseLines(items, Boolean(isInterState), otherCharges);

    const inv = await PurchaseInvoice.create({
      ...rest,
      purchaseOrderId: resolvedPoId,
      billNumber: req.body.billNumber || genDocNo('PBILL'),
      vendorInvoiceNo: vendorInvoiceNo.trim(),
      supplierId,
      supplierName: supplier?.name || '',
      supplierGstin: supplier?.gstin || '',
      warehouseId: whId,
      otherCharges: Number(otherCharges || 0),
      ...calc
    });

    if (autoPost) {
      await postPurchaseInvoice(inv._id, req.user?.name || 'System');
    }

    const finalDoc = await PurchaseInvoice.findById(inv._id).lean();
    await logPurchaseAudit('PURCHASE_INVOICE_CREATED', `Recorded Bill ${inv.billNumber} (${vendorInvoiceNo})`, req);
    res.status(201).json(finalDoc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/invoices/:id/post', requirePurchaseRole('Admin', 'Management', 'Accounts'), async (req, res) => {
  try {
    const posted = await postPurchaseInvoice(req.params.id, req.user?.name || 'System');
    await logPurchaseAudit('PURCHASE_INVOICE_POSTED', `Posted Bill ${posted.billNumber}`, req);
    res.json(posted);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.delete('/invoices/:id', async (req, res) => {
  try {
    const result = await deletePurchaseInvoice(req.params.id, req.user?.name || 'System');
    await logPurchaseAudit('PURCHASE_INVOICE_DELETED', `Deleted Bill ${result.deletedBillNumber} (stockReversed=${result.stockReversed})`, req);
    res.json({ message: `Purchase Bill ${result.deletedBillNumber} and related records deleted`, ...result });
  } catch (err) {
    res.status(err.message === 'Purchase Invoice not found' ? 404 : 400).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════
// 7. PURCHASE RETURNS & DEBIT NOTES
// ══════════════════════════════════════════════════════════════════
router.get('/returns', async (req, res) => {
  try {
    const list = await PurchaseReturn.find()
      .populate('supplierId', 'name')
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
    const { supplierId, warehouseId, items, autoPost = true, ...rest } = req.body;
    const supplier = await Customer.findById(supplierId).lean();
    const whId = warehouseId || (await ensureDefaultWarehouse())._id;

    let subtotal = 0;
    let taxTotal = 0;
    const enrichedItems = items.map(i => {
      const sub = Number((Number(i.returnQty) * Number(i.rate || 0)).toFixed(2));
      const tax = Number(((sub * Number(i.taxRate ?? 18)) / 100).toFixed(2));
      subtotal += sub;
      taxTotal += tax;
      return { ...i, taxAmount: tax, lineTotal: Number((sub + tax).toFixed(2)) };
    });

    const ret = await PurchaseReturn.create({
      ...rest,
      returnNumber: req.body.returnNumber || genDocNo('PRET'),
      supplierId,
      supplierName: supplier?.name || '',
      warehouseId: whId,
      items: enrichedItems,
      subtotal: Number(subtotal.toFixed(2)),
      taxTotal: Number(taxTotal.toFixed(2)),
      grandTotal: Number((subtotal + taxTotal).toFixed(2))
    });

    if (autoPost) {
      await postPurchaseReturn(ret._id, req.user?.name || 'System');
    }

    const finalDoc = await PurchaseReturn.findById(ret._id).lean();
    await logPurchaseAudit('PURCHASE_RETURN_CREATED', `Created Return ${ret.returnNumber}`, req);
    res.status(201).json(finalDoc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/debit-notes', async (req, res) => {
  try {
    const list = await PurchaseDebitNote.find()
      .populate('supplierId', 'name')
      .populate('purchaseInvoiceId', 'billNumber vendorInvoiceNo')
      .sort({ createdAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/debit-notes', async (req, res) => {
  try {
    const { supplierId, purchaseInvoiceId, totalAmount, reason, autoPost = true } = req.body;
    const supplier = await Customer.findById(supplierId).lean();
    const dn = await PurchaseDebitNote.create({
      ...req.body,
      debitNoteNumber: req.body.debitNoteNumber || genDocNo('DN'),
      supplierId,
      supplierName: supplier?.name || '',
      totalAmount: Number(totalAmount),
      reason: reason || 'Supplier Financial Adjustment',
      status: autoPost ? 'Posted' : 'Draft'
    });

    if (autoPost && purchaseInvoiceId) {
      const inv = await PurchaseInvoice.findById(purchaseInvoiceId);
      if (inv) {
        inv.debitNoteApplied = Number((Number(inv.debitNoteApplied || 0) + Number(totalAmount)).toFixed(2));
        const netPayable = Math.max(0, Number(inv.grandTotal || 0) - inv.debitNoteApplied);
        inv.paymentStatus = inv.amountPaid >= netPayable ? 'Paid' : (inv.amountPaid > 0 ? 'Partially Paid' : 'Unpaid');
        await inv.save();
        dn.appliedAmount = Number(totalAmount);
        await dn.save();
      }
    }

    await logPurchaseAudit('DEBIT_NOTE_CREATED', `Created Debit Note ${dn.debitNoteNumber}`, req);
    res.status(201).json(dn);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════
// 8. SUPPLIER PAYMENTS (Integrates with existing Accounts Payment & AccountTransaction)
// ══════════════════════════════════════════════════════════════════
router.get('/payments', async (req, res) => {
  try {
    const list = await Payment.find({ paymentDirection: 'OUT' }).sort({ createdAt: -1 }).lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/payments', requirePurchaseRole('Admin', 'Management', 'Accounts'), async (req, res) => {
  try {
    const pmt = await recordSupplierPayment(req.body, req.user?.name || 'System');
    await logPurchaseAudit('SUPPLIER_PAYMENT_RECORDED', `Recorded ${pmt.paymentNumber} of ₹${pmt.amountPaid} to ${pmt.partyName}`, req);
    res.status(201).json(pmt);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/payments/:id', async (req, res) => {
  try {
    const pmt = await Payment.findOne({ _id: req.params.id, paymentDirection: 'OUT' }).lean();
    if (!pmt) return res.status(404).json({ error: 'Supplier payment not found' });
    res.json(pmt);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/payments/:id', async (req, res) => {
  try {
    const result = await deleteSupplierPayment(req.params.id);
    await logPurchaseAudit('SUPPLIER_PAYMENT_DELETED', `Deleted supplier payment ${result.deletedPaymentNumber}`, req);
    res.json({ message: `Deleted payment ${result.deletedPaymentNumber}`, ...result });
  } catch (err) {
    res.status(err.message === 'Supplier payment not found' ? 404 : 400).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════
// 9. PURCHASE REPORTS (Ageing & Price History)
// ══════════════════════════════════════════════════════════════════
router.get('/reports/supplier-ageing', async (req, res) => {
  try {
    const now = new Date();
    const invoices = await PurchaseInvoice.find({ status: 'Posted', paymentStatus: { $ne: 'Paid' } })
      .populate('supplierId', 'name supplierCode')
      .lean();

    const bySupplier = new Map();
    for (const inv of invoices) {
      const sid = String(inv.supplierId?._id || inv.supplierId);
      const out = Math.max(0, Number(inv.grandTotal || 0) - Number(inv.amountPaid || 0) - Number(inv.debitNoteApplied || 0));
      if (out <= 0) continue;

      const refDate = new Date(inv.dueDate || inv.invoiceDate || inv.createdAt);
      const days = Math.max(0, Math.floor((now - refDate) / 86400000));

      if (!bySupplier.has(sid)) {
        bySupplier.set(sid, {
          supplierId: sid,
          supplierName: inv.supplierId?.name || inv.supplierName,
          bucket0_30: 0,
          bucket31_60: 0,
          bucket61_90: 0,
          bucket90Plus: 0,
          totalOutstanding: 0
        });
      }
      const row = bySupplier.get(sid);
      if (days <= 30) row.bucket0_30 += out;
      else if (days <= 60) row.bucket31_60 += out;
      else if (days <= 90) row.bucket61_90 += out;
      else row.bucket90Plus += out;
      row.totalOutstanding += out;
    }

    res.json(Array.from(bySupplier.values()));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/reports/price-history', async (req, res) => {
  try {
    const invoices = await PurchaseInvoice.find({ status: 'Posted' })
      .populate('supplierId', 'name')
      .sort({ invoiceDate: -1 })
      .limit(200)
      .lean();

    const history = [];
    for (const inv of invoices) {
      for (const item of inv.items || []) {
        history.push({
          date: inv.invoiceDate || inv.createdAt,
          billNumber: inv.billNumber,
          supplierName: inv.supplierId?.name || inv.supplierName,
          itemId: item.itemId,
          sku: item.sku,
          description: item.description,
          qty: item.qty,
          rate: item.rate
        });
      }
    }
    res.json(history);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/reports/summary', async (req, res) => {
  try {
    const invoices = await PurchaseInvoice.find({ status: 'Posted' }).populate('supplierId', 'name').lean();
    const bySupplier = new Map();
    for (const inv of invoices) {
      const k = String(inv.supplierId?._id || inv.supplierId);
      const cur = bySupplier.get(k) || { supplierName: inv.supplierId?.name || inv.supplierName, billCount: 0, totalAmount: 0 };
      cur.billCount += 1;
      cur.totalAmount = Number((cur.totalAmount + Number(inv.grandTotal || 0)).toFixed(2));
      bySupplier.set(k, cur);
    }
    res.json({
      totalBills: invoices.length,
      totalSpend: Number(invoices.reduce((s, i) => s + Number(i.grandTotal || 0), 0).toFixed(2)),
      supplierBreakdown: Array.from(bySupplier.values()).sort((a, b) => b.totalAmount - a.totalAmount)
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

