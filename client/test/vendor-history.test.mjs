import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vendorHistoryKey, readVendorHistory, writeVendorHistory, rememberVendor, removeVendor, vendorSuggestions } from '../src/lib/vendorHistory.js';

const storageFixture = () => {
  const values = new Map();
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
};
test('vendor history requires an authenticated account and is scoped to account and business workspace', () => {
  assert.equal(vendorHistoryKey(null), null);
  assert.equal(vendorHistoryKey({ email: 'private@example.com' }), null);
  assert.notEqual(vendorHistoryKey({ id: 'a' }), vendorHistoryKey({ id: 'b' }));
  assert.notEqual(vendorHistoryKey({ id: 'a' }, 'one'), vendorHistoryKey({ id: 'a' }, 'two'));
  const storage = storageFixture();
  writeVendorHistory(vendorHistoryKey({ id: 'a' }), rememberVendor([], 'RIYA'), storage);
  assert.deepEqual(readVendorHistory(vendorHistoryKey({ id: 'b' }), storage), []);
  assert.deepEqual(readVendorHistory(null, { getItem() { throw new Error('must not read'); } }), []);
});
test('successful usage is trimmed, case-insensitively deduplicated, and persists with only minimal metadata', () => {
  const key = vendorHistoryKey({ id: 'owner' });
  const storage = storageFixture();
  let entries = rememberVendor([], '  RIYA   Travels  ', 10);
  entries = rememberVendor(entries, 'Riya Travels', 20);
  writeVendorHistory(key, entries.map((entry) => ({ ...entry, token: 'never-persist', amount: 123, customer: 'never-persist' })), storage);
  assert.deepEqual(readVendorHistory(key, storage), [{ name: 'Riya Travels', uses: 2, lastUsed: 20 }]);
  assert.equal(storage.getItem(key).includes('never-persist'), false);
  assert.deepEqual(rememberVendor(entries, '  '), entries);
});
test('combined suggestions retain registered IDs and names, deduplicate, and filter instantly without fetching', () => {
  const local = rememberVendor([], 'riya', 20);
  const suggestions = vendorSuggestions(local, [{ _id: 'riya-id', name: 'RIYA' }, { _id: 'tbo-id', name: 'TBO' }, { _id: 'duplicate-id', name: 'riya' }], '', 20);
  assert.equal(suggestions.length, 2);
  assert.deepEqual(suggestions[0], { name: 'RIYA', uses: 1, lastUsed: 20, id: 'riya-id' });
  assert.equal(vendorSuggestions(local, [{ _id: 'tbo-id', name: 'TBO' }], ' tb ', 20)[0].id, 'tbo-id');
  assert.equal(vendorSuggestions(local, [], 'completely new', 20).length, 0);
});
test('ranking rewards recent and frequent use and local history remains bounded to 200 names', () => {
  const now = 10 * 604800000;
  const entries = [{ name: 'Recent', uses: 1, lastUsed: now }, { name: 'Frequent', uses: 50, lastUsed: now - 604800000 }, { name: 'Old', uses: 1, lastUsed: 1 }];
  assert.deepEqual(vendorSuggestions(entries, [], '', now).map((entry) => entry.name), ['Frequent', 'Recent', 'Old']);
  let remembered = [];
  for (let i = 0; i < 250; i++) remembered = rememberVendor(remembered, `Vendor ${i}`, i + 1);
  assert.equal(remembered.length, 200);
  assert.equal(remembered[0].name, 'Vendor 249');
  assert.equal(remembered.some((entry) => entry.name === 'Vendor 0'), false);
});
test('removal persists and hides registered suggestions without deleting registered vendors; a new successful save restores it', () => {
  const directory = [{ _id: 'id', name: 'RIYA' }];
  const removed = removeVendor(rememberVendor([], 'RIYA', 10), 'riya', 20);
  const storage = storageFixture();
  writeVendorHistory('test', removed, storage);
  assert.deepEqual(vendorSuggestions(readVendorHistory('test', storage), directory), []);
  assert.equal(directory.length, 1);
  assert.equal(vendorSuggestions(rememberVendor(removed, 'RIYA', 30), directory)[0].id, 'id');
});
test('unavailable, malformed, incompatible and partially corrupted storage never breaks entry or submission', () => {
  const broken = { getItem() { throw new Error('disabled'); }, setItem() { throw new Error('quota'); } };
  assert.deepEqual(readVendorHistory('test', broken), []);
  assert.doesNotThrow(() => writeVendorHistory('test', rememberVendor([], 'RIYA'), broken));
  const storage = storageFixture();
  for (const value of ['invalid-json', 'null', '{"version":2,"entries":[]}', '{"version":1,"entries":{}}']) {
    storage.setItem('test', value); assert.deepEqual(readVendorHistory('test', storage), []);
  }
  storage.setItem('test', JSON.stringify({ version: 1, entries: [null, {}, { name: 'Bad', uses: -1, lastUsed: 3 }, { name: 'RIYA', uses: 1, lastUsed: 10 }, { name: 'riya', uses: 2, lastUsed: 20 }] }));
  assert.deepEqual(readVendorHistory('test', storage), [{ name: 'riya', uses: 2, lastUsed: 20 }]);
});
