import { test } from 'node:test';
import assert from 'node:assert/strict';
import { expenseSchema, emptyExpenseValues, saveExpense, applySavedExpense } from '../src/lib/expenseForm.js';
import { expenseToForm } from '../src/lib/expenseAmounts.js';
import { readCachedJson, seedQueryCache, setQueryAccount } from '../src/lib/queryCache.js';

const existing = {
  ...emptyExpenseValues('booking'), _id: 'expense', vendorName: 'Vendor',
  baseAmount: 100, inputCgst: 9, inputSgst: 9, inputIgst: 0, tdsAmount: 2,
  amount: 120, inputGst: 18, paidAmount: 10.25, paymentStatus: 'partial', amountBasis: 'base-gst',
};

test('shared expense validation preserves decimal payments and rejects invalid money and overpayment', () => {
  const values = expenseToForm(existing);
  for (const paidAmount of ['10.25', '100.01', '120.00']) {
    assert.equal(expenseSchema.parse({ ...values, paidAmount }).paidAmount, Number(paidAmount));
  }
  for (const paidAmount of [-1, '10.251', '1e2', null, true, Infinity, 120.01, 1000000000000]) {
    assert.equal(expenseSchema.safeParse({ ...values, paidAmount }).success, false, String(paidAmount));
  }
  assert.equal(expenseSchema.parse({ ...values, paidAmount: '' }).paidAmount, 0);
  assert.equal(expenseSchema.safeParse({ ...values, baseAmount: '' }).success, false);
});

test('both expense entry points issue the same absolute PUT and invalidate peer snapshots', async (t) => {
  globalThis.window = new EventTarget();
  t.mock.property(globalThis, 'BroadcastChannel', undefined);
  setQueryAccount('expense-editor');
  t.after(() => { setQueryAccount(null); delete globalThis.window; });
  const calls = [], sources = [];
  window.addEventListener('velocity:query-refresh', (event) => sources.push(event.detail.source));
  const saved = { ...existing, paidAmount: 25.75 };
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, method: options.method, body: JSON.parse(options.body) });
    return Response.json(saved);
  });
  const values = { ...expenseToForm(existing), paidAmount: '25.75' };
  for (const refreshSource of ['expenses', 'booking-details']) {
    for (const key of ['/api/bookings', '/api/expenses', '/api/vendors/vendor']) seedQueryCache(key, [], 'expense-editor');
    assert.deepEqual(await saveExpense(values, {
      expenseId: existing._id, ...(refreshSource === 'booking-details' ? { bookingId: 'booking' } : {}), refreshSource,
    }), saved);
    for (const key of ['/api/bookings', '/api/expenses', '/api/vendors/vendor']) assert.equal(readCachedJson(key), undefined);
  }
  assert.deepEqual(calls[0], calls[1]);
  assert.equal(calls.length, 2, 'Each save needs one mutation and no follow-up reads');
  assert.equal(calls[0].url, '/api/expenses/expense');
  assert.equal(calls[0].method, 'PUT');
  assert.equal(calls[0].body.paidAmount, 25.75, 'Payment is cumulative, never added again on retries');
  assert.equal(calls[0].body.amount, 120);
  assert.equal(calls[0].body.inputGst, 18);
  assert.equal(calls[0].body.tdsAmount, 2);
  assert.equal('_id' in calls[0].body, false);
  assert.deepEqual(sources, ['expenses', 'booking-details']);
});

test('shared expense creation preserves independent versus booking-generated endpoints', async (t) => {
  globalThis.window = new EventTarget();
  t.mock.property(globalThis, 'BroadcastChannel', undefined);
  t.after(() => { delete globalThis.window; });
  const calls = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push({ url, method: options.method });
    return Response.json(existing);
  });
  await saveExpense(existing);
  await saveExpense(existing, { bookingId: 'booking' });
  assert.deepEqual(calls, [
    { url: '/api/expenses', method: 'POST' },
    { url: '/api/expenses/booking/booking', method: 'POST' },
  ]);
});

test('failed saves leave the expense and cached balances intact', async (t) => {
  globalThis.window = new EventTarget();
  setQueryAccount('failed-expense');
  t.after(() => { setQueryAccount(null); delete globalThis.window; });
  seedQueryCache('/api/expenses', [existing], 'failed-expense');
  t.mock.method(globalThis, 'fetch', async () => Response.json({ message: 'Recorded payments cannot be reduced.' }, { status: 409 }));
  await assert.rejects(saveExpense({ ...existing, paidAmount: 0 }, { expenseId: 'expense' }), /Recorded payments/);
  assert.deepEqual(readCachedJson('/api/expenses'), [existing]);
});

test('confirmed responses immediately replace totals and status without duplicating an expense', () => {
  const saved = { ...existing, paidAmount: 120, paymentStatus: 'paid' };
  const once = applySavedExpense([existing], saved, 'booking');
  assert.deepEqual(once, [saved]);
  assert.deepEqual(applySavedExpense(once, saved), [saved]);
  assert.deepEqual(applySavedExpense([], saved), [saved]);
  assert.deepEqual(applySavedExpense([existing], saved, 'another-booking'), []);
  assert.equal(once[0].amount - once[0].paidAmount, 0);
});
