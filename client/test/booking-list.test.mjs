import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bookingListParams } from '../src/lib/bookingListParams.js';
import { formatMoney } from '../src/lib/money.js';

test('booking list and export use the same local calendar bounds and filters', () => {
  const monthly = bookingListParams({ search: ' Customer ', filterType: 'monthly', year: 2026, month: 11, sorting: [{ id: 'totalClientPayment', desc: false }] });
  assert.equal(monthly.get('from'), new Date(2026, 11, 1).toISOString());
  assert.equal(monthly.get('to'), new Date(2027, 0, 1).toISOString());
  assert.equal(monthly.get('search'), 'Customer');
  assert.equal(monthly.get('sort'), 'totalClientPayment');
  assert.equal(monthly.get('direction'), 'asc');
  assert.equal(monthly.has('page'), false, 'Exports must not inherit page truncation');
  const fy = bookingListParams({ filterType: 'yearly', year: 2026 });
  assert.equal(fy.get('from'), new Date(2026, 3, 1).toISOString());
  assert.equal(fy.get('to'), new Date(2027, 3, 1).toISOString());
  const quarter = bookingListParams({ filterType: 'quarterly', quarter: 'Q4', year: 2026 });
  assert.equal(quarter.get('from'), new Date(2027, 0, 1).toISOString());
  assert.equal(quarter.get('to'), new Date(2027, 3, 1).toISOString());
});

test('INR formatting preserves paise and Indian grouping without changing whole-rupee display', () => {
  assert.equal(formatMoney(123456.75), '₹1,23,456.75');
  assert.equal(formatMoney(11800.5), '₹11,800.50');
  assert.equal(formatMoney(11800), '₹11,800');
  assert.equal(formatMoney(undefined), '₹0');
});
