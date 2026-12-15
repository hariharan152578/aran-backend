import mongoose from 'mongoose';

const PurchaseReturnItemSchema = new mongoose.Schema({
  itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
  sku: { type: String, default: '' },
  itemName: { type: String, default: '' },
  unit: { type: String, default: 'Nos' },
  returnQty: { type: Number, required: true, min: 0.0001 },
  rate: { type: Number, default: 0 },
  taxRate: { type: Number, default: 18 },
  taxAmount: { type: Number, default: 0 },
  lineTotal: { type: Number, default: 0 },
  reason: { type: String, default: '' }
});

const PurchaseReturnSchema = new mongoose.Schema({
  returnNumber: { type: String, required: true, unique: true },
  returnDate: { type: Date, default: Date.now },
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  supplierName: { type: String, default: '' },
  grnId: { type: mongoose.Schema.Types.ObjectId, ref: 'GoodsReceipt' },
  purchaseInvoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseInvoice' },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  items: { type: [PurchaseReturnItemSchema], validate: v => Array.isArray(v) && v.length > 0 },
  subtotal: { type: Number, default: 0 },
  taxTotal: { type: Number, default: 0 },
  grandTotal: { type: Number, default: 0 },
  stockPosted: { type: Boolean, default: false },
  status: {
    type: String,
    enum: ['Draft', 'Posted', 'Cancelled'],
    default: 'Draft'
  },
  reason: { type: String, default: 'Defective / Excess Material' },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('PurchaseReturn', PurchaseReturnSchema);

