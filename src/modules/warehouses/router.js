import express from 'express';
import Warehouse from './models/Warehouse.js';
import StockTransfer from './models/StockTransfer.js';
import InventoryItemBalance from '../inventory/models/InventoryItemBalance.js';
import { ensureDefaultWarehouse, recordStockMovement } from '../inventory/stockService.js';

const router = express.Router();

// List warehouses (auto-creates default Main Factory Store if empty)
router.get('/', async (req, res) => {
  try {
    let warehouses = await Warehouse.find().sort({ isDefault: -1, name: 1 }).lean();
    if (warehouses.length === 0) {
      await ensureDefaultWarehouse();
      warehouses = await Warehouse.find().sort({ isDefault: -1, name: 1 }).lean();
    }
    res.json(warehouses);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/', async (req, res) => {
  try {
    const payload = { ...req.body };
    if (!payload.code) {
      payload.code = `WH-${Date.now().toString(36).toUpperCase()}`;
    }
    if (payload.isDefault) {
      await Warehouse.updateMany({}, { $set: { isDefault: false } });
    }
    const wh = await Warehouse.create(payload);
    res.status(201).json(wh);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const payload = { ...req.body };
    if (payload.isDefault) {
      await Warehouse.updateMany({ _id: { $ne: req.params.id } }, { $set: { isDefault: false } });
    }
    const wh = await Warehouse.findByIdAndUpdate(req.params.id, payload, { new: true });
    if (!wh) return res.status(404).json({ error: 'Warehouse not found' });
    res.json(wh);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Warehouse-wise stock balances
router.get('/:id/stock', async (req, res) => {
  try {
    const balances = await InventoryItemBalance.find({ warehouseId: req.params.id })
      .populate('itemId', 'sku name itemType baseUnit minStockLevel purchasePrice salesPrice')
      .lean();
    res.json(balances);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Inter-godown stock transfers
router.get('/transfers/list', async (req, res) => {
  try {
    const transfers = await StockTransfer.find()
      .populate('fromWarehouseId', 'code name')
      .populate('toWarehouseId', 'code name')
      .sort({ createdAt: -1 })
      .lean();
    res.json(transfers);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/transfers', async (req, res) => {
  try {
    const { fromWarehouseId, toWarehouseId, items, notes, createdBy } = req.body;
    if (!fromWarehouseId || !toWarehouseId || fromWarehouseId === toWarehouseId) {
      return res.status(400).json({ error: 'Valid distinct source and destination warehouses are required' });
    }
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: 'At least one transfer item is required' });
    }

    const transferNumber = `TRF-${Date.now().toString(36).toUpperCase()}`;
    const transfer = await StockTransfer.create({
      transferNumber,
      fromWarehouseId,
      toWarehouseId,
      items,
      notes: notes || '',
      status: 'Completed',
      createdBy: createdBy || 'System'
    });

    for (const line of items) {
      const qty = Number(line.qty);
      await recordStockMovement({
        itemId: line.itemId,
        warehouseId: fromWarehouseId,
        movementType: 'TRANSFER_OUT',
        qtyDelta: -qty,
        unitCost: line.unitCost || 0,
        referenceType: 'StockTransfer',
        referenceId: transfer._id,
        remarks: `Transfer ${transferNumber} out`,
        createdBy: createdBy || 'System'
      });

      await recordStockMovement({
        itemId: line.itemId,
        warehouseId: toWarehouseId,
        movementType: 'TRANSFER_IN',
        qtyDelta: qty,
        unitCost: line.unitCost || 0,
        referenceType: 'StockTransfer',
        referenceId: transfer._id,
        remarks: `Transfer ${transferNumber} in`,
        createdBy: createdBy || 'System'
      });
    }

    res.status(201).json(transfer);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

export default router;

