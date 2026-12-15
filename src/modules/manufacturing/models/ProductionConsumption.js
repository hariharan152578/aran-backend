import mongoose from 'mongoose';

const ProductionConsumptionSchema = new mongoose.Schema({
  consumptionNumber: { type: String, required: true, unique: true },
  productionOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'ManufacturingProductionLink', required: true },
  materialIssueId: { type: mongoose.Schema.Types.ObjectId, ref: 'MaterialIssue' },
  productionCardId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductionCard', required: true },
  consumptionDate: { type: Date, default: Date.now },
  recordedBy: { type: String, default: 'System' },
  approvedBy: { type: String, default: '' },
  items: [{
    itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
    itemName: { type: String, default: '' },
    issuedQty: { type: Number, default: 0 },
    consumedQty: { type: Number, required: true, min: 0 },
    returnedQty: { type: Number, default: 0 },
    scrapQty: { type: Number, default: 0 },
    varianceQty: { type: Number, default: 0 },
    unit: { type: String, default: 'Nos' },
    unitCostSnapshot: { type: Number, default: 0 },
    totalConsumedCost: { type: Number, default: 0 },
    remarks: { type: String, default: '' }
  }],
  totalConsumedValue: { type: Number, default: 0 },
  costPosted: { type: Boolean, default: false },
  status: { type: String, enum: ['Draft', 'Submitted', 'Approved', 'Posted'], default: 'Draft' },
  remarks: { type: String, default: '' }
}, { timestamps: true });

export default mongoose.model('ProductionConsumption', ProductionConsumptionSchema);

