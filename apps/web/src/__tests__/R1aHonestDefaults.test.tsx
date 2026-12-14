import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { getSavedCommutes } from '../services/commuteStore';
import { MyCommutePage } from '../pages/buyer/MyCommutePage';
import { SectionAIAnalysis } from '../components/intelligence/SectionAIAnalysis';
import { featureIntelligenceApi, propertyApi } from '../services/api';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: null, role: 'buyer', isAuthenticated: false }),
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
});
