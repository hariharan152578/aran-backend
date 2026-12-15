import mongoose from 'mongoose';

const PurchaseRequisitionItemSchema = new mongoose.Schema({
  itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
  sku: { type: String, default: '' },
  itemName: { type: String, default: '' },
  unit: { type: String, default: 'Nos' },
  requestedQty: { type: Number, required: true, min: 0.0001 },
  convertedQty: { type: Number, default: 0 },
  remarks: { type: String, default: '' }
});

const PurchaseRequisitionSchema = new mongoose.Schema({
  prNumber: { type: String, required: true, unique: true },
  requestDate: { type: Date, default: Date.now },
  requiredDate: { type: Date },
  requestedBy: { type: String, default: 'System' },
  department: { type: String, default: 'Production' },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse' },
  referenceType: {
    type: String,
    enum: ['Manual', 'BOM', 'Low Stock', 'Project', 'Schedule'],
    default: 'Manual'
  },
  referenceId: { type: String, default: '' },
  items: { type: [PurchaseRequisitionItemSchema], validate: v => Array.isArray(v) && v.length > 0 },
  remarks: { type: String, default: '' },
  status: {
    type: String,
    enum: ['Draft', 'Submitted', 'Under Review', 'Approved', 'Rejected', 'Partially Converted', 'Converted to Purchase Order', 'Closed'],
    default: 'Draft'
  },
  approvedBy: { type: String, default: '' },
  approvedAt: { type: Date },
  rejectionReason: { type: String, default: '' }
}, { timestamps: true });

export default mongoose.model('PurchaseRequisition', PurchaseRequisitionSchema);

