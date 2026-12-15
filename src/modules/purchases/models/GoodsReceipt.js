import mongoose from 'mongoose';

const GoodsReceiptItemSchema = new mongoose.Schema({
  itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
  poItemId: { type: mongoose.Schema.Types.ObjectId },
  sku: { type: String, default: '' },
  itemName: { type: String, default: '' },
  unit: { type: String, default: 'Nos' },
  orderedQty: { type: Number, default: 0 },
  previouslyReceivedQty: { type: Number, default: 0 },
  receivedQty: { type: Number, required: true, min: 0 },
  acceptedQty: { type: Number, required: true, min: 0 },
  rejectedQty: { type: Number, default: 0, min: 0 },
  damagedQty: { type: Number, default: 0, min: 0 },
  returnedQty: { type: Number, default: 0, min: 0 },
  unitCost: { type: Number, default: 0 },
  batchNo: { type: String, default: '' },
  serialNo: { type: String, default: '' },
  expiryDate: { type: Date },
  inspectionRemarks: { type: String, default: '' }
});

const GoodsReceiptSchema = new mongoose.Schema({
  grnNumber: { type: String, required: true, unique: true },
  grnDate: { type: Date, default: Date.now },
  supplierId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', required: true },
  supplierName: { type: String, default: '' },
  purchaseOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseOrder' },
  supplierDeliveryNote: { type: String, default: '' },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  receivedBy: { type: String, default: 'System' },
  inspectedBy: { type: String, default: '' },
  vehicleNumber: { type: String, default: '' },
  items: { type: [GoodsReceiptItemSchema], validate: v => Array.isArray(v) && v.length > 0 },
  stockPosted: { type: Boolean, default: false },
  postedAt: { type: Date },
  idempotencyKey: { type: String, index: true },
  status: {
    type: String,
    enum: ['Draft', 'Submitted', 'Inspection Pending', 'Partially Accepted', 'Fully Accepted', 'Partially Rejected', 'Posted', 'Cancelled'],
    default: 'Draft'
  },
  remarks: { type: String, default: '' }
}, { timestamps: true });

export default mongoose.model('GoodsReceipt', GoodsReceiptSchema);

