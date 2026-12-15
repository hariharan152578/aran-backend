import PurchaseOrder from '../models/PurchaseOrder.js';
import PurchaseRequisition from '../models/PurchaseRequisition.js';
import GoodsReceipt from '../models/GoodsReceipt.js';
import PurchaseInvoice from '../models/PurchaseInvoice.js';
import PurchaseReturn from '../models/PurchaseReturn.js';
import PurchaseDebitNote from '../models/PurchaseDebitNote.js';
import Payment from '../../accounts/models/Payment.js';
import Account from '../../accounts/models/Account.js';
import AccountTransaction from '../../accounts/models/AccountTransaction.js';
import Customer from '../../crm/models/Customer.js';
import JournalEntry from '../../accounting/models/JournalEntry.js';
import JournalEntryLine from '../../accounting/models/JournalEntryLine.js';
import GstLedgerEntry from '../../gst/models/GstLedgerEntry.js';
import { recordStockMovement } from '../../inventory/stockService.js';
import {
  postPurchaseInvoiceJournal,
  postSupplierPaymentJournal
} from '../../accounting/services/accountingPostingService.js';
import { recordPurchaseGst } from '../../gst/services/gstComplianceService.js';
import { publishEvent } from '../../automation/services/automationEngine.js';

export function computePendingPoQty(orderedQty, receivedQty) {
  return Number(Math.max(0, Number(orderedQty || 0) - Number(receivedQty || 0)).toFixed(4));
}

export function computeEligibleReturnQty(acceptedQty, previouslyReturnedQty) {
  return Number(Math.max(0, Number(acceptedQty || 0) - Number(previouslyReturnedQty || 0)).toFixed(4));
}

export function calculatePurchaseLines(rawItems = [], isInterState = false, otherCharges = 0, { overallTaxRate = 0, extraDiscount = 0 } = {}) {
  let subtotal = 0;
  let discountTotal = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let igstTotal = 0;

  const items = rawItems.map(line => {
    const qty = Number(line.qty ?? line.orderedQty ?? 0);
    const rate = Number(line.rate || 0);
    const discount = Number(line.discount || 0);
    const taxRate = Number(line.taxRate ?? 18);

    const gross = Number((qty * rate).toFixed(2));
    const taxableValue = Number(Math.max(0, gross - discount).toFixed(2));
    const taxAmount = Number(((taxableValue * taxRate) / 100).toFixed(2));

    let cgst = 0;
    let sgst = 0;
    let igst = 0;
    if (isInterState) {
      igst = taxAmount;
    } else {
      cgst = Number((taxAmount / 2).toFixed(2));
      sgst = Number((taxAmount - cgst).toFixed(2));
    }

    const lineTotal = Number((taxableValue + taxAmount).toFixed(2));

    subtotal += gross;
    discountTotal += discount;
    cgstTotal += cgst;
    sgstTotal += sgst;
    igstTotal += igst;

    return {
      ...line,
      qty,
      orderedQty: line.orderedQty ?? qty,
      rate,
      discount,
      taxableValue,
      taxRate,
      cgst,
      sgst,
      igst,
      taxAmount,
      lineTotal
    };
  });

  const overallRate = Number(overallTaxRate || 0);
  const extraDisc = Number(extraDiscount || 0);
  const overallBase = Math.max(0, subtotal - discountTotal + Number(otherCharges || 0) - extraDisc);
  if (overallRate > 0 && overallBase > 0) {
    const overallTax = Number(((overallBase * overallRate) / 100).toFixed(2));
    if (isInterState) {
      igstTotal += overallTax;
    } else {
      const oc = Number((overallTax / 2).toFixed(2));
      const os = Number((overallTax - oc).toFixed(2));
      cgstTotal += oc;
      sgstTotal += os;
    }
  }

  const taxTotal = Number((cgstTotal + sgstTotal + igstTotal).toFixed(2));
  const rawTotal = Math.max(0, subtotal - discountTotal + taxTotal + Number(otherCharges || 0) - extraDisc);
  const grandTotal = Number(rawTotal.toFixed(2));

  return {
    items,
    subtotal: Number(subtotal.toFixed(2)),
    discountTotal: Number(discountTotal.toFixed(2)),
    cgstTotal: Number(cgstTotal.toFixed(2)),
    sgstTotal: Number(sgstTotal.toFixed(2)),
    igstTotal: Number(igstTotal.toFixed(2)),
    taxTotal,
    grandTotal
  };
}

