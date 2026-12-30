import { useRef } from 'react';
import { useForm, useWatch, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { expenseSchema, emptyExpenseValues, saveExpense } from '../lib/expenseForm';
import { expenseToForm } from '../lib/expenseAmounts';
import { useVendorHistory } from '../lib/useVendorHistory';
import { useNotice } from './ui/NoticeProvider';
import { PAYMENT_MODE_OPTIONS } from '../lib/paymentModes';
import { EXPENSE_CATEGORY_OPTIONS } from '../lib/expenseCategories';
import VendorAutocomplete from './VendorAutocomplete';
import ExpenseAmountFields from './ExpenseAmountFields';
import Dialog from './ui/Dialog';
import Button from './ui/Button';
import Select from './ui/Select';
import { TextInput, TextAreaField } from './ui/Field';

export default function ExpenseEditor({ expense: editingExpense, bookings, bookingId, refreshSource, onSaved, onClose }) {
  const vendorHistory = useVendorHistory();
  const notify = useNotice();
  const submitting = useRef(false);
  const { register, handleSubmit, control, setValue, setError, formState: { errors, isSubmitting } } = useForm({
    resolver: zodResolver(expenseSchema),
    defaultValues: editingExpense ? expenseToForm(editingExpense) : emptyExpenseValues(bookingId),
  });
  const watchedAmounts = useWatch({ control });
  const onSubmit = async (values) => {
    if (values.paidAmount < (editingExpense?.paidAmount || 0)) {
      setError('paidAmount', { message: 'Recorded payments cannot be reduced through editing. Use a confirmed reversal.' });
      return;
    }
    try {
      const saved = await saveExpense(values, { expenseId: editingExpense?._id, bookingId, refreshSource });
      onSaved(saved);
      vendorHistory.remember(saved.vendorName);
    } catch (error) {
      notify(error.message || 'Expense could not be saved. Check your connection and try again.');
    }
  };
  // Lock before async validation so click and Enter cannot start overlapping
  // submissions or clear the pending state while an earlier save is running.
  const submit = (event) => {
    if (submitting.current) { event?.preventDefault?.(); return; }
    submitting.current = true;
    return handleSubmit(onSubmit)(event).finally(() => { submitting.current = false; });
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => { if (!open && !submitting.current) onClose(); }}
      title={editingExpense ? 'Edit Expense' : bookingId ? 'Add booking cost' : 'Add Expense'}
      description={bookingId && !editingExpense
        ? 'Unpaid costs added here belong to this booking and are removed with it. Recorded payments require cancellation or reversal.'
        : 'Update the expense and cumulative amount paid. Recorded payments require reversal before they can be reduced.'}
      size="lg"
      footer={
        <Button fullWidth loading={isSubmitting} onPress={submit}>
          Save Expense
        </Button>
      }
    >
      <form noValidate onSubmit={submit} className="space-y-6">
        <div className="space-y-4">
          <h3 className="text-xs font-bold uppercase tracking-wide text-slate-400">Expense Details</h3>

          <Controller
            control={control}
            name="bookingId"
            render={({ field }) => (
              <Select
                label="Trip"
                value={field.value}
                onChange={field.onChange}
                placeholder="Which booking is this expense for?"
                options={[...bookings].filter((b) => !(bookingId || editingExpense) || b._id === (bookingId || editingExpense.bookingId))
                  .sort((a, b) => new Date(b.date) - new Date(a.date)).map((b) => ({ value: b._id, label: `${b.clientName} — ${b.name}` }))}
              />
            )}
          />
          {errors.bookingId && <p className="text-xs font-medium text-[var(--color-danger)] -mt-2">{errors.bookingId.message}</p>}

          <div className="grid grid-cols-2 gap-3">
            <TextInput label="Expense Date" type="date" error={errors.date?.message} {...register("date")} />
            <Controller control={control} name="vendorName" render={({ field }) => <VendorAutocomplete label="Vendor / Payee" placeholder="e.g. RIYA, TBO" error={errors.vendorName?.message} {...field} onChange={(name) => { field.onChange(name); setValue('vendorId', ''); }} onSelect={(entry) => setValue('vendorId', entry?.id || '')} />} />
          </div>

          <Controller
            control={control}
            name="category"
            render={({ field }) => (
              <Select label="Expense Category" value={field.value} onChange={field.onChange} options={EXPENSE_CATEGORY_OPTIONS} placeholder="Select category" />
            )}
          />

          <ExpenseAmountFields values={{ ...watchedAmounts, legacyUnallocatedGst: editingExpense ? expenseToForm(editingExpense).legacyUnallocatedGst : 0 }} register={register} errors={errors} />
          <TextInput label="Amount Paid" type="number" min={editingExpense?.paidAmount || 0} max="999999999999.99" step="0.01" placeholder="0.00" error={errors.paidAmount?.message} {...register("paidAmount")} />
          <details className="form-section">
            <summary>Invoice & description</summary>
            <div className="space-y-4">
              <TextAreaField label="Description" placeholder="What is this expense for?" {...register("description")} />
              <div className="grid grid-cols-2 gap-3">
                <TextInput label="Invoice / Bill Number" placeholder="Optional" {...register("billNumber")} />
                <TextInput label="Invoice Date" type="date" {...register("billDate")} />
              </div>

            </div>
          </details>
        </div>

        <details className="form-section">
          <summary>Payment details & remarks</summary>
          <div className="space-y-4">

          <div className="grid grid-cols-2 gap-3">
            <Controller
              control={control}
              name="paymentMode"
              render={({ field }) => (
                <Select label="Payment Mode" value={field.value} onChange={field.onChange} options={PAYMENT_MODE_OPTIONS} placeholder="Select mode" />
              )}
            />
            <TextInput label="Bank Account" placeholder="Optional" {...register("bankName")} />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <TextInput label="Payment Date" type="date" {...register("paymentDate")} />
            <TextInput label="Transaction Ref / UTR" placeholder="Optional" {...register("transactionRef")} />
          </div>

          <TextAreaField label="Remarks" placeholder="Optional notes" {...register("notes")} />
          </div>
        </details>
      </form>
    </Dialog>
  );
}
