import ManufacturingProductionLink from '../models/ManufacturingProductionLink.js';
import ProductionMaterialRequirement from '../models/ProductionMaterialRequirement.js';
import MaterialIssue from '../models/MaterialIssue.js';
import ProductionConsumption from '../models/ProductionConsumption.js';
import MaterialReturn from '../models/MaterialReturn.js';
import FinishedGoodsReceipt from '../models/FinishedGoodsReceipt.js';
import ProductionScrap from '../models/ProductionScrap.js';
import ProductionCostSheet from '../models/ProductionCostSheet.js';
import ProductionCard from '../../production/models/ProductionCard.js';
import BomItemMapping from '../../item-master/models/BomItemMapping.js';
import Item from '../../item-master/models/Item.js';
import InventoryItemBalance from '../../inventory/models/InventoryItemBalance.js';
import StockReservation from '../../inventory/models/StockReservation.js';
import PurchaseRequisition from '../../purchases/models/PurchaseRequisition.js';
import {
  computeShortageQty,
  ensureDefaultWarehouse,
  recordStockMovement,
  releaseReservation,
  reserveStock
} from '../../inventory/stockService.js';

export function computeMaterialShortage(requiredQty, availableQty, existingReservedQty = 0) {
  return Number(Math.max(0, Number(requiredQty || 0) - Number(availableQty || 0) - Number(existingReservedQty || 0)).toFixed(4));
}

export function computeEligibleMaterialReturnQty(issuedQty, consumedQty, alreadyReturnedQty) {
  return Number(Math.max(0, Number(issuedQty || 0) - Number(consumedQty || 0) - Number(alreadyReturnedQty || 0)).toFixed(4));
}

export function computeProductionCostMetrics({
  plannedMaterialCost = 0,
  actualMaterialCost = 0,
  returnedMaterialValue = 0,
  scrapValue = 0,
  acceptedFinishedGoodsQty = 0
}) {
  const variance = Number((Number(actualMaterialCost) - Number(plannedMaterialCost)).toFixed(2));
  const unitCost = Number(acceptedFinishedGoodsQty) > 0
    ? Number((Number(actualMaterialCost) / Number(acceptedFinishedGoodsQty)).toFixed(2))
    : 0;
  return {
    plannedMaterialCost: Number(Number(plannedMaterialCost).toFixed(2)),
    actualMaterialCost: Number(Number(actualMaterialCost).toFixed(2)),
    returnedMaterialValue: Number(Number(returnedMaterialValue).toFixed(2)),
    scrapValue: Number(Number(scrapValue).toFixed(2)),
    materialVariance: variance,
    acceptedFinishedGoodsQty: Number(acceptedFinishedGoodsQty),
    unitMaterialCost: unitCost
  };
}

const genNo = (prefix) => `${prefix}-${Date.now().toString(36).toUpperCase()}`;

export async function ensureProductionOrderFromCard(cardId, overrides = {}) {
  let link = await ManufacturingProductionLink.findOne({ productionCardId: cardId });
  if (link) return link;

  const card = await ProductionCard.findById(cardId).lean();
  if (!card) throw new Error('Production Card not found');

  const wh = overrides.warehouseId ? { _id: overrides.warehouseId } : await ensureDefaultWarehouse();
  link = await ManufacturingProductionLink.create({
    productionOrderNo: overrides.productionOrderNo || genNo('MFG'),
    productionCardId: card._id,
    orderNo: card.orderNo || card.productionCardNo || String(card._id).slice(-6).toUpperCase(),
    customerName: card.customerName || 'Customer',
    templateName: card.templateName || 'Configured Product',
    productionQty: Number(card.qty || 1),
    warehouseId: wh._id,
    priority: card.priority || 'Normal',
    plannedStartDate: card.productionDate || card.createdAt,
    status: 'Material Pending',
    ...overrides
  });
  return link;
}

