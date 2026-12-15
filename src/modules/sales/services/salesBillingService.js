import Invoice from '../../accounts/models/Invoice.js';
import Payment from '../../accounts/models/Payment.js';
import Account from '../../accounts/models/Account.js';
import AccountTransaction from '../../accounts/models/AccountTransaction.js';
import Order from '../models/Order.js';
import Quotation from '../models/Quotation.js';
import Customer from '../../crm/models/Customer.js';
import SalesReturn from '../models/SalesReturn.js';
import SalesCreditNote from '../models/SalesCreditNote.js';
import { ensureDefaultWarehouse, recordStockMovement } from '../../inventory/stockService.js';
import {
  postSalesInvoiceJournal,
  postCustomerReceiptJournal,
  postCreditNoteJournal
} from '../../accounting/services/accountingPostingService.js';
import {
  recordInvoiceGst,
  recordCreditNoteGst
} from '../../gst/services/gstComplianceService.js';
import { publishEvent } from '../../automation/services/automationEngine.js';

export function computeEligibleSalesReturnQty(invoicedQty, previouslyReturnedQty) {
  return Number(Math.max(0, Number(invoicedQty || 0) - Number(previouslyReturnedQty || 0)).toFixed(4));
}

export function computeCreditNoteCap(invoiceAmount, priorCreditApplied) {
  return Number(Math.max(0, Number(invoiceAmount || 0) - Number(priorCreditApplied || 0)).toFixed(2));
}

