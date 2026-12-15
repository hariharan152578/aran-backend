import mongoose from 'mongoose';

const StockReservationSchema = new mongoose.Schema({
  orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' },
  productionCardId: { type: mongoose.Schema.Types.ObjectId, ref: 'ProductionCard' },
  orderNo: { type: String, default: '' },
  itemId: { type: mongoose.Schema.Types.ObjectId, ref: 'Item', required: true },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  requiredQty: { type: Number, required: true },
  reservedQty: { type: Number, default: 0 },
  issuedQty: { type: Number, default: 0 },
  status: {
    type: String,
    enum: ['OPEN', 'PARTIAL', 'ISSUED', 'RELEASED'],
    default: 'OPEN'
  }
}, { timestamps: true });

export default mongoose.model('StockReservation', StockReservationSchema);

