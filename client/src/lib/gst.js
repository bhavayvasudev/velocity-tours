import { toPaise } from './money.js';

// Keep the existing 18% inclusive output-tax model, rounding only at the
// final paise boundary. CGST + SGST always equals the invoice's total tax.
export function taxComponents(inclusiveAmount) {
  const paise = toPaise(inclusiveAmount);
  const sign = paise < 0 ? -1 : 1;
  const absolute = BigInt(Math.abs(paise));
  const basePaise = Number((absolute * 100n + 59n) / 118n) * sign;
  const taxPaise = paise - basePaise;
  const cgstPaise = Math.round(taxPaise / 2);
  return { base: basePaise / 100, totalTax: taxPaise / 100, cgst: cgstPaise / 100, sgst: (taxPaise - cgstPaise) / 100 };
}
