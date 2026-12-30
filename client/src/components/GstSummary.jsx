import { formatMoney } from '../lib/money';
import StatWidget from './ui/StatWidget';

export default function GstSummary({ gst }) {
  const breakdown = (side) => `CGST ${formatMoney(gst[`${side}Cgst`])} · SGST ${formatMoney(gst[`${side}Sgst`])} · IGST ${formatMoney(gst[`${side}Igst`])}`;
  return (
    <section className="financial-summary gst-summary" aria-label="GST summary">
      <StatWidget title="Output GST" value={formatMoney(gst.output)} subtext={breakdown('output')} />
      <StatWidget title="Input GST" value={formatMoney(gst.input)} subtext={breakdown('input')} />
    </section>
  );
}
