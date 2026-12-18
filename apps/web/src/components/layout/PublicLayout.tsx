import React, { useState, useRef, useEffect } from 'react';
import { Link, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import {
  Search,
  ChevronDown,
  Columns,
  User,
  LogOut,
  Moon,
  Sun,
  Building2,
  ShieldCheck,
  UserPlus,
  LogIn
} from 'lucide-react';
import { NotificationBell } from '../common/NotificationBell';

import { getStoredTheme, setUserTheme } from '../../utils/theme';

export const PublicLayout: React.FC = () => {
  const { user, role, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [menuOpen, setMenuOpen] = useState(false);
  const [authChoiceMode, setAuthChoiceMode] = useState<'signin' | 'register' | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => getStoredTheme(user?.id) === 'dark');
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setIsDarkMode(getStoredTheme(user?.id) === 'dark');
  }, [user?.id]);

  const toggleTheme = () => {
    const next = !isDarkMode;
    setIsDarkMode(next);
    setUserTheme(user?.id, next ? 'dark' : 'light');
  };

  // Close dropdown menu when clicking outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
        setAuthChoiceMode(null);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/directory?search=${encodeURIComponent(searchQuery.trim())}`);
    } else {
      navigate('/directory');
    }
  };

  const isHome = location.pathname === '/';
  const isListings =
    location.pathname.startsWith('/directory') ||
    location.pathname.startsWith('/projects') ||
    location.pathname.startsWith('/customer/properties');
  const isMap = location.pathname.startsWith('/map') || location.pathname.startsWith('/buyer/map');
  const isCustomerPortal =
    isAuthenticated &&
    (role === 'buyer' ||
      location.pathname.startsWith('/customer/') ||
      location.pathname.startsWith('/buyer/'));

  const initials = (user?.full_name || 'U')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('');

  const dashboardPath =
    role === 'admin'
      ? '/admin/dashboard'
      : role === 'seller'
      ? user?.builder_status && user.builder_status !== 'approved'
        ? '/builder/application-status'
        : '/builder/dashboard'
      : '/customer/dashboard';

  const profilePath =
    role === 'admin' ? '/admin/settings' : role === 'seller' ? '/builder/profile' : '/customer/profile';

  return (
    <div className="min-h-screen flex flex-col bg-[#fcfcfc] text-[#111111] antialiased font-sans">
      {/* Top Navbar (.portal-header) */}
      <header className="portal-header">
        <Link
          to="/"
          className="portal-logo"
          onClick={() => {
            setMenuOpen(false);
            setAuthChoiceMode(null);
          }}
        >
          PORTAL
        </Link>

        {/* Primary Navigation */}
        <nav className="portal-primary-nav" aria-label="Main navigation">
          <Link to="/" aria-current={isHome ? 'page' : undefined} onClick={() => setMenuOpen(false)}>
            Home
          </Link>
          <Link
            to={isCustomerPortal ? '/customer/properties' : '/directory'}
            aria-current={isListings ? 'page' : undefined}
            onClick={() => setMenuOpen(false)}
          >
            Explore Properties
          </Link>
          <Link
            to={isCustomerPortal ? '/buyer/map' : '/map'}
            aria-current={isMap ? 'page' : undefined}
            onClick={() => setMenuOpen(false)}
          >
            Locations
          </Link>
          {isCustomerPortal && (
            <>
              <Link
                to="/customer/dashboard"
                aria-current={location.pathname === '/customer/dashboard' || location.pathname === '/dashboard' ? 'page' : undefined}
                onClick={() => setMenuOpen(false)}
              >
                Dashboard
              </Link>
              <Link
                to="/customer/saved"
                aria-current={location.pathname === '/customer/saved' || location.pathname === '/buyer/wishlist' ? 'page' : undefined}
                onClick={() => setMenuOpen(false)}
              >
                Saved
              </Link>
            </>
          )}
        </nav>

        {/* Search Input in Top Bar */}
        <form className="header-search" role="search" onSubmit={handleSearchSubmit}>
          <Search size={16} />
          <input
            aria-label="Search a project, locality, city or builder"
            placeholder="Search a project, locality, city or builder"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </form>

        {/* Auth Actions / User Account Menu */}
        <div className="header-actions flex items-center gap-2" ref={menuRef} style={{ position: 'relative' }}>
          {isAuthenticated && user ? (
            <>
              <NotificationBell />
              <button
                type="button"
                className="account-trigger cursor-pointer"
                aria-label="User account menu"
                aria-expanded={menuOpen}
                onClick={() => setMenuOpen(!menuOpen)}
              >
                <span className="account-avatar font-bold font-mono">{initials}</span>
                <span className="account-copy">
                  <strong>{user.full_name}</strong>
                  <small>{user.email}</small>
                </span>
                <ChevronDown size={14} className="text-[#5c5c5c]" />
              </button>

              {menuOpen && (
                <div className="account-menu">
                  <strong>{user.full_name}</strong>
                  <small>{user.email}</small>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      navigate(dashboardPath);
                    }}
                  >
                    <Columns size={16} className="text-[#5c5c5c]" />
                    <span>Dashboard</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      navigate(profilePath);
                    }}
                  >
                    <User size={16} className="text-[#5c5c5c]" />
                    <span>Profile</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      logout();
                      navigate('/');
                    }}
                  >
                    <LogOut size={16} className="text-[#5c5c5c]" />
                    <span>Sign out</span>
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setAuthChoiceMode(authChoiceMode === 'signin' ? null : 'signin')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold text-slate-800 border border-slate-300 bg-white hover:bg-slate-50 transition-colors"
              >
                <LogIn size={15} />
                <span>Sign In</span>
              </button>
              <button
                type="button"
                onClick={() => setAuthChoiceMode(authChoiceMode === 'register' ? null : 'register')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-semibold text-white bg-[#10261a] hover:bg-[#193b28] transition-colors"
              >
                <UserPlus size={15} />
                <span>Register</span>
              </button>

              {authChoiceMode === 'signin' && (
                <div className="account-menu" style={{ minWidth: '220px' }}>
                  <strong className="text-xs uppercase tracking-wider text-slate-500">Sign In As</strong>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthChoiceMode(null);
                      navigate('/customer/login');
                    }}
                  >
                    <User size={16} className="text-[#5c5c5c]" />
                    <span>Customer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthChoiceMode(null);
                      navigate('/builder/login');
                    }}
                  >
                    <Building2 size={16} className="text-[#5c5c5c]" />
                    <span>Builder</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthChoiceMode(null);
                      navigate('/admin/login');
                    }}
                  >
                    <ShieldCheck size={16} className="text-[#5c5c5c]" />
                    <span>Admin</span>
                  </button>
                </div>
              )}

              {authChoiceMode === 'register' && (
                <div className="account-menu" style={{ minWidth: '230px' }}>
                  <strong className="text-xs uppercase tracking-wider text-slate-500">Create Account</strong>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthChoiceMode(null);
                      navigate('/customer/register');
                    }}
                  >
                    <User size={16} className="text-[#5c5c5c]" />
                    <span>Register as Customer</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthChoiceMode(null);
                      navigate('/builder/register');
                    }}
                  >
                    <Building2 size={16} className="text-[#5c5c5c]" />
                    <span>Register as Builder</span>
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </header>

      {/* Customer Portal Quick Navigation Bar (matches .section-nav editorial bar) */}
      {isCustomerPortal &&
        (location.pathname.startsWith('/customer/') ||
          location.pathname.startsWith('/buyer/') ||
          location.pathname === '/dashboard' ||
          location.pathname === '/compare' ||
          location.pathname === '/commute') && (
          <nav className="section-nav" aria-label="Customer portal navigation">
            <div className="section-nav-inner">
              {[
                { label: 'Dashboard', to: '/customer/dashboard' },
                { label: 'Explore Properties', to: '/customer/properties' },
                { label: 'Saved Properties', to: '/customer/saved' },
                { label: 'Compare', to: '/buyer/compare' },
                { label: 'My Commute', to: '/buyer/commute' },
                { label: 'Locations Map', to: '/buyer/map' },
                { label: 'My Enquiries', to: '/buyer/enquiries' },
                { label: 'Profile', to: '/customer/profile' },
              ].map((item) => {
                const active = location.pathname === item.to;
                return (
                  <Link key={item.to} to={item.to} aria-current={active ? 'page' : undefined}>
                    {item.label}
                  </Link>
                );
              })}
            </div>
          </nav>
        )}

      {/* Main Page Content */}
      <main className="flex-1">
        <Outlet />
      </main>

      {/* Footer matching Image 2 (.site-footer .portal-footer) */}
      <footer className="site-footer portal-footer">
        <div className="footer-inner">
          <div className="footer-grid">
            {/* Column 1: Brand Line */}
            <div className="footer-brand">
              <div className="footer-brand-line flex items-center justify-between">
                <h3>PORTAL</h3>
                <button
                  type="button"
                  className="footer-theme-mobile cursor-pointer p-1 text-[#767676] hover:text-[#111111]"
                  aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                  aria-pressed={isDarkMode}
                  title={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                  onClick={toggleTheme}
                >
                  {isDarkMode ? <Sun size={18} /> : <Moon size={18} />}
                </button>
              </div>
              <p>Homes in Hyderabad, with the details that matter before you visit.</p>
            </div>

            {/* Column 2: Explore */}
            <div className="footer-column">
              <h3>Explore</h3>
              {['Buy', 'Rent', 'New projects', 'Commercial'].map((item) => (
                <span
                  key={item}
                  className="block text-left text-[14px] leading-[24px] text-[#333333] mb-6 last:mb-0 max-sm:text-[12px] max-sm:leading-[20px] max-sm:mb-2 cursor-default select-none"
                >
                  {item}
                </span>
              ))}
            </div>

            {/* Column 3: Tools */}
            <div className="footer-column">
              <h3>Tools</h3>
              {['My Commute', 'Compare', 'Home loan calculator', 'Saved searches'].map((name) => (
                <span
                  key={name}
                  className="block text-left text-[14px] leading-[24px] text-[#333333] mb-6 last:mb-0 max-sm:text-[12px] max-sm:leading-[20px] max-sm:mb-2 cursor-default select-none"
                >
                  {name}
                </span>
              ))}
            </div>

            {/* Column 4: Company */}
            <div className="footer-column">
              <h3>Company</h3>
              {['About us', 'Careers', 'Contact', 'Partner with us (Builder)'].map((name) => (
                <span
                  key={name}
                  className="block text-left text-[14px] leading-[24px] text-[#333333] mb-6 last:mb-0 max-sm:text-[12px] max-sm:leading-[20px] max-sm:mb-2 cursor-default select-none"
                >
                  {name}
                </span>
              ))}
            </div>

            {/* Column 5: Help & Theme Toggle */}
            <div className="footer-column relative">
              <button
                type="button"
                className="footer-theme-toggle footer-theme-desktop absolute top-0 right-0 p-1 text-[#767676] hover:text-[#111111] cursor-pointer"
                aria-label={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                aria-pressed={isDarkMode}
                title={isDarkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                onClick={toggleTheme}
              >
                {isDarkMode ? <Sun size={18} /> : <Moon size={18} />}
              </button>
              <h3>Help</h3>
              {['FAQs', 'RERA guide', 'Report a listing', 'Privacy'].map((item) => (
                <span
                  key={item}
                  className="block text-left text-[14px] leading-[24px] text-[#333333] mb-6 last:mb-0 max-sm:text-[12px] max-sm:leading-[20px] max-sm:mb-2 cursor-default select-none"
                >
                  {item}
                </span>
              ))}
            </div>
          </div>

          {/* Footer Bottom copyright */}
          <div className="footer-bottom flex flex-wrap items-center justify-between gap-4">
            <p>© 2026 Portal · All rights reserved</p>
            <div className="flex items-center gap-4 text-xs text-[#666666]">
              <Link to="/privacy" className="hover:text-[#111111] hover:underline">
                Privacy Policy
              </Link>
              <Link to="/terms" className="hover:text-[#111111] hover:underline">
                Terms of Service
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
};
