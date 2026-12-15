import express from 'express';
import InventoryItemBalance from './models/InventoryItemBalance.js';
import InventoryMovement from './models/InventoryMovement.js';
import StockAdjustment from './models/StockAdjustment.js';
import StockReservation from './models/StockReservation.js';
import BomItemMapping from '../item-master/models/BomItemMapping.js';
import ProductionCard from '../production/models/ProductionCard.js';
import {
  computeShortageQty,
  ensureDefaultWarehouse,
  recordStockMovement,
  releaseReservation,
  reserveStock
} from './stockService.js';
import { postInventoryAdjustmentJournal } from '../accounting/services/accountingPostingService.js';

const router = express.Router();

// Stock summary across warehouses
router.get('/balances', async (req, res) => {
  try {
    const { warehouseId, itemId } = req.query;
    const filter = {};
    if (warehouseId && warehouseId !== 'All') filter.warehouseId = warehouseId;
    if (itemId) filter.itemId = itemId;

    const balances = await InventoryItemBalance.find(filter)
      .populate('itemId', 'sku name itemType baseUnit minStockLevel purchasePrice salesPrice hsnCode')
      .populate('warehouseId', 'code name type')
      .sort({ updatedAt: -1 })
      .lean();

    res.json(balances);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Immutable stock ledger
router.get('/ledger', async (req, res) => {
  try {
    const { itemId, warehouseId, movementType, limit = 150 } = req.query;
    const filter = {};
    if (itemId) filter.itemId = itemId;
    if (warehouseId && warehouseId !== 'All') filter.warehouseId = warehouseId;
    if (movementType && movementType !== 'All') filter.movementType = movementType;

    const movements = await InventoryMovement.find(filter)
      .populate('itemId', 'sku name baseUnit')
      .populate('warehouseId', 'code name')
      .sort({ createdAt: -1 })
      .limit(Math.min(500, Number(limit) || 150))
      .lean();

    res.json(movements);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Low stock report
router.get('/low-stock', async (req, res) => {
  try {
    const balances = await InventoryItemBalance.find()
      .populate('itemId', 'sku name itemType baseUnit minStockLevel purchasePrice')
      .populate('warehouseId', 'code name')
      .lean();

    const low = balances.filter(b => b.itemId && b.itemId.minStockLevel > 0 && b.availableQty <= b.itemId.minStockLevel);
    res.json(low);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Valuation summary
router.get('/valuation', async (req, res) => {
  try {
    const balances = await InventoryItemBalance.find()
      .populate('itemId', 'sku name itemType baseUnit')
      .populate('warehouseId', 'code name')
      .lean();

    const totalValuation = balances.reduce((s, b) => s + Number(b.totalValue || 0), 0);
    const totalOnHandUnits = balances.reduce((s, b) => s + Number(b.onHandQty || 0), 0);
    res.json({
      totalValuation: Number(totalValuation.toFixed(2)),
      totalOnHandUnits: Number(totalOnHandUnits.toFixed(4)),
      skuWarehouseCount: balances.length,
      breakdown: balances
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Stock adjustments (including Opening Stock entry)
router.get('/adjustments', async (req, res) => {
  try {
    const list = await StockAdjustment.find()
      .populate('warehouseId', 'code name')
      .sort({ createdAt: -1 })
      .limit(100)
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/adjustments', async (req, res) => {
  try {
    const { warehouseId, reason, items, isOpening, createdBy } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'At least one adjustment item is required' });
    }

    const whId = warehouseId || (await ensureDefaultWarehouse())._id;
    const adjustmentNumber = `ADJ-${Date.now().toString(36).toUpperCase()}`;

    const adjustment = await StockAdjustment.create({
      adjustmentNumber,
      warehouseId: whId,
      reason: reason || (isOpening ? 'Opening Stock' : 'Physical Stock Count'),
      items,
      createdBy: createdBy || 'System'
    });

    const results = [];
    for (const line of items) {
      const delta = Number(line.qtyDelta);
      const movementType = isOpening
        ? 'OPENING'
        : delta >= 0
          ? 'ADJUSTMENT_IN'
          : 'ADJUSTMENT_OUT';

      const resMove = await recordStockMovement({
        itemId: line.itemId,
        warehouseId: whId,
        movementType,
        qtyDelta: delta,
        unitCost: line.unitCost || 0,
        referenceType: 'StockAdjustment',
        referenceId: adjustment._id,
        remarks: line.remarks || adjustment.reason,
        createdBy: createdBy || 'System'
      });
      results.push(resMove);
    }

    const totalAdjValue = items.reduce((sum, l) => sum + Number(l.qtyDelta || 0) * Number(l.unitCost || 0), 0);
    if (Math.abs(totalAdjValue) > 0) {
      try {
        await postInventoryAdjustmentJournal(adjustment, totalAdjValue, Boolean(isOpening), createdBy || 'Inventory');
      } catch (glErr) {
        console.warn('GL sync skipped for stock adjustment:', glErr.message);
      }
    }

    res.status(201).json({ adjustment, results });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// BOM-to-Inventory availability & shortage check (bridges existing ProductionCard BOM to Inventory)
router.post('/bom-check', async (req, res) => {
  try {
    const { productionCardId, bomItems: rawBomItems, warehouseId } = req.body;
    let bomItems = Array.isArray(rawBomItems) ? rawBomItems : [];

    if (productionCardId && bomItems.length === 0) {
      const card = await ProductionCard.findById(productionCardId).lean();
      if (!card) return res.status(404).json({ error: 'ProductionCard not found' });
      bomItems = card.totalBomConsumption || [];
    }

    const mappings = await BomItemMapping.find().populate('itemId').lean();
    const mappingByName = new Map(mappings.map(m => [m.materialName.toLowerCase().trim(), m]));

    const report = [];
    for (const b of bomItems) {
      const name = String(b.materialName || '').trim();
      const requiredQty = Number(b.qty || 0);
      const mapping = mappingByName.get(name.toLowerCase());

      if (!mapping || !mapping.itemId) {
        report.push({
          materialName: name,
          category: b.category || '',
          unit: b.unit || '',
          requiredQty,
          mapped: false,
          availableQty: 0,
          shortageQty: requiredQty
        });
        continue;
      }

      const convRequired = Number((requiredQty * Number(mapping.unitConversionFactor || 1)).toFixed(4));
      const balFilter = { itemId: mapping.itemId._id };
      if (warehouseId) balFilter.warehouseId = warehouseId;
      const balances = await InventoryItemBalance.find(balFilter).lean();
      const totalAvailable = balances.reduce((s, row) => s + Number(row.availableQty || 0), 0);

      report.push({
        materialName: name,
        category: b.category || '',
        unit: b.unit || mapping.itemId.baseUnit,
        requiredQty: convRequired,
        mapped: true,
        itemId: mapping.itemId._id,
        sku: mapping.itemId.sku,
        itemName: mapping.itemId.name,
        availableQty: Number(totalAvailable.toFixed(4)),
        shortageQty: computeShortageQty(convRequired, totalAvailable)
      });
    }

    res.json({
      totalComponents: report.length,
      shortageCount: report.filter(r => r.shortageQty > 0).length,
      items: report
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Stock Reservations
router.get('/reservations', async (req, res) => {
  try {
    const list = await StockReservation.find()
      .populate('itemId', 'sku name baseUnit')
      .populate('warehouseId', 'code name')
      .sort({ createdAt: -1 })
      .lean();
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/reservations', async (req, res) => {
  try {
    const result = await reserveStock(req.body);
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.patch('/reservations/:id/release', async (req, res) => {
  try {
    const doc = await releaseReservation(req.params.id);
    if (!doc) return res.status(404).json({ error: 'Reservation not found' });
    res.json(doc);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;

