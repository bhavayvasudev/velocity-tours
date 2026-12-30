import { useEffect, useState } from 'react';
import { Plane, Building2, Map, Ticket, Compass, Briefcase } from 'lucide-react';
import './BookingsLoader.css';
import { useLocation } from 'react-router-dom';
import PageHeader from './ui/PageHeader';

const pageTitles = { '/app': 'Overview', '/app/': 'Overview', '/app/bookings': 'Bookings', '/app/payments': 'Payments', '/app/customers': 'Customers', '/app/vendors': 'Vendors', '/app/expenses': 'Expenses', '/app/cash': 'Cash ledger', '/app/gst': 'GST', '/app/reports': 'Reports', '/app/settings': 'Settings' };

// Recovered from a0b019d, before the skeleton replacement in 572c2ea.
const icons = [Plane, Building2, Map, Ticket, Compass, Briefcase];
function TravelAnimation() {
  const [activeIconIndex, setActiveIconIndex] = useState(0);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const interval = setInterval(() => setActiveIconIndex((value) => (value + 1) % icons.length), 600);
    return () => clearInterval(interval);
  }, []);
  const ActiveIcon = icons[activeIconIndex];
  return <div className="loader-content">
    <div className="icon-cycler-light" aria-hidden="true">
      <div key={activeIconIndex} className="icon-wrapper animate-pop-in"><ActiveIcon size={32} /></div>
    </div>
    <div className="text-center space-y-1 mb-2">
      <h3 className="text-lg font-bold text-slate-800 dark:text-white tracking-tight">Fetching details...</h3>
      <p className="text-sm text-slate-500 font-medium">Syncing your latest trip data</p>
    </div>
    <div className="progress-container" aria-hidden="true"><div className="progress-track-light"><div className="progress-bar-light" /></div></div>
  </div>;
}

export default function BookingsLoader({ message = 'Loading your records...', showTitle = true }) {
  const { pathname } = useLocation();
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 150);
    return () => clearTimeout(timer);
  }, []);
  // Status is available immediately. Ready content unmounts this immediately;
  // there is no minimum display time and no delay to the underlying request.
  return <div className="app-page">
    {showTitle && pageTitles[pathname] && <PageHeader title={pageTitles[pathname]} />}
    <div className="loader-container-light" role="status" aria-label={message} aria-busy="true">
      {visible && <TravelAnimation />}
    </div>
  </div>;
}
