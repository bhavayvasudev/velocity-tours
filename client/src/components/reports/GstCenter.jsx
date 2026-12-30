import { Info } from "lucide-react";
import GstFilings from '../GstFilings';
import GstSummary from '../GstSummary';



export default function GstCenter({ gst, periodLabel }) {
  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2.5 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-700 dark:border-[var(--color-border-subtle)] dark:bg-[var(--color-surface-muted)] dark:text-blue-300">
        <Info size={16} className="mt-0.5 shrink-0" />
        <p>Output GST is included at 18% in each booking's margin: booking value less linked vendor whole amounts (9% CGST + 9% SGST), for {periodLabel}. Input GST is the actual GST recorded on each vendor bill. Confirm with your CA before filing.</p>
      </div>

      <GstSummary gst={gst} />

      <GstFilings />
    </div>
  );
}
