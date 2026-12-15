import mongoose from 'mongoose';

const WarehouseSchema = new mongoose.Schema({
  code: { type: String, required: true, trim: true, unique: true },
  name: { type: String, required: true, trim: true },
  type: {
    type: String,
    enum: ['Main Factory', 'Raw Material Store', 'Hardware Store', 'Glass Store', 'Finished Goods Store', 'Branch Warehouse', 'Transit'],
    default: 'Raw Material Store'
  },
  address: { type: String, default: '' },
  contactPerson: { type: String, default: '' },
  phone: { type: String, default: '' },
  isDefault: { type: Boolean, default: false },
  isActive: { type: Boolean, default: true },
  allowedUserIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User' }]
}, { timestamps: true });

export default mongoose.model('Warehouse', WarehouseSchema);