export async function syncProductionMaterialRequirements(productionOrderId) {
  const poLink = await ManufacturingProductionLink.findById(productionOrderId);
  if (!poLink) throw new Error('Manufacturing Production Order not found');

  const card = await ProductionCard.findById(poLink.productionCardId).lean();
  if (!card) throw new Error('Linked Production Card not found');

  // Collect BOM lines from root totalBomConsumption or measurements.groups
  let rawBom = Array.isArray(card.totalBomConsumption) && card.totalBomConsumption.length > 0
    ? card.totalBomConsumption
    : [];
  if (rawBom.length === 0 && Array.isArray(card.measurements?.groups)) {
    rawBom = card.measurements.groups.flatMap(g => g.totalBomConsumption || []);
  }

  const mappings = await BomItemMapping.find().populate('itemId').lean();
  const mappingByName = new Map(mappings.map(m => [m.materialName.toLowerCase().trim(), m]));

  // Merge duplicate BOM material lines by name
  const aggregated = new Map();
  for (const b of rawBom) {
    const matName = String(b.materialName || '').trim();
    if (!matName) continue;
    const prev = aggregated.get(matName.toLowerCase()) || {
      materialName: matName,
      category: b.category || 'Profiles',
      unit: b.unit || 'Nos',
      qty: 0
    };
    prev.qty = Number((prev.qty + Number(b.qty || 0)).toFixed(4));
    aggregated.set(matName.toLowerCase(), prev);
  }

  const synced = [];
  for (const entry of aggregated.values()) {
    const mapping = mappingByName.get(entry.materialName.toLowerCase());
    const convFactor = mapping ? Number(mapping.unitConversionFactor || 1) : 1;
    const normalizedQty = Number((entry.qty * convFactor).toFixed(4));

    const existingReq = await ProductionMaterialRequirement.findOne({
      productionOrderId: poLink._id,
      bomMaterialName: entry.materialName
    });

    const payload = {
      productionOrderId: poLink._id,
      productionCardId: poLink.productionCardId,
      itemId: mapping?.itemId?._id || undefined,
      bomMaterialName: entry.materialName,
      bomCategory: entry.category,
      bomQty: entry.qty,
      unit: mapping?.itemId?.baseUnit || entry.unit,
      conversionFactor: convFactor,
      normalizedRequiredQty: normalizedQty,
      warehouseId: poLink.warehouseId,
      mapped: Boolean(mapping?.itemId)
    };

    if (existingReq) {
      Object.assign(existingReq, payload);
      if (!existingReq.mapped) existingReq.status = 'Unmapped';
      await existingReq.save();
      synced.push(existingReq);
    } else {
      const created = await ProductionMaterialRequirement.create({
        ...payload,
        status: payload.mapped ? 'Shortage' : 'Unmapped'
      });
      synced.push(created);
    }
  }

  await recalculateProductionReadiness(poLink._id);
  return synced;
}

export async function getMaterialAvailability(productionOrderId) {
  const reqs = await ProductionMaterialRequirement.find({ productionOrderId })
    .populate('itemId', 'sku name baseUnit purchasePrice')
    .populate('warehouseId', 'code name')
    .lean();

  const rows = [];
  for (const r of reqs) {
    let onHandQty = 0;
    let totalReservedQty = 0;
    let availableQty = 0;

    if (r.itemId?._id) {
      const balFilter = { itemId: r.itemId._id };
      if (r.warehouseId?._id) balFilter.warehouseId = r.warehouseId._id;
      const balances = await InventoryItemBalance.find(balFilter).lean();
      onHandQty = balances.reduce((s, b) => s + Number(b.onHandQty || 0), 0);
      totalReservedQty = balances.reduce((s, b) => s + Number(b.reservedQty || 0), 0);
      availableQty = balances.reduce((s, b) => s + Number(b.availableQty || 0), 0);
    }

    const remainingNeeded = Math.max(0, Number(r.normalizedRequiredQty || 0) - Number(r.issuedQty || 0));
    const shortageQty = computeMaterialShortage(remainingNeeded, availableQty, r.reservedQty);

    rows.push({
      ...r,
      onHandQty: Number(onHandQty.toFixed(4)),
      warehouseReservedQty: Number(totalReservedQty.toFixed(4)),
      availableQty: Number(availableQty.toFixed(4)),
      shortageQty
    });
  }
  return rows;
}

export async function recalculateProductionReadiness(productionOrderId) {
  const poLink = await ManufacturingProductionLink.findById(productionOrderId);
  if (!poLink) return null;
  const reqs = await ProductionMaterialRequirement.find({ productionOrderId });

  if (reqs.length === 0) {
    poLink.materialReadiness = 'Not Synced';
  } else {
    const mappedReqs = reqs.filter(r => r.mapped);
    const allReady = mappedReqs.length > 0 && mappedReqs.every(r =>
      (Number(r.reservedQty || 0) + Number(r.issuedQty || 0)) >= Number(r.normalizedRequiredQty || 0)
    );
    const anyReserved = mappedReqs.some(r => (Number(r.reservedQty || 0) + Number(r.issuedQty || 0)) > 0);

    if (allReady) {
      poLink.materialReadiness = 'Material Ready';
      if (['Draft', 'Material Pending', 'Material Partially Reserved'].includes(poLink.status)) {
        poLink.status = 'Material Ready';
      }
    } else if (anyReserved) {
      poLink.materialReadiness = 'Partially Reserved';
      if (['Draft', 'Material Pending'].includes(poLink.status)) {
        poLink.status = 'Material Partially Reserved';
      }
    } else {
      poLink.materialReadiness = 'Shortage';
      if (poLink.status === 'Draft') poLink.status = 'Material Pending';
    }
  }
  await poLink.save();
  return poLink;
}

