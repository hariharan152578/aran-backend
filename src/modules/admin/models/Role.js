import mongoose from 'mongoose';

const PagePermissionSchema = new mongoose.Schema({
  visible: { type: Boolean, default: true },
  features: { type: mongoose.Schema.Types.Mixed, default: {} }
}, { _id: false });

const RoleSchema = new mongoose.Schema({
  name: {
    type: String,
    required: [true, 'Role name is required'],
    unique: true,
    trim: true
  },
  description: {
    type: String,
    default: ''
  },
  level: {
    type: Number,
    default: 5
  },
  isSystem: {
    type: Boolean,
    default: false
  },
  isActive: {
    type: Boolean,
    default: true
  },
  pagePermissions: {
    type: Map,
    of: PagePermissionSchema,
    default: {}
  }
}, { timestamps: true });

export default mongoose.model('Role', RoleSchema);
