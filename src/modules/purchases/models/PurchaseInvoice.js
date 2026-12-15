import mongoose from 'mongoose';

const PurchaseInvoiceItemSchema = new mongoose.Schema({
  itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
  sku: { type: String, default: '' },
  description: { type: String, default: '' },
  hsnCode: { type: String, default: '' },
  unit: { type: String, default: 'Nos' },
  qty: { type: Number, required: true, min: 0.0001 },
  returnedQty: { type: Number, default: 0 },
  rate: { type: Number, required: true, min: 0 },
  discount: { type: Number, default: 0 },
  taxableValue: { type: Number, default: 0 },
  taxRate: { type: Number, default: 18 },
  cgst: { type: Number, default: 0 },
  sgst: { type: Number, default: 0 },
  igst: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  lineTotal: { type: Number, default: 0 }
});

const PurchaseInvoiceSchema = new mongoose.Schema({
  billNumber: { type: String, required: true, unique: true },
  vendorInvoiceNo: { type: String, required: true, trim: true },
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  supplierName: { type: String, default: '' },
  supplierGstin: { type: String, default: '' },
  supplierState: { type: String, default: '' },
  isInterState: { type: Boolean, default: false },
  invoiceDate: { type: Date, default: Date.now },
  dueDate: { type: Date },
  purchaseOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder' },
  grnId: { type: mongoose.Schema.Types.ObjectId, ref: 'GoodsReceipt' },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  isDirectPurchase: { type: Boolean, default: false },
  items: { type: [PurchaseInvoiceItemSchema], validate: v => Array.isArray(v) && v.length > 0 },
  subtotal: { type: Number, default: 0 },
  discountTotal: { type: Number, default: 0 },
  otherCharges: { type: Number, default: 0 },
  cgstTotal: { type: Number, default: 0 },
  sgstTotal: { type: Number, default: 0 },
  igstTotal: { type: Number, default: 0 },
  taxTotal: { type: Number, default: 0 },
  roundOff: { type: Number, default: 0 },
  grandTotal: { type: Number, default: 0 },
  amountPaid: { type: Number, default: 0 },
  debitNoteApplied: { type: Number, default: 0 },
  paymentStatus: {
    type: String,
    enum: ['Unpaid', 'Partially Paid', 'Paid', 'Overdue'],
    default: 'Unpaid'
  },
  status: {
    type: String,
    enum: ['Draft', 'Posted', 'Cancelled'],
    default: 'Draft'
  },
  stockPosted: { type: Boolean, default: false },
  postedAt: { type: Date },
  idempotencyKey: { type: String, index: true },
  remarks: { type: String, default: '' },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

PurchaseInvoiceSchema.index({ supplierId: 1, vendorInvoiceNo: 1 }, { unique: true });

export default mongoose.model('PurchaseInvoice', PurchaseInvoiceSchema);

