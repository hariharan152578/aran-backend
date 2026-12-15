import mongoose from 'mongoose';

const MaterialReturnSchema = new mongoose.Schema({
  returnNumber: { type: String, required: true, unique: true },
  productionOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'ManufacturingProductionLink', required: true },
  materialIssueId: { type: mongoose.Schema.Types.ObjectId, ref: 'MaterialIssue' },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  returnDate: { type: Date, default: Date.now },
  returnedBy: { type: String, default: 'System' },
  approvedBy: { type: String, default: '' },
  items: [{
    itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
    itemName: { type: String, default: '' },
    issuedQty: { type: Number, default: 0 },
    consumedQty: { type: Number, default: 0 },
    alreadyReturnedQty: { type: Number, default: 0 },
    currentReturnQty: { type: Number, required: true, min: 0.0001 },
    condition: { type: String, enum: ['Good', 'Damaged'], default: 'Good' },
    unitCostSnapshot: { type: Number, default: 0 }
  }],
  stockPosted: { type: Boolean, default: false },
  postedAt: { type: Date },
  status: { type: String, enum: ['Draft', 'Approved', 'Posted', 'Cancelled'], default: 'Draft' },
  remarks: { type: String, default: '' }
}, { timestamps: true });

export default mongoose.model('MaterialReturn', MaterialReturnSchema);

