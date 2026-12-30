import { z } from 'zod';
import { validMoney } from './money.js';
import { expenseTotals } from './expenseAmounts.js';
import { apiFetch, authHeaders } from './api.js';

const monetary = z.union([z.string(), z.number()])
  .refine(validMoney, 'Use at most 2 decimal places (maximum 999999999999.99).').transform(Number);
const optionalMoney = z.preprocess((value) => value === '' || value === undefined ? 0 : value, monetary);

// Both entry points validate and submit the same cumulative payment value.
export const expenseSchema = z.object({
  bookingId: z.string().min(1, 'Pick a booking'),
  date: z.string().min(1, 'Expense date is required'),
  vendorName: z.string().trim().min(1, 'Vendor name is required').max(200),
  vendorId: z.string().optional(),
  category: z.string().optional(),
  description: z.string().optional(),
  billNumber: z.string().optional(),
  billDate: z.string().optional(),
  baseAmount: monetary,
  inputCgst: optionalMoney,
  inputSgst: optionalMoney,
  inputIgst: optionalMoney,
  tdsAmount: optionalMoney,
  paidAmount: optionalMoney,
  paymentMode: z.string().optional(),
  bankName: z.string().optional(),
  paymentDate: z.string().optional(),
  transactionRef: z.string().optional(),
  notes: z.string().optional(),
}).superRefine((values, context) => {
  if (values.paidAmount > expenseTotals(values).amount) {
    context.addIssue({ code: 'custom', path: ['paidAmount'], message: 'Amount paid cannot exceed the whole amount.' });
  }
});

export const emptyExpenseValues = (bookingId = '') => ({
  bookingId, date: new Date().toISOString().slice(0, 10), vendorName: '', vendorId: '',
  category: '', description: '', billNumber: '', billDate: '', baseAmount: '',
  inputCgst: 0, inputSgst: 0, inputIgst: 0, tdsAmount: 0, paidAmount: '',
  paymentMode: '', bankName: '', paymentDate: '', transactionRef: '', notes: '',
});

export async function saveExpense(values, { expenseId, bookingId, refreshSource } = {}) {
  const validated = expenseSchema.parse(values);
  const path = expenseId ? `/expenses/${expenseId}` : bookingId ? `/expenses/booking/${bookingId}` : '/expenses';
  const response = await apiFetch(`/api${path}`, {
    method: expenseId ? 'PUT' : 'POST', refreshSource,
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ ...validated, amountBasis: 'base-gst', ...expenseTotals(validated) }),
  });
  const expense = await response.json();
  if (!response.ok) throw new Error(expense.message || 'Expense could not be saved.');
  return expense;
}

export function applySavedExpense(expenses, saved, bookingId) {
  if (bookingId && saved.bookingId !== bookingId) return expenses.filter((expense) => expense._id !== saved._id);
  const index = expenses.findIndex((expense) => expense._id === saved._id);
  if (index < 0) return [...expenses, saved];
  return expenses.map((expense) => expense._id === saved._id ? saved : expense);
}
