import { formatMoney } from '../../lib/money';
import { TrendingUp, TrendingDown, Scale, Percent, Info } from "lucide-react";
import GstFilings from '../GstFilings';
import StatWidget from "../ui/StatWidget";



export default function GstCenter({ gst, periodLabel }) {
  return (
    <div className="space-y-6">
      <div className="flex items-start gap-2.5 rounded-2xl border border-blue-100 bg-blue-50 p-4 text-sm text-blue-700 dark:border-[var(--color-border-subtle)] dark:bg-[var(--color-surface-muted)] dark:text-blue-300">
        <Info size={16} className="mt-0.5 shrink-0" />
        <p>Output GST is included at 18% in each booking's margin: booking value less linked vendor whole amounts (9% CGST + 9% SGST), for {periodLabel}. Input GST is the actual GST recorded on each vendor bill. Confirm with your CA before filing.</p>
      </div>

      <div className="financial-summary summary-three">
        <StatWidget title="Output GST" value={formatMoney(gst.output)} subtext="18% inclusive on booking margins" icon={TrendingUp} tone="blue" />
        <StatWidget title="Input GST" value={formatMoney(gst.input)} subtext="Paid on vendor bills" icon={TrendingDown} tone="orange" />
        <StatWidget title="Net CGST" value={formatMoney(gst.outputCgst - gst.inputCgst)} subtext="Output CGST minus input CGST" icon={Scale} tone="slate" />
        <StatWidget title="Net SGST" value={formatMoney(gst.outputSgst - gst.inputSgst)} subtext="Output SGST minus input SGST" icon={Scale} tone="slate" />
        <StatWidget title="Input IGST" value={formatMoney(gst.inputIgst)} subtext="From inter-state vendor bills" icon={TrendingDown} tone="orange" />
        <StatWidget
          title="Net GST Payable"
          value={formatMoney(gst.payable)}
          subtext={gst.credit > 0 ? `${formatMoney(gst.credit)} input credit carried forward` : "Output minus input"}
          icon={Percent}
          tone={gst.payable > 0 ? "red" : "emerald"}
        />
      </div>

      <GstFilings />
    </div>
  );
}
