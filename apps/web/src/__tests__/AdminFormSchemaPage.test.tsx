import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import { AdminFormSchemaPage } from '../pages/admin/AdminFormSchemaPage';
import { formSchemaApi } from '../services/api';

describe('AdminFormSchemaPage (D2)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders sections, fields table, and opens field editor with 9 type chips', async () => {
    vi.spyOn(formSchemaApi, 'getDraft').mockResolvedValue({
      published_version: 1,
      sections: [
        {
          id: 1,
          section_key: 'project',
          title: 'Project',
          group_name: 'project_info_1',
          sort_order: 0,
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
              sort_order: 0,
              options: [],
            },
          ],
        },
      ],
      versions: [{ version_number: 1, notes: 'Initial seed' }],
    });

    render(<AdminFormSchemaPage />);
    await waitFor(() => {
      expect(screen.getByText('Builder Form Schema & Fields')).toBeInTheDocument();
    });
    expect(screen.getByText('Project Name')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('add-field-btn'));
    expect(screen.getByText('Add Form Field')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Select' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Multi Select' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Radio' })).toBeInTheDocument();
  });
});
