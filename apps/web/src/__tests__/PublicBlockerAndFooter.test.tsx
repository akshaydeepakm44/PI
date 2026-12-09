import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PublicLayout } from '../components/layout/PublicLayout';
import App from '../App';

vi.mock('../context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    user: null,
    role: null,
    isAuthenticated: false,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn()
  })
}));

describe('Public blocker & non-clickable footer', () => {
  beforeEach(() => {
    window.history.pushState({}, '', '/');
  });

  it('redirects unauthenticated users trying to open property details to /customer/login', async () => {
    window.history.pushState({}, '', '/properties/1');
    render(<App />);
    expect(await screen.findByText('Customer Sign In')).toBeTruthy();
    expect(
      screen.getByText('Please sign in to view full property details and access portal tools.')
    ).toBeTruthy();
  });

  it('redirects unauthenticated users trying to open /compare or /commute to /customer/login', async () => {
    window.history.pushState({}, '', '/compare');
    const { unmount } = render(<App />);
    expect(await screen.findByText('Customer Sign In')).toBeTruthy();
    unmount();

    window.history.pushState({}, '', '/commute');
    render(<App />);
    expect(await screen.findByText('Customer Sign In')).toBeTruthy();
  });

  it('renders footer items as non-clickable informational text', () => {
    const qc = new QueryClient();
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/']}>
          <Routes>
            <Route element={<PublicLayout />}>
              <Route path="/" element={<div>Home</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const footerLabels = [
      'Buy',
      'Rent',
      'New projects',
      'Commercial',
      'My Commute',
      'Compare',
      'Home loan calculator',
      'Saved searches',
      'About us',
      'Careers',
      'Contact',
      'Partner with us (Builder)',
      'FAQs',
      'RERA guide',
      'Report a listing',
      'Privacy'
    ];

    for (const label of footerLabels) {
      const el = screen.getByText(label);
      expect(el.tagName).toBe('SPAN');
      expect(el.closest('button')).toBeNull();
      expect(el.closest('a')).toBeNull();
    }
  });
});
