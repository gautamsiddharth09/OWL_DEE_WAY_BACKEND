const mongoose = require('mongoose');

const customRequestSchema = new mongoose.Schema(
  {
    customer: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    category: {
      type: String,
      enum: ['food', 'gadgets', 'interior'],
      required: true,
    },
    title: { type: String, required: true },
    description: { type: String, required: true },
    phone: String,
    area: String,
    city: { type: String, default: 'Patna' },
    status: {
      type: String,
      enum: ['open', 'quoted', 'accepted', 'closed'],
      default: 'open',
    },
    quotes: [
      {
        seller: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
        shop: { type: mongoose.Schema.Types.ObjectId, ref: 'Shop' },
        price: Number,
        note: String,
        at: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

module.exports = mongoose.model('CustomRequest', customRequestSchema);
