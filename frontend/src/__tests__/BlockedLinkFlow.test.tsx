import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LivePropertyAnalysis } from '../components/intelligence/LivePropertyAnalysis';
import { propertyAnalysisApi } from '../services/api';

vi.mock('../components/common/MapPicker', () => ({
  MapPicker: () => <div data-testid="mock-map-picker" />,
}));

describe('Blocked-link flow UI', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(propertyAnalysisApi, 'getConfig').mockResolvedValue({
      mode: 'live',
      web_available: true,
      vision_available: false,
      render_js_pages: false,
    });
  });

  it('prefills slug parts, runs one-click search, displays sources, alternatives, and reconciliation', async () => {
    vi.spyOn(propertyAnalysisApi, 'extractLink').mockResolvedValue({
      job_id: 101,
      status: 'page_not_readable',
      blocked: true,
      reason: 'domain_policy_blocked',
      message:
        "This site doesn't allow us to read its pages automatically. We can still look for this project on other public sources, or you can paste or upload the listing.",
      source_url: 'https://www.99acres.com/mvv-and-gv-the-grand-madhurawada-visakhapatnam-npxid-r402731',
      proposed_project_name: 'MVV and GV The Grand',
      proposed_locality: 'Madhurawada',
      proposed_city: 'Visakhapatnam',
      proposed_split_uncertain: false,
      proposed_project_label: 'From the link (not read from the page)',
    });

    vi.spyOn(propertyAnalysisApi, 'searchSources').mockResolvedValue({
      job_id: 102,
      status: 'awaiting_confirmation',
      blocked: false,
      source_label: 'from other sources (unverified)',
      sources_checked: [
        { domain: 'en.wikipedia.org', title: 'MVV and GV The Grand', date: '2026-10-15', tier: 'official', status: 'read', reason: null },
        { domain: '99acres.com', title: '99acres', date: '2026-11-01', tier: 'portal', status: 'skipped', reason: 'blocked' },
      ],
      extracted_fields: {
        project_name: {
          value: 'MVV and GV The Grand',
          quote: 'MVV and GV The Grand in Madhurawada',
          source_label: 'from other sources (unverified)',
          source_domain: 'en.wikipedia.org',
          source_date: '2026-10-15',
          source_tier: 'official',
          alternatives: [],
        },
        units: {
          value: '420',
          quote: '420 units across 4.5 acres',
          source_label: 'from other sources (unverified)',
          source_domain: 'en.wikipedia.org',
          source_date: '2026-10-15',
          source_tier: 'official',
          alternatives: [
            {
              value: '450',
              quote: 'features 450 units',
              domain: 'thehindu.com',
              date: '2026-11-20',
              tier: 'news',
            },
          ],
        },
      },
      reconciliation: {
        rows: [
          {
            key: 'units',
            label: 'Units',
            sources: [
              { domain: 'en.wikipedia.org', date: '2026-10-15', tier: 'official', value: '420' },
              { domain: 'thehindu.com', date: '2026-11-20', tier: 'news', value: '450' },
            ],
            spread: '420 – 450 (7.1% spread)',
          },
        ],
        impossible_flags: [],
      },
    });

    render(<LivePropertyAnalysis />);
    await waitFor(() => {
      expect(screen.getByPlaceholderText('https://example.com/project-listing')).toBeTruthy();
    });

    fireEvent.change(screen.getByPlaceholderText('https://example.com/project-listing'), {
      target: { value: 'https://www.99acres.com/mvv-and-gv-the-grand-madhurawada-visakhapatnam-npxid-r402731' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Analyse' }));

    await waitFor(() => {
      expect(screen.getByTestId('blocked-state-panel')).toBeTruthy();
    });

    expect(screen.queryByText(/domain_policy_blocked/)).toBeNull();
    expect((screen.getByLabelText('Project name for search') as HTMLInputElement).value).toBe('MVV and GV The Grand');
    expect((screen.getByLabelText('Locality for search') as HTMLInputElement).value).toBe('Madhurawada');
    expect((screen.getByLabelText('City for search') as HTMLInputElement).value).toBe('Visakhapatnam');

    fireEvent.click(screen.getByRole('button', { name: 'Find details from other sources' }));

    await waitFor(() => {
      expect(screen.getByTestId('sources-checked-panel')).toBeTruthy();
    });

    expect(screen.getByText(/skipped: blocked/)).toBeTruthy();
    expect(screen.getByText(/Other sources disagree/)).toBeTruthy();
    expect(screen.getByTestId('reconciliation-panel')).toBeTruthy();
    expect(screen.getByText('420 – 450 (7.1% spread)')).toBeTruthy();
  });
});
