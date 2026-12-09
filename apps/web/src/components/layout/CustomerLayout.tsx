import React, { useState } from 'react';
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  LayoutDashboard,
  Compass,
  Heart,
  Scale,
  MessageSquare,
  Bell,
  User,
  LogOut,
  Menu,
  X,
  Search,
  MapPin,
  ExternalLink,
  Navigation
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { wishlistApi, enquiryApi, notificationsApi } from '../../services/api';
import { NotificationBell } from '../common/NotificationBell';

export const CustomerLayout: React.FC = () => {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [topSearch, setTopSearch] = useState('');

  const { data: wishlist = [] } = useQuery({
    queryKey: ['user-wishlist'],
    queryFn: () => wishlistApi.getWishlist(),
    staleTime: 30000,
  });

  const { data: enquiries = [] } = useQuery({
    queryKey: ['buyer-enquiries'],
    queryFn: () => enquiryApi.getBuyerEnquiries(),
    staleTime: 30000,
  });

  const { data: notifData } = useQuery({
    queryKey: ['customer-notifs-badge'],
    queryFn: () => notificationsApi.list(10),
    staleTime: 30000,
  });

  const unreadCount = notifData?.unread_count || 0;

  const initials = (user?.full_name || 'C')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('');

  const navItems = [
    { label: 'Overview', path: '/customer/dashboard', icon: LayoutDashboard },
    { label: 'Explore Properties', path: '/customer/properties', icon: Compass },
    { label: 'Saved Properties', path: '/customer/saved', icon: Heart, badge: wishlist.length || undefined },
    { label: 'Compare Properties', path: '/customer/compare', icon: Scale },
    { label: 'My Commute', path: '/buyer/commute', icon: Navigation },
    { label: 'Locations Map', path: '/buyer/map', icon: MapPin },
    { label: 'My Enquiries', path: '/customer/enquiries', icon: MessageSquare, badge: enquiries.length || undefined },
    {
      label: 'Notifications',
      path: '/customer/notifications',
      icon: Bell,
      badge: unreadCount > 0 ? unreadCount : undefined,
      highlightBadge: unreadCount > 0,
    },
    { label: 'My Profile', path: '/customer/profile', icon: User },
  ];

  const isNavActive = (path: string) => {
    if (path === '/customer/properties' && location.pathname.startsWith('/customer/properties/')) return true;
    if (path === '/customer/compare' && location.pathname === '/buyer/compare') return true;
    if (path === '/customer/enquiries' && location.pathname === '/buyer/enquiries') return true;
    return location.pathname === path;
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = topSearch.trim();
    navigate(q ? `/customer/properties?search=${encodeURIComponent(q)}` : '/customer/properties');
  };

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  return (
    <div className="min-h-screen flex bg-[#f6f7f9] text-[#111111] font-sans antialiased">
      {/* --- DESKTOP SIDEBAR --- */}
      <aside className="hidden lg:flex lg:flex-col w-64 bg-[#18191c] text-white shrink-0 sticky top-0 h-screen select-none">
        {/* Brand */}
        <div className="h-16 px-5 flex items-center justify-between border-b border-white/10">
          <Link to="/customer/dashboard" className="flex items-center gap-2.5">
            <span className="font-heading text-xl tracking-tight text-white">PORTAL</span>
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-[#1e6b3a]/30 border border-[#8bcaa0]/40 text-[#8bcaa0] uppercase tracking-wider">
              Customer
            </span>
          </Link>
        </div>

        {/* User Profile Header */}
        <div className="px-5 py-5 border-b border-white/10 flex items-center gap-3">
          <div className="w-11 h-11 rounded-full bg-[#2a2c32] border border-white/15 flex items-center justify-center font-heading text-sm text-white shrink-0">
            {initials}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-white truncate">{user?.full_name || 'Customer'}</p>
            <p className="text-[11px] text-zinc-400 truncate">{user?.email || ''}</p>
          </div>
        </div>

        {/* Navigation Links */}
        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Customer portal navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item.path);
            return (
              <Link
                key={item.path}
                to={item.path}
                className={`relative flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-[13px] transition-all ${
                  active
                    ? 'bg-white/10 text-white font-semibold'
                    : 'text-zinc-400 hover:text-white hover:bg-white/5 font-medium'
                }`}
              >
                {active && (
                  <span className="absolute left-0 top-2 bottom-2 w-1 rounded-r bg-[#8bcaa0]" aria-hidden="true" />
                )}
                <span className="flex items-center gap-3 min-w-0">
                  <Icon size={17} strokeWidth={active ? 2.1 : 1.75} className="shrink-0" />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.badge !== undefined && (
                  <span
                    className={`text-[10px] font-mono px-1.5 py-0.5 rounded-full ${
                      item.highlightBadge
                        ? 'bg-[#1e6b3a] text-white font-semibold'
                        : 'bg-white/10 text-zinc-300'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>

        {/* Bottom Actions */}
        <div className="p-3 border-t border-white/10 space-y-1">
          <Link
            to="/"
            className="flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <ExternalLink size={15} />
            <span>Public Website</span>
          </Link>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-3 px-3.5 py-2 rounded-xl text-xs font-medium text-rose-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors cursor-pointer"
          >
            <LogOut size={15} />
            <span>Logout</span>
          </button>
        </div>
      </aside>

      {/* --- MAIN WORKSPACE --- */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Workspace Header */}
        <header className="h-16 bg-white border-b border-[#e6e6e6] px-4 sm:px-8 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label="Toggle customer menu"
              className="lg:hidden p-2 rounded-lg text-[#333333] hover:bg-[#f2f2f2] cursor-pointer"
            >
              {mobileMenuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>

            {/* Quick Mode Tabs (Desktop) */}
            <div className="hidden md:flex items-center gap-1 text-xs">
              {[
                { label: 'Overview', to: '/customer/dashboard' },
                { label: 'Explore Properties', to: '/customer/properties' },
                { label: 'Saved', to: '/customer/saved' },
                { label: 'Compare', to: '/customer/compare' },
              ].map((tab) => {
                const active = isNavActive(tab.to);
                return (
                  <Link
                    key={tab.to}
                    to={tab.to}
                    className={`px-3 py-1.5 rounded-lg font-medium transition-colors ${
                      active
                        ? 'text-[#111111] bg-[#f2f2f2] font-semibold'
                        : 'text-[#666666] hover:text-[#111111] hover:bg-[#f7f7f7]'
                    }`}
                  >
                    {tab.label}
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Search & User Controls */}
          <div className="flex items-center gap-3 flex-1 justify-end max-w-xl">
            <form onSubmit={handleSearchSubmit} className="hidden sm:flex items-center flex-1 max-w-xs relative">
              <Search size={15} className="absolute left-3 text-[#767676] pointer-events-none" />
              <input
                type="search"
                value={topSearch}
                onChange={(e) => setTopSearch(e.target.value)}
                placeholder="Search project, city, or builder..."
                className="w-full pl-9 pr-3 py-1.5 rounded-full bg-[#f6f7f9] border border-[#e6e6e6] text-xs text-[#111111] placeholder:text-[#767676] focus:outline-none focus:bg-white focus:border-[#111111]"
              />
            </form>

            <NotificationBell />

            <Link
              to="/customer/profile"
              className="flex items-center gap-2 pl-1.5 pr-3 py-1 rounded-full border border-[#e6e6e6] bg-[#fcfcfc] hover:bg-[#f2f2f2] transition-colors"
            >
              <span className="w-6 h-6 rounded-full bg-[#111111] text-white text-[11px] font-semibold flex items-center justify-center">
                {initials}
              </span>
              <span className="hidden sm:inline text-xs font-medium text-[#111111] max-w-[120px] truncate">
                {user?.full_name || 'Customer'}
              </span>
            </Link>
          </div>
        </header>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden bg-[#18191c] text-white px-4 py-3 space-y-1 border-b border-white/10">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = isNavActive(item.path);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  onClick={() => setMobileMenuOpen(false)}
                  className={`flex items-center justify-between px-3 py-2 rounded-lg text-sm ${
                    active ? 'bg-white/10 text-white font-semibold' : 'text-zinc-300 hover:bg-white/5'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon size={16} />
                    <span>{item.label}</span>
                  </span>
                  {item.badge !== undefined && (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/10">{item.badge}</span>
                  )}
                </Link>
              );
            })}
            <div className="pt-2 mt-2 border-t border-white/10 flex items-center justify-between">
              <Link
                to="/"
                onClick={() => setMobileMenuOpen(false)}
                className="text-xs text-zinc-400 hover:text-white px-3 py-1.5"
              >
                Public Website
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="text-xs text-rose-400 hover:text-rose-300 px-3 py-1.5 font-medium"
              >
                Logout
              </button>
            </div>
          </div>
        )}

        {/* Main Content */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
};
