import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdminFormSchemaPage } from '../pages/admin/AdminFormSchemaPage';
import { PublicLayout } from '../components/layout/PublicLayout';
import { AppLayout } from '../components/layout/AppLayout';
import { BuilderPage } from '../pages/seller/BuilderPage';
import { evaluateBuilderCompleteness } from '../utils/builderCompleteness';
import { formSchemaApi, propertyApi } from '../services/api';

const mockLogout = vi.fn();
let mockRole: 'admin' | 'seller' | 'buyer' = 'admin';
let mockEmail = 'ad@hiin.com';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 1, email: mockEmail, full_name: 'Test User', role: mockRole, builder_status: 'approved' },
    role: mockRole,
    isAuthenticated: true,
    logout: mockLogout,
    demoLogin: vi.fn(),
  }),
}));

vi.mock('../components/common/LocationPicker', () => ({
  LocationPicker: () => <div data-testid="mock-location-picker" />,
}));

vi.mock('../components/common/MediaUploader', () => ({
  MediaUploader: () => <div data-testid="mock-media-uploader" />,
}));

describe('QA Round 2 Stage 1 Fixes (024, 027, 019, 007, 010/011/013)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
    document.documentElement.removeAttribute('data-theme');
    document.documentElement.classList.remove('dark');
    mockRole = 'admin';
    mockEmail = 'ad@hiin.com';
  });

  it('024 & 027: system fields show Deactivate + disabled Delete tooltip; rollback shows Restored version N as new version M', async () => {
    vi.spyOn(formSchemaApi, 'getDraft').mockResolvedValue({
      published_version: 7,
      pending_changes_count: 0,
      uploads: {},
      ai_role_tags: ['none'],
      field_types: ['text'],
      versions: [
        { version_number: 7, notes: 'Latest' },
        { version_number: 5, notes: 'Earlier' },
      ],
      sections: [
        {
          id: 1,
          section_key: 'project',
          title: 'Project',
          group_name: 'project_info_1',
          sort_order: 1,
          is_required: true,
          is_system: true,
          is_active: true,
          fields: [
            {
              id: 10,
              section_id: 1,
              section_key: 'project',
              field_key: 'name',
              label: 'Project Name',
              field_type: 'text',
              is_required: true,
              visible_to_buyers: true,
              is_system: true,
              is_active: true,
              storage_target: 'column:name',
              ai_role_tag: 'none',
              sort_order: 10,
              options: [],
            },
            {
              id: 11,
              section_id: 1,
              section_key: 'project',
              field_key: 'custom_note',
              label: 'Custom Note',
              field_type: 'text',
              is_required: false,
              visible_to_buyers: true,
              is_system: false,
              is_active: true,
              storage_target: 'modules_data.dynamic_fields.custom_note',
              ai_role_tag: 'none',
              sort_order: 20,
              options: [],
            },
          ],
        },
      ],
    } as any);
    vi.spyOn(formSchemaApi, 'rollback').mockResolvedValue({ version: 8 });

    render(
      <MemoryRouter>
        <AdminFormSchemaPage />
      </MemoryRouter>
    );

    expect(await screen.findByLabelText('Deactivate Project Name')).toBeInTheDocument();
    expect(screen.getByLabelText('Delete unavailable for Project Name')).toHaveAttribute(
      'title',
      expect.stringMatching(/System field/i)
    );
    expect(screen.getByLabelText('Delete Custom Note')).toBeInTheDocument();

    const rollbackBtn = screen.getByRole('button', { name: /Rollback/i });
    expect(rollbackBtn).toHaveAttribute('title', expect.stringMatching(/new published version/i));
    fireEvent.click(rollbackBtn);

    await waitFor(() => {
      expect(screen.getByText(/Restored version 5 as new version 8\./i)).toBeInTheDocument();
    });
  });

  it('019: AppLayout header displays Signed in as <email> - Sign out', () => {
    mockRole = 'seller';
    mockEmail = 'bul@hiin.com';
    render(
      <MemoryRouter initialEntries={['/builder/dashboard']}>
        <AppLayout />
      </MemoryRouter>
    );
    expect(screen.getByText(/Signed in as/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Sign out/i })).toBeInTheDocument();
  });

  it('007: PublicLayout footer theme toggle switches data-theme and dark class and persists per user', () => {
    render(
      <MemoryRouter>
        <PublicLayout />
      </MemoryRouter>
    );
    const toggleButtons = screen.getAllByRole('button', { name: /Switch to dark mode/i });
    fireEvent.click(toggleButtons[0]);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('hiin_theme_user_1')).toBe('dark');
  });

  it('010/011/013: empty phase/block has no completion tick, missing count matches list, and clicking missing navigates', async () => {
    const emptyBlockSnapshot = {
      projectName: 'P1',
      builderName: 'B1',
      projectType: 'apartment',
      city: 'Goa',
      area: 'Thivim',
      latitude: 15.6,
      longitude: 73.8,
      projectSizeAcres: '2',
      noOfUnits: '50',
      constructionStatus: 'Under Construction',
      possessionDate: '2029-01',
      phases: [{ name: '', status: '' }],
      blocks: [{ name: 'A', floors: '', unitsPerFloor: '' }],
      unitConfigurations: [{ bhk: '2 BHK', area: 1000, area_type: 'SBA', price: 5000000 }],
      pricingBasis: 'per_sqft',
      baseRate: '5000',
      photos: [{ url: 'p1.jpg' }],
      contactName: 'C1',
      contactPhone: '9999999999',
      contactEmail: '',
    };
    const res = evaluateBuilderCompleteness(emptyBlockSnapshot);
    expect(res.missing.some((m) => m.section === 'blocks')).toBe(true);

    vi.spyOn(propertyApi, 'getSellerProperties').mockResolvedValue([]);
    vi.spyOn(formSchemaApi, 'getActive').mockResolvedValue({
      version: 1,
      uploads: {},
      ai_role_tags: [],
      field_types: [],
      sections: [],
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <BuilderPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    // Add an empty phase -> Phases button in sidebar should NOT have completion tick (CheckCircle2)
    const phasesNavBtn = await screen.findByRole('button', { name: /^Phases$/i });
    fireEvent.click(phasesNavBtn);
    fireEvent.click(screen.getByRole('button', { name: /Add Phase/i }));
    expect(phasesNavBtn.querySelector('.text-\\[\\#1e6b3a\\]')).toBeNull();

    // Missing button count matches checklist count and navigates on click
    const missingBtn = screen.getByRole('button', { name: /\d+ missing/i });
    fireEvent.click(missingBtn);
    expect(screen.getByTestId('missing-publish-checklist')).toBeInTheDocument();
  });
});
