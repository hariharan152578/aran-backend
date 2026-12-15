import mongoose from 'mongoose';

const AutomationExecutionSchema = new mongoose.Schema({
  ruleId: { type: mongoose.Schema.Types.ObjectId, ref: 'AutomationRule' },
  ruleName: { type: String, default: '' },
  workflowId: { type: mongoose.Schema.Types.ObjectId, ref: 'AutomationWorkflow' },
  workflowVersion: { type: Number },
  eventId: { type: mongoose.Schema.Types.ObjectId, ref: 'AutomationEvent' },
  eventName: { type: String, default: '' },
  executionStatus: {
    type: String,
    enum: ['Success', 'Failed', 'Partial'],
    default: 'Success'
  },
  matchedConditions: { type: Boolean, default: true },
  executedActions: [{ type: mongoose.Schema.Types.Mixed }],
  failedActions: [{ type: mongoose.Schema.Types.Mixed }],
  errorDetails: { type: String, default: '' },
  retryCount: { type: Number, default: 0 },
  startedAt: { type: Date, default: Date.now },
  completedAt: { type: Date }
}, { timestamps: true });

export default mongoose.model('AutomationExecution', AutomationExecutionSchema);

