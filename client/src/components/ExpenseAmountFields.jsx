import { TextInput } from './ui/Field';
import { expenseAmountFields, expenseTotals } from '../lib/expenseAmounts';
import { formatMoney } from '../lib/money';
const labels = { baseAmount: 'Base Amount', inputCgst: 'Input CGST', inputSgst: 'Input SGST', inputIgst: 'Input IGST', tdsAmount: 'TDS Amount' };
export default function ExpenseAmountFields({ values, onChange, register, errors = {} }) {
  const totals = expenseTotals(values);
  return <div className="space-y-3">
    <div className="grid grid-cols-2 gap-3">
      {expenseAmountFields.map((field, index) => <TextInput key={field} label={labels[field]} className={index === 0 ? 'col-span-2' : ''}
        type="number" min="0" max="999999999999.99" step="0.01" inputMode="decimal" placeholder="0.00" required={index === 0}
        error={errors[field]?.message}
        {...(register ? register(field) : { value: values[field] ?? '', onChange: (event) => onChange({ ...values, [field]: event.target.value }) })} />)}
    </div>
    {values.legacyUnallocatedGst > 0 && <p className="text-xs text-[var(--color-text-muted)]">This legacy bill has {formatMoney(values.legacyUnallocatedGst)} GST without a component breakdown. Allocate it to CGST, SGST or IGST before saving.</p>}
    <div className="expense-whole-amount">
      <span>Whole Amount <small>Base + CGST + SGST + IGST + TDS</small></span>
      <output aria-live="polite">{formatMoney(Number.isFinite(totals.amount) ? totals.amount : 0)}</output>
    </div>
    <p className="text-xs text-[var(--color-text-muted)]">Input GST: {formatMoney(Number.isFinite(totals.inputGst) ? totals.inputGst : 0)}. TDS is added to the whole amount and excluded from GST.</p>
  </div>;
}
