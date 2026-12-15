import mongoose from 'mongoose';

const QuotationSchema = new mongoose.Schema({
  quotationNumber: { type: String, required: true, unique: true }, // e.g. Q-0926-001
  date: { type: Date, default: Date.now },
  party: { type: mongoose.Schema.Types.Mixed }, // Customer details
  deliveryAddress: { type: String },
  employee: { type: String, default: '' },
  followedBy: { type: String, default: '' },
  status: { type: String, enum: ['Draft', 'Pending', 'Sent', 'Approved', 'Rejected', 'Converted'], default: 'Pending' },

  lineItems: [{
    templateId: { type: String }, // Can be string or ObjectId
    templateCode: { type: String },
    templateName: { type: String },
    name: { type: String },
    code: { type: String },
    id: { type: String },
    price: { type: Number, default: 0 },
    rate: { type: Number, default: 0 },
    rateType: { type: String, default: 'Rate / Sq.Ft' },
    isPieceRate: { type: Boolean, default: false },
    rateMode: { type: String, default: 'sqft' },
    qty: { type: Number, default: 1 },
    discount: { type: Number, default: 0 }, // percentage
    tax: { type: Number, default: 0 }, // percentage
    amount: { type: Number, default: 0 },
    measurements: { type: mongoose.Schema.Types.Mixed }, // e.g. { Width: 1500, Height: 1200 }
    dynamicData: { type: mongoose.Schema.Types.Mixed }, // Stores simulation preview, bom, results
    customFields: { type: mongoose.Schema.Types.Mixed }, // User inputs for dynamic category custom columns
    glass: { type: String, default: '' }
  }],

  profile: { type: String, default: '' },
  category: { type: String, default: '' },
  customColumns: [{ type: mongoose.Schema.Types.Mixed }],
  measurementType: { type: String, default: 'Tape Measurement' },
  rateType: { type: String, default: 'Rate / Sq.Ft' },

  extraCharges: {
    packingForwarding: {
      qty: { type: Number, default: 0 },
      rate: { type: Number, default: 0 },
      amount: { type: Number, default: 0 }
    },
    erectionScrew: {
      qty: { type: Number, default: 0 },
      rate: { type: Number, default: 0 },
      amount: { type: Number, default: 0 }
    },
    foam: {
      qty: { type: Number, default: 0 },
      rate: { type: Number, default: 0 },
      amount: { type: Number, default: 0 }
    },
    silicon: {
      qty: { type: Number, default: 0 },
      rate: { type: Number, default: 0 },
      amount: { type: Number, default: 0 }
    },
    customAccessories: [{
      id: { type: String },
      name: { type: String },
      type: { type: String, default: 'rate' },
      qty: { type: Number, default: 0 },
      rate: { type: Number, default: 0 },
      amount: { type: Number, default: 0 }
    }]
  },

  additionalCharges: [{
    label: { type: String },
    amount: { type: Number }
  }],

  discounts: [{
    label: { type: String },
    amount: { type: Number }
  }],

  discountPercent: { type: Number, default: 0 },
  discountAmount: { type: Number, default: 0 },
  subtotal: { type: Number, default: 0 },
  totalSqFt: { type: Number, default: 0 },
  totalQty: { type: Number, default: 0 },
  taxRate: { type: Number, default: 0 },
  taxAmount: { type: Number, default: 0 },
  roundOff: { type: Number, default: 0 },
  autoRound: { type: Boolean, default: false },
  amountReceived: { type: Number, default: 0 },
  paymentMode: { type: String },
  notes: { type: String },
  paymentTerms: { type: String, default: '1. Payment Terms : 60% Advance, Balance : 40% @ time of dispatch' },

  totalAmount: { type: Number, default: 0 }, // final calculated total
  orderRef: { type: String },
  customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer' },
  validUntil: { type: Date },
  revisionNumber: { type: Number, default: 1 },
  acceptedAt: { type: Date },
  rejectedAt: { type: Date },
  convertedSalesOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order' }
}, { timestamps: true });

export default mongoose.model('Quotation', QuotationSchema);
