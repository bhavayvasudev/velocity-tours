import { taxComponents } from './gst.js';
import { subtractMoney } from './money.js';

export function serviceTaxReportRows(bookings, costs) {
  return bookings.map((booking) => {
    const vendorCost = costs.get(booking._id) || {};
    // Preserve this report's existing individual tax calculations.
    const clientTax = taxComponents(booking.totalClientPayment);
    return {
      income: booking.totalClientPayment,
      profit: subtractMoney(booking.totalClientPayment, vendorCost.totalVendorCost || 0),
      outputGst: clientTax.totalTax,
      clientCGST: clientTax.cgst,
      clientSGST: clientTax.sgst,
      clientIGST: 0,
      inputGst: vendorCost.inputGst || 0,
      vendorCGST: vendorCost.inputCgst || 0,
      vendorSGST: vendorCost.inputSgst || 0,
      vendorIGST: vendorCost.inputIgst || 0,
    };
  });
}
