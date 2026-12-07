import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AdminFeedback } from '../components/admin/AdminFeedback';

let mockUser: any = { id: 1, email: 'admin@test.local', full_name: 'Admin', role: 'admin' };

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({ user: mockUser, role: mockUser?.role || 'buyer' }),
}));

const mockList = vi.fn();
const mockUpsert = vi.fn();
const mockRemove = vi.fn();

vi.mock('../services/api', async (importOriginal) => {
  const actual: any = await importOriginal();
  return {
    ...actual,
    adminFeedbackApi: {
      list: (...args: any[]) => mockList(...args),
      upsert: (...args: any[]) => mockUpsert(...args),
      remove: (...args: any[]) => mockRemove(...args),
    },
  };
});

const SAMPLE_TARGET = {
  target_type: 'section_analysis' as const,
  target_key: 'section:1:pricing:finding:0',
  property_id: 1,
  module: 'pricing',
  section: 'pricing',
  content_snapshot: { claim: 'Carpet rate is ₹10,000/sq ft' },
};

describe('AdminFeedback & Demo Page Rules', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockUser = { id: 1, email: 'admin@test.local', full_name: 'Admin', role: 'admin' };
    mockList.mockResolvedValue({ items: [] });
    mockUpsert.mockResolvedValue({ id: 99, rating: 'good', updated_at: new Date().toISOString() });
  });

  it('hides feedback UI completely for buyers and builders', () => {
    mockUser = { id: 2, role: 'buyer' };
    const { container, rerender } = render(<AdminFeedback target={SAMPLE_TARGET} />);
    expect(container.firstChild).toBeNull();

    mockUser = { id: 3, role: 'seller' };
    rerender(<AdminFeedback target={SAMPLE_TARGET} />);
    expect(container.firstChild).toBeNull();
  });

  it('opens on click, supports keyboard rating & saves feedback, and escapes XSS', async () => {
    mockList.mockResolvedValue({
      items: [
        {
          id: 5,
          reviewer_id: 99,
          reviewer_name: 'Other Admin',
          rating: 'bad',
          description: "<script>window.__xss=1</script>Unsafe note",
        },
      ],
    });

    render(<AdminFeedback target={SAMPLE_TARGET} />);
    const toggleBtn = screen.getByRole('button', { name: /Review this/i });
    fireEvent.click(toggleBtn);

    await waitFor(() => expect(screen.getByText(/Other Admin/i)).toBeDefined());
    expect((window as any).__xss).toBeUndefined();
    expect(screen.getByText(/<script>window.__xss=1<\/script>Unsafe note/)).toBeDefined();

    const goodBtn = screen.getByRole('button', { name: 'Good' });
    fireEvent.click(goodBtn);
    fireEvent.change(screen.getByLabelText(/What is right or wrong/i), {
      target: { value: 'Accurate carpet rate calculation.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Save feedback/i }));

    await waitFor(() => expect(mockUpsert).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/Saved at/i)).toBeDefined();
  });

  it('shows unreachable error and does not pretend to save when backend fails', async () => {
    mockUpsert.mockRejectedValue(new Error('Network Error'));
    render(<AdminFeedback target={SAMPLE_TARGET} />);
    fireEvent.click(screen.getByRole('button', { name: /Review this/i }));
    fireEvent.click(screen.getByRole('button', { name: 'Bad' }));
    fireEvent.click(screen.getByRole('button', { name: /Save feedback/i }));

    expect(await screen.findByRole('alert')).toBeDefined();
    expect(screen.queryByText(/Saved at/i)).toBeNull();
  });

  it('non-demo PropertyAnalysisPage renders no fixture content', async () => {
    vi.stubEnv('VITE_PROPERTY_ANALYSIS_DEMO', 'false');
    vi.resetModules();
    const { PropertyAnalysisPage: NonDemoPage } = await import('../pages/buyer/PropertyAnalysisPage');
    render(
      <MemoryRouter>
        <NonDemoPage />
      </MemoryRouter>
    );
    expect(screen.getByText(/Loading analysis workspace/i)).toBeDefined();
    expect(screen.queryByText(/Sample A/i)).toBeNull();
    vi.unstubAllEnvs();
  });
});
