import mongoose from 'mongoose';

const AutomationRuleSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  module: { type: String, required: true },
  triggerType: {
    type: String,
    enum: ['Event', 'Time', 'Condition', 'Manual'],
    default: 'Event'
  },
  eventName: { type: String, default: '', index: true },
  conditionLogic: { type: String, enum: ['AND', 'OR'], default: 'AND' },
  conditions: [{
    field: String,
    operator: String,
    value: mongoose.Schema.Types.Mixed
  }],
  actions: [{
    type: {
      type: String,
      enum: ['CREATE_NOTIFICATION', 'CREATE_TASK', 'CREATE_APPROVAL', 'QUEUE_WEBHOOK', 'LOG_ONLY'],
      default: 'CREATE_NOTIFICATION'
    },
    config: { type: mongoose.Schema.Types.Mixed, default: {} }
  }],
  executionMode: {
    type: String,
    enum: ['Immediate', 'Delayed', 'Scheduled', 'Recurring', 'Manual'],
    default: 'Immediate'
  },
  isActive: { type: Boolean, default: false, index: true },
  status: { type: String, enum: ['Draft', 'Active', 'Paused'], default: 'Draft' },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('AutomationRule', AutomationRuleSchema);