export function derivePoStatuses(poItems = []) {
  if (!poItems.length) {
    return { receiptStatus: 'Pending', invoiceStatus: 'Pending' };
  }
  const allReceived = poItems.every(it => Number(it.receivedQty || 0) >= Number(it.orderedQty || 0));
  const anyReceived = poItems.some(it => Number(it.receivedQty || 0) > 0);
  const receiptStatus = allReceived ? 'Fully Received' : (anyReceived ? 'Partially Received' : 'Pending');

  const allInvoiced = poItems.every(it => Number(it.invoicedQty || 0) >= Number(it.orderedQty || 0));
  const anyInvoiced = poItems.some(it => Number(it.invoicedQty || 0) > 0);
  const invoiceStatus = allInvoiced ? 'Fully Invoiced' : (anyInvoiced ? 'Partially Invoiced' : 'Pending');

  return { receiptStatus, invoiceStatus };
}

export async function postGoodsReceipt(grnId, actor = 'System') {
  const grn = await GoodsReceipt.findById(grnId);
  if (!grn) throw new Error('Goods Receipt not found');
  if (grn.stockPosted) return grn; // Idempotent guard
  if (grn.status === 'Cancelled') throw new Error('Cannot post a cancelled GRN');

  // Post ONLY acceptedQty to Phase 1 stockService
  for (const line of grn.items) {
    const accepted = Number(line.acceptedQty || 0);
    if (accepted > 0) {
      await recordStockMovement({
        itemId: line.itemId,
        warehouseId: grn.warehouseId,
        movementType: 'PURCHASE_RECEIPT',
        qtyDelta: accepted,
        unitCost: Number(line.unitCost || 0),
        referenceType: 'GRN',
        referenceId: grn._id,
        batchNo: line.batchNo || '',
        serialNo: line.serialNo || '',
        remarks: `GRN ${grn.grnNumber}`,
        createdBy: actor
      });
    }
  }

  // Update linked PurchaseOrder receivedQty
  if (grn.purchaseOrderId) {
    const po = await PurchaseOrder.findById(grn.purchaseOrderId);
    if (po) {
      for (const gLine of grn.items) {
        const poLine = po.items.find(p =>
          (gLine.poItemId && String(p._id) === String(gLine.poItemId)) ||
          String(p.itemId) === String(gLine.itemId)
        );
        if (poLine) {
          poLine.receivedQty = Number((Number(poLine.receivedQty || 0) + Number(gLine.acceptedQty || 0)).toFixed(4));
        }
      }
      const { receiptStatus, invoiceStatus } = derivePoStatuses(po.items);
      po.receiptStatus = receiptStatus;
      po.invoiceStatus = invoiceStatus;
      if (receiptStatus === 'Fully Received') po.status = 'Fully Received';
      else if (receiptStatus === 'Partially Received') po.status = 'Partially Received';
      await po.save();
    }
  }

  const anyRejected = grn.items.some(i => Number(i.rejectedQty || 0) > 0);
  grn.stockPosted = true;
  grn.postedAt = new Date();
  grn.status = anyRejected ? 'Partially Accepted' : 'Posted';
  await grn.save();

  return grn;
}

