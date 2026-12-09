import React, { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { LoadingSpinner } from './components/common/LoadingSpinner';

// Layouts
import { PublicLayout } from './components/layout/PublicLayout';
import { AppLayout } from './components/layout/AppLayout';

// Public Pages
import { LandingPage } from './pages/public/LandingPage';
import { DirectoryPage } from './pages/public/DirectoryPage';
import { LoginPage } from './pages/public/LoginPage';
import { RegisterPage } from './pages/public/RegisterPage';

// Customer Portal Pages
import { CustomerLoginPage } from './pages/customer/CustomerLoginPage';
import { CustomerRegisterPage } from './pages/customer/CustomerRegisterPage';
import { CustomerDashboardPage } from './pages/customer/CustomerDashboardPage';
import { CustomerProfilePage } from './pages/customer/CustomerProfilePage';
import { NotificationsPage } from './pages/common/NotificationsPage';

// Buyer / Discovery Pages
import { PropertyDetailPage } from './pages/buyer/PropertyDetailPage';
import { WishlistPage } from './pages/buyer/WishlistPage';
import { ComparePropertiesPage } from './pages/buyer/ComparePropertiesPage';
import { MyCommutePage } from './pages/buyer/MyCommutePage';
import { BuyerEnquiriesPage } from './pages/buyer/BuyerEnquiriesPage';
import { InteractiveMapPage } from './pages/buyer/InteractiveMapPage';
import { AIAssistantPage } from './pages/buyer/AIAssistantPage';

// Builder Portal Pages
import { BuilderLoginPage } from './pages/builder/BuilderLoginPage';
import { BuilderRegisterPage } from './pages/builder/BuilderRegisterPage';
import { BuilderApplicationStatusPage } from './pages/builder/BuilderApplicationStatusPage';
import { BuilderDashboardPage } from './pages/builder/BuilderDashboardPage';
import { BuilderDocumentsPage } from './pages/builder/BuilderDocumentsPage';
import { BuilderProfilePage } from './pages/builder/BuilderProfilePage';

// Seller / Builder Listing Modules
import { BuilderPage } from './pages/seller/BuilderPage';
import { BuilderReviewPage } from './pages/seller/BuilderReviewPage';
import { NewListingPage } from './pages/seller/NewListingPage';
import { EditListingPage } from './pages/seller/EditListingPage';
import { SellerListingsPage } from './pages/seller/SellerListingsPage';
import { SellerEnquiriesPage } from './pages/seller/SellerEnquiriesPage';
import { ListingAnalyticsPage } from './pages/seller/ListingAnalyticsPage';

// Admin Portal Pages
import { AdminLoginPage } from './pages/admin/AdminLoginPage';
import { AdminDashboardPage } from './pages/admin/AdminDashboardPage';
import { AdminOverviewPage } from './pages/admin/AdminOverviewPage';
import { AdminBuildersPage } from './pages/admin/AdminBuildersPage';
import { AdminBuilderDetailPage } from './pages/admin/AdminBuilderDetailPage';
import { AdminCustomersPage } from './pages/admin/AdminCustomersPage';
import { AdminReportsPage } from './pages/admin/AdminReportsPage';
import { AdminSettingsPage } from './pages/admin/AdminSettingsPage';
import { AdminListingsPage } from './pages/admin/AdminListingsPage';
import { ResearchJobsPage } from './pages/admin/ResearchJobsPage';
import { DataSourcesPage } from './pages/admin/DataSourcesPage';
import { DataQualityIssuesPage } from './pages/admin/DataQualityIssuesPage';
import { AuditLogPage } from './pages/admin/AuditLogPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
      retry: 1
    }
  }
});

