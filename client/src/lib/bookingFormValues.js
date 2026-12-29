export const defaultFormValues = () => ({
  name: "",
  vendorName: '',
  vendorId: '',
  clientName: "",
  totalClientPayment: "",
  clientPaidAmount: "",
  date: new Date().toISOString().split("T")[0],
  invoiceNumber: "",
  paymentStatus: "pending",
  paymentMode: "",
  paymentDate: "",
  bankName: "",
  paymentReference: "",
  remarks: "",
});

export const bookingToFormValues = (booking) => ({
  name: booking.name || "",
  vendorName: booking.vendorName || '',
  vendorId: booking.vendorId || '',
  clientName: booking.clientName || "",
  totalClientPayment: booking.totalClientPayment ?? "",
  clientPaidAmount: booking.clientPaidAmount ?? "",
  date: booking.date ? new Date(booking.date).toISOString().split("T")[0] : "",
  invoiceNumber: booking.invoiceNumber || "",
  paymentStatus: booking.paymentStatus || "pending",
  paymentMode: booking.paymentMode || "",
  paymentDate: booking.paymentDate ? new Date(booking.paymentDate).toISOString().split("T")[0] : "",
  bankName: booking.bankName || "",
  paymentReference: booking.paymentReference || "",
  remarks: booking.remarks || "",
});