export async function postPurchaseInvoice(invoiceId, actor = 'System') {
  const inv = await PurchaseInvoice.findById(invoiceId);
  if (!inv) throw new Error('Purchase Invoice not found');
  if (inv.status === 'Posted') return inv; // Idempotent guard
  if (inv.status === 'Cancelled') throw new Error('Cannot post a cancelled Purchase Invoice');

  // Rule 1: If GRN already posted stock, NEVER duplicate stock entries!
  let linkedGrnPosted = false;
  if (inv.grnId) {
    const grn = await GoodsReceipt.findById(inv.grnId);
    if (grn && grn.stockPosted) linkedGrnPosted = true;
  }

  if (!linkedGrnPosted && inv.isDirectPurchase && !inv.stockPosted) {
    for (const line of inv.items) {
      if (Number(line.qty || 0) > 0) {
        await recordStockMovement({
          itemId: line.itemId,
          warehouseId: inv.warehouseId,
          movementType: 'PURCHASE_RECEIPT',
          qtyDelta: Number(line.qty),
          unitCost: Number(line.rate || 0),
          referenceType: 'PurchaseInvoice',
          referenceId: inv._id,
          remarks: `Direct Purchase Bill ${inv.billNumber}`,
          createdBy: actor
        });
      }
    }
    inv.stockPosted = true;
  }

  // Update linked PO invoiced quantities
  if (inv.purchaseOrderId) {
    const po = await PurchaseOrder.findById(inv.purchaseOrderId);
    if (po) {
      for (const iLine of inv.items) {
        const poLine = po.items.find(p => String(p.itemId) === String(iLine.itemId));
        if (poLine) {
          poLine.invoicedQty = Number((Number(poLine.invoicedQty || 0) + Number(iLine.qty || 0)).toFixed(4));
        }
      }
      const { receiptStatus, invoiceStatus } = derivePoStatuses(po.items);
      po.receiptStatus = receiptStatus;
      po.invoiceStatus = invoiceStatus;
      if (invoiceStatus === 'Fully Invoiced') po.status = 'Fully Invoiced';
      else if (invoiceStatus === 'Partially Invoiced' && po.status !== 'Fully Received') {
        po.status = 'Partially Invoiced';
      }
      await po.save();
    }
  }

  inv.status = 'Posted';
  inv.postedAt = new Date();
  await inv.save();
  try { await postPurchaseInvoiceJournal(inv, actor); } catch {}
  try { await recordPurchaseGst(inv); } catch {}
  try {
    await publishEvent({
      eventName: 'purchase.invoice.posted',
      module: 'Purchase',
      entityType: 'PurchaseInvoice',
      entityId: inv._id,
      actor,
      payload: { billNumber: inv.billNumber, grandTotal: inv.grandTotal, supplierName: inv.supplierName },
      idempotencyKey: `EV_PINV_${inv._id}`
    });
  } catch {}
  return inv;
}

export async function postPurchaseReturn(returnId, actor = 'System') {
  const ret = await PurchaseReturn.findById(returnId);
  if (!ret) throw new Error('Purchase Return not found');
  if (ret.stockPosted) return ret;
  if (ret.status === 'Cancelled') throw new Error('Cannot post a cancelled Purchase Return');

  // Validate against eligible accepted/invoiced quantities
  if (ret.grnId) {
    const grn = await GoodsReceipt.findById(ret.grnId);
    if (!grn) throw new Error('Linked GRN not found');
    for (const rLine of ret.items) {
      const gLine = grn.items.find(g => String(g.itemId) === String(rLine.itemId));
      if (!gLine) throw new Error(`Item ${rLine.itemName} not found in linked GRN`);
      const eligible = computeEligibleReturnQty(gLine.acceptedQty, gLine.returnedQty);
      if (Number(rLine.returnQty) > eligible) {
        throw new Error(`Return qty (${rLine.returnQty}) exceeds eligible accepted qty (${eligible}) for ${rLine.itemName}`);
      }
      gLine.returnedQty = Number((Number(gLine.returnedQty || 0) + Number(rLine.returnQty)).toFixed(4));
    }
    await grn.save();
  } else if (ret.purchaseInvoiceId) {
    const inv = await PurchaseInvoice.findById(ret.purchaseInvoiceId);
    if (!inv) throw new Error('Linked Purchase Invoice not found');
    for (const rLine of ret.items) {
      const iLine = inv.items.find(i => String(i.itemId) === String(rLine.itemId));
      if (!iLine) throw new Error(`Item ${rLine.itemName} not found in linked Purchase Invoice`);
      const eligible = computeEligibleReturnQty(iLine.qty, iLine.returnedQty);
      if (Number(rLine.returnQty) > eligible) {
        throw new Error(`Return qty (${rLine.returnQty}) exceeds eligible qty (${eligible}) for ${rLine.itemName}`);
      }
      iLine.returnedQty = Number((Number(iLine.returnedQty || 0) + Number(rLine.returnQty)).toFixed(4));
    }
    await inv.save();
  }

  for (const rLine of ret.items) {
    await recordStockMovement({
      itemId: rLine.itemId,
      warehouseId: ret.warehouseId,
      movementType: 'PURCHASE_RETURN',
      qtyDelta: -Math.abs(Number(rLine.returnQty)),
      unitCost: Number(rLine.rate || 0),
      referenceType: 'PurchaseReturn',
      referenceId: ret._id,
      remarks: `Purchase Return ${ret.returnNumber}: ${ret.reason}`,
      createdBy: actor
    });
  }

  ret.stockPosted = true;
  ret.status = 'Posted';
  await ret.save();
  return ret;
}

