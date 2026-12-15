import mongoose from 'mongoose';

const InventoryMovementSchema = new mongoose.Schema({
  movementNo: { type: String, required: true, unique: true },
  itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true, index: true },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true, index: true },
  movementType: {
    type: String,
    enum: [
      'OPENING',
      'PURCHASE_RECEIPT',
      'PURCHASE_RETURN',
      'SALE_DISPATCH',
      'SALES_RETURN',
      'ADJUSTMENT_IN',
      'ADJUSTMENT_OUT',
      'TRANSFER_IN',
      'TRANSFER_OUT',
      'PRODUCTION_ISSUE',
      'PRODUCTION_CONSUMPTION',
      'MATERIAL_RETURN',
      'FG_RECEIPT',
      'SCRAP',
      'POS_SALE'
    ],
    required: true,
    index: true
  },
  qtyDelta: { type: Number, required: true },
  balanceAfter: { type: Number, required: true },
  unitCost: { type: Number, default: 0 },
  totalCost: { type: Number, default: 0 },
  referenceType: { type: String, default: '' },
  referenceId: { type: String, default: '' },
  batchNo: { type: String, default: '' },
  serialNo: { type: String, default: '' },
  remarks: { type: String, default: '' },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('InventoryMovement', InventoryMovementSchema);

