import mongoose from 'mongoose';

const AutomationEventSchema = new mongoose.Schema({
  eventName: { type: String, required: true, index: true },
  eventVersion: { type: String, default: '1.0' },
  module: { type: String, required: true },
  entityType: { type: String, default: '' },
  entityId: { type: String, default: '' },
  actor: { type: String, default: 'System' },
  payload: { type: mongoose.Schema.Types.Mixed, default: {} },
  correlationId: { type: String, default: '' },
  idempotencyKey: { type: String, unique: true, sparse: true },
  processingStatus: {
    type: String,
    enum: ['Pending', 'Processing', 'Processed', 'Failed'],
    default: 'Pending',
    index: true
  },
  attempts: { type: Number, default: 0 },
  nextRetryAt: { type: Date },
  lastError: { type: String, default: '' },
  occurredAt: { type: Date, default: Date.now }
}, { timestamps: true });

export default mongoose.model('AutomationEvent', AutomationEventSchema);

