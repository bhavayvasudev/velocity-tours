import { Link } from "react-router-dom";
import { ArrowRight, CalendarDays, Users, Building2, Receipt, Wallet, Percent, BarChart3 } from "lucide-react";
import MarketingNav from "./MarketingNav";
import Footer from "./sections/Footer";

const sections = [
  {title:"Bookings & invoices",description:"Trips, customer payments and invoices.",path:"/app/bookings",icon:CalendarDays},
  {title:"Customers",description:"Customer balances and transaction history.",path:"/app/customers",icon:Users},
  {title:"Vendors",description:"Vendor bills, balances and ledgers.",path:"/app/vendors",icon:Building2},
  {title:"Expenses",description:"Vendor costs and recorded input GST.",path:"/app/expenses",icon:Receipt},
  {title:"Cash ledger",description:"Cash received, deposited and paid out.",path:"/app/cash",icon:Wallet},
];
export default function LandingPage() {
  return (
    <div className="app-shell workspace-entry">
      <a className="skip-link" href="#entry-content">Skip to content</a>
      <MarketingNav />
      <main id="entry-content" className="workspace-entry-main">
        <div className="workspace-entry-intro">
          <p className="text-xs font-medium text-[var(--color-text-muted)] mb-4">VELOCITY TOURS & TRAVEL PVT. LTD.</p>
          <h1>Your travel workspace.</h1>
          <p className="workspace-entry-description">Keep bookings, payments and ledgers together. A clear view of the business, with less to get in your way.</p>
          <Link to="/app" className="workspace-entry-link workspace-entry-primary">Open Dashboard<ArrowRight size={16} /></Link>
          <p className="mt-4 text-xs text-[var(--color-text-muted)]">Your daily overview and pending actions.</p>
        </div>
        <section className="workspace-panel panel-padding" aria-label="Business workflows">
          <div className="app-section-header"><h2>Go to your workspace</h2></div>
          {sections.map(({title,description,path,icon:Icon}) => <Link className="workspace-entry-row" key={path} to={path}>
            <Icon size={18} className="text-[var(--color-text-muted)] shrink-0" />
            <span><strong>{title}</strong><small>{description}</small></span><ArrowRight size={15} />
          </Link>)}
          <div className="flex flex-wrap gap-5 pt-5 border-t border-[var(--color-border-subtle)]">
            <Link className="text-link" to="/app/payments"><Wallet size={14} />Payments</Link>
            <Link className="text-link" to="/app/gst"><Percent size={14} />GST</Link>
            <Link className="text-link" to="/app/reports"><BarChart3 size={14} />Reports & exports</Link>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
