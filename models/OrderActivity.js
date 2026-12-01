const mongoose = require('mongoose');

const orderActivitySchema = new mongoose.Schema(
  {
    order: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    previousStatus: String,
    newStatus: { type: String, required: true },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    actorRole: String,
    remarks: String,
  },
  { timestamps: true }
);

module.exports = mongoose.model('OrderActivity', orderActivitySchema);
