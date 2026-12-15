import mongoose from 'mongoose';

const EWayBillRecordSchema = new mongoose.Schema({
  ewayBillNumber: { type: String, required: true, unique: true },
  invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice' },
  invoiceNumber: { type: String, default: '' },
  supplyType: { type: String, enum: ['Outward', 'Inward'], default: 'Outward' },
  transporterName: { type: String, default: '' },
  transporterId: { type: String, default: '' },
  vehicleNumber: { type: String, default: '' },
  distanceKm: { type: Number, default: 10 },
  totalValue: { type: Number, default: 0 },
  validFrom: { type: Date, default: Date.now },
  validUntil: { type: Date },
  status: { type: String, enum: ['Active', 'Cancelled', 'Expired'], default: 'Active' },
  cancelReason: { type: String, default: '' },
  generatedBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('EWayBillRecord', EWayBillRecordSchema);

