import mongoose from 'mongoose';

const StockTransferSchema = new mongoose.Schema({
  transferNumber: { type: String, required: true, unique: true },
  fromWarehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  toWarehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  transferDate: { type: Date, default: Date.now },
  status: {
    type: String,
    enum: ['Draft', 'In Transit', 'Completed', 'Cancelled'],
    default: 'Completed'
  },
  items: [{
    itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
    itemName: { type: String, default: '' },
    sku: { type: String, default: '' },
    qty: { type: Number, required: true, min: 0.0001 },
    unitCost: { type: Number, default: 0 }
  }],
  notes: { type: String, default: '' },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('StockTransfer', StockTransferSchema);

