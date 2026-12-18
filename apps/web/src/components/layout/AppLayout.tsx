import React, { useState } from 'react';
import { Link, useLocation, useNavigate, Outlet } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  Building2,
  Compass,
  MapPin,
  Heart,
  Scale,
  Navigation,
  MessageSquare,
  PlusCircle,
  LayoutDashboard,
  BarChart3,
  ShieldAlert,
  Database,
  AlertTriangle,
  History,
  Menu,
  ChevronLeft,
  ChevronRight,
  LogOut,
  Bell,
  Sparkles,
  ArrowRightLeft,
  Layers,
  Bot,
  FlaskConical
} from 'lucide-react';
import { Badge } from '../common/Badge';
import { NotificationBell } from '../common/NotificationBell';

export const AppLayout: React.FC = () => {
  const { user, role, logout, demoLogin } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);

  const isBuilderApproved = !user?.builder_status || user.builder_status === 'approved';

  // Dynamic Navigation definitions based on active role
  const getNavItems = () => {
    if (role === 'seller') {
      if (!isBuilderApproved) {
        return [
          { label: 'Application Status', path: '/builder/application-status', icon: ShieldAlert },
          { label: 'Company Profile', path: '/builder/profile', icon: Building2 },
        ];
      }
      return [
        { label: 'Dashboard', path: '/builder/dashboard', icon: LayoutDashboard },
        { label: 'My Listings', path: '/builder/properties', icon: Building2 },
        { label: 'Create Listing', path: '/builder/properties/create', icon: PlusCircle },
        { label: 'Documents', path: '/builder/documents', icon: FlaskConical },
        { label: 'Buyer Enquiries', path: '/seller/enquiries', icon: MessageSquare },
        { label: 'Listing Analytics', path: '/seller/analytics', icon: BarChart3 },
        { label: 'Notifications', path: '/builder/notifications', icon: Bell },
        { label: 'Company Profile', path: '/builder/profile', icon: ShieldAlert },
      ];
    }

    if (role === 'admin') {
      return [
        { label: 'Overview Dashboard', path: '/admin/dashboard', icon: LayoutDashboard },
        { label: 'Builder Applications', path: '/admin/builders', icon: ShieldAlert },
        { label: 'Listed Properties', path: '/admin/properties', icon: Building2 },
        { label: 'Customers', path: '/admin/customers', icon: Compass },
        { label: 'Data Sources', path: '/admin/sources', icon: Database },
        { label: 'Research Jobs', path: '/admin/jobs', icon: Navigation },
        { label: 'Quality Issues', path: '/admin/issues', icon: AlertTriangle },
        { label: 'Notifications', path: '/admin/notifications', icon: Bell },
        { label: 'Reports & Analytics', path: '/admin/reports', icon: BarChart3 },
        { label: 'Audit Log', path: '/admin/audit-log', icon: History },
        { label: 'Master Data', path: '/admin/form-schema', icon: Layers },
        { label: 'Settings', path: '/admin/settings', icon: ArrowRightLeft },
      ];
    }

    // Default: Customer navigation
    return [
      { label: 'Dashboard', path: '/customer/dashboard', icon: LayoutDashboard },
      { label: 'Explore Properties', path: '/customer/properties', icon: Compass },
      { label: 'Saved Properties', path: '/customer/saved', icon: Heart },
      { label: 'Compare Properties', path: '/buyer/compare', icon: Scale },
      { label: 'My Commute', path: '/buyer/commute', icon: Navigation },
      { label: 'Interactive Map', path: '/buyer/map', icon: MapPin },
      { label: 'My Enquiries', path: '/buyer/enquiries', icon: MessageSquare },
      { label: 'Notifications', path: '/customer/notifications', icon: Bell },
      { label: 'My Profile', path: '/customer/profile', icon: Bot },
    ];
  };

  const navItems = getNavItems();

  const handleRoleSwitch = async (targetRole: 'seller' | 'buyer' | 'admin') => {
    await demoLogin(targetRole);
    setUserDropdownOpen(false);
    if (targetRole === 'seller') navigate('/seller');
    else if (targetRole === 'admin') navigate('/admin');
    else navigate('/buyer');
  };

  return (
    <div className="flex h-screen bg-[#fcfcfc] text-[#111111] overflow-hidden font-sans antialiased">
      {/* --- DESKTOP LIGHT EDITORIAL SIDEBAR --- */}
      <aside
        className={`hidden md:flex flex-col bg-[#f7f7f7] text-[#111111] border-r border-[#e6e6e6] transition-all duration-300 relative z-30 select-none ${
          isCollapsed ? 'w-20' : 'w-64'
        }`}
      >
        {/* Brand Header */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-[#e6e6e6] bg-[#fcfcfc]">
          <Link to="/" className="flex items-center gap-2.5">
            <span className="font-heading text-lg tracking-tight text-[#111111]">PORTAL</span>
            {!isCollapsed && (
              <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#eaf5ee] border border-[#bfddc9] text-[#1e6b3a] uppercase tracking-wider">
                {role === 'admin' ? 'Admin' : 'Builder'}
              </span>
            )}
          </Link>
          <button
            onClick={() => setIsCollapsed(!isCollapsed)}
            className="p-1.5 text-[#666666] hover:text-[#111111] hover:bg-[#eeeeee] rounded-md transition-colors cursor-pointer"
            title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          >
            {isCollapsed ? <ChevronRight size={18} /> : <ChevronLeft size={18} />}
          </button>
        </div>

        {/* Current Active Workspace Role Pill */}
        <div className="p-3.5 border-b border-[#e6e6e6]">
          {!isCollapsed ? (
            <div className="bg-[#ffffff] rounded-[10px] p-2.5 border border-[#e6e6e6] flex items-center justify-between">
              <div>
                <span className="text-[10px] uppercase font-mono tracking-wider text-[#767676] block">Workspace</span>
                <span className="text-xs font-semibold text-[#111111] capitalize">
                  {role === 'seller' ? 'Builder Portal' : role === 'admin' ? 'Admin Portal' : `${role || 'Guest'} Mode`}
                </span>
              </div>
              {import.meta.env.VITE_PROPERTY_ANALYSIS_DEMO === 'true' ? (
                <Badge variant="demo" className="text-[10px]">Demo</Badge>
              ) : (
                <Badge variant="verified" className="text-[10px]">Live</Badge>
              )}
            </div>
          ) : (
            <div className="flex justify-center" title={`${role || 'Guest'} Workspace`}>
              <div className="w-8 h-8 rounded-full bg-[#111111] flex items-center justify-center text-xs font-bold text-[#fcfcfc]">
                {role ? role[0].toUpperCase() : 'G'}
              </div>
            </div>
          )}
        </div>

        {/* Navigation Items */}
        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = location.pathname === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`flex items-center gap-3 px-3 py-2.5 rounded-[8px] text-sm transition-all ${
                  isActive
                    ? 'bg-[#111111] text-[#fcfcfc] font-medium shadow-2xs'
                    : 'text-[#666666] hover:text-[#111111] hover:bg-[#eeeeee]/80 font-normal'
                }`}
                title={isCollapsed ? item.label : undefined}
              >
                <Icon size={17} strokeWidth={isActive ? 2 : 1.75} className="flex-shrink-0" />
                {!isCollapsed && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Quick Role Switcher Panel in Sidebar (Demo mode only) */}
        {!isCollapsed && import.meta.env.VITE_PROPERTY_ANALYSIS_DEMO === 'true' && (
          <div className="p-3 border-t border-[#e6e6e6] text-xs">
            <span className="text-[10px] uppercase tracking-wider text-[#767676] block mb-2 font-mono flex items-center gap-1.5">
              <ArrowRightLeft size={11} /> Switch Role:
            </span>
            <div className="grid grid-cols-3 gap-1">
              <button
                onClick={() => handleRoleSwitch('seller')}
                className={`px-2 py-1.5 rounded text-[11px] font-medium text-center border transition-colors ${
                  role === 'seller' ? 'bg-[#111111] text-white border-[#111111]' : 'bg-white text-[#333333] border-[#e6e6e6] hover:bg-[#f2f2f2]'
                }`}
              >
                Seller
              </button>
              <button
                onClick={() => handleRoleSwitch('buyer')}
                className={`px-2 py-1.5 rounded text-[11px] font-medium text-center border transition-colors ${
                  role === 'buyer' ? 'bg-[#111111] text-white border-[#111111]' : 'bg-white text-[#333333] border-[#e6e6e6] hover:bg-[#f2f2f2]'
                }`}
              >
                Buyer
              </button>
              <button
                onClick={() => handleRoleSwitch('admin')}
                className={`px-2 py-1.5 rounded text-[11px] font-medium text-center border transition-colors ${
                  role === 'admin' ? 'bg-[#111111] text-white border-[#111111]' : 'bg-white text-[#333333] border-[#e6e6e6] hover:bg-[#f2f2f2]'
                }`}
              >
                Admin
              </button>
            </div>
          </div>
        )}

        {/* User Footer */}
        <div className="p-3 border-t border-[#e6e6e6] bg-[#fcfcfc] flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-full bg-[#111111] flex items-center justify-center text-xs font-semibold text-[#fcfcfc] flex-shrink-0">
              {user?.full_name ? user.full_name[0].toUpperCase() : 'U'}
            </div>
            {!isCollapsed && (
              <div className="min-w-0">
                <span className="text-xs font-medium text-[#111111] block truncate">{user?.full_name || 'Guest'}</span>
                <span className="text-[10px] text-[#666666] block truncate">{user?.email || 'Not logged in'}</span>
              </div>
            )}
          </div>
          <button
            onClick={() => { logout(); navigate('/'); }}
            className="p-1.5 text-[#666666] hover:text-[#111111] hover:bg-[#eeeeee] rounded transition-colors cursor-pointer"
            title="Log out"
          >
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      {/* --- MAIN CONTENT AREA --- */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-[#fcfcfc]">
        {/* Top Navbar */}
        <header className="h-16 bg-[#fcfcfc] border-b border-[#e6e6e6] px-4 sm:px-6 flex items-center justify-between flex-shrink-0 z-20">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden p-2 text-[#333333] hover:bg-[#f2f2f2] rounded-md"
            >
              <Menu size={20} />
            </button>
            <div className="flex items-center gap-2">
              <Link to="/" className="md:hidden font-heading text-base text-[#111111]">PORTAL</Link>
              <span className="hidden md:inline text-sm font-medium text-[#111111] tracking-tight">PORTAL</span>
              <span className="text-[#dddddd]">/</span>
              <span className="text-xs text-[#666666] font-medium capitalize">
                {role === 'seller' ? 'Builder Portal' : role === 'admin' ? 'Admin Portal' : `${role || 'Public'} Workspace`}
              </span>
            </div>
          </div>

          {/* Top Actions */}
          <div className="flex items-center gap-3">
            {user?.email && (
              <div className="hidden md:flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-full px-3 py-1">
                <span>
                  Signed in as <strong className="text-slate-900">{user.email}</strong>
                </span>
                <span aria-hidden="true">-</span>
                <button
                  type="button"
                  onClick={() => { logout(); navigate('/login'); }}
                  className="font-semibold text-rose-700 hover:underline cursor-pointer"
                >
                  Sign out
                </button>
              </div>
            )}
            <NotificationBell />

            {/* User Profile Menu */}
            <div className="relative">
              <button
                onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                className="flex items-center gap-2 pl-2 pr-3 py-1.5 rounded-full bg-[#ffffff] hover:bg-[#f7f7f7] border border-[#e6e6e6] transition-colors cursor-pointer"
              >
                <div className="w-6 h-6 rounded-full bg-[#111111] text-[#fcfcfc] flex items-center justify-center text-xs font-semibold">
                  {user?.full_name ? user.full_name[0].toUpperCase() : 'U'}
                </div>
                <span className="text-xs font-medium text-[#111111] hidden sm:inline">{user?.full_name || 'Guest'}</span>
              </button>

              {userDropdownOpen && (
                <div className="absolute right-0 mt-2 w-56 bg-[#ffffff] rounded-[12px] shadow-lg border border-[#e6e6e6] py-1.5 z-50 text-xs">
                  <div className="px-3 py-2 border-b border-[#eeeeee]">
                    <span className="font-semibold text-[#111111] block">{user?.full_name}</span>
                    <span className="text-[#666666] block text-[11px]">{user?.email}</span>
                    <Badge variant="verified" className="mt-1.5 text-[10px]">
                      Role: {role === 'seller' ? 'Builder' : role === 'buyer' ? 'Customer' : role}
                    </Badge>
                  </div>
                  {import.meta.env.VITE_PROPERTY_ANALYSIS_DEMO === 'true' && (
                    <div className="py-1 border-b border-[#eeeeee]">
                      <div className="px-3 py-1 text-[10px] uppercase font-mono text-[#767676]">Switch Demo Role</div>
                      <button
                        onClick={() => handleRoleSwitch('seller')}
                        className="w-full text-left px-3 py-1.5 hover:bg-[#f7f7f7] flex items-center justify-between"
                      >
                        <span>Seller / Builder</span>
                        {role === 'seller' && <span className="text-[#1e6b3a] font-bold">✓</span>}
                      </button>
                      <button
                        onClick={() => handleRoleSwitch('buyer')}
                        className="w-full text-left px-3 py-1.5 hover:bg-[#f7f7f7] flex items-center justify-between"
                      >
                        <span>Customer</span>
                        {role === 'buyer' && <span className="text-[#1e6b3a] font-bold">✓</span>}
                      </button>
                      <button
                        onClick={() => handleRoleSwitch('admin')}
                        className="w-full text-left px-3 py-1.5 hover:bg-[#f7f7f7] flex items-center justify-between"
                      >
                        <span>Platform Admin</span>
                        {role === 'admin' && <span className="text-[#1e6b3a] font-bold">✓</span>}
                      </button>
                    </div>
                  )}
                  <div className="pt-1">
                    <button
                      onClick={() => { logout(); navigate('/'); }}
                      className="w-full text-left px-3 py-1.5 text-[#b42318] hover:bg-rose-50 flex items-center gap-2 cursor-pointer"
                    >
                      <LogOut size={13} />
                      <span>Log Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="md:hidden bg-[#f7f7f7] text-[#111111] p-3 space-y-1 border-b border-[#e6e6e6]">
            {navItems.map((item) => {
              const Icon = item.icon;
              const isActive = location.pathname === item.path;
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center gap-3 px-3 py-2 rounded-[8px] text-sm ${
                    isActive ? 'bg-[#111111] text-[#fcfcfc] font-medium' : 'text-[#333333] hover:bg-[#eeeeee]'
                  }`}
                >
                  <Icon size={16} />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </div>
        )}

        {/* Body Canvas */}
        <main className="flex-1 overflow-y-auto bg-[#fcfcfc] p-4 sm:p-6 lg:p-8">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
