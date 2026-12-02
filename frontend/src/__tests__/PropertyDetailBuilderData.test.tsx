import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PropertyDetailPage } from '../pages/buyer/PropertyDetailPage';
import { propertyApi } from '../services/api';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

vi.mock('../components/common/PropertyMap', () => ({
  PropertyMap: () => <div data-testid="mock-map" />,
}));

vi.mock('../components/assistant/AIAssistantChat', () => ({
  AIAssistantChat: () => null,
}));

vi.mock('../components/intelligence/SectionAIAnalysis', () => ({
  SectionAIAnalysis: () => null,
}));

vi.mock('../components/intelligence/StandoutAIAnalysis', () => ({
  StandoutAIAnalysis: () => null,
}));

vi.mock('../components/intelligence/AdvisorReadCard', () => ({
  AdvisorReadCard: () => null,
}));

describe('PropertyDetailPage Builder modules_data mapping', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders neighbourhood, liveability, commute, unit_configurations, amenities, sustainability, and safety from Builder modules_data', async () => {
    vi.spyOn(propertyApi, 'getProperty').mockResolvedValue({
      id: 42,
      name: 'Builder Test Project',
      city: 'Hyderabad',
      locality: 'Gopanpally',
      seller_name: 'Prasad',
      latitude: 17.44,
      longitude: 78.31,
      site_plan_url: '/api/uploads/masterplan.png',
      photos: [{ url: '/api/uploads/p1.png', caption: 'Tower View' }],
      amenities: [],
      modules_data: {
        master_plan: { acreage: 4.5, images: [{ url: '/api/uploads/masterplan.png' }] },
        pricing_breakdown: { base_rate: 8500 },
        unit_configurations: [
          {
            bhk: '2 BHK',
            facing: 'East',
            area: '1320',
            carpet_area: '911',
            balcony_area: '106',
            common_area_share: '303',
            land_share: '36',
            price: '1.65 Cr+',
            blocks_available: 'Tower A',
            floor_plan_image: '/api/uploads/2bhk.png',
          },
        ],
        neighborhood_points: [
          {
            id: 'n1',
            point_type: 'neighbourhood',
            name: 'Hitech Metro',
            category: 'metro',
            road_distance_km: 2.4,
            driving_minutes: 8,
            show_on_public_page: true,
          },
          {
            id: 'l1',
            point_type: 'liveability',
            name: 'Central Botanical Park',
            category: 'park',
            road_distance_km: 0.6,
            walking_minutes: 7,
            show_on_public_page: true,
          },
          {
            id: 'c1',
            point_type: 'commute',
            name: 'Financial District Hub',
            category: 'office',
            road_distance_km: 6.2,
            driving_minutes: 15,
            show_on_public_page: true,
          },
          {
            id: 'hidden1',
            point_type: 'neighbourhood',
            name: 'Secret Internal Point',
            category: 'other',
            show_on_public_page: false,
          },
        ],
        indoor_amenities: {
          indoorGym: { available: true, floor: '1st Floor', desc: 'Cardio & weights' },
        },
        outdoor_amenities: {
          clubhouseSqFt: '25000',
          swimmingPool: true,
        },
        sustainability: {
          solarPower: '100 kW rooftop solar',
          rainwater: '4 recharge pits',
        },
        safety: {
          mannedSecurity24x7: true,
          cctvCoverage: 'All entry/exit gates',
          fireNocStatus: 'Provisional Fire NOC obtained',
        },
      },
    } as any);

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });

    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/properties/42']}>
          <Routes>
            <Route path="/properties/:id" element={<PropertyDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText('Hitech Metro')).toBeTruthy();
    });

    // Neighbourhood, Liveability, Commute
    expect(screen.queryByText('Secret Internal Point')).toBeNull();
    expect(screen.getByText('Central Botanical Park')).toBeTruthy();
    expect(screen.getByText('Financial District Hub')).toBeTruthy();

    // Unit configurations
    expect(screen.getAllByText(/1,320 sq ft/).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/911 sq ft/)).toBeTruthy();

    // Amenities, Sustainability, Safety (and no hardcoded 40,000 sq ft / Kavya Menon)
    expect(screen.getByText(/Clubhouse · 25,000 sq ft/)).toBeTruthy();
    expect(screen.getByText('Indoor Gym')).toBeTruthy();
    expect(screen.getByText('Swimming Pool')).toBeTruthy();
    expect(screen.getByText('Solar Power')).toBeTruthy();
    expect(screen.getByText('24x7 Manned Security')).toBeTruthy();
    expect(screen.getAllByText('Provisional Fire NOC obtained').length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText(/Kavya Menon/i)).toBeNull();
  });
});