export async function reserveProductionMaterials(productionOrderId, warehouseIdOverride) {
  const poLink = await ManufacturingProductionLink.findById(productionOrderId);
  if (!poLink) throw new Error('Production Order not found');
  if (['Cancelled', 'Completed'].includes(poLink.status)) {
    throw new Error(`Cannot reserve materials for ${poLink.status} order`);
  }

  const reqs = await ProductionMaterialRequirement.find({ productionOrderId, mapped: true });
  const results = [];

  for (const r of reqs) {
    const alreadyCovered = Number(r.reservedQty || 0) + Number(r.issuedQty || 0);
    const needed = Number((Number(r.normalizedRequiredQty || 0) - alreadyCovered).toFixed(4));
    if (needed <= 0) continue;

    const whId = warehouseIdOverride || r.warehouseId || poLink.warehouseId;
    const resOut = await reserveStock({
      productionCardId: poLink.productionCardId,
      orderNo: poLink.orderNo,
      itemId: r.itemId,
      warehouseId: whId,
      requiredQty: needed,
      reserveQty: needed
    });

    r.reservedQty = Number((Number(r.reservedQty || 0) + Number(resOut.reservation.reservedQty || 0)).toFixed(4));
    r.reservationId = resOut.reservation._id;
    r.warehouseId = whId;
    r.status = r.reservedQty + r.issuedQty >= r.normalizedRequiredQty ? 'Reserved' : (r.reservedQty > 0 ? 'Partially Reserved' : 'Shortage');
    await r.save();
    results.push(resOut);
  }

  const updatedOrder = await recalculateProductionReadiness(productionOrderId);
  return { order: updatedOrder, reservations: results };
}

export async function releaseProductionReservations(productionOrderId) {
  const poLink = await ManufacturingProductionLink.findById(productionOrderId);
  if (!poLink) throw new Error('Production Order not found');

  const reqs = await ProductionMaterialRequirement.find({ productionOrderId });
  for (const r of reqs) {
    if (r.reservationId) {
      await releaseReservation(r.reservationId);
      r.reservedQty = 0;
      r.reservationId = undefined;
      r.status = r.mapped ? 'Shortage' : 'Unmapped';
      await r.save();
    }
  }
  return recalculateProductionReadiness(productionOrderId);
}

export async function postMaterialIssue(issueId, actor = 'System') {
  const issue = await MaterialIssue.findById(issueId);
  if (!issue) throw new Error('Material Issue not found');
  if (issue.stockPosted) return issue; // Idempotent guard
  if (issue.status === 'Cancelled') throw new Error('Cannot post cancelled Material Issue');

  let totalValue = 0;
  for (const line of issue.items) {
    const qty = Number(line.issuedQty || 0);
    if (qty <= 0) continue;

    // Release matching reservation first so available = onHand - reserved remains consistent
    if (line.reservationId) {
      const resDoc = await StockReservation.findById(line.reservationId);
      if (resDoc && resDoc.status !== 'RELEASED') {
        const bal = await InventoryItemBalance.findOne({ itemId: line.itemId, warehouseId: issue.warehouseId });
        const decRes = Math.min(qty, Math.max(0, Number(resDoc.reservedQty || 0) - Number(resDoc.issuedQty || 0)));
        if (bal && decRes > 0) {
          bal.reservedQty = Math.max(0, Number((Number(bal.reservedQty || 0) - decRes).toFixed(4)));
          await bal.save();
        }
        resDoc.issuedQty = Number((Number(resDoc.issuedQty || 0) + qty).toFixed(4));
        if (resDoc.issuedQty >= resDoc.reservedQty) resDoc.status = 'ISSUED';
        await resDoc.save();
      }
    }

    const moveRes = await recordStockMovement({
      itemId: line.itemId,
      warehouseId: issue.warehouseId,
      movementType: 'PRODUCTION_ISSUE',
      qtyDelta: -qty,
      unitCost: line.unitCostSnapshot || 0,
      referenceType: 'MaterialIssue',
      referenceId: issue._id,
      remarks: `Issue ${issue.issueNumber}`,
      createdBy: actor
    });

    const unitCost = Number(moveRes.movement?.unitCost || line.unitCostSnapshot || 0);
    line.unitCostSnapshot = unitCost;
    line.totalCost = Number((qty * unitCost).toFixed(2));
    totalValue += line.totalCost;

    // Update requirement issuedQty
    const reqDoc = await ProductionMaterialRequirement.findOne({
      productionOrderId: issue.productionOrderId,
      itemId: line.itemId
    });
    if (reqDoc) {
      reqDoc.issuedQty = Number((Number(reqDoc.issuedQty || 0) + qty).toFixed(4));
      reqDoc.reservedQty = Math.max(0, Number((Number(reqDoc.reservedQty || 0) - qty).toFixed(4)));
      reqDoc.status = 'Issued';
      await reqDoc.save();
    }
  }

  issue.totalIssueValue = Number(totalValue.toFixed(2));
  issue.stockPosted = true;
  issue.postedAt = new Date();
  issue.status = 'Posted';
  await issue.save();

  // Move order into In Production if ready
  const poLink = await ManufacturingProductionLink.findById(issue.productionOrderId);
  if (poLink && ['Material Ready', 'Material Partially Reserved', 'Material Pending'].includes(poLink.status)) {
    poLink.status = 'In Production';
    if (!poLink.actualStartDate) poLink.actualStartDate = new Date();
    await poLink.save();
  }

  return issue;
}

