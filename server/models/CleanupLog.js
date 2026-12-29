const mongoose = require('mongoose');

module.exports = mongoose.model('CleanupLog', new mongoose.Schema({
  action: { type: String, required: true },
  timestamp: { type: Date, default: Date.now },
  administrator: { id: String, email: String },
  affectedRecords: [new mongoose.Schema({ collection: String, id: String, action: String }, { _id: false, suppressReservedKeysWarning: true })],
}));
