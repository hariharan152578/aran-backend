import mongoose from 'mongoose';

const PurchaseDebitNoteSchema = new mongoose.Schema({
  debitNoteNumber: { type: String, required: true, unique: true },
  noteDate: { type: Date, default: Date.now },
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  supplierName: { type: String, default: '' },
  purchaseInvoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseInvoice' },
  purchaseReturnId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseReturn' },
  reason: { type: String, required: true },
  items: [{
    itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item' },
    description: { type: String, default: '' },
    qty: { type: Number, default: 1 },
    rate: { type: Number, default: 0 },
    taxRate: { type: Number, default: 18 },
    taxAmount: { type: Number, default: 0 },
    total: { type: Number, default: 0 }
  }],
  subtotal: { type: Number, default: 0 },
  taxTotal: { type: Number, default: 0 },
  totalAmount: { type: Number, required: true, min: 0.01 },
  appliedAmount: { type: Number, default: 0 },
  status: {
    type: String,
    enum: ['Draft', 'Approved', 'Posted', 'Cancelled'],
    default: 'Draft'
  },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('PurchaseDebitNote', PurchaseDebitNoteSchema);

