import mongoose from 'mongoose';

const AutomationWorkflowSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  description: { type: String, default: '' },
  module: { type: String, required: true },
  nodes: [{ type: mongoose.Schema.Types.Mixed }],
  connections: [{ type: mongoose.Schema.Types.Mixed }],
  version: { type: Number, default: 1 },
  status: { type: String, enum: ['Draft', 'Published', 'Archived'], default: 'Draft' },
  publishedAt: { type: Date },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('AutomationWorkflow', AutomationWorkflowSchema);

