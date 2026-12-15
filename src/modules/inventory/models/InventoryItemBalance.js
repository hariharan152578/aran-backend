import mongoose from 'mongoose';

const InventoryItemBalanceSchema = new mongoose.Schema({
  itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  onHandQty: { type: Number, default: 0 },
  reservedQty: { type: Number, default: 0 },
  availableQty: { type: Number, default: 0 },
  avgCost: { type: Number, default: 0 },
  totalValue: { type: Number, default: 0 }
}, { timestamps: true });

InventoryItemBalanceSchema.index({ itemId: 1, warehouseId: 1 }, { unique: true });

InventoryItemBalanceSchema.pre('save', function(next) {
  this.availableQty = Number((Number(this.onHandQty || 0) - Number(this.reservedQty || 0)).toFixed(4));
  this.totalValue = Number((Number(this.onHandQty || 0) * Number(this.avgCost || 0)).toFixed(2));
  next();
});

export default mongoose.model('InventoryItemBalance', InventoryItemBalanceSchema);

