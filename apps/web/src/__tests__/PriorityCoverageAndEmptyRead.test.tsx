import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { LivePropertyAnalysis } from '../components/intelligence/LivePropertyAnalysis';
import { DataSourcesPage } from '../pages/admin/DataSourcesPage';
import { propertyAnalysisApi, adminApi } from '../services/api';

vi.mock('../services/api', () => ({
  propertyAnalysisApi: {
    getConfig: vi.fn(),
    extractLink: vi.fn(),
    extractText: vi.fn(),
    extractPdf: vi.fn(),
    extractScreenshot: vi.fn(),
    searchSources: vi.fn(),
    confirm: vi.fn(),
    run: vi.fn(),
    getJob: vi.fn(),
  },
  adminApi: {
    getDataSources: vi.fn(),
    getDomainPolicies: vi.fn(),
    getDomainReviewQueue: vi.fn(),
    getDomainReviewShortcut: vi.fn(),
    updateDomainPolicy: vi.fn(),
    pingLiveSources: vi.fn(),
  },
}));

describe('Empty-read panel and Admin Domain Review Shortcut', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows empty-read panel with domains and 3 actions when relevant pages cannot be read', async () => {
    (propertyAnalysisApi.getConfig as any).mockResolvedValue({
      web_available: true,
      vision_available: false,
      ocr_available: true,
    });
    (propertyAnalysisApi.extractLink as any).mockResolvedValue({
      job_id: 1,
      status: 'page_not_readable',
      blocked: true,
      proposed_project_name: 'Silveroak Crest',
      proposed_locality: 'Northridge',
      proposed_city: 'Crescentia',
    });
    (propertyAnalysisApi.searchSources as any).mockResolvedValue({
      job_id: 2,
      status: 'awaiting_confirmation',
      empty_read_state: true,
      read_count: 0,
      sources_checked: [
        { domain: 'silveroakbuilders.example', tier: 'builder', date: 'not read', status: 'skipped', reason: 'domain_policy_user_content_only' },
        { domain: 'portal.example', tier: 'portal', date: 'not read', status: 'skipped', reason: 'domain_policy_blocked' },
      ],
      extracted_fields: {},
    });

    render(<LivePropertyAnalysis />);
    const urlInput = await screen.findByLabelText(/Property listing URL/i);
    fireEvent.change(urlInput, { target: { value: 'https://portal.example/silveroak-crest' } });
    fireEvent.click(screen.getByRole('button', { name: 'Analyse' }));

    await waitFor(() => expect(screen.getByTestId('blocked-state-panel')).toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: /Find details from other sources/i }));

    await waitFor(() => expect(screen.getByTestId('empty-read-panel')).toBeInTheDocument());
    expect(screen.getByText(/We found 2 relevant pages, but we can't read them yet/i)).toBeInTheDocument();
    expect(screen.getByText(/silveroakbuilders\.example, portal\.example/)).toBeInTheDocument();
    expect(screen.getByText('Ask an admin to review these sites')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Paste the listing text' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Upload the page as PDF or screenshots' })).toBeInTheDocument();
  });

  it('renders Review these N domains and requires reviewer name and terms URL before saving', async () => {
    (adminApi.getDataSources as any).mockResolvedValue([]);
    (adminApi.getDomainPolicies as any).mockResolvedValue({ default_unknown_policy: 'user_content_only', domains: [] });
    (adminApi.getDomainReviewQueue as any).mockResolvedValue([]);
    (adminApi.getDomainReviewShortcut as any).mockResolvedValue({
      count: 1,
      domains: [
        {
          domain: 'rera.fict.gov.in',
          tier: 'official',
          pages_found: 2,
          fields_could_fill: ['rera_id', 'possession_date'],
          terms_url: 'https://rera.fict.gov.in/terms',
          robots_url: 'https://rera.fict.gov.in/robots.txt',
          robots_check: 'allowed',
          login_or_paywall: 'no',
          sample_page_url: 'https://rera.fict.gov.in/',
          current_policy: 'user_content_only',
        },
      ],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <DataSourcesPage />
      </QueryClientProvider>
    );

    await waitFor(() => expect(screen.getByText('Review these 1 domains')).toBeInTheDocument());
    expect(screen.getByText('robots.txt: allowed')).toBeInTheDocument();
    expect(screen.getByText('login/paywall: no')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Review' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save Policy' }));

    expect(screen.getByText('Reviewer name and Terms URL are required before saving.')).toBeInTheDocument();
    expect(adminApi.updateDomainPolicy).not.toHaveBeenCalled();
  });
});
