import mongoose from 'mongoose';

const AutomationTaskSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String, default: '' },
  module: { type: String, default: 'General' },
  entityType: { type: String, default: '' },
  entityId: { type: String, default: '' },
  assignedTo: { type: String, default: 'Admin' },
  assignedBy: { type: String, default: 'Automation' },
  priority: { type: String, enum: ['Low', 'Normal', 'High', 'Urgent'], default: 'Normal' },
  dueDate: { type: Date },
  status: {
    type: String,
    enum: ['Open', 'In Progress', 'On Hold', 'Completed', 'Cancelled'],
    default: 'Open',
    index: true
  },
  completionRemarks: { type: String, default: '' },
  completedAt: { type: Date },
  comments: [{
    author: String,
    text: String,
    createdAt: { type: Date, default: Date.now }
  }]
}, { timestamps: true });

export default mongoose.model('AutomationTask', AutomationTaskSchema);