const RoleGuard: React.FC<{
  allowedRoles?: string[];
  requireApprovedBuilder?: boolean;
  loginPath?: string;
  children: React.ReactNode;
}> = ({ allowedRoles, requireApprovedBuilder = false, loginPath, children }) => {
  const { isAuthenticated, isLoading, role, user } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <LoadingSpinner message="Verifying session..." />;
  }

  if (!isAuthenticated) {
    const target =
      loginPath ||
      (location.pathname.startsWith('/admin')
        ? '/admin/login'
        : location.pathname.startsWith('/builder') || location.pathname.startsWith('/seller')
        ? '/builder/login'
        : '/customer/login');
    return <Navigate to={target} state={{ from: location }} replace />;
  }

  if (allowedRoles && (!role || !allowedRoles.includes(role))) {
    if (role === 'admin') return <Navigate to="/admin/dashboard" replace />;
    if (role === 'seller') return <Navigate to="/builder/dashboard" replace />;
    return <Navigate to="/customer/dashboard" replace />;
  }

  if (
    requireApprovedBuilder &&
    role === 'seller' &&
    user?.builder_status &&
    user.builder_status !== 'approved'
  ) {
    return <Navigate to="/builder/application-status" replace />;
  }

  return <>{children}</>;
};

const ScrollToTop: React.FC = () => {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) {
      window.scrollTo(0, 0);
    }
  }, [pathname, hash]);
  return null;
};

