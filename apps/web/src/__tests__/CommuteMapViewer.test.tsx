import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PropertyDetailPage } from '../pages/buyer/PropertyDetailPage';
import { propertyApi, geocodingApi, routingApi, featureIntelligenceApi } from '../services/api';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 2, email: 'cus@hiin.com', full_name: 'Customer', role: 'buyer' },
    isAuthenticated: true,
    logout: vi.fn(),
  }),
}));

vi.mock('../components/common/PropertyMap', () => ({
  PropertyMap: (props: any) => (
    <div data-testid="mock-property-map">
      <span data-testid="map-primary-route">{props.primaryRouteLabel || ''}</span>
      <span data-testid="map-secondary-route">{props.secondaryRouteLabel || ''}</span>
      <span data-testid="map-has-primary-geom">{String(Boolean(props.routeGeometry?.length))}</span>
      <span data-testid="map-has-secondary-geom">{String(Boolean(props.secondaryRouteGeometry?.length))}</span>
    </div>
  ),
}));

describe('Commute Map Viewer, + Search, Dual Routes, and Gated AI Analysis', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('gates commute AI analysis when no builder commute or + destination is selected, and supports + search with dual routes', async () => {
    vi.spyOn(propertyApi, 'getProperty').mockResolvedValue({
      id: 13,
      name: 'Palmeira Grove',
      city: 'North Goa',
      locality: 'Thivim',
      latitude: 15.6181,
      longitude: 73.8438,
      photos: [],
      modules_data: {
        neighborhood_points: [],
      },
    } as any);

    vi.spyOn(geocodingApi, 'autocomplete').mockResolvedValue([
      { place_id: 'p1', display_name: 'Thivim Railway Station, North Goa', lat: 15.631, lon: 73.835, type: 'station' },
    ] as any);

    vi.spyOn(routingApi, 'computeRoute').mockResolvedValue({
      status: 'success',
      road_distance_km: 3.4,
      estimated_duration_mins: 8,
      nearest_road_distance_km: 2.9,
      nearest_duration_mins: 10,
      straight_line_distance_km: 2.1,
      route_geometry: [[73.8438, 15.6181], [73.835, 15.631]],
      nearest_route_geometry: [[73.8438, 15.6181], [73.839, 15.625], [73.835, 15.631]],
    } as any);

    vi.spyOn(featureIntelligenceApi, 'getFeatureIntelligence').mockResolvedValue({
      briefing: 'Commute analysis for selected destination.',
      findings: [],
      packet: {
        results: [
          {
            id: 'nearby_commute_resources',
            value: {
              attribution: '© OpenStreetMap contributors',
              locality: 'Thivim',
              categories: {
                transit: [{ name: 'Thivim Railway Station', distance_km: 2.1, type: 'station' }],
                shopping: [{ name: 'Mapusa Market', distance_km: 5.4, type: 'marketplace' }],
              },
            },
          },
        ],
      },
    } as any);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/properties/13']}>
          <Routes>
            <Route path="/properties/:id" element={<PropertyDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const addBtn = await screen.findByTestId('add-commute-btn');

    // 1. Clicking AI analysis in #commute with NO builder/selected commute shows honest gate message
    const commuteSection = document.getElementById('commute')!;
    const aiBtn = commuteSection.querySelector('button[aria-expanded]') as HTMLButtonElement;
    fireEvent.click(aiBtn);
    expect(await screen.findByText(/No commute destinations entered by the builder yet/i)).toBeInTheDocument();

    // 2. Click + Add commute -> search -> select suggestion -> computes dual routes
    fireEvent.click(addBtn);
    const searchInput = screen.getByLabelText('Search commute destination');
    fireEvent.change(searchInput, { target: { value: 'Thivim' } });

    const suggestion = await screen.findByText(/Thivim Railway Station, North Goa/i);
    fireEvent.click(suggestion);

    await waitFor(() => {
      expect(screen.getByTestId('commute-route-metrics')).toBeInTheDocument();
    });
    const metrics = screen.getByTestId('commute-route-metrics');
    expect(within(metrics).getByText(/3\.4 km · ~8 min/i)).toBeInTheDocument();
    expect(within(metrics).getByText(/2\.9 km · ~10 min/i)).toBeInTheDocument();
    expect(within(metrics).getByText(/2\.1 km/i)).toBeInTheDocument();

    // Card itself updates TIME and DISTANCE instead of staying — mins / — km
    const customCard = screen.getByLabelText(/Remove Thivim Railway Station/i).closest('[role="button"]') as HTMLElement;
    expect(within(customCard).getByText('8')).toBeInTheDocument();
    expect(within(customCard).getByText('3.4')).toBeInTheDocument();

    // Clicking AI analysis now shows Famous Nearby Areas & Applicable Resources
    const aiBtnAfter = commuteSection.querySelector('button[aria-expanded]') as HTMLButtonElement;
    fireEvent.click(aiBtnAfter);
    expect(await screen.findByText(/Famous Nearby Areas & Applicable Resources/i)).toBeInTheDocument();
    expect(screen.getAllByText(/Mapusa Market/i).length).toBeGreaterThan(0);

    // 3. Remove newly added custom commute destination
    const removeBtn = screen.getByLabelText(/Remove Thivim Railway Station/i);
    fireEvent.click(removeBtn);
    await waitFor(() => {
      expect(screen.queryByLabelText(/Remove Thivim Railway Station/i)).not.toBeInTheDocument();
    });
    expect(screen.queryByTestId('commute-route-metrics')).not.toBeInTheDocument();
  });
});
