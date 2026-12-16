import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { PropertyDetailPage } from '../pages/buyer/PropertyDetailPage';
import { SectionAIAnalysis } from '../components/intelligence/SectionAIAnalysis';
import { propertyApi, wishlistApi, featureIntelligenceApi } from '../services/api';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 2, email: 'customer@example.com', full_name: 'Customer', role: 'buyer' },
    isAuthenticated: true,
    logout: vi.fn(),
  }),
}));

vi.mock('../components/common/PropertyMap', () => ({
  PropertyMap: ({ pois = [] }: { pois?: any[] }) => (
    <div data-testid="mock-property-map" data-poi-count={pois.length}>
      {pois.map((p: any, i: number) => (
        <span key={i} data-source={p.source || 'osm'}>
          {p.name}
        </span>
      ))}
    </div>
  ),
}));

vi.mock('../components/common/AuthorizedImage', () => ({
  AuthorizedImage: ({ alt }: { alt: string }) => <img alt={alt} />,
}));

describe('R1b Surroundings UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(wishlistApi, 'getWishlist').mockResolvedValue([]);
    vi.spyOn(propertyApi, 'getProperties').mockResolvedValue([]);
  });

  it('renders OSM category confidence, claim audit badges, straight-line label, and OSM attribution', async () => {
    vi.spyOn(propertyApi, 'getProperty').mockResolvedValue({
      id: 42,
      seller_id: 9,
      name: 'Palmeira Test',
      property_type: 'apartment',
      state: 'Goa',
      district: 'North Goa',
      city: 'Thivim',
      locality: 'Thivim',
      address: 'Survey 1',
      latitude: 15.6181,
      longitude: 73.8438,
      area: 2.8,
      area_unit: 'acres',
      asking_price: '₹85 L',
      total_price: 8500000,
      description: 'Test project',
      photos: [],
      documents: [],
      seller_name: 'Karthik',
      seller_contact: '',
      possession_date: 'March 2029',
      construction_status: 'Under Construction',
      verification_status: 'verified',
      status: 'published',
      is_demo: false,
      views_count: 10,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
      modules_data: {
        neighborhood_points: [
          { name: 'St Xavier School', category: 'school', point_type: 'neighbourhood', road_distance_km: 1.2 },
          { name: 'Phantom Metro', category: 'metro', point_type: 'neighbourhood', road_distance_km: 0.5 },
        ],
      },
      surroundings: {
        status: 'ok',
        attribution: '© OpenStreetMap contributors',
        total_pois: 8,
        regional_sanity_downgraded: false,
        category_scores: {
          Education: { score: 82, data_confidence: 'high', count_5km: 4 },
          'Public Transport': { score: null, data_confidence: 'low', count_5km: 0 },
        },
        audit: {
          claim_audits: [
            { name: 'St Xavier School', audit_status: 'confirmed', osm_km: 1.1 },
            { name: 'Phantom Metro', audit_status: 'not_found', category_confidence: 'low' },
          ],
          omitted_by_builder: [
            { place_id: 'osm_node_77', name: 'Thivim Market', category: 'Daily Needs', distance_km: 0.9 },
          ],
        },
      },
    } as any);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/properties/42']}>
          <Routes>
            <Route path="/properties/:id" element={<PropertyDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('osm-surroundings-panel')).toBeInTheDocument();
    });

    expect(screen.getByText('© OpenStreetMap contributors')).toBeInTheDocument();
    expect(screen.getAllByText(/approx\. straight-line distance/i).length).toBeGreaterThan(0);
    expect(screen.getByText('Confirmed in OSM')).toBeInTheDocument();
    expect(screen.getByText(/Not found in open data \(low conf\.\)/i)).toBeInTheDocument();
    expect(screen.getByText('high conf.')).toBeInTheDocument();
    expect(screen.getByText(/Thivim Market/i)).toBeInTheDocument();
  });

  it('renders "Surroundings are being prepared" when property.surroundings is not yet available', async () => {
    vi.spyOn(propertyApi, 'getProperty').mockResolvedValue({
      id: 43,
      seller_id: 9,
      name: 'Preparing Project',
      property_type: 'apartment',
      state: 'Goa',
      district: 'North Goa',
      city: 'Thivim',
      locality: 'Thivim',
      address: 'Survey 2',
      latitude: 15.6181,
      longitude: 73.8438,
      area: 1.5,
      area_unit: 'acres',
      asking_price: '₹70 L',
      total_price: 7000000,
      description: 'Test project',
      photos: [],
      documents: [],
      seller_name: 'Karthik',
      seller_contact: '',
      possession_date: 'March 2029',
      construction_status: 'Under Construction',
      verification_status: 'verified',
      status: 'published',
      is_demo: false,
      views_count: 1,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
      modules_data: {},
      surroundings: null,
    } as any);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/properties/43']}>
          <Routes>
            <Route path="/properties/:id" element={<PropertyDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('surroundings-preparing')).toBeInTheDocument();
    });
    expect(screen.getByText('Surroundings are being prepared')).toBeInTheDocument();
  });

  it('displays Connectivity & Surroundings subsections and saves a 3-step Surroundings rating on this device', async () => {
    localStorage.removeItem('hiin_surroundings_ratings_44');
    vi.spyOn(propertyApi, 'getProperty').mockResolvedValue({
      id: 44,
      seller_id: 9,
      name: 'Rating Test Project',
      property_type: 'apartment',
      state: 'Goa',
      district: 'North Goa',
      city: 'Thivim',
      locality: 'Thivim',
      address: 'Survey 3',
      latitude: 15.6181,
      longitude: 73.8438,
      area: 1.5,
      area_unit: 'acres',
      asking_price: '₹70 L',
      total_price: 7000000,
      description: 'Test project',
      photos: [],
      documents: [],
      seller_name: 'Karthik',
      seller_contact: '',
      possession_date: 'March 2029',
      construction_status: 'Under Construction',
      verification_status: 'verified',
      status: 'published',
      is_demo: false,
      views_count: 1,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
      modules_data: {},
      surroundings: null,
    } as any);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/properties/44']}>
          <Routes>
            <Route path="/properties/:id" element={<PropertyDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('rate-surroundings-btn')).toBeInTheDocument();
    });
    expect(screen.getAllByText('Connectivity').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Surroundings').length).toBeGreaterThan(0);

    // Step 1: open modal and pick Pedestrian safety
    fireEvent.click(screen.getByTestId('rate-surroundings-btn'));
    expect(screen.getByText('What would you like to rate?')).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText(/Pedestrian safety/i));
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }));

    // Step 2: pick score 4 (Good), tag, and submit
    expect(screen.getByText(/How is pedestrian safety\?/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /4\s*Good/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Blocked by parking' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit rating' }));

    // Step 3: confirmation & persistence
    expect(screen.getByText('Thanks for rating')).toBeInTheDocument();
    expect(screen.getByText('Your rating has been saved on this device.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));

    expect(screen.getByTestId('local-rating-card-pedestrian_safety')).toBeInTheDocument();
    expect(screen.getByText(/4 \/ 5 · 1 rating/i)).toBeInTheDocument();
    expect(screen.getByTestId('surroundings-general-feedback')).toBeInTheDocument();
  });

  it('includes builder-mentioned places in Connectivity map view and renders key highlights in SectionAIAnalysis', async () => {
    vi.spyOn(propertyApi, 'getProperty').mockResolvedValue({
      id: 45,
      seller_id: 9,
      name: 'Map Builder Places Project',
      property_type: 'apartment',
      state: 'Goa',
      district: 'North Goa',
      city: 'Thivim',
      locality: 'Thivim',
      address: 'Survey 4',
      latitude: 15.6181,
      longitude: 73.8438,
      area: 1.5,
      area_unit: 'acres',
      asking_price: '₹70 L',
      total_price: 7000000,
      description: 'Test project',
      photos: [],
      documents: [],
      seller_name: 'Karthik',
      seller_contact: '',
      possession_date: 'March 2029',
      construction_status: 'Under Construction',
      verification_status: 'verified',
      status: 'published',
      is_demo: false,
      views_count: 1,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-01T00:00:00Z',
      modules_data: {
        neighborhood_points: [
          {
            id: 'bp-1',
            name: 'Builder Listed Metro',
            category: 'metro',
            point_type: 'neighbourhood',
            latitude: 15.621,
            longitude: 73.845,
            road_distance_km: 1.4,
          },
        ],
      },
      surroundings: null,
    } as any);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/properties/45']}>
          <Routes>
            <Route path="/properties/:id" element={<PropertyDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByLabelText('Map view')).toBeInTheDocument();
    });
    fireEvent.click(screen.getByLabelText('Map view'));
    const mapEl = screen.getByTestId('mock-property-map');
    expect(mapEl).toHaveTextContent('Builder Listed Metro');

    vi.spyOn(featureIntelligenceApi, 'getFeatureIntelligence').mockResolvedValue({
      briefing: 'OpenStreetMap shows 3 mapped places.',
      findings: [],
      questions: [
        'What is the indoor PM2.5 filtration level?',
        'Confirm bus frequency from the nearest stop.',
      ],
      key_numbers: {},
      packet: {
        results: [
          {
            id: 'builder_claims',
            value: { claims: [{ name: 'Builder Listed Metro' }] },
          },
          {
            id: 'nearby_osm_pois',
            value: {
              categories: {
                'Public Transport': [
                  { name: 'Aldona', type: 'bus_stop', distance_km: 2.23 },
                  { name: 'Thivim Station', type: 'station', distance_km: 3.1 },
                ],
                'Daily Needs': [
                  { name: 'Martinho Lobo', type: 'supermarket', distance_km: 2.25 },
                ],
              },
            },
          },
        ],
      },
    } as any);

    render(<SectionAIAnalysis propertyId={45} sectionId="neighbourhood" />);
    const aiButtons = screen.getAllByRole('button', { name: /AI analysis/i });
    fireEvent.click(aiButtons[aiButtons.length - 1]);

    await waitFor(() => {
      expect(screen.getByTestId('ai-key-highlights')).toBeInTheDocument();
    });
    expect(screen.getByText('Connectivity Highlights & Summary')).toBeInTheDocument();
    expect(screen.getAllByText(/Car \/ Two-Wheeler Dependent/i).length).toBeGreaterThan(0);
    expect(screen.getByText(/· Bus Stop/)).toBeInTheDocument();
    expect(screen.getByText(/Supermarket/i)).toBeInTheDocument();
    expect(screen.getByText(/Thivim Station/i)).toBeInTheDocument();
    expect(screen.getByText(/Confirm bus frequency from the nearest stop\./i)).toBeInTheDocument();
    expect(screen.queryByText(/PM2\.5 filtration/i)).toBeNull();
    expect(screen.getByText(/Advisory:/i)).toBeInTheDocument();
  });
});
