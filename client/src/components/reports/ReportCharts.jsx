import { AreaChart, Area, BarChart, Bar, Cell, XAxis, YAxis, Tooltip, CartesianGrid } from 'recharts';
import { TrendingUp, Receipt, Percent, Wallet, Building2 } from 'lucide-react';
import { formatMoney } from '../../lib/money';
import ChartCard from '../ui/ChartCard';

// Validated categorical palette (fixed hue order — see the dataviz skill's
// reference palette). Slots are assigned in order, never cycled per-value.
const CATEGORY_COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#4a3aa7", "#008300", "#e34948"];

export function RevenueCharts({ trendData, categoryData, collectionsTrend }) {
  return <>
          <ChartCard title="Revenue Over Time" subtitle="Last 12 months with activity" height={280} empty={trendData.length === 0} emptyIcon={TrendingUp} emptyDescription="Add a booking to see revenue trend.">
            <AreaChart data={trendData}>
              <defs>
                <linearGradient id="revTrendGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="var(--chart-revenue-fill)" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="var(--chart-revenue-fill)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border-subtle)" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
              <YAxis tickLine={false} axisLine={false} fontSize={12} tickFormatter={(v) => `₹${v / 1000}k`} />
              <Tooltip formatter={(v) => formatMoney(v)} />
              <Area type="monotone" dataKey="revenue" name="Revenue" stroke="#3b82f6" fill="url(#revTrendGrad)" strokeWidth={2} />
            </AreaChart>
          </ChartCard>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <ChartCard title="Booking Categories" subtitle="Revenue by trip type" height={Math.max(220, categoryData.length * 46)} empty={categoryData.length === 0} emptyIcon={Percent} emptyDescription="Add a booking to see the category split.">
              <BarChart data={categoryData} layout="vertical" margin={{ left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--color-border-subtle)" />
                <XAxis type="number" tickLine={false} axisLine={false} fontSize={12} tickFormatter={(v) => `₹${v / 1000}k`} />
                <YAxis type="category" dataKey="category" tickLine={false} axisLine={false} fontSize={12} width={80} />
                <Tooltip formatter={(v) => formatMoney(v)} />
                <Bar dataKey="revenue" radius={[0, 6, 6, 0]}>
                  {categoryData.map((entry, i) => (
                    <Cell key={entry.category} fill={CATEGORY_COLORS[i % CATEGORY_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ChartCard>

            <ChartCard title="Monthly Collections" subtitle="Client payments actually received" height={280} empty={collectionsTrend.every((c) => c.collected === 0)} emptyIcon={Wallet} emptyDescription="Record a client payment to see collections here.">
              <BarChart data={collectionsTrend}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border-subtle)" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
                <YAxis tickLine={false} axisLine={false} fontSize={12} tickFormatter={(v) => `₹${v / 1000}k`} />
                <Tooltip formatter={(v) => formatMoney(v)} />
                <Bar dataKey="collected" name="Collected" fill="#1baf7a" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ChartCard>
          </div>
  </>;
}

export function ExpenseCharts({ trendData, topVendors, categoryExpense }) {
  return <>
          <ChartCard title="Expenses Over Time" subtitle="Last 12 months with activity" height={280} empty={trendData.length === 0} emptyIcon={Receipt} emptyDescription="Add a vendor bill to see expense trend.">
            <AreaChart data={trendData}>
              <defs>
                <linearGradient id="expTrendGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f97316" stopOpacity={0.3} />
                  <stop offset="100%" stopColor="#f97316" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--color-border-subtle)" />
              <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={12} />
              <YAxis tickLine={false} axisLine={false} fontSize={12} tickFormatter={(v) => `₹${v / 1000}k`} />
              <Tooltip formatter={(v) => formatMoney(v)} />
              <Area type="monotone" dataKey="expenses" name="Expenses" stroke="#f97316" fill="url(#expTrendGrad)" strokeWidth={2} />
            </AreaChart>
          </ChartCard>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            <ChartCard title="Vendor Payments" subtitle="Spend by vendor" height={Math.max(220, topVendors.length * 40)} empty={topVendors.length === 0} emptyIcon={Building2} emptyDescription="Add a vendor bill to see spend by vendor.">
              <BarChart data={topVendors} layout="vertical" margin={{ left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--color-border-subtle)" />
                <XAxis type="number" tickLine={false} axisLine={false} fontSize={12} tickFormatter={(v) => `₹${v / 1000}k`} />
                <YAxis type="category" dataKey="name" tickLine={false} axisLine={false} fontSize={12} width={90} />
                <Tooltip formatter={(v) => formatMoney(v)} />
                <Bar dataKey="spend" fill={CATEGORY_COLORS[1]} radius={[0, 6, 6, 0]} />
              </BarChart>
            </ChartCard>

            <ChartCard title="Expense by Category" subtitle="Where vendor cost goes" height={Math.max(220, categoryExpense.length * 46)} empty={categoryExpense.length === 0} emptyIcon={Percent} emptyDescription="Add a vendor bill to see the category split.">
              <BarChart data={categoryExpense} layout="vertical" margin={{ left: 8 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--color-border-subtle)" />
                <XAxis type="number" tickLine={false} axisLine={false} fontSize={12} tickFormatter={(v) => `₹${v / 1000}k`} />
                <YAxis type="category" dataKey="category" tickLine={false} axisLine={false} fontSize={12} width={80} />
                <Tooltip formatter={(v) => formatMoney(v)} />
                <Bar dataKey="total" fill={CATEGORY_COLORS[3]} radius={[0, 6, 6, 0]} />
              </BarChart>
            </ChartCard>
          </div>
  </>;
}

export function PaymentMethodChart({ paymentMethodData }) {
  return <>
          <ChartCard title="Payment Methods" subtitle="Revenue by how it was received" height={Math.max(220, paymentMethodData.length * 46)} empty={paymentMethodData.length === 0} emptyIcon={Wallet} emptyDescription="Add a booking's payment mode to see the split.">
            <BarChart data={paymentMethodData} layout="vertical" margin={{ left: 8 }}>
              <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="var(--color-border-subtle)" />
              <XAxis type="number" tickLine={false} axisLine={false} fontSize={12} tickFormatter={(v) => `₹${v / 1000}k`} />
              <YAxis type="category" dataKey="method" tickLine={false} axisLine={false} fontSize={12} width={90} />
              <Tooltip formatter={(v) => formatMoney(v)} />
              <Bar dataKey="revenue" fill={CATEGORY_COLORS[2]} radius={[0, 6, 6, 0]} />
            </BarChart>
          </ChartCard>
  </>;
}
