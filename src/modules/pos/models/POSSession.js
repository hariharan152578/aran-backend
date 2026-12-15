import mongoose from 'mongoose';

const POSSessionSchema = new mongoose.Schema({
  sessionNumber: { type: String, required: true, unique: true },
  terminalName: { type: String, default: 'Counter-1' },
  warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
  openedBy: { type: String, default: 'Cashier' },
  openedAt: { type: Date, default: Date.now },
  openingCash: { type: Number, default: 0 },
  expectedCash: { type: Number, default: 0 },
  digitalSalesTotal: { type: Number, default: 0 },
  creditSalesTotal: { type: Number, default: 0 },
  totalSalesCount: { type: Number, default: 0 },
  totalSalesAmount: { type: Number, default: 0 },
  actualCash: { type: Number, default: 0 },
  cashDifference: { type: Number, default: 0 },
  closedBy: { type: String, default: '' },
  closedAt: { type: Date },
  status: { type: String, enum: ['Open', 'Closed'], default: 'Open' },
  notes: { type: String, default: '' }
}, { timestamps: true });

export default mongoose.model('POSSession', POSSessionSchema);

