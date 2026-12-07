import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { CoverageReportCard, type CoverageReportData } from '../components/intelligence/CoverageReportCard';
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
    confirm: vi.fn(),
    run: vi.fn(),
    getJob: vi.fn(),
  },
}));

const SAMPLE_COVERAGE: CoverageReportData = {
  filled_count: 2,
  total_count: 5,
  summary_label: 'Core: 1 of 2',
  tiers: {
    core: { filled: 1, total: 2, label: 'Core: 1 of 2' },
    important: { filled: 1, total: 2, label: 'Important: 1 of 2' },
    extended: { filled: 0, total: 1, label: 'More details (0 of 1)' },
  },
  groups: [
    {
      id: 'identity',
      label: 'Identity & Location',
      filled_count: 1,
      total_count: 2,
      fields: [
        {
          key: 'project_name',
          label: 'Project Name',
          priority_tier: 'core',
          status: 'found',
          status_label: 'Found',
          value: 'MVV Grand',
          source_domain: 'rera.ap.gov.in',
          quote: 'MVV Grand Madhurawada',
        },
        {
          key: 'rera_id',
          label: 'RERA Registration ID',
          priority_tier: 'core',
          status: 'not_found',
          status_label: 'Not found in the sources checked',
        },
      ],
    },
    {
      id: 'status_timeline',
      label: 'Status & Timeline',
      filled_count: 1,
      total_count: 3,
      fields: [
        {
          key: 'total_land_area_acres',
          label: 'Total Land Area',
          priority_tier: 'important',
          status: 'conflict',
          status_label: 'Conflict',
          value: '5 acres',
          alternatives: [
            { value: '5 acres', source_domain: 'rera.ap.gov.in' },
            { value: '5.5 acres', source_domain: 'builder.example' },
          ],
        },
        {
          key: 'floors_per_tower',
          label: 'Floors per Tower',
          priority_tier: 'important',
          status: 'waiting_review',
          status_label: 'Waiting for site review (builder.example)',
        },
        {
          key: 'launch_date',
          label: 'Launch Date',
          priority_tier: 'extended',
          status: 'not_searched_yet',
          status_label: 'Not searched yet',
        },
      ],
    },
  ],
};

describe('CoverageReportCard and DeepSeek availability UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders tiered Core/Important/Extended counts, status labels, conflict alternatives, and inline fill', () => {
    const onFill = vi.fn();
    render(<CoverageReportCard coverage={SAMPLE_COVERAGE} onFillField={onFill} />);

    expect(screen.getAllByText('Core: 1 of 2').length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Important: 1 of 2').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('More details (0 of 1)')).toBeInTheDocument();
    expect(screen.getByText('Found')).toBeInTheDocument();
    expect(screen.getByText('Conflict')).toBeInTheDocument();
    expect(screen.getByText('Not found in the sources checked')).toBeInTheDocument();
    expect(screen.getByText('Waiting for site review (builder.example)')).toBeInTheDocument();
    expect(screen.getByText('Conflicting values found:')).toBeInTheDocument();

    const input = screen.getByLabelText('Fill RERA Registration ID');
    fireEvent.change(input, { target: { value: 'P03280001234' } });
    const saveBtns = screen.getAllByRole('button', { name: 'Save' });
    fireEvent.click(saveBtns[0]);
    expect(onFill).toHaveBeenCalledWith('rera_id', 'P03280001234');
  });

  it('shows Web analysis is not available yet and Picture analysis is not available yet when unconfigured', async () => {
    (propertyAnalysisApi.getConfig as any).mockResolvedValue({
      web_available: false,
      vision_available: false,
      ocr_available: true,
    });

    render(<LivePropertyAnalysis />);

    await waitFor(() => {
      expect(screen.getByText('Web analysis is not available yet')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Upload a picture' }));
    expect(screen.getByText(/Picture analysis is not available yet/i)).toBeInTheDocument();
  });
});
