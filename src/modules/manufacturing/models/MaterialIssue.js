import mongoose from 'mongoose';

const MaterialIssueSchema = new mongoose.Schema({
  issueNumber: { type: String, required: true, unique: true },
  productionOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'ManufacturingProductionLink', required: true },
  productionCardId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductionCard', required: true },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  issueDate: { type: Date, default: Date.now },
  issuedBy: { type: String, default: 'System' },
  items: [{
    itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
    itemName: { type: String, default: '' },
    sku: { type: String, default: '' },
    requiredQty: { type: Number, default: 0 },
    reservedQty: { type: Number, default: 0 },
    issuedQty: { type: Number, required: true, min: 0.0001 },
    unit: { type: String, default: 'Nos' },
    unitCostSnapshot: { type: Number, default: 0 },
    totalCost: { type: Number, default: 0 },
    reservationId: { type: mongoose.Schema.Types.ObjectId, ref: 'StockReservation' },
    remarks: { type: String, default: '' }
  }],
  totalIssueValue: { type: Number, default: 0 },
  stockPosted: { type: Boolean, default: false },
  postedAt: { type: Date },
  status: { type: String, enum: ['Draft', 'Posted', 'Cancelled'], default: 'Draft' },
  remarks: { type: String, default: '' }
}, { timestamps: true });

export default mongoose.model('MaterialIssue', MaterialIssueSchema);

