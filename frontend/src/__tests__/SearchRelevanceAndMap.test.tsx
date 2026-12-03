import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LivePropertyAnalysis } from '../components/intelligence/LivePropertyAnalysis';
import { propertyAnalysisApi } from '../services/api';

const mapPickerMock = vi.fn();

vi.mock('../components/common/MapPicker', () => ({
  MapPicker: (props: any) => {
    mapPickerMock(props);
    return <div data-testid="mock-map-picker" data-has-pin={String(props.hasPin)} />;
  },
}));

describe('Search relevance, review queue banner, and pin-free MapPicker (fictional fixtures)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    mapPickerMock.mockClear();
    vi.spyOn(propertyAnalysisApi, 'getConfig').mockResolvedValue({
      mode: 'live',
      web_available: true,
      vision_available: false,
      render_js_pages: false,
    });
  });

  it('requires project name and locality/city, renders counts, waiting review domains, and no default pin or lat/lon inputs', async () => {
    vi.spyOn(propertyAnalysisApi, 'extractLink').mockResolvedValue({
      job_id: 201,
      status: 'page_not_readable',
      blocked: true,
      message: "This site doesn't allow us to read its pages automatically.",
      proposed_project_name: 'Silveroak Crest',
      proposed_locality: 'Northridge',
      proposed_city: 'Crescentia',
      proposed_project_label: 'From the link (not read from the page)',
    });

    vi.spyOn(propertyAnalysisApi, 'searchSources').mockResolvedValue({
      job_id: 202,
      status: 'awaiting_confirmation',
      blocked: false,
      ignored_count: 7,
      relevant_count: 2,
      read_count: 1,
      waiting_review_domains: ['crestline-portal.example'],
      sources_checked: [
        { domain: 'crestline-portal.example', title: 'Silveroak Crest', date: '2026-12-01', tier: 'portal', status: 'skipped', reason: 'domain not allowed' },
        { domain: 'silveroak-news.example', title: 'Silveroak Crest Review', date: '2026-12-02', tier: 'news', status: 'read', reason: null },
      ],
      extracted_fields: {
        project_name: {
          value: 'Silveroak Crest',
          quote: 'Silveroak Crest in Northridge',
          source_label: 'from other sources (unverified)',
          source_domain: 'silveroak-news.example',
          source_date: '2026-12-02',
          source_tier: 'news',
          alternatives: [],
        },
      },
      latitude: null,
      longitude: null,
      map_center_lat: 18.5,
      map_center_lon: 79.1,
      map_pin_label: 'Location not set',
    });

    render(<LivePropertyAnalysis />);
    await waitFor(() => {
      expect(screen.getByPlaceholderText('https://example.com/project-listing')).toBeTruthy();
    });

    fireEvent.change(screen.getByPlaceholderText('https://example.com/project-listing'), {
      target: { value: 'https://crestline-portal.example/silveroak-crest-northridge-crescentia' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Analyse' }));

    await waitFor(() => {
      expect(screen.getByTestId('blocked-state-panel')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Find details from other sources' }));

    await waitFor(() => {
      expect(screen.getByTestId('sources-checked-panel')).toBeTruthy();
    });

    expect(screen.getByText(/1 of 15 fields filled/)).toBeTruthy();
    expect(screen.getByText(/2 relevant pages found, 1 read, 1 waiting for review/)).toBeTruthy();
    expect(screen.getByTestId('waiting-review-banner')).toBeTruthy();
    expect(screen.getByText(/7 results ignored as not about this project/)).toBeTruthy();
    expect(screen.queryByLabelText(/Map pin latitude/i)).toBeNull();
    expect(screen.queryByLabelText(/Map pin longitude/i)).toBeNull();
    expect(screen.getByTestId('mock-map-picker').getAttribute('data-has-pin')).toBe('false');
  });
});