export async function postProductionConsumption(consumptionId, actor = 'System') {
  const cons = await ProductionConsumption.findById(consumptionId);
  if (!cons) throw new Error('Consumption record not found');
  if (cons.costPosted) return cons;

  // Rule: Do NOT deduct warehouse stock a second time after MaterialIssue!
  let totalVal = 0;
  for (const line of cons.items) {
    const qty = Number(line.consumedQty || 0);
    const item = await Item.findById(line.itemId).lean();
    const cost = Number(line.unitCostSnapshot || item?.purchasePrice || 0);
    line.unitCostSnapshot = cost;
    line.totalConsumedCost = Number((qty * cost).toFixed(2));
    line.varianceQty = Number((qty - Number(line.issuedQty || 0)).toFixed(4));
    totalVal += line.totalConsumedCost;

    await ProductionMaterialRequirement.findOneAndUpdate(
      { productionOrderId: cons.productionOrderId, itemId: line.itemId },
      { $inc: { consumedQty: qty } }
    );
  }

  cons.totalConsumedValue = Number(totalVal.toFixed(2));
  cons.costPosted = true;
  cons.status = 'Posted';
  cons.approvedBy = actor;
  await cons.save();

  await recalculateCostSheet(cons.productionOrderId);
  return cons;
}

export async function postMaterialReturn(returnId, actor = 'System') {
  const ret = await MaterialReturn.findById(returnId);
  if (!ret) throw new Error('Material Return not found');
  if (ret.stockPosted) return ret;

  for (const line of ret.items) {
    const eligible = computeEligibleMaterialReturnQty(
      line.issuedQty,
      line.consumedQty,
      line.alreadyReturnedQty
    );
    if (Number(line.currentReturnQty) > eligible) {
      throw new Error(`Return qty (${line.currentReturnQty}) exceeds unconsumed issued qty (${eligible}) for ${line.itemName}`);
    }

    // Only Good condition material returns to usable warehouse stock
    if (line.condition === 'Good') {
      await recordStockMovement({
        itemId: line.itemId,
        warehouseId: ret.warehouseId,
        movementType: 'MATERIAL_RETURN',
        qtyDelta: Number(line.currentReturnQty),
        unitCost: Number(line.unitCostSnapshot || 0),
        referenceType: 'MaterialReturn',
        referenceId: ret._id,
        remarks: `Material Return ${ret.returnNumber}`,
        createdBy: actor
      });
    }

    await ProductionMaterialRequirement.findOneAndUpdate(
      { productionOrderId: ret.productionOrderId, itemId: line.itemId },
      { $inc: { returnedQty: Number(line.currentReturnQty) } }
    );
  }

  ret.stockPosted = true;
  ret.postedAt = new Date();
  ret.status = 'Posted';
  ret.approvedBy = actor;
  await ret.save();

  await recalculateCostSheet(ret.productionOrderId);
  return ret;
}

