import express from 'express';
import Item from '../item-master/models/Item.js';
import InventoryItemBalance from '../inventory/models/InventoryItemBalance.js';
import Invoice from '../accounts/models/Invoice.js';
import POSSession from './models/POSSession.js';
import { ensureDefaultWarehouse } from '../inventory/stockService.js';
import { createAndPostSalesInvoice } from '../sales/services/salesBillingService.js';

const router = express.Router();
const genNo = (prefix) => `${prefix}-${Date.now().toString(36).toUpperCase()}`;

// ── POS Product Catalogue with Available Stock ──
router.get('/products', async (req, res) => {
  try {
    const { search, warehouseId } = req.query;
    const filter = { isActive: true };
    if (search && search.trim()) {
      const rx = new RegExp(search.trim(), 'i');
      filter.$or = [{ name: rx }, { sku: rx }, { barcodes: rx }];
    }

    const items = await Item.find(filter).sort({ name: 1 }).limit(100).lean();
    const balFilter = warehouseId ? { warehouseId } : {};
    const balances = await InventoryItemBalance.find(balFilter).lean();

    const availMap = new Map();
    for (const b of balances) {
      const k = String(b.itemId);
      availMap.set(k, (availMap.get(k) || 0) + Number(b.availableQty || 0));
    }

    const products = items.map(it => ({
      ...it,
      availableQty: Number((availMap.get(String(it._id)) || 0).toFixed(4))
    }));
    res.json(products);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/products/barcode/:code', async (req, res) => {
  try {
    const code = req.params.code?.trim();
    const item = await Item.findOne({ $or: [{ barcodes: code }, { sku: code }], isActive: true }).lean();
    if (!item) return res.status(404).json({ error: 'No product matches barcode/SKU' });
    const balances = await InventoryItemBalance.find({ itemId: item._id }).lean();
    const availableQty = balances.reduce((s, b) => s + Number(b.availableQty || 0), 0);
    res.json({ ...item, availableQty });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POS Session Management ──
router.get('/sessions/current', async (req, res) => {
  try {
    const session = await POSSession.findOne({ status: 'Open' })
      .populate('warehouseId', 'code name')
      .sort({ openedAt: -1 })
      .lean();
    res.json(session || null);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/sessions/open', async (req, res) => {
  try {
    const existing = await POSSession.findOne({ status: 'Open' });
    if (existing) return res.status(400).json({ error: `Session ${existing.sessionNumber} is already open` });

    const whId = req.body.warehouseId || (await ensureDefaultWarehouse())._id;
    const openingCash = Number(req.body.openingCash || 0);
    const session = await POSSession.create({
      sessionNumber: genNo('POS-SES'),
      terminalName: req.body.terminalName || 'Counter-1',
      warehouseId: whId,
      openedBy: req.body.openedBy || 'Cashier',
      openingCash,
      expectedCash: openingCash,
      status: 'Open'
    });
    res.status(201).json(session);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/sessions/:id/close', async (req, res) => {
  try {
    const session = await POSSession.findById(req.params.id);
    if (!session) return res.status(404).json({ error: 'POS Session not found' });
    if (session.status === 'Closed') return res.status(400).json({ error: 'Session already closed' });

    const actualCash = Number(req.body.actualCash ?? session.expectedCash);
    session.actualCash = actualCash;
    session.cashDifference = Number((actualCash - Number(session.expectedCash || 0)).toFixed(2));
    session.closedBy = req.body.closedBy || 'Cashier';
    session.closedAt = new Date();
    session.status = 'Closed';
    session.notes = req.body.notes || '';
    await session.save();
    res.json(session);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ── POS Checkout (Uses Common Sales Invoice + Inventory + Accounts Service) ──
router.post('/checkout', async (req, res) => {
  try {
    const {
      warehouseId,
      customerId,
      customerName,
      items,
      paymentMethod = 'Cash',
      amountReceived,
      isCreditSale = false,
      idempotencyKey = '',
      posSessionId
    } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'Cart is empty' });
    }

    const session = posSessionId
      ? await POSSession.findById(posSessionId)
      : await POSSession.findOne({ status: 'Open' });

    const whId = warehouseId || session?.warehouseId || (await ensureDefaultWarehouse())._id;

    // Validate stock availability before checkout for tracked items
    for (const line of items) {
      const itemDoc = await Item.findById(line.itemId).lean();
      if (itemDoc && itemDoc.trackInventory) {
        const bal = await InventoryItemBalance.findOne({ itemId: line.itemId, warehouseId: whId }).lean();
        const avail = Number(bal?.availableQty || 0);
        if (avail < Number(line.qty || 0)) {
          return res.status(400).json({ error: `Insufficient stock for "${itemDoc.name}". Available: ${avail}` });
        }
      }
    }

    const paid = isCreditSale ? Number(amountReceived || 0) : Number(amountReceived ?? 999999999);
    const inv = await createAndPostSalesInvoice({
      invoiceType: 'POS_INVOICE',
      customerId,
      customerName: customerName || 'Walk-in Customer',
      warehouseId: whId,
      posSessionId: session?._id,
      items,
      amountReceived: paid,
      paymentMethod,
      deductStock: true,
      idempotencyKey
    }, 'POS Cashier');

    // Update POS Session cash/digital totals
    if (session && session.status === 'Open') {
      const collected = Number(inv.amountReceived || 0);
      session.totalSalesCount += 1;
      session.totalSalesAmount = Number((session.totalSalesAmount + Number(inv.amount || 0)).toFixed(2));
      if ((paymentMethod || '').toLowerCase() === 'cash') {
        session.expectedCash = Number((session.expectedCash + collected).toFixed(2));
      } else {
        session.digitalSalesTotal = Number((session.digitalSalesTotal + collected).toFixed(2));
      }
      if (inv.amount > collected) {
        session.creditSalesTotal = Number((session.creditSalesTotal + (inv.amount - collected)).toFixed(2));
      }
      await session.save();
    }

    res.status(201).json(inv);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/transactions', async (req, res) => {
  try {
    const list = await Invoice.find({ invoiceType: 'POS_INVOICE' }).sort({ createdAt: -1 }).limit(100).lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

export default router;

