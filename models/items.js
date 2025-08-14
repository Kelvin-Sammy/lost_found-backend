const mongoose = require('mongoose');

const itemSchema = new mongoose.Schema({
  title: { type: String, required: true },
  description: { type: String },
  category: { type: String, required: true }, // e.g. Electronics, Wallet, Keys
  location: { type: String, required: true },
  dateLostFound: { type: Date, required: true },
  photoUrl: { type: String }, // for photo uploads later
  reportedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  status: {
    type: String,
    enum: ['lost', 'found'],
    required: true,
  },
  isClaimed: { type: Boolean, default: false },
  isVerified: { type: Boolean, default: false }, // for admin verification
}, { timestamps: true });

module.exports = mongoose.model('Item', itemSchema);
