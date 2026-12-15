import mongoose from 'mongoose';

const ManufacturingProductionLinkSchema = new mongoose.Schema({
  productionOrderNo: { type: String, required: true, unique: true },
  productionCardId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductionCard', required: true, unique: true },
  orderNo: { type: String, default: '' },
  customerName: { type: String, default: '' },
  templateName: { type: String, default: '' },
  productionQty: { type: Number, default: 1 },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse' },
  finishedGoodsItemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item' },
  plannedStartDate: { type: Date },
  plannedCompletionDate: { type: Date },
  actualStartDate: { type: Date },
  actualCompletionDate: { type: Date },
  priority: { type: String, enum: ['Low', 'Normal', 'High', 'Urgent'], default: 'Normal' },
  department: { type: String, default: 'Fabrication' },
  supervisor: { type: String, default: '' },
  materialReadiness: {
    type: String,
    enum: ['Not Synced', 'Shortage', 'Partially Reserved', 'Material Ready'],
    default: 'Not Synced'
  },
  status: {
    type: String,
    enum: [
      'Draft',
      'Material Pending',
      'Material Partially Reserved',
      'Material Ready',
      'In Production',
      'Partially Completed',
      'Completed',
      'On Hold',
      'Cancelled'
    ],
    default: 'Draft'
  },
  partialExceptionApproved: { type: Boolean, default: false },
  linkedPurchaseRequisitionIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'PurchaseRequisition' }],
  remarks: { type: String, default: '' },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('ManufacturingProductionLink', ManufacturingProductionLinkSchema);

