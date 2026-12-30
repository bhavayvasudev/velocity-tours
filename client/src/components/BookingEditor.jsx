import { useForm, Controller, useWatch } from 'react-hook-form';
import { useRef, useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { bookingAmountError } from '../lib/bookingAmount';
import { defaultFormValues, bookingToFormValues } from '../lib/bookingFormValues';
import { formatMoney, subtractMoney } from '../lib/money';
import VendorAutocomplete from './VendorAutocomplete';
import { PAYMENT_MODE_OPTIONS } from '../lib/paymentModes';
import Dialog from './ui/Dialog';
import Button from './ui/Button';
import Select from './ui/Select';
import { TextInput } from './ui/Field';

const bookingSchema = z.object({
  name: z.string().min(1, "Trip name is required"),
  vendorName: z.string().trim().max(200).optional(),
  vendorId: z.string().optional(),
  clientName: z.string().min(1, "Customer name is required"),
  totalClientPayment: z.union([z.string(), z.number()]).refine((value) => !bookingAmountError(value), 'Enter a positive INR amount with at most 2 decimal places.').transform(Number),
  clientPaidAmount: z.coerce.number().min(0, "Cannot be negative").max(999999999999.99).refine((value) => /^\d+(?:\.\d{1,2})?$/.test(String(value)), 'Use at most 2 decimal places.').optional(),
  date: z.string().min(1, "Date is required"),
  invoiceNumber: z.string().optional(),
  paymentStatus: z.enum(["paid", "partial", "pending"]).default("pending"),
  paymentMode: z.string().optional(),
  paymentDate: z.string().optional(),
  bankName: z.string().optional(),
  paymentReference: z.string().optional(),
  remarks: z.string().optional(),
}).refine((data) => data.totalClientPayment >= (data.clientPaidAmount || 0), { path: ['totalClientPayment'], message: 'Booking value cannot be less than recorded receipts.' });

export default function BookingEditor({ booking: editingBooking, onClose, onSave }) {
  const {
    register,
    handleSubmit,
    control,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(bookingSchema),
    defaultValues: editingBooking ? bookingToFormValues(editingBooking) : defaultFormValues(),
  });
  const saving = useRef(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submit = async (event) => {
    event?.preventDefault?.();
    if (saving.current) return;
    saving.current = true;
    setIsSubmitting(true);
    try { await handleSubmit(onSave)(event); }
    finally { saving.current = false; setIsSubmitting(false); }
  };

  const [watchedTotal, watchedPaid] = useWatch({ control, name: ['totalClientPayment', 'clientPaidAmount'] });
  const pendingAmount = Math.max(subtractMoney(watchedTotal, watchedPaid), 0);

  return (
      <Dialog
        open
        onOpenChange={(open) => { if (!open && !isSubmitting) onClose(); }}
        title={editingBooking ? "Edit Booking" : "New Booking"}
        size="lg"
        footer={
          <Button fullWidth loading={isSubmitting} onPress={submit}>
            {editingBooking ? "Save Changes" : "Create Booking"}
          </Button>
        }
      >
        <form onSubmit={submit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TextInput label="Trip Name" placeholder="e.g. Dubai Family Trip" error={errors.name?.message} {...register("name")} />
            <TextInput label="Customer Name" placeholder="Customer's full name" error={errors.clientName?.message} {...register("clientName")} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <TextInput label="Invoice Number" placeholder="Optional" {...register("invoiceNumber")} />
            <TextInput label="Booking Date" type="date" error={errors.date?.message} {...register("date")} />
          </div>
          <Controller control={control} name="vendorName" render={({ field }) => <VendorAutocomplete label="Vendor (optional)" placeholder="Select or enter a vendor" {...field}
            onSelect={(entry) => setValue('vendorId', entry?.id || '')} error={errors.vendorName?.message} />} />
          <div className="grid grid-cols-2 gap-3">
            <TextInput label="Booking value (INR)" type="number" inputMode="decimal" min="0.01" step="0.01" max="999999999999.99" placeholder="0.00" error={errors.totalClientPayment?.message} {...register("totalClientPayment")} />
            <TextInput label="Amount Received" type="number" min={editingBooking?.clientPaidAmount || 0} step="0.01" placeholder="0.00" error={errors.clientPaidAmount?.message} {...register("clientPaidAmount")} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <TextInput label="Pending Amount" value={formatMoney(pendingAmount)} disabled readOnly />
            <Controller control={control} name="paymentStatus" render={({field}) => <Select label="Payment Status" value={field.value} onChange={field.onChange}
              options={[{value:"pending",label:"Pending"},{value:"partial",label:"Partial"},{value:"paid",label:"Paid"}]} />} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Controller control={control} name="paymentMode" render={({field}) => <Select label="Payment Mode" value={field.value} onChange={field.onChange} options={PAYMENT_MODE_OPTIONS} placeholder="Select mode" />} />
            <TextInput label="Payment Date" type="date" {...register("paymentDate")} />
          </div>
          <details className="form-section">
            <summary>Bank details & notes</summary>
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <TextInput label="Bank Name" placeholder="Optional" {...register("bankName")} />
                <TextInput label="Payment Reference" placeholder="Cheque no. / UTR (optional)" {...register("paymentReference")} />
              </div>
              <TextInput label="Remarks / Notes" placeholder="Optional notes" {...register("remarks")} />
            </div>
          </details>
        </form>
      </Dialog>

  );
}
