import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getSavedCommutes } from '../services/commuteStore';
import { MyCommutePage } from '../pages/buyer/MyCommutePage';
import { SectionAIAnalysis } from '../components/intelligence/SectionAIAnalysis';
import { CustomerLoginPage } from '../pages/customer/CustomerLoginPage';
import { PropertyDetailPage } from '../pages/buyer/PropertyDetailPage';
import { featureIntelligenceApi, propertyApi } from '../services/api';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 10, full_name: 'Buyer User', email: 'buyer@example.com', role: 'buyer' },
    role: 'buyer',
    isAuthenticated: true,
    login: vi.fn(),
    logout: vi.fn(),
  }),
}));

describe('R1a Honest Defaults (No Visakhapatnam Anchors or Peak Multipliers)', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.setItem('hiin_commute_loc_dismissed', '1');
    vi.clearAllMocks();
  });

  it('commuteStore returns empty list and MyCommutePage shows Add destination empty state', async () => {
    expect(getSavedCommutes()).toEqual([]);

    vi.spyOn(propertyApi, 'getProperties').mockResolvedValue([
      { id: 1, name: 'Test Project', locality: 'Madhurawada', city: 'Visakhapatnam', latitude: 17.8, longitude: 83.3 } as any,
    ]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <MyCommutePage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText(/No commute destinations saved yet/i)).toBeTruthy();
    expect(screen.getByText(/Add a destination above to calculate real OSRM road distances/i)).toBeTruthy();
  });

  it('SectionAIAnalysis commute shows typical duration without 1.35x/1.3x multipliers', async () => {
    vi.spyOn(featureIntelligenceApi, 'getFeatureIntelligence').mockResolvedValue({
      status: 'ready',
      briefing: 'Builder states IT Park is 20 mins away.',
      findings: [],
      questions: [],
      packet: {
        results: [
          {
            id: 'annual_commute_hours_it_park',
            value: {
              destination_name: 'IT Park',
              distance_km: 8.0,
              one_way_minutes: 20,
            },
          },
        ],
      },
    } as any);

    render(<SectionAIAnalysis propertyId={1} sectionId="commute" />);
    fireEvent.click(screen.getByRole('button', { name: /AI analysis/i }));

    await waitFor(() => {
      expect(screen.getByText('IT Park')).toBeTruthy();
    });

    // Must show real 20 mins (not 27 mins from 1.35x) and "typical, not live traffic"
    expect(screen.getByText('20 mins')).toBeTruthy();
    expect(screen.queryByText('27 mins')).toBeNull();
    expect(screen.getByText('typical, not live traffic')).toBeTruthy();
  });

  it('BUG-017: CustomerLoginPage does not show stale session-expired banner on fresh visit', () => {
    sessionStorage.setItem('hiin_session_expired_msg', 'Your session expired, please sign in again');
    render(
      <MemoryRouter initialEntries={['/customer/login']}>
        <CustomerLoginPage />
      </MemoryRouter>
    );
    expect(screen.queryByText(/Your session expired, please sign in again/i)).toBeNull();
  });

  it('BUG-009, BUG-011, BUG-020: PropertyDetailPage shows clear RERA/Site Area labels, avoids duplicate sidebar title, and validates enquiry form', async () => {
    vi.spyOn(propertyApi, 'getProperty').mockResolvedValue({
      id: 4,
      name: 'Erica',
      locality: 'Madhurwada',
      city: 'Visakhapatnam',
      seller_id: 99,
      seller_name: 'karthik',
      area: 2190,
      area_unit: 'sq ft',
      floors: 10,
      towers: 2,
      unit_count: 120,
      asking_price: '1.5 cr',
      status: 'published',
      photos: [],
      modules_data: {},
    } as any);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/properties/4']}>
          <Routes>
            <Route path="/properties/:id" element={<PropertyDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByRole('heading', { name: 'Erica', level: 1 })).toBeTruthy();
    // BUG-020: no "Not provided" green pill; shows "RERA not registered" & "Site Area"
    expect(screen.getByText('RERA not registered')).toBeTruthy();
    expect(screen.getByText('Site Area')).toBeTruthy();
    // BUG-009: title "Erica" appears once (not duplicated in sidebar card)
    expect(screen.getAllByText('Erica').length).toBe(1);

    // BUG-011: invalid mobile and short message blocked
    const talkBtns = screen.getAllByRole('button', { name: /Talk to the developer/i });
    fireEvent.click(talkBtns[0]);
    fireEvent.change(screen.getByPlaceholderText(/Enter mobile number/i), { target: { value: '123344' } });
    const msgBox = document.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(msgBox, { target: { value: 'kaddkaa' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Request/i }));
    expect(await screen.findByText(/valid 10-digit mobile number/i)).toBeTruthy();
  });
});
