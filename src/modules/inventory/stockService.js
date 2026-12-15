import InventoryItemBalance from './models/InventoryItemBalance.js';
import InventoryMovement from './models/InventoryMovement.js';
import StockReservation from './models/StockReservation.js';
import Warehouse from '../warehouses/models/Warehouse.js';
import Item from '../item-master/models/Item.js';

export function computeAvailableQty(onHandQty, reservedQty) {
  return Number((Number(onHandQty || 0) - Number(reservedQty || 0)).toFixed(4));
}

export function computeShortageQty(requiredQty, availableQty) {
  return Number(Math.max(0, Number(requiredQty || 0) - Number(availableQty || 0)).toFixed(4));
}

export function computeNewAverageCost(currentOnHand, currentAvgCost, qtyDelta, unitCost) {
  const prevQty = Math.max(0, Number(currentOnHand || 0));
  const prevCost = Math.max(0, Number(currentAvgCost || 0));
  const incomingQty = Number(qtyDelta || 0);
  const incomingCost = Number(unitCost || 0);

  if (incomingQty <= 0 || incomingCost <= 0) {
    return Number(prevCost.toFixed(4));
  }
  const totalQty = prevQty + incomingQty;
  if (totalQty <= 0) return Number(incomingCost.toFixed(4));
  return Number((((prevQty * prevCost) + (incomingQty * incomingCost)) / totalQty).toFixed(4));
}

export async function ensureDefaultWarehouse() {
  let def = await Warehouse.findOne({ isDefault: true, isActive: true });
  if (!def) {
    def = await Warehouse.findOne({ isActive: true });
  }
  if (!def) {
    def = await Warehouse.create({
      code: 'WH-MAIN',
      name: 'Main Factory Store',
      type: 'Raw Material Store',
      isDefault: true,
      isActive: true
    });
  }
  return def;
}

function generateMovementNo() {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `MOV-${ts}-${rand}`;
}

/**
 * Central atomic stock ledger & balance updater.
 * Every stock mutation across Purchases, Adjustments, Transfers, Production, and Sales
 * must pass through this service to preserve ledger-to-balance integrity.
 */
export async function recordStockMovement({
  itemId,
  warehouseId,
  movementType,
  qtyDelta,
  unitCost = 0,
  referenceType = '',
  referenceId = '',
  batchNo = '',
  serialNo = '',
  remarks = '',
  createdBy = 'System',
  allowNegative = false
}) {
  const delta = Number(qtyDelta);
  if (!Number.isFinite(delta) || delta === 0) {
    throw new Error('qtyDelta must be a non-zero number');
  }

  const item = await Item.findById(itemId);
  if (!item) throw new Error('Inventory item not found');
  if (!item.trackInventory) {
    return { skipped: true, reason: 'Item does not track inventory' };
  }

  const targetWarehouseId = warehouseId || (await ensureDefaultWarehouse())._id;

  let balance = await InventoryItemBalance.findOne({ itemId, warehouseId: targetWarehouseId });
  if (!balance) {
    balance = new InventoryItemBalance({
      itemId,
      warehouseId: targetWarehouseId,
      onHandQty: 0,
      reservedQty: 0,
      avgCost: Number(unitCost || item.purchasePrice || 0)
    });
  }

  const nextOnHand = Number((Number(balance.onHandQty || 0) + delta).toFixed(4));
  if (!allowNegative && nextOnHand < 0) {
    throw new Error(`Insufficient stock for "${item.name}". On hand: ${balance.onHandQty}, requested change: ${delta}`);
  }

  const effectiveUnitCost = Number(unitCost || balance.avgCost || item.purchasePrice || 0);
  if (delta > 0 && effectiveUnitCost > 0) {
    balance.avgCost = computeNewAverageCost(balance.onHandQty, balance.avgCost, delta, effectiveUnitCost);
  }

  balance.onHandQty = nextOnHand;
  await balance.save();

  const movement = await InventoryMovement.create({
    movementNo: generateMovementNo(),
    itemId,
    warehouseId: targetWarehouseId,
    movementType,
    qtyDelta: delta,
    balanceAfter: nextOnHand,
    unitCost: effectiveUnitCost,
    totalCost: Number((Math.abs(delta) * effectiveUnitCost).toFixed(2)),
    referenceType,
    referenceId: String(referenceId || ''),
    batchNo,
    serialNo,
    remarks,
    createdBy
  });

  return { balance, movement };
}

export async function reserveStock({
  orderId,
  productionCardId,
  orderNo = '',
  itemId,
  warehouseId,
  requiredQty,
  reserveQty
}) {
  const targetWarehouseId = warehouseId || (await ensureDefaultWarehouse())._id;
  let balance = await InventoryItemBalance.findOne({ itemId, warehouseId: targetWarehouseId });
  if (!balance) {
    balance = await InventoryItemBalance.create({
      itemId,
      warehouseId: targetWarehouseId,
      onHandQty: 0,
      reservedQty: 0,
      avgCost: 0
    });
  }

  const available = computeAvailableQty(balance.onHandQty, balance.reservedQty);
  const toReserve = Math.min(Number(reserveQty ?? requiredQty), Math.max(0, available));

  balance.reservedQty = Number((Number(balance.reservedQty || 0) + toReserve).toFixed(4));
  await balance.save();

  const reservation = await StockReservation.create({
    orderId: orderId || undefined,
    productionCardId: productionCardId || undefined,
    orderNo,
    itemId,
    warehouseId: targetWarehouseId,
    requiredQty: Number(requiredQty),
    reservedQty: toReserve,
    issuedQty: 0,
    status: toReserve >= Number(requiredQty) ? 'OPEN' : 'PARTIAL'
  });

  return { reservation, balance, shortageQty: computeShortageQty(requiredQty, toReserve) };
}

export async function releaseReservation(reservationId) {
  const resDoc = await StockReservation.findById(reservationId);
  if (!resDoc || resDoc.status === 'RELEASED' || resDoc.status === 'ISSUED') {
    return resDoc;
  }

  const remainingReserved = Math.max(0, Number(resDoc.reservedQty || 0) - Number(resDoc.issuedQty || 0));
  if (remainingReserved > 0) {
    const balance = await InventoryItemBalance.findOne({
      itemId: resDoc.itemId,
      warehouseId: resDoc.warehouseId
    });
    if (balance) {
      balance.reservedQty = Math.max(0, Number((Number(balance.reservedQty || 0) - remainingReserved).toFixed(4)));
      await balance.save();
    }
  }

  resDoc.status = 'RELEASED';
  await resDoc.save();
  return resDoc;
}

