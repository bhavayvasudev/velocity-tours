const mongoose = require('mongoose');
const schema = new mongoose.Schema({
  _id: { type: String, default: 'velocity-tours' },
  frequency: { type: String, enum: ['monthly', 'quarterly'], required: true },
  stateCode: { type: String, required: true },
  startPeriod: { type: String, required: true }, // First month of the first tracked period
  overrides: { type: Map, of: String, default: {} }, // return:period => YYYY-MM-DD
}, { timestamps: true });
module.exports = mongoose.model('GstSettings', schema);
