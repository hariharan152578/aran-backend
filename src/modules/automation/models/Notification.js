import mongoose from 'mongoose';

const NotificationSchema = new mongoose.Schema({
  recipientUserId: { type: String, default: 'ALL' },
  recipientRole: { type: String, default: 'Admin' },
  title: { type: String, required: true },
  message: { type: String, required: true },
  channel: {
    type: String,
    enum: ['InApp', 'WhatsApp', 'Email', 'SMS', 'Webhook'],
    default: 'InApp'
  },
  priority: { type: String, enum: ['Low', 'Normal', 'High', 'Urgent'], default: 'Normal' },
  relatedEntityType: { type: String, default: '' },
  relatedEntityId: { type: String, default: '' },
  deliveryStatus: {
    type: String,
    enum: ['Pending', 'Queued', 'Sent', 'Delivered', 'Read', 'Failed'],
    default: 'Sent'
  },
  readAt: { type: Date }
}, { timestamps: true });

export default mongoose.model('Notification', NotificationSchema);

