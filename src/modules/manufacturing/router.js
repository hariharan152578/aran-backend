import express from 'express';
import ManufacturingProductionLink from './models/ManufacturingProductionLink.js';
import ProductionMaterialRequirement from './models/ProductionMaterialRequirement.js';
import MaterialIssue from './models/MaterialIssue.js';
import ProductionConsumption from './models/ProductionConsumption.js';
import MaterialReturn from './models/MaterialReturn.js';
import FinishedGoodsReceipt from './models/FinishedGoodsReceipt.js';
import ProductionScrap from './models/ProductionScrap.js';
import ProductionCostSheet from './models/ProductionCostSheet.js';
import ProductionCard from '../production/models/ProductionCard.js';
import InventoryItemBalance from '../inventory/models/InventoryItemBalance.js';
import { attachManufacturingUser, requireManufacturingRole, logManufacturingAudit } from './middleware/manufacturingAuth.js';
import {
  createPurchaseRequisitionFromShortages,
  ensureProductionOrderFromCard,
  getMaterialAvailability,
  postFinishedGoodsReceipt,
  postMaterialIssue,
  postMaterialReturn,
  postProductionConsumption,
  recalculateCostSheet,
  releaseProductionReservations,
  reserveProductionMaterials,
  syncProductionMaterialRequirements
} from './services/manufacturingService.js';
import { ensureDefaultWarehouse } from '../inventory/stockService.js';

const router = express.Router();
router.use(attachManufacturingUser);

const genNo = (prefix) => `${prefix}-${Date.now().toString(36).toUpperCase()}`;

