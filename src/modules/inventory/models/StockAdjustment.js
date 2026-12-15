import mongoose from 'mongoose';

const StockAdjustmentSchema = new mongoose.Schema({
  adjustmentNumber: { type: String, required: true, unique: true },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  adjustmentDate: { type: Date, default: Date.now },
  reason: { type: String, default: 'Physical Stock Count' },
  items: [{
    itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
    itemName: { type: String, default: '' },
    sku: { type: String, default: '' },
    qtyDelta: { type: Number, required: true },
    unitCost: { type: Number, default: 0 },
    remarks: { type: String, default: '' }
  }],
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('StockAdjustment', StockAdjustmentSchema);

