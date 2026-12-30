const { test } = require('node:test');
const assert = require('node:assert/strict');
const { paymentChange } = require('../services/bookingRelations');
const change = (row) => paymentChange({ _id: 'cash', ...row }, new Set(['deleted-booking']), new Set(['deleted-expense']));

test('exclusive payments are removed, while shared top-level and allocation links retain their source amounts', () => {
  assert.equal(change({ bookingId: 'deleted-booking', amount: 10 }).action, 'delete');
  assert.equal(change({ amount: 10, allocations: [{ bookingId: 'deleted-booking', amount: 10 }] }).action, 'delete');
  const top = change({ bookingId: 'deleted-booking', expenseId: 'keep-expense', amount: 10 });
  assert.equal(top.action, 'update');
  assert.deepEqual(top.unset, { bookingId: '' });
  assert.equal('amount' in top.set, false);
  const shared = change({ amount: 30, allocations: [
    { bookingId: 'deleted-booking', expenseId: 'keep-expense', amount: 10 },
    { bookingId: 'keep-booking', expenseId: 'deleted-expense', amount: 20 },
  ] });
  assert.deepEqual(shared.set.allocations, [{ expenseId: 'keep-expense', amount: 10 }, { bookingId: 'keep-booking', amount: 20 }]);
  assert.equal('amount' in shared.set, false);
  const remainder = change({ amount: .30, allocations: [{ bookingId: 'deleted-booking', amount: .10 }] });
  assert.equal(remainder.action, 'update');
  assert.deepEqual(remainder.set.allocations, []);
  assert.equal(change({ amount: 10, bookingId: 'keep-booking' }), null);
});
