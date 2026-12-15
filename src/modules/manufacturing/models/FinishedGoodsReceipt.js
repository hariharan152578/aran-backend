import mongoose from 'mongoose';

const FinishedGoodsReceiptSchema = new mongoose.Schema({
  receiptNumber: { type: String, required: true, unique: true },
  productionOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'ManufacturingProductionLink', required: true },
  productionCardId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductionCard', required: true },
  finishedGoodsItemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  plannedQty: { type: Number, default: 1 },
  producedQty: { type: Number, required: true, min: 0 },
  acceptedQty: { type: Number, required: true, min: 0 },
  rejectedQty: { type: Number, default: 0, min: 0 },
  damagedQty: { type: Number, default: 0, min: 0 },
  unitCost: { type: Number, default: 0 },
  receiptDate: { type: Date, default: Date.now },
  inspectedBy: { type: String, default: 'QC' },
  approvedBy: { type: String, default: '' },
  stockPosted: { type: Boolean, default: false },
  postedAt: { type: Date },
  status: { type: String, enum: ['Draft', 'Approved', 'Posted', 'Cancelled'], default: 'Draft' },
  remarks: { type: String, default: '' }
}, { timestamps: true });

export default mongoose.model('FinishedGoodsReceipt', FinishedGoodsReceiptSchema);

