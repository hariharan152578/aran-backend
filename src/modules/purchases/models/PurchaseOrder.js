import mongoose from 'mongoose';

const PurchaseOrderItemSchema = new mongoose.Schema({
  itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
  sku: { type: String, default: '' },
  description: { type: String, default: '' },
  unit: { type: String, default: 'Nos' },
  hsnCode: { type: String, default: '' },
  orderedQty: { type: Number, required: true, min: 0.0001 },
  receivedQty: { type: Number, default: 0 },
  invoicedQty: { type: Number, default: 0 },
  rate: { type: Number, required: true, min: 0 },
  discount: { type: Number, default: 0 },
  taxableValue: { type: Number, default: 0 },
  taxRate: { type: Number, default: 18 },
  taxAmount: { type: Number, default: 0 },
  lineTotal: { type: Number, default: 0 },
  expectedDate: { type: Date }
});

const PurchaseOrderSchema = new mongoose.Schema({
  poNumber: { type: String, required: true, unique: true },
  poDate: { type: Date, default: Date.now },
  expectedDeliveryDate: { type: Date },
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  supplierName: { type: String, default: '' },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  requisitionId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseRequisition' },
  paymentTerms: { type: Number, default: 30 },
  items: { type: [PurchaseOrderItemSchema], validate: v => Array.isArray(v) && v.length > 0 },
  subtotal: { type: Number, default: 0 },
  discountTotal: { type: Number, default: 0 },
  taxTotal: { type: Number, default: 0 },
  roundOff: { type: Number, default: 0 },
  grandTotal: { type: Number, default: 0 },
  receiptStatus: { type: String, enum: ['Pending', 'Partially Received', 'Fully Received'], default: 'Pending' },
  invoiceStatus: { type: String, enum: ['Pending', 'Partially Invoiced', 'Fully Invoiced'], default: 'Pending' },
  status: {
    type: String,
    enum: [
      'Draft', 'Submitted', 'Approved', 'Sent to Supplier',
      'Partially Received', 'Fully Received',
      'Partially Invoiced', 'Fully Invoiced',
      'Cancelled', 'Closed'
    ],
    default: 'Draft'
  },
  remarks: { type: String, default: '' },
  createdBy: { type: String, default: 'System' },
  approvedBy: { type: String, default: '' },
  approvedAt: { type: Date }
}, { timestamps: true });

export default mongoose.model('PurchaseOrder', PurchaseOrderSchema);

