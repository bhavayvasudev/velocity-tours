const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  workspace: { type: String, default: 'velocity-tours' },
  returnType: { type: String, enum: ['GSTR-1', 'GSTR-3B'], required: true },
  period: { type: String, required: true },
  filedAt: { type: Date, required: true },
  filedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });
schema.index({ workspace: 1, returnType: 1, period: 1 }, { unique: true });
module.exports = mongoose.model('GstFiling', schema);
