import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LivePropertyAnalysis } from '../components/intelligence/LivePropertyAnalysis';
import { propertyAnalysisApi } from '../services/api';

vi.mock('../services/api', () => ({
  propertyAnalysisApi: {
    getConfig: vi.fn(),
    extractLink: vi.fn(),
    extractText: vi.fn(),
    extractPdf: vi.fn(),
    extractScreenshot: vi.fn(),
    searchSources: vi.fn(),
    confirmDetails: vi.fn(),
    runJob: vi.fn(),
  },
  geocodingApi: {
    forwardGeocode: vi.fn().mockResolvedValue([]),
    reverseGeocode: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock('../components/admin/AdminFeedback', () => ({
  AdminFeedback: () => null,
}));

vi.mock('../components/common/MapPicker', () => ({
  MapPicker: ({ latitude, longitude }: { latitude: number; longitude: number }) => (
    <div data-testid="draggable-map-picker">
      MapPicker ({latitude}, {longitude})
    </div>
  ),
}));

describe('LivePropertyAnalysis blocked-state & source labels', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (propertyAnalysisApi.getConfig as any).mockResolvedValue({
      mode: 'live',
      web_available: true,
      vision_available: false,
      render_js_pages: false,
      configured_models: {},
    });
  });

  it('shows blocked-state UI with 3 inputs and Find details from other sources', async () => {
    (propertyAnalysisApi.extractLink as any).mockResolvedValue({
      job_id: 101,
      status: 'page_not_readable',
      blocked: true,
      reason: 'domain_policy_blocked',
      message: "This site doesn't allow us to read its pages automatically.",
      proposed_project_name: 'Mvv And Gv The Grand',
      proposed_project_label: 'From the link (not read from the page)',
      domain_policy: { policy: 'blocked' },
      extracted_fields: {},
    });

    render(<LivePropertyAnalysis />);
    const urlInput = await screen.findByLabelText(/Property listing URL/i);
    fireEvent.change(urlInput, { target: { value: 'https://www.99acres.com/mvv-and-gv-the-grand-madhurawada-visakhapatnam-npxid-r402731' } });
    fireEvent.click(screen.getByRole('button', { name: /Analyse/i }));

    await waitFor(() => {
      expect(screen.getByTestId('blocked-state-panel')).toBeTruthy();
    });
    expect(screen.getAllByText(/This site doesn't allow us to read its pages automatically\./i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/From the link \(not read from the page\)/i)).toBeTruthy();
    expect(screen.getByLabelText(/1\. Paste the listing text/i)).toBeTruthy();
    expect(screen.getByLabelText(/2\. Upload the page as PDF/i)).toBeTruthy();
    expect(screen.getByLabelText(/3\. Upload screenshots/i)).toBeTruthy();
    expect(screen.getByRole('button', { name: /Find details from other sources/i })).toBeTruthy();
  });

  it('shows source labels, area type, unconfirmed date, conflicts, and draggable map on confirmation form', async () => {
    (propertyAnalysisApi.extractLink as any).mockResolvedValue({
      job_id: 101,
      status: 'page_not_readable',
      blocked: true,
      reason: 'domain_policy_blocked',
      message: "This site doesn't allow us to read its pages automatically.",
      proposed_project_name: 'MVV GV The Grand',
      proposed_project_label: 'From the link (not read from the page)',
      extracted_fields: {},
    });
    (propertyAnalysisApi.searchSources as any).mockResolvedValue({
      job_id: 102,
      status: 'awaiting_confirmation',
      blocked: false,
      source_label: 'from other sources (unverified)',
      latitude: 17.8102,
      longitude: 83.354,
      map_pin_source: 'geocoder',
      map_pin_label: 'Geocoder: Madhurawada, Visakhapatnam',
      sources_checked: [
        { domain: 'rera.telangana.gov.in', date: '2026-11-15', tier: 'official' },
        { domain: 'thehindu.com', date: '2026-11-20', tier: 'news' },
      ],
      extracted_fields: {
        project_name: {
          value: 'MVV GV The Grand',
          quote: 'MVV GV The Grand in Madhurawada',
          confidence: 1.0,
          source: 'other_source',
          source_label: 'from other sources (unverified)',
          source_domain: 'rera.telangana.gov.in',
          source_date: '2026-11-15',
          source_tier: 'official',
        },
        price_range: {
          value: '₹85 L - ₹1.25 Cr',
          quote: 'Price: ₹85 L - ₹1.25 Cr',
          confidence: 0.9,
          source: 'other_source',
          source_label: 'from other sources (unverified)',
          source_domain: 'rera.telangana.gov.in',
          source_date: '2026-11-15',
          source_tier: 'official',
          alternatives: [
            { value: '₹92 L - ₹1.35 Cr', quote: 'Price: ₹92 L - ₹1.35 Cr', domain: 'thehindu.com', date: '2026-11-20', tier: 'news' },
          ],
        },
        super_builtup_area: {
          value: '1390 sq.ft',
          quote: '1390 sq.ft',
          confidence: 0.8,
          area_type: 'not stated',
          source: 'other_source',
          source_label: 'from other sources (unverified)',
          source_domain: 'thehindu.com',
          source_date: '2026-11-20',
          source_tier: 'news',
        },
        possession_date: {
          value: 'Dec 2026',
          quote: 'Dec 2026',
          confidence: 0.6,
          unconfirmed_date: true,
          source: 'other_source',
          source_label: 'from other sources (unverified)',
          source_domain: 'thehindu.com',
          source_date: '2026-11-20',
          source_tier: 'news',
        },
      },
    });

    render(<LivePropertyAnalysis />);
    const urlInput = await screen.findByLabelText(/Property listing URL/i);
    fireEvent.change(urlInput, { target: { value: 'https://www.99acres.com/mvv-and-gv-the-grand-madhurawada-visakhapatnam-npxid-r402731' } });
    fireEvent.click(screen.getByRole('button', { name: /Analyse/i }));

    await waitFor(() => expect(screen.getByTestId('blocked-state-panel')).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Find details from other sources/i }));

    await waitFor(() => expect(screen.getByText(/Confirm extracted details/i)).toBeTruthy());
    expect(screen.getAllByText(/from other sources \(unverified\)/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Other sources disagree:/i)).toBeTruthy();
    expect(screen.getByText(/not stated/i)).toBeTruthy();
    expect(screen.getByText(/unconfirmed: is this the possession date\?/i)).toBeTruthy();
    expect(screen.getByText(/Geocoder: Madhurawada, Visakhapatnam/i)).toBeTruthy();
    expect(screen.getByTestId('draggable-map-picker')).toBeTruthy();
  });
});
