import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AdminFormSchemaPage } from '../pages/admin/AdminFormSchemaPage';
import { BuilderPage } from '../pages/seller/BuilderPage';
import { formSchemaApi, propertyApi } from '../services/api';

let mockRole: 'admin' | 'seller' = 'admin';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 1, email: 'test@hiin.com', full_name: 'Tester', role: mockRole, builder_status: 'approved' },
    isAuthenticated: true,
    logout: vi.fn(),
  }),
}));

vi.mock('../components/common/LocationPicker', () => ({
  LocationPicker: () => <div data-testid="mock-location-picker" />,
}));

vi.mock('../components/common/MediaUploader', () => ({
  MediaUploader: () => <div data-testid="mock-media-uploader" />,
}));

describe('QA Round 3 Fixes (033, 034, 040, 041, 042)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('042: AdminFormSchemaPage clears publish prompt after publish and disables Publish New Version when no changes exist', async () => {
    mockRole = 'admin';
    vi.spyOn(formSchemaApi, 'getDraft')
      .mockResolvedValueOnce({
        published_version: 8,
        pending_changes_count: 1,
        uploads: {},
        ai_role_tags: ['none'],
        field_types: ['text'],
        versions: [],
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
            fields: [],
          },
        ],
      } as any)
      .mockResolvedValueOnce({
        published_version: 9,
        pending_changes_count: 0,
        uploads: {},
        ai_role_tags: ['none'],
        field_types: ['text'],
        versions: [],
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
            fields: [],
          },
        ],
      } as any);

    vi.spyOn(formSchemaApi, 'getDiff')
      .mockResolvedValueOnce({
        published_version: 8,
        has_changes: true,
        added_sections: [],
        removed_sections: [],
        added_fields: [{ field_key: 'x', label: 'X' }],
        deactivated_fields: [],
        modified_fields: [],
      })
      .mockResolvedValueOnce({
        published_version: 9,
        has_changes: false,
        added_sections: [],
        removed_sections: [],
        added_fields: [],
        deactivated_fields: [],
        modified_fields: [],
      });

    vi.spyOn(formSchemaApi, 'publish').mockResolvedValue({ version: 9 } as any);

    render(
      <MemoryRouter>
        <AdminFormSchemaPage />
      </MemoryRouter>
    );

    const publishApplyBtn = await screen.findByRole('button', { name: /Publish to apply/i });
    fireEvent.click(publishApplyBtn);

    const publishNewBtn = await screen.findByRole('button', { name: /Publish New Version/i });
    fireEvent.click(publishNewBtn);

    await waitFor(() => {
      expect(screen.getByText(/Published form schema v9\./i)).toBeInTheDocument();
    });
    expect(screen.queryByText(/Click .*Preview Diff & Publish/i)).not.toBeInTheDocument();

    // Re-open diff when no pending changes -> Publish New Version is disabled
    fireEvent.click(screen.getByRole('button', { name: /Preview Diff & Publish/i }));
    const disabledPublishBtn = await screen.findByRole('button', { name: /Publish New Version/i });
    expect(disabledPublishBtn).toBeDisabled();
  });

  it('033, 034, 040, 041: BuilderPage renders Contact & Documents tabs, inline project custom fields, and unit config table custom fields', async () => {
    mockRole = 'seller';
    vi.spyOn(propertyApi, 'getSellerProperties').mockResolvedValue([]);
    vi.spyOn(formSchemaApi, 'getActive').mockResolvedValue({
      version: 2,
      uploads: {},
      ai_role_tags: [],
      field_types: [],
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
            { id: 1, section_id: 1, section_key: 'project', field_key: 'name', label: 'Project Name', field_type: 'text', is_required: true, visible_to_buyers: true, is_system: true, is_active: true, storage_target: 'column:name', ai_role_tag: 'none', sort_order: 1, options: [] },
            { id: 2, section_id: 1, section_key: 'project', field_key: 'vaastu_score', label: 'Vaastu Score', field_type: 'text', is_required: false, visible_to_buyers: true, is_system: false, is_active: true, storage_target: 'modules_data.dynamic_fields.vaastu_score', ai_role_tag: 'none', sort_order: 2, options: [] },
          ],
        },
        {
          id: 6,
          section_key: 'unit_configuration',
          title: 'Unit Configurations',
          group_name: 'unit_level_info',
          sort_order: 6,
          is_required: true,
          is_system: true,
          is_active: true,
          fields: [
            { id: 60, section_id: 6, section_key: 'unit_configuration', field_key: 'study_room', label: 'Study Room', field_type: 'text', is_required: false, visible_to_buyers: true, is_system: false, is_active: true, storage_target: 'modules_data.dynamic_fields.study_room', ai_role_tag: 'none', sort_order: 10, options: [] },
          ],
        },
      ],
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <BuilderPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    // 034: Custom field on project renders inline inside schema-driven-project (not Additional details)
    expect(await screen.findByLabelText(/Vaastu Score/i)).toBeInTheDocument();
    expect(screen.queryByTestId('dynamic-additional-details')).not.toBeInTheDocument();

    // 040 & 041: Contact & Documents tabs exist in sidebar
    const contactTab = screen.getByRole('button', { name: /^Contact$/i });
    const docsTab = screen.getByRole('button', { name: /^Documents$/i });
    fireEvent.click(contactTab);
    expect(await screen.findByTestId('builder-contact-section')).toBeInTheDocument();
    fireEvent.click(docsTab);
    expect(await screen.findByTestId('builder-documents-section')).toBeInTheDocument();

    // 033: Unit configuration custom field renders inside unit card
    fireEvent.click(screen.getByRole('button', { name: /Unit Level Info/i }));
    fireEvent.click(screen.getByRole('button', { name: /^Unit Configuration$/i }));
    fireEvent.click(screen.getByRole('button', { name: /Add Unit Configuration/i }));
    expect(await screen.findByTestId('unit-config-custom-fields')).toBeInTheDocument();
    expect(screen.getByLabelText(/Study Room/i)).toBeInTheDocument();
  });
});
