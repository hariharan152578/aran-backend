import mongoose from 'mongoose';

const SalesReturnSchema = new mongoose.Schema({
  returnNumber: { type: String, required: true, unique: true },
  returnDate: { type: Date, default: Date.now },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  customerName: { type: String, required: true },
  invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', required: true },
  salesOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  reason: { type: String, default: 'Customer Return' },
  items: [{
    itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
    itemName: { type: String, default: '' },
    originalInvoicedQty: { type: Number, default: 0 },
    previouslyReturnedQty: { type: Number, default: 0 },
    currentReturnQty: { type: Number, required: true, min: 0.0001 },
    acceptedQty: { type: Number, required: true, min: 0 },
    damagedQty: { type: Number, default: 0, min: 0 },
    unitPriceSnapshot: { type: Number, default: 0 },
    taxRate: { type: Number, default: 18 },
    returnValue: { type: Number, default: 0 }
  }],
  totalReturnValue: { type: Number, default: 0 },
  stockPosted: { type: Boolean, default: false },
  postedAt: { type: Date },
  status: { type: String, enum: ['Draft', 'Approved', 'Posted', 'Cancelled'], default: 'Draft' },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('SalesReturn', SalesReturnSchema);