export function calculateSalesLines(rawItems = [], isInterState = false, additionalCharges = 0) {
  let subtotal = 0;
  let discountTotal = 0;
  let cgstTotal = 0;
  let sgstTotal = 0;
  let igstTotal = 0;

  const items = rawItems.map(line => {
    const qty = Number(line.qty || 1);
    const unitPrice = Number(line.unitPrice ?? line.rate ?? 0);
    const discount = Number(line.discount || 0);
    const taxRate = Number(line.taxRate ?? 18);

    const gross = Number((qty * unitPrice).toFixed(2));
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
      unitPrice,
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

  const taxTotal = Number((cgstTotal + sgstTotal + igstTotal).toFixed(2));
  const rawTotal = subtotal - discountTotal + taxTotal + Number(additionalCharges || 0);
  const grandTotal = Number(Math.round(rawTotal).toFixed(2));
  const roundOff = Number((grandTotal - rawTotal).toFixed(2));

  return {
    items,
    subtotal: Number(subtotal.toFixed(2)),
    discountTotal: Number(discountTotal.toFixed(2)),
    cgstTotal: Number(cgstTotal.toFixed(2)),
    sgstTotal: Number(sgstTotal.toFixed(2)),
    igstTotal: Number(igstTotal.toFixed(2)),
    taxTotal,
    roundOff,
    grandTotal
  };
}

export async function createAndPostSalesInvoice({
  invoiceType = 'TAX_INVOICE',
  customerId,
  customerName,
  orderId,
  quotationId,
  warehouseId,
  posSessionId,
  isInterState = false,
  placeOfSupply = '',
  additionalCharges = 0,
  items = [],
  amountReceived = 0,
  paymentMethod = 'Cash',
  deductStock = false,
  idempotencyKey = '',
  notes = '',
  dueDate
}, actor = 'System') {
  if (idempotencyKey) {
    const existing = await Invoice.findOne({ idempotencyKey }).lean();
    if (existing) return existing;
  }

  let resolvedCustomerName = customerName || 'Walk-in Customer';
  let customerGstin = '';
  let billingAddressSnapshot = '';
  if (customerId) {
    const cust = await Customer.findById(customerId).lean();
    if (cust) {
      resolvedCustomerName = cust.name;
      customerGstin = cust.gstin || '';
      billingAddressSnapshot = cust.billingAddress || '';
    }
  }

  const whId = warehouseId || (await ensureDefaultWarehouse())._id;
  const calc = calculateSalesLines(items, Boolean(isInterState), additionalCharges);
  const totalAmt = calc.grandTotal;
  const recAmt = Math.min(totalAmt, Math.max(0, Number(amountReceived || 0)));

  let status = 'Unpaid';
  if (recAmt > 0) {
    status = recAmt >= totalAmt ? 'Paid' : 'Partially Paid';
  }

  const count = await Invoice.countDocuments();
  const prefix = invoiceType === 'POS_INVOICE' ? 'POS' : 'INV-2026';
  const invoiceNumber = `${prefix}-${String(count + 1).padStart(4, '0')}`;

  const inv = await Invoice.create({
    invoiceNumber,
    invoiceType,
    orderId: orderId || undefined,
    quotationId: quotationId || undefined,
    customerId: customerId || undefined,
    warehouseId: whId,
    posSessionId: posSessionId || undefined,
    customerName: resolvedCustomerName,
    customerGstin,
    placeOfSupply,
    isInterState: Boolean(isInterState),
    billingAddressSnapshot,
    items: calc.items,
    subtotal: calc.subtotal,
    discountTotal: calc.discountTotal,
    additionalCharges: Number(additionalCharges || 0),
    cgstTotal: calc.cgstTotal,
    sgstTotal: calc.sgstTotal,
    igstTotal: calc.igstTotal,
    taxTotal: calc.taxTotal,
    roundOff: calc.roundOff,
    amount: totalAmt,
    amountReceived: recAmt,
    paymentMethod,
    status,
    docStatus: 'Posted',
    stockPosted: false,
    idempotencyKey: idempotencyKey || undefined,
    notes,
    createdBy: actor,
    dueDate: dueDate ? new Date(dueDate) : new Date(Date.now() + 15 * 86400000)
  });

  // Single controlled stock deduction path (used by Direct Sales / POS)
  if (deductStock && !inv.stockPosted) {
    const moveType = invoiceType === 'POS_INVOICE' ? 'POS_SALE' : 'SALE_DISPATCH';
    for (const line of inv.items) {
      if (line.itemId && Number(line.qty) > 0) {
        await recordStockMovement({
          itemId: line.itemId,
          warehouseId: whId,
          movementType: moveType,
          qtyDelta: -Number(line.qty),
          unitCost: Number(line.unitPrice || 0),
          referenceType: 'Invoice',
          referenceId: inv._id,
          remarks: `${invoiceType} ${inv.invoiceNumber}`,
          createdBy: actor
        });
      }
    }
    inv.stockPosted = true;
    await inv.save();
  }

  // Update linked Order invoicing progress
  if (orderId) {
    const ord = await Order.findById(orderId);
    if (ord) {
      ord.invoicedAmount = Number((Number(ord.invoicedAmount || 0) + totalAmt).toFixed(2));
      const ordTotal = Number(ord.totalAmount || ord.amount || totalAmt);
      ord.invoiceStatus = ord.invoicedAmount >= ordTotal ? 'Fully Invoiced' : 'Partially Invoiced';
      await ord.save();
    }
  }

  // Record Payment + AccountTransaction if amountReceived > 0
  if (recAmt > 0) {
    const paymentNumber = `PMT-${Date.now().toString(36).toUpperCase()}`;
    const payment = await Payment.create({
      paymentNumber,
      receiptNumber: paymentNumber,
      paymentDirection: 'IN',
      partyName: resolvedCustomerName,
      customerId: customerId || undefined,
      invoiceId: inv._id,
      posSessionId: posSessionId || undefined,
      settledInvoices: [{
        invoiceId: inv._id,
        orderId: orderId || undefined,
        invoiceNumber: inv.invoiceNumber,
        invoiceAmount: totalAmt,
        amountReceived: recAmt,
        discount: 0,
        date: inv.createdAt,
        dueDate: inv.dueDate,
        type: 'Invoice'
      }],
      totalAmountSettled: recAmt,
      amountReceived: recAmt,
      amountPaid: recAmt,
      paymentDate: new Date(),
      paymentMethod,
      paymentMode: paymentMethod,
      notes: `${invoiceType} ${inv.invoiceNumber}`
    });

    const targetAccount = (paymentMethod || '').toLowerCase() === 'cash'
      ? (await Account.findOne({ type: 'Cash' }) || await Account.findOne())
      : (await Account.findOne({ isDefault: true }) || await Account.findOne({ type: 'Bank' }) || await Account.findOne());

    if (targetAccount) {
      const prevTxns = await AccountTransaction.find({ accountId: targetAccount._id }).sort({ createdAt: -1 }).limit(1);
      const currentBal = prevTxns.length > 0 ? Number(prevTxns[0].balanceAfter || 0) : Number(targetAccount.openingBalance || 0);
      await AccountTransaction.create({
        accountId: targetAccount._id,
        accountName: targetAccount.name,
        date: payment.paymentDate,
        type: 'Payment In',
        txnNo: paymentNumber,
        partyName: resolvedCustomerName,
        mode: paymentMethod,
        paidAmount: 0,
        receivedAmount: recAmt,
        balanceAfter: Number((currentBal + recAmt).toFixed(2)),
        remarks: `Sales Invoice ${inv.invoiceNumber}`,
        referencePaymentId: payment._id
      });
    }

    try { await postCustomerReceiptJournal(payment, actor); } catch {}
  }

  try { await postSalesInvoiceJournal(inv, actor); } catch {}
  try { await recordInvoiceGst(inv); } catch {}
  try {
    await publishEvent({
      eventName: 'sales.invoice.created',
      module: 'Sales',
      entityType: 'Invoice',
      entityId: inv._id,
      actor,
      payload: { invoiceNumber: inv.invoiceNumber, amount: inv.amount, customerName: inv.customerName },
      idempotencyKey: `EV_INV_${inv._id}`
    });
  } catch {}
  return inv;
}

export async function postSalesReturn(returnId, actor = 'System') {
  const ret = await SalesReturn.findById(returnId);
  if (!ret) throw new Error('Sales Return not found');
  if (ret.stockPosted) return ret;

  const inv = await Invoice.findById(ret.invoiceId);
  if (!inv) throw new Error('Original Invoice not found');

  for (const rLine of ret.items) {
    const invLine = inv.items.find(il => String(il.itemId) === String(rLine.itemId));
    if (invLine) {
      const eligible = computeEligibleSalesReturnQty(invLine.qty, invLine.returnedQty);
      if (Number(rLine.currentReturnQty) > eligible) {
        throw new Error(`Return qty (${rLine.currentReturnQty}) exceeds eligible invoiced qty (${eligible}) for ${rLine.itemName}`);
      }
      invLine.returnedQty = Number((Number(invLine.returnedQty || 0) + Number(rLine.currentReturnQty)).toFixed(4));
    }

    // Only acceptedQty enters saleable stock; damagedQty stays excluded
    if (Number(rLine.acceptedQty) > 0) {
      await recordStockMovement({
        itemId: rLine.itemId,
        warehouseId: ret.warehouseId,
        movementType: 'SALES_RETURN',
        qtyDelta: Number(rLine.acceptedQty),
        unitCost: Number(rLine.unitPriceSnapshot || 0),
        referenceType: 'SalesReturn',
        referenceId: ret._id,
        remarks: `Sales Return ${ret.returnNumber}`,
        createdBy: actor
      });
    }
  }

  await inv.save();
  ret.stockPosted = true;
  ret.postedAt = new Date();
  ret.status = 'Posted';
  await ret.save();
  return ret;
}

export async function postSalesCreditNote(cnId, actor = 'System') {
  const cn = await SalesCreditNote.findById(cnId);
  if (!cn) throw new Error('Credit Note not found');
  if (cn.status === 'Posted') return cn;

  const inv = await Invoice.findById(cn.invoiceId);
  if (!inv) throw new Error('Original Invoice not found');

  const cap = computeCreditNoteCap(inv.amount, inv.creditNoteApplied);
  if (Number(cn.totalCreditAmount) > cap) {
    throw new Error(`Credit Note amount (₹${cn.totalCreditAmount}) exceeds remaining invoice cap (₹${cap})`);
  }

  // Financial adjustment only — NEVER duplicates stock movement
  inv.creditNoteApplied = Number((Number(inv.creditNoteApplied || 0) + Number(cn.totalCreditAmount)).toFixed(2));
  const netDue = Math.max(0, Number(inv.amount || 0) - inv.creditNoteApplied);
  inv.status = inv.amountReceived >= netDue ? 'Paid' : (inv.amountReceived > 0 ? 'Partially Paid' : 'Unpaid');
  await inv.save();

  cn.appliedAmount = Number(cn.totalCreditAmount);
  cn.remainingCredit = 0;
  cn.status = 'Posted';
  await cn.save();
  try { await postCreditNoteJournal(cn, actor); } catch {}
  try { await recordCreditNoteGst(cn); } catch {}
  return cn;
}

export async function getCustomerLedger(customerId) {
  const customer = await Customer.findById(customerId).lean();
  if (!customer) throw new Error('Customer not found');

  const [invoices, payments, creditNotes] = await Promise.all([
    Invoice.find({ $or: [{ customerId }, { customerName: customer.name }], docStatus: { $ne: 'Cancelled' } }).lean(),
    Payment.find({ $or: [{ customerId }, { partyName: customer.name }], paymentDirection: { $ne: 'OUT' }, isReversed: { $ne: true } }).lean(),
    SalesCreditNote.find({ $or: [{ customerId }, { customerName: customer.name }], status: 'Posted' }).lean()
  ]);

  const entries = [];
  if (Number(customer.openingBalance || 0) > 0) {
    entries.push({
      date: customer.createdAt,
      docType: 'Opening Balance',
      docNo: 'OPENING',
      debit: customer.balanceType === 'To Collect' ? Number(customer.openingBalance) : 0,
      credit: customer.balanceType === 'To Pay' ? Number(customer.openingBalance) : 0
    });
  }

  invoices.forEach(i => entries.push({
    date: i.invoiceDate || i.createdAt,
    docType: i.invoiceType || 'Invoice',
    docNo: i.invoiceNumber,
    debit: Number(i.amount || 0),
    credit: 0
  }));

  payments.forEach(p => entries.push({
    date: p.paymentDate || p.createdAt,
    docType: 'Payment Receipt',
    docNo: p.paymentNumber,
    debit: 0,
    credit: Number(p.amountReceived || 0)
  }));

  creditNotes.forEach(cn => entries.push({
    date: cn.creditNoteDate || cn.createdAt,
    docType: 'Credit Note',
    docNo: cn.creditNoteNumber,
    debit: 0,
    credit: Number(cn.totalCreditAmount || 0)
  }));

  entries.sort((a, b) => new Date(a.date) - new Date(b.date));
  let running = 0;
  const ledger = entries.map(e => {
    running = Number((running + e.debit - e.credit).toFixed(2));
    return { ...e, runningBalance: running };
  });

  return { customer, closingReceivable: running, ledger };
}