export const App: React.FC = () => {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <ScrollToTop />
          <ErrorBoundary>
            <Routes>
              {/* --- Public Discovery & Auth Entry Routes --- */}
              <Route element={<PublicLayout />}>
                <Route path="/" element={<LandingPage />} />
                <Route path="/directory" element={<DirectoryPage />} />
                <Route path="/projects" element={<DirectoryPage />} />
                <Route
                  path="/properties/:id"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'seller', 'admin']} loginPath="/customer/login">
                      <PropertyDetailPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/compare"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'seller', 'admin']} loginPath="/customer/login">
                      <ComparePropertiesPage />
                    </RoleGuard>
                  }
                />
                <Route path="/map" element={<InteractiveMapPage />} />
                <Route
                  path="/commute"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'seller', 'admin']} loginPath="/customer/login">
                      <MyCommutePage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/assistant"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'seller', 'admin']} loginPath="/customer/login">
                      <AIAssistantPage />
                    </RoleGuard>
                  }
                />
                <Route path="/login" element={<LoginPage />} />
                <Route path="/register" element={<RegisterPage />} />

                {/* Customer & Builder Auth Pages */}
                <Route path="/customer/login" element={<CustomerLoginPage />} />
                <Route path="/customer/register" element={<CustomerRegisterPage />} />
                <Route path="/builder/login" element={<BuilderLoginPage />} />
                <Route path="/builder/register" element={<BuilderRegisterPage />} />

                {/* Customer Portal (matches portal.css / public editorial theme) */}
                <Route
                  path="/customer/dashboard"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'admin']} loginPath="/customer/login">
                      <CustomerDashboardPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/customer/properties"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'admin']} loginPath="/customer/login">
                      <DirectoryPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/customer/saved"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'admin']} loginPath="/customer/login">
                      <WishlistPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/customer/notifications"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'admin']} loginPath="/customer/login">
                      <NotificationsPage title="Customer Notifications" />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/customer/profile"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'admin']} loginPath="/customer/login">
                      <CustomerProfilePage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/dashboard"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'admin']} loginPath="/customer/login">
                      <CustomerDashboardPage />
                    </RoleGuard>
                  }
                />
                <Route path="/wishlist" element={<Navigate to="/customer/saved" replace />} />
                <Route path="/shortlists" element={<Navigate to="/customer/saved" replace />} />
                <Route path="/buyer" element={<Navigate to="/customer/dashboard" replace />} />
                <Route
                  path="/buyer/assistant"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'admin']} loginPath="/customer/login">
                      <AIAssistantPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/buyer/properties/:id"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'seller', 'admin']} loginPath="/customer/login">
                      <PropertyDetailPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/buyer/map"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'admin']} loginPath="/customer/login">
                      <InteractiveMapPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/buyer/wishlist"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'admin']} loginPath="/customer/login">
                      <WishlistPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/buyer/compare"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'admin']} loginPath="/customer/login">
                      <ComparePropertiesPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/buyer/commute"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'admin']} loginPath="/customer/login">
                      <MyCommutePage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/buyer/enquiries"
                  element={
                    <RoleGuard allowedRoles={['buyer', 'admin']} loginPath="/customer/login">
                      <BuyerEnquiriesPage />
                    </RoleGuard>
                  }
                />
              </Route>

              {/* Dedicated Admin Login (isolated from public layout) */}
              <Route path="/admin/login" element={<AdminLoginPage />} />

              {/* --- Authenticated Workspace Layout Routes (Builder & Admin) --- */}
              <Route element={<AppLayout />}>

                {/* Builder Portal */}
                <Route
                  path="/builder/application-status"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} loginPath="/builder/login">
                      <BuilderApplicationStatusPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/builder/dashboard"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} loginPath="/builder/login">
                      <BuilderDashboardPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/builder/properties"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} loginPath="/builder/login">
                      <SellerListingsPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/builder/properties/create"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} requireApprovedBuilder loginPath="/builder/login">
                      <BuilderPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/builder/properties/:id/edit"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} requireApprovedBuilder loginPath="/builder/login">
                      <EditListingPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/builder/properties/:id/review"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} requireApprovedBuilder loginPath="/builder/login">
                      <BuilderReviewPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/builder/documents"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} loginPath="/builder/login">
                      <BuilderDocumentsPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/builder/profile"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} loginPath="/builder/login">
                      <BuilderProfilePage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/builder"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} requireApprovedBuilder loginPath="/builder/login">
                      <BuilderPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/builder/create"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} requireApprovedBuilder loginPath="/builder/login">
                      <BuilderPage />
                    </RoleGuard>
                  }
                />

                {/* Legacy Seller Routes (protected & mapped cleanly) */}
                <Route
                  path="/seller"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} loginPath="/builder/login">
                      <BuilderDashboardPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/seller/create"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} requireApprovedBuilder loginPath="/builder/login">
                      <BuilderPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/seller/properties/:id"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} loginPath="/builder/login">
                      <PropertyDetailPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/seller/new-listing"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} requireApprovedBuilder loginPath="/builder/login">
                      <NewListingPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/seller/edit-listing/:id"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} requireApprovedBuilder loginPath="/builder/login">
                      <EditListingPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/seller/listings"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} loginPath="/builder/login">
                      <SellerListingsPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/seller/enquiries"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} loginPath="/builder/login">
                      <SellerEnquiriesPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/seller/analytics"
                  element={
                    <RoleGuard allowedRoles={['seller', 'admin']} loginPath="/builder/login">
                      <ListingAnalyticsPage />
                    </RoleGuard>
                  }
                />

                {/* Admin Portal */}
                <Route
                  path="/admin"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <AdminDashboardPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/dashboard"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <AdminDashboardPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/builders"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <AdminBuildersPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/builders/:id"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <AdminBuilderDetailPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/properties"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <AdminListingsPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/properties/:id/review"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <PropertyDetailPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/customers"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <AdminCustomersPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/notifications"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <NotificationsPage title="Admin Notifications" />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/reports"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <AdminReportsPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/settings"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <AdminSettingsPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/overview"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <AdminOverviewPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/analysis-review"
                  element={<Navigate to="/admin/dashboard" replace />}
                />
                <Route
                  path="/admin/listings"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <AdminListingsPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/jobs"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <ResearchJobsPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/sources"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <DataSourcesPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/issues"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <DataQualityIssuesPage />
                    </RoleGuard>
                  }
                />
                <Route
                  path="/admin/audit-log"
                  element={
                    <RoleGuard allowedRoles={['admin']} loginPath="/admin/login">
                      <AuditLogPage />
                    </RoleGuard>
                  }
                />
              </Route>

              {/* Fallback */}
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </ErrorBoundary>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
};

export default App;
