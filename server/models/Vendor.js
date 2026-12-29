const mongoose = require('mongoose');

const VendorSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, unique: true },
    normalizedName: { type: String },
    notes: { type: String, default: "" },
  },
  { timestamps: true }
);

// New writes are unique even when differently cased submissions race. The
// partial index leaves historical rows without this optional key untouched.
VendorSchema.index({ normalizedName: 1 }, { unique: true, partialFilterExpression: { normalizedName: { $type: 'string' } } });
VendorSchema.pre('validate', function () {
  if (typeof this.name === 'string') {
    this.name = this.name.trim().replace(/\s+/g, ' ');
    this.normalizedName = this.name.toLowerCase();
  }
});

module.exports = mongoose.model('Vendor', VendorSchema);
