import mongoose from 'mongoose';

const IntegrationConfigSchema = new mongoose.Schema({
  category: {
    type: String,
    enum: ['WhatsApp', 'Email', 'SMS', 'Webhook', 'REST'],
    required: true
  },
  name: { type: String, required: true, trim: true },
  provider: { type: String, default: 'Custom' },
  endpointUrl: { type: String, default: '' },
  encryptedCredentials: { type: String, default: '', select: false },
  webhookSecret: { type: String, default: '', select: false },
  subscribedEvents: [{ type: String }],
  status: { type: String, enum: ['Active', 'Inactive'], default: 'Inactive' },
  lastSyncAt: { type: Date },
  lastError: { type: String, default: '' },
  createdBy: { type: String, default: 'System' }
}, { timestamps: true });

export default mongoose.model('IntegrationConfig', IntegrationConfigSchema);