// ══════════════════════════════════════════════════════════════════
// 1. MANUFACTURING DASHBOARD
// ══════════════════════════════════════════════════════════════════
router.get('/dashboard', async (req, res) => {
  try {
    const [orders, issues, consumptions, scraps, fgReceipts, reqs] = await Promise.all([
      ManufacturingProductionLink.find().lean(),
      MaterialIssue.find({ stockPosted: true }).lean(),
      ProductionConsumption.find({ costPosted: true }).lean(),
      ProductionScrap.find().lean(),
      FinishedGoodsReceipt.find({ stockPosted: true }).lean(),
      ProductionMaterialRequirement.find({ mapped: true }).lean()
    ]);

    const totalOrders = orders.length;
    const pendingMaterial = orders.filter(o => ['Draft', 'Material Pending', 'Material Partially Reserved'].includes(o.status)).length;
    const materialReady = orders.filter(o => o.status === 'Material Ready').length;
    const inProgress = orders.filter(o => o.status === 'In Production').length;
    const completed = orders.filter(o => o.status === 'Completed').length;

    const totalIssuedValue = issues.reduce((s, i) => s + Number(i.totalIssueValue || 0), 0);
    const totalConsumedValue = consumptions.reduce((s, c) => s + Number(c.totalConsumedValue || 0), 0);
    const totalScrapValue = scraps.reduce((s, sc) => s + Number(sc.estimatedValue || 0), 0);
    const totalAcceptedFg = fgReceipts.reduce((s, f) => s + Number(f.acceptedQty || 0), 0);
    const shortageItems = reqs.filter(r => r.status === 'Shortage').length;

    res.json({
      totalOrders,
      pendingMaterial,
      materialReady,
      inProgress,
      completed,
      totalIssuedValue: Number(totalIssuedValue.toFixed(2)),
      totalConsumedValue: Number(totalConsumedValue.toFixed(2)),
      totalScrapValue: Number(totalScrapValue.toFixed(2)),
      totalAcceptedFg,
      shortageItems
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════
// 2. PRODUCTION ORDERS (Linked to Existing ProductionCards)
// ══════════════════════════════════════════════════════════════════
router.get('/production-orders', async (req, res) => {
  try {
    const [links, cards] = await Promise.all([
      ManufacturingProductionLink.find()
        .populate('warehouseId', 'code name')
        .populate('finishedGoodsItemId', 'sku name baseUnit')
        .sort({ createdAt: -1 })
        .lean(),
      ProductionCard.find().sort({ createdAt: -1 }).limit(100).lean()
    ]);

    res.json({ productionOrders: links, availableCards: cards });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/production-orders', async (req, res) => {
  try {
    const { productionCardId, ...overrides } = req.body;
    if (!productionCardId) return res.status(400).json({ error: 'productionCardId is required' });
    const link = await ensureProductionOrderFromCard(productionCardId, overrides);
    await syncProductionMaterialRequirements(link._id);
    await logManufacturingAudit('MFG_ORDER_CREATED', `Linked ProductionCard ${productionCardId} -> ${link.productionOrderNo}`, req);
    res.status(201).json(link);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/production-orders/:id', async (req, res) => {
  try {
    const order = await ManufacturingProductionLink.findById(req.params.id)
      .populate('warehouseId', 'code name')
      .populate('finishedGoodsItemId', 'sku name baseUnit')
      .populate('linkedPurchaseRequisitionIds', 'prNumber status')
      .lean();
    if (!order) return res.status(404).json({ error: 'Production Order not found' });
    res.json(order);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/production-orders/:id/start', requireManufacturingRole('Admin', 'Management', 'Production'), async (req, res) => {
  try {
    const order = await ManufacturingProductionLink.findById(req.params.id);
    if (!order) return res.status(404).json({ error: 'Production Order not found' });
    if (order.materialReadiness !== 'Material Ready' && !order.partialExceptionApproved && !req.body?.forceStart) {
      return res.status(400).json({ error: 'Materials are not fully ready. Reserve materials or approve partial production exception first.' });
    }
    order.status = 'In Production';
    order.actualStartDate = order.actualStartDate || new Date();
    await order.save();
    await logManufacturingAudit('MFG_ORDER_STARTED', `Started ${order.productionOrderNo}`, req);
    res.json(order);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/production-orders/:id/hold', async (req, res) => {
  try {
    const order = await ManufacturingProductionLink.findByIdAndUpdate(req.params.id, { status: 'On Hold' }, { new: true });
    if (!order) return res.status(404).json({ error: 'Production Order not found' });
    res.json(order);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/production-orders/:id/cancel', requireManufacturingRole('Admin', 'Management', 'Production'), async (req, res) => {
  try {
    await releaseProductionReservations(req.params.id);
    const order = await ManufacturingProductionLink.findByIdAndUpdate(req.params.id, { status: 'Cancelled' }, { new: true });
    await logManufacturingAudit('MFG_ORDER_CANCELLED', `Cancelled ${order?.productionOrderNo} and released reservations`, req);
    res.json(order);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════
// 3. MATERIAL REQUIREMENTS, AVAILABILITY & RESERVATIONS
// ══════════════════════════════════════════════════════════════════
router.post('/production-orders/:id/material-requirements/sync', async (req, res) => {
  try {
    const reqs = await syncProductionMaterialRequirements(req.params.id);
    res.json(reqs);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/production-orders/:id/material-availability', async (req, res) => {
  try {
    const rows = await getMaterialAvailability(req.params.id);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/production-orders/:id/reserve-materials', requireManufacturingRole('Admin', 'Management', 'Production', 'Store'), async (req, res) => {
  try {
    const out = await reserveProductionMaterials(req.params.id, req.body?.warehouseId);
    await logManufacturingAudit('MFG_MATERIALS_RESERVED', `Reserved materials for order ${req.params.id}`, req);
    res.json(out);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/production-orders/:id/release-reservations', async (req, res) => {
  try {
    const order = await releaseProductionReservations(req.params.id);
    await logManufacturingAudit('MFG_RESERVATIONS_RELEASED', `Released reservations for order ${req.params.id}`, req);
    res.json(order);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════
// 4. MATERIAL ISSUE NOTES (MIN)
// ══════════════════════════════════════════════════════════════════
router.get('/material-issues', async (req, res) => {
  try {
    const list = await MaterialIssue.find()
      .populate('productionOrderId', 'productionOrderNo orderNo customerName')
      .populate('warehouseId', 'code name')
      .sort({ createdAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/material-issues', requireManufacturingRole('Admin', 'Management', 'Store', 'Production'), async (req, res) => {
  try {
    const { productionOrderId, warehouseId, items, autoPost = true, remarks = '' } = req.body;
    const poLink = await ManufacturingProductionLink.findById(productionOrderId);
    if (!poLink) return res.status(404).json({ error: 'Production Order not found' });

    const whId = warehouseId || poLink.warehouseId || (await ensureDefaultWarehouse())._id;
    const issue = await MaterialIssue.create({
      issueNumber: genNo('MIN'),
      productionOrderId: poLink._id,
      productionCardId: poLink.productionCardId,
      warehouseId: whId,
      issuedBy: req.user?.name || 'Store',
      items,
      remarks
    });

    if (autoPost) {
      await postMaterialIssue(issue._id, req.user?.name || 'Store');
    }

    const finalDoc = await MaterialIssue.findById(issue._id).lean();
    await logManufacturingAudit('MATERIAL_ISSUE_CREATED', `Created ${issue.issueNumber}`, req);
    res.status(201).json(finalDoc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.post('/material-issues/:id/post', async (req, res) => {
  try {
    const doc = await postMaterialIssue(req.params.id, req.user?.name || 'Store');
    await logManufacturingAudit('MATERIAL_ISSUE_POSTED', `Posted ${doc.issueNumber}`, req);
    res.json(doc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════
// 5. CONSUMPTION, MATERIAL RETURNS, FINISHED GOODS & SCRAP
// ══════════════════════════════════════════════════════════════════
router.get('/consumption', async (req, res) => {
  try {
    const list = await ProductionConsumption.find()
      .populate('productionOrderId', 'productionOrderNo orderNo')
      .sort({ createdAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/consumption', async (req, res) => {
  try {
    const { productionOrderId, materialIssueId, items, autoPost = true, remarks = '' } = req.body;
    const poLink = await ManufacturingProductionLink.findById(productionOrderId);
    if (!poLink) return res.status(404).json({ error: 'Production Order not found' });

    const cons = await ProductionConsumption.create({
      consumptionNumber: genNo('CONS'),
      productionOrderId: poLink._id,
      materialIssueId: materialIssueId || undefined,
      productionCardId: poLink.productionCardId,
      recordedBy: req.user?.name || 'Operator',
      items,
      remarks
    });

    if (autoPost) {
      await postProductionConsumption(cons._id, req.user?.name || 'Supervisor');
    }

    const finalDoc = await ProductionConsumption.findById(cons._id).lean();
    await logManufacturingAudit('CONSUMPTION_POSTED', `Recorded ${cons.consumptionNumber}`, req);
    res.status(201).json(finalDoc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/material-returns', async (req, res) => {
  try {
    const list = await MaterialReturn.find()
      .populate('productionOrderId', 'productionOrderNo orderNo')
      .populate('warehouseId', 'code name')
      .sort({ createdAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/material-returns', async (req, res) => {
  try {
    const { productionOrderId, warehouseId, items, autoPost = true, remarks = '' } = req.body;
    const poLink = await ManufacturingProductionLink.findById(productionOrderId);
    if (!poLink) return res.status(404).json({ error: 'Production Order not found' });

    const whId = warehouseId || poLink.warehouseId || (await ensureDefaultWarehouse())._id;
    const ret = await MaterialReturn.create({
      returnNumber: genNo('MRET'),
      productionOrderId: poLink._id,
      warehouseId: whId,
      returnedBy: req.user?.name || 'Operator',
      items,
      remarks
    });

    if (autoPost) {
      await postMaterialReturn(ret._id, req.user?.name || 'Store');
    }

    const finalDoc = await MaterialReturn.findById(ret._id).lean();
    await logManufacturingAudit('MATERIAL_RETURN_POSTED', `Posted ${ret.returnNumber}`, req);
    res.status(201).json(finalDoc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/finished-goods-receipts', async (req, res) => {
  try {
    const list = await FinishedGoodsReceipt.find()
      .populate('productionOrderId', 'productionOrderNo orderNo customerName')
      .populate('finishedGoodsItemId', 'sku name baseUnit')
      .populate('warehouseId', 'code name')
      .sort({ createdAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/finished-goods-receipts', async (req, res) => {
  try {
    const { productionOrderId, finishedGoodsItemId, warehouseId, producedQty, acceptedQty, rejectedQty = 0, damagedQty = 0, unitCost = 0, autoPost = true, remarks = '' } = req.body;
    const poLink = await ManufacturingProductionLink.findById(productionOrderId);
    if (!poLink) return res.status(404).json({ error: 'Production Order not found' });

    const whId = warehouseId || poLink.warehouseId || (await ensureDefaultWarehouse())._id;
    const fgr = await FinishedGoodsReceipt.create({
      receiptNumber: genNo('FGR'),
      productionOrderId: poLink._id,
      productionCardId: poLink.productionCardId,
      finishedGoodsItemId,
      warehouseId: whId,
      plannedQty: poLink.productionQty,
      producedQty: Number(producedQty),
      acceptedQty: Number(acceptedQty),
      rejectedQty: Number(rejectedQty),
      damagedQty: Number(damagedQty),
      unitCost: Number(unitCost),
      remarks
    });

    if (autoPost) {
      await postFinishedGoodsReceipt(fgr._id, req.user?.name || 'QC');
    }

    const finalDoc = await FinishedGoodsReceipt.findById(fgr._id).lean();
    await logManufacturingAudit('FG_RECEIPT_POSTED', `Posted ${fgr.receiptNumber} (${acceptedQty} accepted)`, req);
    res.status(201).json(finalDoc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.get('/scrap', async (req, res) => {
  try {
    const list = await ProductionScrap.find()
      .populate('productionOrderId', 'productionOrderNo orderNo')
      .populate('itemId', 'sku name baseUnit')
      .sort({ createdAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/scrap', async (req, res) => {
  try {
    const { productionOrderId, itemId, itemName, scrapQty, scrapCategory, scrapReason, estimatedValue = 0, recoverable = false } = req.body;
    const poLink = await ManufacturingProductionLink.findById(productionOrderId);
    if (!poLink) return res.status(404).json({ error: 'Production Order not found' });

    const scrap = await ProductionScrap.create({
      scrapNumber: genNo('SCRAP'),
      productionOrderId: poLink._id,
      productionCardId: poLink.productionCardId,
      itemId,
      itemName: itemName || '',
      scrapQty: Number(scrapQty),
      scrapCategory: scrapCategory || 'Cutting Waste',
      scrapReason,
      estimatedValue: Number(estimatedValue),
      recoverable: Boolean(recoverable),
      warehouseId: poLink.warehouseId,
      recordedBy: req.user?.name || 'Operator',
      status: 'Approved'
    });

    await recalculateCostSheet(poLink._id);
    await logManufacturingAudit('SCRAP_RECORDED', `Recorded ${scrap.scrapNumber} (${scrap.scrapReason})`, req);
    res.status(201).json(scrap);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// ══════════════════════════════════════════════════════════════════
// 6. COSTING & PROCUREMENT SHORTAGE INTEGRATION
// ══════════════════════════════════════════════════════════════════
router.get('/production-orders/:id/cost-sheet', async (req, res) => {
  try {
    const sheet = await recalculateCostSheet(req.params.id);
    res.json(sheet);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/production-orders/:id/create-purchase-requisition', async (req, res) => {
  try {
    const pr = await createPurchaseRequisitionFromShortages(req.params.id, req.user?.name || 'Production');
    await logManufacturingAudit('MFG_PR_CREATED', `Created Phase 2 PR ${pr.prNumber} from shortages`, req);
    res.status(201).json(pr);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;

