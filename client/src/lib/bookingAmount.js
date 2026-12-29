export function bookingAmountError(value, received = 0) {
  const validType = typeof value === 'number' || typeof value === 'string';
  const raw = validType ? String(value).trim() : '';
  const number = Number(raw);
  if (!/^\d+(?:\.\d{1,2})?$/.test(raw) || !Number.isFinite(number) || number <= 0 || number > 999999999999.99) {
    return 'Enter a positive INR amount with at most 2 decimal places (maximum 999999999999.99).';
  }
  if (number < Number(received)) return 'Booking value cannot be less than recorded receipts.';
  return '';
}
