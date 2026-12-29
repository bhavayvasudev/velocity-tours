const mongoose = require('mongoose');

// A short-lived download receipt; business records are only in the download.
module.exports = mongoose.model('CleanupBackup', new mongoose.Schema({
  administratorId: { type: String, required: true },
  fingerprint: { type: String, required: true },
  selection: { type: [mongoose.Schema.Types.Mixed], required: true },
  expiresAt: { type: Date, required: true, index: { expires: 0 } },
}));
