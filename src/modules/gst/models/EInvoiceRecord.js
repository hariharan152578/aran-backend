import mongoose from 'mongoose';

const EInvoiceRecordSchema = new mongoose.Schema({
  invoiceId: { type: mongoose.Schema.Types.ObjectId, ref: 'Invoice', required: true, unique: true },
  invoiceNumber: { type: String, required: true },
  irn: { type: String, required: true, unique: true },
  ackNo: { type: String, required: true },
  ackDate: { type: Date, default: Date.now },
  signedQrCode: { type: String, default: '' },
  status: { type: String, enum: ['Generated', 'Cancelled', 'Failed'], default: 'Generated' },
  cancelReason: { type: String, default: '' },
  cancelledAt: { type: Date },
  generatedBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('EInvoiceRecord', EInvoiceRecordSchema);

