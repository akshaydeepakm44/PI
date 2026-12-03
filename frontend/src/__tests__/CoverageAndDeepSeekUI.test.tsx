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
  summary_label: '2 of 5 fields filled',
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
          status: 'found',
          value: 'MVV Grand',
          source_domain: 'rera.ap.gov.in',
          quote: 'MVV Grand Madhurawada',
        },
        {
          key: 'rera_id',
          label: 'RERA Registration ID',
          status: 'not_found',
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
          key: 'possession_date',
          label: 'Possession Date',
          status: 'conflict',
          value: 'Dec 2026',
          alternatives: [
            { value: 'Dec 2026', source_domain: 'rera.ap.gov.in' },
            { value: 'Mar 2027', source_domain: 'builder.com' },
          ],
        },
        {
          key: 'launch_date',
          label: 'Launch Date',
          status: 'not_searched_budget',
        },
        {
          key: 'delay_history',
          label: 'Delay History',
          status: 'blocked_domain',
        },
      ],
    },
  ],
};

describe('CoverageReportCard and DeepSeek availability UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders N of M fields filled, all 5 status badges, conflict alternatives, and inline fill', () => {
    const onFill = vi.fn();
    render(<CoverageReportCard coverage={SAMPLE_COVERAGE} onFillField={onFill} />);

    expect(screen.getByText('2 of 5 fields filled')).toBeInTheDocument();
    expect(screen.getByText('Found')).toBeInTheDocument();
    expect(screen.getByText('Conflict')).toBeInTheDocument();
    expect(screen.getByText('Not found')).toBeInTheDocument();
    expect(screen.getByText('Not searched (budget)')).toBeInTheDocument();
    expect(screen.getByText('Blocked domain')).toBeInTheDocument();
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
