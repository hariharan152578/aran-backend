import mongoose from 'mongoose';

const BackgroundJobSchema = new mongoose.Schema({
  jobType: { type: String, required: true },
  jobName: { type: String, required: true },
  payload: { type: mongoose.Schema.Types.Mixed, default: {} },
  scheduledAt: { type: Date, default: Date.now },
  status: {
    type: String,
    enum: ['Pending', 'Processing', 'Completed', 'Retry Scheduled', 'Dead Letter', 'Cancelled'],
    default: 'Pending',
    index: true
  },
  attempts: { type: Number, default: 0 },
  maxAttempts: { type: Number, default: 3 },
  nextRetryAt: { type: Date },
  idempotencyKey: { type: String, unique: true, sparse: true },
  lastError: { type: String, default: '' },
  completedAt: { type: Date }
}, { timestamps: true });

export default mongoose.model('BackgroundJob', BackgroundJobSchema);

