const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildFilings, validateSettings, DEFAULT_SETTINGS, kolkataDate } = require('../services/gstFiling');
const monthly = { frequency: 'monthly', stateCode: '07', startPeriod: '2026-12', overrides: {} };
const now = (date) => new Date(`${date}T12:00:00+05:30`);
const find = (rows, key) => rows.find((row) => row.key === key);
test('confirmed Delhi QRMP configuration produces 13th and 24th deadlines across year end', () => {
  assert.deepEqual(DEFAULT_SETTINGS, { frequency: 'quarterly', stateCode: '07', startPeriod: '2026-10', overrides: {} });
  const rows = buildFilings(DEFAULT_SETTINGS, [], now('2026-12-29'));
  assert.equal(rows.length, 2);
  assert.equal(rows[0].dueDate, '2027-01-13');
  assert.equal(rows[1].dueDate, '2027-01-24');
  assert.equal(rows[0].periodLabel, 'Oct–Dec 2026');
  assert.equal(rows.some((row) => row.alert), false);
  const south = buildFilings({ ...DEFAULT_SETTINGS, stateCode: '29' }, [], now('2026-12-29'));
  assert.equal(south[1].dueDate, '2027-01-22');
});
test('monthly filing alerts use strictly fewer than ten calendar days, with the required urgency and messages', () => {
  for (const [date, days, alert, message, tone] of [
    ['2027-01-01', 10, false, 'GSTR-1 due in 10 days', 'upcoming'],
    ['2027-01-02', 9, true, 'GSTR-1 due in 9 days', 'upcoming'],
    ['2027-01-07', 4, true, 'GSTR-1 due in 4 days', 'upcoming'],
    ['2027-01-08', 3, true, 'GSTR-1 due in 3 days', 'urgent'],
    ['2027-01-09', 2, true, 'GSTR-1 due in 2 days', 'urgent'],
    ['2027-01-10', 1, true, 'GSTR-1 due tomorrow', 'urgent'],
    ['2027-01-11', 0, true, 'GSTR-1 due today', 'urgent'],
    ['2027-01-12', -1, true, 'GSTR-1 filing overdue', 'urgent'],
  ]) {
    const row = find(buildFilings(monthly, [], now(date)), 'GSTR-1:2026-12');
    assert.equal(row.daysRemaining, days); assert.equal(row.alert, alert); assert.equal(row.message, message); assert.equal(row.tone, tone);
  }
});
test('both returns can alert simultaneously and filing suppresses only the matching return and period', () => {
  const rows = buildFilings(monthly, [], now('2027-01-11'));
  assert.equal(rows.filter((row) => row.alert).length, 2);
  assert.equal(find(rows, 'GSTR-3B:2026-12').daysRemaining, 9);
  const filed = [{ returnType: 'GSTR-1', period: '2026-12', filedAt: '2027-01-11T00:00:00Z' }];
  const next = buildFilings(monthly, filed, now('2027-02-12'));
  assert.equal(find(next, 'GSTR-1:2026-12').alert, false);
  assert.equal(find(next, 'GSTR-1:2027-01').alert, true);
  assert.equal(find(next, 'GSTR-3B:2026-12').status, 'overdue');
  assert.equal(find(next, 'GSTR-3B:2026-12').filedAt, null);
});
test('quarter transitions retain unfiled overdue returns and deadline overrides apply independently', () => {
  const rows = buildFilings(DEFAULT_SETTINGS, [], now('2027-04-15'));
  assert.equal(find(rows, 'GSTR-1:2026-10-Q').status, 'overdue');
  assert.equal(find(rows, 'GSTR-1:2027-01-Q').dueDate, '2027-04-13');
  assert.equal(find(rows, 'GSTR-3B:2027-01-Q').dueDate, '2027-04-24');
  const extended = buildFilings({ ...DEFAULT_SETTINGS, overrides: { 'GSTR-1:2026-10-Q': '2027-01-30' } }, [], now('2027-01-25'));
  assert.equal(find(extended, 'GSTR-1:2026-10-Q').daysRemaining, 5);
  assert.equal(find(extended, 'GSTR-1:2026-10-Q').overridden, true);
  assert.equal(find(extended, 'GSTR-3B:2026-10-Q').status, 'overdue');
});
test('Asia/Kolkata midnight and leap-year month ends use calendar dates independently of host timezone', () => {
  assert.equal(kolkataDate(new Date('2027-01-10T18:29:59Z')), '2027-01-10');
  assert.equal(kolkataDate(new Date('2027-01-10T18:30:00Z')), '2027-01-11');
  const before = find(buildFilings(monthly, [], new Date('2027-01-10T18:29:59Z')), 'GSTR-1:2026-12');
  const after = find(buildFilings(monthly, [], new Date('2027-01-10T18:30:00Z')), 'GSTR-1:2026-12');
  assert.equal(before.daysRemaining, 1); assert.equal(after.daysRemaining, 0);
  const feb = buildFilings({ ...monthly, startPeriod: '2028-02' }, [], now('2028-02-29'));
  assert.equal(feb[0].dueDate, '2028-03-11');
  assert.equal(feb[1].dueDate, '2028-03-20');
});
test('invalid settings and impossible extension dates are rejected', () => {
  for (const patch of [{ frequency: 'annual' }, { stateCode: '00' }, { startPeriod: '2026-13' }, { frequency: 'quarterly', startPeriod: '2026-11' }, { overrides: { 'GSTR-1:2026-12': '2027-02-30' } }, { overrides: { 'other:2026-12': '2027-02-01' } }]) {
    assert.throws(() => validateSettings({ ...monthly, ...patch }));
  }
});