export async function recordSupplierPayment({
  supplierId,
  amountPaid,
  paymentDate,
  paymentMode = 'Bank Transfer',
  paidFromAccount,
  paymentNumber: customPaymentNumber,
  settledPurchaseInvoices = [],
  notes = ''
}, actor = 'System') {
  const supplier = await Customer.findById(supplierId);
  if (!supplier) throw new Error('Supplier not found');

  const actualAmount = Number(amountPaid || 0);
  if (actualAmount <= 0) throw new Error('Payment amount must be positive');

  const paymentNumber = (customPaymentNumber && String(customPaymentNumber).trim())
    ? String(customPaymentNumber).trim()
    : `SPMT-${Date.now().toString(36).toUpperCase()}`;
  const allocatedItems = [];

  for (const alloc of settledPurchaseInvoices) {
    const inv = await PurchaseInvoice.findById(alloc.purchaseInvoiceId);
    if (!inv) continue;
    const allocAmt = Number(alloc.amountPaid || 0);
    if (allocAmt <= 0) continue;

    inv.amountPaid = Number((Number(inv.amountPaid || 0) + allocAmt).toFixed(2));
    const netPayable = Math.max(0, Number(inv.grandTotal || 0) - Number(inv.debitNoteApplied || 0));
    inv.paymentStatus = inv.amountPaid >= netPayable ? 'Paid' : 'Partially Paid';
    await inv.save();

    allocatedItems.push({
      purchaseInvoiceId: inv._id,
      billNumber: inv.billNumber,
      vendorInvoiceNo: inv.vendorInvoiceNo,
      invoiceAmount: inv.grandTotal,
      amountPaid: allocAmt,
      discount: Number(alloc.discount || 0),
      date: inv.invoiceDate,
      dueDate: inv.dueDate
    });
  }

  const paymentDoc = await Payment.create({
    paymentNumber,
    receiptNumber: paymentNumber,
    paymentDirection: 'OUT',
    partyName: supplier.name,
    customerId: supplier._id,
    settledPurchaseInvoices: allocatedItems,
    totalAmountSettled: allocatedItems.reduce((s, a) => s + a.amountPaid, 0),
    amountReceived: actualAmount,
    amountPaid: actualAmount,
    paymentDate: paymentDate ? new Date(paymentDate) : new Date(),
    paymentMethod: paymentMode,
    paymentMode,
    paymentReceivedIn: paidFromAccount || '',
    notes: notes || `Supplier Payment to ${supplier.name}`
  });

  // Update AccountTransaction if matching Account exists
  let account = null;
  if (paidFromAccount) {
    account = await Account.findOne({ $or: [{ _id: paidFromAccount.match?.(/^[0-9a-fA-F]{24}$/) ? paidFromAccount : null }, { name: paidFromAccount }] });
  }
  if (!account) {
    account = await Account.findOne({ isDefault: true }) || await Account.findOne();
  }

  if (account) {
    const prevTxns = await AccountTransaction.find({ accountId: account._id }).sort({ createdAt: -1 }).limit(1);
    const currentBal = prevTxns.length > 0 ? Number(prevTxns[0].balanceAfter || 0) : Number(account.openingBalance || 0);
    const nextBal = Number((currentBal - actualAmount).toFixed(2));

    await AccountTransaction.create({
      accountId: account._id,
      accountName: account.name,
      date: paymentDoc.paymentDate,
      type: 'Payment Out',
      txnNo: paymentNumber,
      partyName: supplier.name,
      mode: paymentMode,
      paidAmount: actualAmount,
      receivedAmount: 0,
      balanceAfter: nextBal,
      remarks: notes || `Supplier Payment (${paymentNumber})`,
      referencePaymentId: paymentDoc._id
    });
  }
  try { await postSupplierPaymentJournal(paymentDoc, actor); } catch {}

  return paymentDoc;
}

