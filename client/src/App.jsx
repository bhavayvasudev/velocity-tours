import { BrowserRouter, Routes, Route, Navigate, useLocation } from "react-router-dom";
import { Suspense, lazy } from "react";
import BookingsLoader from "./components/BookingsLoader";
import NoticeProvider from "./components/ui/NoticeProvider";
import { AuthProvider, useAuth } from "./context/AuthContext";
import { loadPrimaryRoute, loadedPrimaryRoute } from './lib/routeModules';

// Marketing
import Login from "./components/Login";

// Admin Components — lazy-loaded so their code (and heavy deps like
// recharts/exceljs) ships in separate chunks fetched only when the dashboard opens,
// instead of bloating the initial marketing/login bundle.
function primaryRoute(name) {
  const PendingRoute = lazy(() => loadPrimaryRoute(name));
  return function PrimaryRoute() {
    const Component = loadedPrimaryRoute(name) || PendingRoute;
    return <Component />;
  };
}
const AdminLayout = primaryRoute('layout');
const DashboardHome = primaryRoute('overview');
const Bookings = primaryRoute('bookings');
const BookingDetails = lazy(() => import("./components/BookingDetails"));
const Payments = lazy(() => import("./components/Payments"));
const CustomerLedger = lazy(() => import("./components/CustomerLedger"));
const CustomerDetails = lazy(() => import("./components/CustomerDetails"));
const Vendors = lazy(() => import("./components/Vendors"));
const VendorDetails = lazy(() => import("./components/VendorDetails"));
const Expenses = lazy(() => import("./components/Expenses"));
const CashManagement = lazy(() => import("./components/CashManagement"));
const Reports = lazy(() => import("./components/Reports"));
const GST = lazy(() => import("./components/GST"));
const Settings = lazy(() => import("./components/Settings"));

const RouteFallback = () => <BookingsLoader message="Loading workspace..." />;

// Production access always depends on a server-verified identity.
const RequireAuth = ({ children }) => {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <RouteFallback />;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname + location.search }} replace />;
  return children;
};

// 2. Main App
export default function App() {
  return (
    <AuthProvider>
      <NoticeProvider>
      <BrowserRouter>
        <Routes>
          {/* Public marketing site */}
          <Route path="/" element={<Navigate to="/app" replace />} />
          <Route path="/login" element={<Login />} />

          {/* Protected app */}
          <Route
            path="/app"
            element={
              <RequireAuth>
                <Suspense fallback={<RouteFallback />}>
                  <AdminLayout />
                </Suspense>
              </RequireAuth>
            }
          >
            <Route index element={<Suspense fallback={<RouteFallback />}><DashboardHome /></Suspense>} />

            {/* Bookings */}
            <Route path="bookings" element={<Suspense fallback={<RouteFallback />}><Bookings /></Suspense>} />
            <Route path="bookings/:id" element={<Suspense fallback={<RouteFallback />}><BookingDetails /></Suspense>} />

            {/* Payments */}
            <Route path="payments" element={<Suspense fallback={<RouteFallback />}><Payments /></Suspense>} />

            {/* Customers */}
            <Route path="customers" element={<Suspense fallback={<RouteFallback />}><CustomerLedger /></Suspense>} />
            <Route path="customers/:name" element={<Suspense fallback={<RouteFallback />}><CustomerDetails /></Suspense>} />

            {/* Vendors */}
            <Route path="vendors" element={<Suspense fallback={<RouteFallback />}><Vendors /></Suspense>} />
            <Route path="vendors/:id" element={<Suspense fallback={<RouteFallback />}><VendorDetails /></Suspense>} />

            {/* Expenses */}
            <Route path="expenses" element={<Suspense fallback={<RouteFallback />}><Expenses /></Suspense>} />

            {/* Cash Management — reachable via the Dashboard's Cash Position
                card; not in the top nav, same as booking/vendor detail pages. */}
            <Route path="cash" element={<Suspense fallback={<RouteFallback />}><CashManagement /></Suspense>} />

            {/* Reports */}
            <Route path="reports" element={<Suspense fallback={<RouteFallback />}><Reports /></Suspense>} />

            {/* GST */}
            <Route path="gst" element={<Suspense fallback={<RouteFallback />}><GST /></Suspense>} />

            {/* Settings */}
            <Route path="settings" element={<Suspense fallback={<RouteFallback />}><Settings /></Suspense>} />
          </Route>

          {/* Anything unmatched falls back to the marketing site */}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
      </NoticeProvider>
    </AuthProvider>
  );
}
