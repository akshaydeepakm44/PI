import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { LivePropertyAnalysis } from '../components/intelligence/LivePropertyAnalysis';

const mockGetConfig = vi.fn();
const mockExtractLink = vi.fn();
const mockExtractText = vi.fn();
const mockConfirmDetails = vi.fn();

vi.mock('../services/api', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    propertyAnalysisApi: {
      getConfig: (...args: any[]) => mockGetConfig(...args),
      extractLink: (...args: any[]) => mockExtractLink(...args),
      extractText: (...args: any[]) => mockExtractText(...args),
      confirmDetails: (...args: any[]) => mockConfirmDetails(...args),
    },
  };
});

describe('LivePropertyAnalysis Step 1', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows unavailable when SEARXNG or LLM is not configured', async () => {
    mockGetConfig.mockResolvedValue({ mode: 'live', web_available: false, vision_available: false });
    render(<LivePropertyAnalysis />);
    expect(await screen.findByText(/Web analysis is not available yet/i)).toBeDefined();
  });

  it('handles blocked URL fallback and mandatory confirmation screen', async () => {
    mockGetConfig.mockResolvedValue({ mode: 'live', web_available: true, vision_available: false });
    mockExtractLink.mockResolvedValue({
      job_id: 11,
      status: 'blocked',
      blocked: true,
      message: "We couldn't read this page. Paste the text or upload a screenshot instead.",
    });
    mockExtractText.mockResolvedValue({
      job_id: 12,
      status: 'awaiting_confirmation',
      blocked: false,
      extracted_fields: {
        project_name: { value: 'Emerald Heights', quote: 'Emerald Heights', confidence: 0.9 },
        rera_number: { value: 'P52100088888', quote: 'RERA No: P52100088888', confidence: 0.9 },
      },
      latitude: 18.559,
      longitude: 73.7868,
    });
    mockConfirmDetails.mockResolvedValue({ job_id: 12, status: 'confirmed' });

    render(<LivePropertyAnalysis />);
    const urlInput = await screen.findByLabelText(/Property listing URL/i);
    fireEvent.change(urlInput, { target: { value: 'https://example.com/blocked-page' } });
    fireEvent.click(screen.getByRole('button', { name: /^Analyse$/i }));

    expect(await screen.findByText(/We couldn't read this page/i)).toBeDefined();

    fireEvent.change(screen.getByLabelText(/Paste the listing text/i), {
      target: { value: 'Emerald Heights in Baner, Pune. RERA No: P52100088888.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Extract from pasted text/i }));

    expect(await screen.findByText(/Confirm extracted details/i)).toBeDefined();
    expect(screen.getByText(/Quote: "RERA No: P52100088888"/i)).toBeDefined();

    fireEvent.click(screen.getByLabelText(/Confirm map pin on draggable map/i));
    fireEvent.click(screen.getByRole('button', { name: /Analyse these details/i }));
    await waitFor(() => expect(mockConfirmDetails).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Analysis complete\./i)).toBeDefined();
  });
});
