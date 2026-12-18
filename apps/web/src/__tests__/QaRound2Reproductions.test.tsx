import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AdminFormSchemaPage } from '../pages/admin/AdminFormSchemaPage';
import { formSchemaApi } from '../services/api';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 1, email: 'ad@hiin.com', full_name: 'Admin', role: 'admin' },
    isAuthenticated: true,
    logout: vi.fn(),
  }),
}));

describe('QA Round 2 Reproductions (022, 023)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('BUG-023: Field editor modal exposes Active status toggle independently from Visible to buyers', async () => {
    vi.spyOn(formSchemaApi, 'getDraft').mockResolvedValue({
      published_version: 1,
      uploads: {},
      ai_role_tags: ['none', 'commute_destination'],
      field_types: ['text'],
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
              field_key: 'custom_x',
              label: 'Custom X',
              field_type: 'text',
              is_required: false,
              visible_to_buyers: true,
              is_system: false,
              is_active: true,
              storage_target: 'modules_data.dynamic_fields.custom_x',
              ai_role_tag: 'none',
              sort_order: 10,
              options: [],
            },
          ],
        },
      ],
    });

    render(
      <MemoryRouter>
        <AdminFormSchemaPage />
      </MemoryRouter>
    );

    const editBtn = await screen.findByLabelText('Edit Custom X');
    fireEvent.click(editBtn);

    // Must have an explicit "Active" checkbox inside the edit modal separate from "Visible to buyers"
    expect(screen.getByLabelText(/Active \(shown in builder\)/i)).toBeInTheDocument();
  });

  it('BUG-022: AdminFormSchemaPage displays "Draft changes not live" banner when pending_changes_count > 0', async () => {
    vi.spyOn(formSchemaApi, 'getDraft').mockResolvedValue({
      published_version: 1,
      pending_changes_count: 2,
      uploads: {},
      ai_role_tags: ['none'],
      field_types: ['text'],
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

    render(
      <MemoryRouter>
        <AdminFormSchemaPage />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText(/Draft changes not live/i)).toBeInTheDocument();
    });
  });
});