export async function postFinishedGoodsReceipt(fgrId, actor = 'System') {
  const fgr = await FinishedGoodsReceipt.findById(fgrId);
  if (!fgr) throw new Error('Finished Goods Receipt not found');
  if (fgr.stockPosted) return fgr;

  const accepted = Number(fgr.acceptedQty || 0);
  if (accepted > 0) {
    await recordStockMovement({
      itemId: fgr.finishedGoodsItemId,
      warehouseId: fgr.warehouseId,
      movementType: 'FG_RECEIPT',
      qtyDelta: accepted,
      unitCost: Number(fgr.unitCost || 0),
      referenceType: 'FinishedGoodsReceipt',
      referenceId: fgr._id,
      remarks: `FG Receipt ${fgr.receiptNumber}`,
      createdBy: actor
    });
  }

  fgr.stockPosted = true;
  fgr.postedAt = new Date();
  fgr.status = 'Posted';
  fgr.approvedBy = actor;
  await fgr.save();

  const poLink = await ManufacturingProductionLink.findById(fgr.productionOrderId);
  if (poLink) {
    const allReceipts = await FinishedGoodsReceipt.find({ productionOrderId: poLink._id, stockPosted: true }).lean();
    const totalAccepted = allReceipts.reduce((s, r) => s + Number(r.acceptedQty || 0), 0);
    if (totalAccepted >= Number(poLink.productionQty || 1)) {
      poLink.status = 'Completed';
      poLink.actualCompletionDate = new Date();
    } else if (totalAccepted > 0) {
      poLink.status = 'Partially Completed';
    }
    await poLink.save();
  }

  await recalculateCostSheet(fgr.productionOrderId);
  return fgr;
}

export async function recalculateCostSheet(productionOrderId) {
  const [reqs, consumptions, returns, scraps, fgReceipts] = await Promise.all([
    ProductionMaterialRequirement.find({ productionOrderId }).populate('itemId', 'purchasePrice').lean(),
    ProductionConsumption.find({ productionOrderId, costPosted: true }).lean(),
    MaterialReturn.find({ productionOrderId, stockPosted: true }).lean(),
    ProductionScrap.find({ productionOrderId }).lean(),
    FinishedGoodsReceipt.find({ productionOrderId, stockPosted: true }).lean()
  ]);

  const plannedMaterialCost = reqs.reduce((s, r) => {
    const unitPrice = Number(r.itemId?.purchasePrice || 0);
    return s + Number(r.normalizedRequiredQty || 0) * unitPrice;
  }, 0);

  const actualMaterialCost = consumptions.reduce((s, c) => s + Number(c.totalConsumedValue || 0), 0);
  const returnedMaterialValue = returns.reduce((s, ret) =>
    s + (ret.items || []).reduce((ls, it) => ls + Number(it.currentReturnQty || 0) * Number(it.unitCostSnapshot || 0), 0),
  0);
  const scrapValue = scraps.reduce((s, sc) => s + Number(sc.estimatedValue || 0), 0);
  const acceptedFinishedGoodsQty = fgReceipts.reduce((s, fg) => s + Number(fg.acceptedQty || 0), 0);

  const metrics = computeProductionCostMetrics({
    plannedMaterialCost,
    actualMaterialCost,
    returnedMaterialValue,
    scrapValue,
    acceptedFinishedGoodsQty
  });

  const sheet = await ProductionCostSheet.findOneAndUpdate(
    { productionOrderId },
    { productionOrderId, ...metrics, calculatedAt: new Date() },
    { new: true, upsert: true }
  );

  return sheet;
}

export async function createPurchaseRequisitionFromShortages(productionOrderId, actor = 'System') {
  const poLink = await ManufacturingProductionLink.findById(productionOrderId);
  if (!poLink) throw new Error('Production Order not found');

  const availability = await getMaterialAvailability(productionOrderId);
  const shortages = availability.filter(a => a.mapped && a.shortageQty > 0);
  if (shortages.length === 0) {
    throw new Error('No mapped material shortages found for this production order');
  }

  const pr = await PurchaseRequisition.create({
    prNumber: genNo('PR'),
    requestedBy: actor,
    department: 'Production',
    warehouseId: poLink.warehouseId,
    referenceType: 'BOM',
    referenceId: poLink.productionOrderNo,
    items: shortages.map(s => ({
      itemId: s.itemId._id,
      sku: s.itemId.sku,
      itemName: s.itemId.name,
      unit: s.itemId.baseUnit,
      requestedQty: s.shortageQty,
      remarks: `Shortage for ${poLink.productionOrderNo} (${poLink.orderNo})`
    })),
    remarks: `Auto-generated from BOM shortages for ${poLink.productionOrderNo}`,
    status: 'Submitted'
  });

  poLink.linkedPurchaseRequisitionIds = [...(poLink.linkedPurchaseRequisitionIds || []), pr._id];
  await poLink.save();
  return pr;
}