async function deleteJournalsForSource(sourceDocumentType, sourceDocumentId) {
  const journals = await JournalEntry.find({
    sourceDocumentType,
    sourceDocumentId: String(sourceDocumentId)
  }).select('_id').lean();
  if (journals.length > 0) {
    const jIds = journals.map(j => j._id);
    await JournalEntryLine.deleteMany({ journalEntryId: { $in: jIds } });
    await JournalEntry.deleteMany({ _id: { $in: jIds } });
  }
}

async function recalculateAccountBalances(accountId) {
  const acc = await Account.findById(accountId).lean();
  if (!acc) return;
  let running = Number(acc.openingBalance || 0);
  const txns = await AccountTransaction.find({ accountId }).sort({ date: 1, createdAt: 1 });
  for (const t of txns) {
    running = Number((running + Number(t.receivedAmount || 0) - Number(t.paidAmount || 0)).toFixed(2));
    if (Number(t.balanceAfter || 0) !== running) {
      t.balanceAfter = running;
      await t.save();
    }
  }
}

export async function deletePurchaseInvoice(invoiceId, actor = 'System') {
  const inv = await PurchaseInvoice.findById(invoiceId);
  if (!inv) throw new Error('Purchase Invoice not found');

  // 1. Reverse stock if this bill directly posted stock
  if (inv.stockPosted) {
    for (const line of inv.items || []) {
      if (line.itemId && Number(line.qty || 0) > 0) {
        try {
          await recordStockMovement({
            itemId: line.itemId,
            warehouseId: inv.warehouseId,
            movementType: 'ADJUSTMENT_OUT',
            qtyDelta: -Math.abs(Number(line.qty)),
            unitCost: Number(line.rate || 0),
            referenceType: 'PurchaseInvoiceDelete',
            referenceId: inv._id,
            remarks: `Stock reversed on delete of Purchase Bill ${inv.billNumber}`,
            createdBy: actor
          });
        } catch {}
      }
    }
  }

  // 2. Revert linked Purchase Order invoiced quantities & statuses
  if (inv.purchaseOrderId) {
    const po = await PurchaseOrder.findById(inv.purchaseOrderId);
    if (po) {
      for (const iLine of inv.items || []) {
        const poLine = po.items.find(p => String(p.itemId) === String(iLine.itemId));
        if (poLine) {
          poLine.invoicedQty = Math.max(0, Number((Number(poLine.invoicedQty || 0) - Number(iLine.qty || 0)).toFixed(4)));
        }
      }
      const { receiptStatus, invoiceStatus } = derivePoStatuses(po.items);
      po.receiptStatus = receiptStatus;
      po.invoiceStatus = invoiceStatus;
      if (receiptStatus === 'Fully Received') po.status = 'Fully Received';
      else if (receiptStatus === 'Partially Received') po.status = 'Partially Received';
      else if (invoiceStatus === 'Partially Invoiced') po.status = 'Partially Invoiced';
      else po.status = 'Approved';
      await po.save();
    }
  }

  // 3. Clean up linked Payments, AccountTransactions & Payment Journals
  const linkedPayments = await Payment.find({ 'settledPurchaseInvoices.purchaseInvoiceId': inv._id });
  const touchedAccounts = new Set();
  for (const pmt of linkedPayments) {
    const remainingAlloc = (pmt.settledPurchaseInvoices || []).filter(
      a => String(a.purchaseInvoiceId) !== String(inv._id)
    );
    if (remainingAlloc.length === 0 && Number(pmt.totalAmountSettled || 0) >= Number(pmt.amountPaid || 0) - 0.01) {
      const txns = await AccountTransaction.find({ referencePaymentId: pmt._id }).lean();
      for (const t of txns) touchedAccounts.add(String(t.accountId));
      await AccountTransaction.deleteMany({ referencePaymentId: pmt._id });
      await deleteJournalsForSource('Payment', pmt._id);
      await Payment.deleteOne({ _id: pmt._id });
    } else {
      pmt.settledPurchaseInvoices = remainingAlloc;
      pmt.totalAmountSettled = Number(remainingAlloc.reduce((s, a) => s + Number(a.amountPaid || 0), 0).toFixed(2));
      await pmt.save();
    }
  }
  for (const accId of touchedAccounts) {
    await recalculateAccountBalances(accId);
  }

  // 4. Clean up linked Debit Notes & their Journals
  const debitNotes = await PurchaseDebitNote.find({ purchaseInvoiceId: inv._id }).select('_id').lean();
  for (const dn of debitNotes) {
    await deleteJournalsForSource('PurchaseDebitNote', dn._id);
  }
  await PurchaseDebitNote.deleteMany({ purchaseInvoiceId: inv._id });

  // 5. Clean up Accounting Journals & GST Ledger entries for the bill
  await deleteJournalsForSource('PurchaseInvoice', inv._id);
  await GstLedgerEntry.deleteMany({ sourceDocumentType: 'PurchaseInvoice', sourceDocumentId: String(inv._id) });

  // 6. Delete the Purchase Invoice
  await PurchaseInvoice.deleteOne({ _id: inv._id });

  return { deletedBillNumber: inv.billNumber, stockReversed: Boolean(inv.stockPosted) };
}

