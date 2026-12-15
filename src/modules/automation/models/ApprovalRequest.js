import mongoose from 'mongoose';

const ApprovalRequestSchema = new mongoose.Schema({
  module: { type: String, required: true },
  entityType: { type: String, required: true },
  entityId: { type: String, required: true },
  title: { type: String, required: true },
  amount: { type: Number, default: 0 },
  requestedBy: { type: String, default: 'System' },
  currentLevel: { type: Number, default: 1 },
  levels: [{
    level: { type: Number, default: 1 },
    assignedRole: { type: String, default: 'Admin' },
    status: { type: String, enum: ['Pending', 'Approved', 'Rejected', 'Changes Requested'], default: 'Pending' },
    actor: { type: String, default: '' },
    remarks: { type: String, default: '' },
    decidedAt: { type: Date }
  }],
  status: {
    type: String,
    enum: ['Pending', 'Approved', 'Rejected', 'Changes Requested'],
    default: 'Pending',
    index: true
  },
  completedAt: { type: Date }
}, { timestamps: true });

export default mongoose.model('ApprovalRequest', ApprovalRequestSchema);