export async function deleteSupplierPayment(paymentId) {
  const pmt = await Payment.findOne({ _id: paymentId, paymentDirection: 'OUT' });
  if (!pmt) throw new Error('Supplier payment not found');

  // 1. Revert settled PurchaseInvoice paid amounts
  for (const alloc of pmt.settledPurchaseInvoices || []) {
    if (!alloc.purchaseInvoiceId) continue;
    const inv = await PurchaseInvoice.findById(alloc.purchaseInvoiceId);
    if (!inv) continue;
    inv.amountPaid = Math.max(0, Number((Number(inv.amountPaid || 0) - Number(alloc.amountPaid || 0)).toFixed(2)));
    const netPayable = Math.max(0, Number(inv.grandTotal || 0) - Number(inv.debitNoteApplied || 0));
    inv.paymentStatus = inv.amountPaid >= netPayable ? 'Paid' : (inv.amountPaid > 0 ? 'Partially Paid' : 'Unpaid');
    await inv.save();
  }

  // 2. Delete AccountTransaction & recalculate account balances
  const txns = await AccountTransaction.find({ referencePaymentId: pmt._id }).lean();
  const touchedAccounts = new Set(txns.map(t => String(t.accountId)));
  await AccountTransaction.deleteMany({ referencePaymentId: pmt._id });
  for (const accId of touchedAccounts) {
    await recalculateAccountBalances(accId);
  }

  // 3. Delete JournalEntry + lines & Payment doc
  await deleteJournalsForSource('Payment', pmt._id);
  await Payment.deleteOne({ _id: pmt._id });

  return { deletedPaymentNumber: pmt.paymentNumber };
}

export async function deletePurchaseOrder(poId, actor = 'System') {
  const po = await PurchaseOrder.findById(poId);
  if (!po) throw new Error('Purchase Order not found');

  const grns = await GoodsReceipt.find({ purchaseOrderId: po._id });
  const grnIds = grns.map(g => g._id);

  // 1. Delete any linked Purchase Invoices (reverses direct stock, payments, debit notes, journals, GST)
  const linkedBills = await PurchaseInvoice.find({
    $or: [
      { purchaseOrderId: po._id },
      ...(grnIds.length > 0 ? [{ grnId: { $in: grnIds } }] : [])
    ]
  }).select('_id').lean();
  for (const b of linkedBills) {
    await deletePurchaseInvoice(b._id, actor);
  }

  // 2. Reverse stock & delete any linked GRNs
  for (const grn of grns) {
    if (grn.stockPosted) {
      for (const gLine of grn.items || []) {
        const qty = Number(gLine.acceptedQty || 0);
        if (gLine.itemId && qty > 0) {
          try {
            await recordStockMovement({
              itemId: gLine.itemId,
              warehouseId: grn.warehouseId,
              movementType: 'ADJUSTMENT_OUT',
              qtyDelta: -Math.abs(qty),
              unitCost: Number(gLine.rate || 0),
              referenceType: 'PurchaseOrderDelete',
              referenceId: po._id,
              remarks: `Stock reversed on delete of PO ${po.poNumber} / GRN ${grn.grnNumber}`,
              createdBy: actor
            });
          } catch {}
        }
      }
    }
    await GoodsReceipt.deleteOne({ _id: grn._id });
  }

  // 3. Delete the Purchase Order
  await PurchaseOrder.deleteOne({ _id: po._id });

  return { deletedPoNumber: po.poNumber };
}

