import { describe, it, expect, vi, beforeEach } from 'vitest';
import '@testing-library/jest-dom';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BuilderPage } from '../pages/seller/BuilderPage';
import { propertyApi, formSchemaApi } from '../services/api';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 9, email: 'bul@hiin.com', full_name: 'Builder', role: 'seller', builder_status: 'approved' },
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

describe('QA Round 2 Stage 4: Migrated Sections Parity & Roundtrip', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it('migrated sections (project, scale_density, status_ownership, pricing) render from schema and roundtrip exact payload keys', async () => {
    vi.spyOn(propertyApi, 'getSellerProperties').mockResolvedValue([]);
    const createSpy = vi.spyOn(propertyApi, 'createProperty').mockResolvedValue({ id: 88, version: 1 } as any);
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
            { id: 2, section_id: 1, section_key: 'project', field_key: 'builder', label: 'Builder / Developer Name', field_type: 'text', is_required: true, visible_to_buyers: true, is_system: true, is_active: true, storage_target: 'column:seller_name', ai_role_tag: 'none', sort_order: 2, options: [] },
            { id: 3, section_id: 1, section_key: 'project', field_key: 'rera_number', label: 'RERA Number', field_type: 'text', is_required: false, visible_to_buyers: true, is_system: true, is_active: true, storage_target: 'column:rera_number', ai_role_tag: 'none', sort_order: 3, options: [] },
          ],
        },
        {
          id: 3,
          section_key: 'scale_density',
          title: 'Scale & Density',
          group_name: 'project_info_1',
          sort_order: 3,
          is_required: true,
          is_system: true,
          is_active: true,
          fields: [
            { id: 10, section_id: 3, section_key: 'scale_density', field_key: 'acreage', label: 'Project Size (Acres)', field_type: 'area', is_required: true, visible_to_buyers: true, is_system: true, is_active: true, storage_target: 'column:acreage', ai_role_tag: 'none', sort_order: 1, options: [] },
            { id: 11, section_id: 3, section_key: 'scale_density', field_key: 'unit_count', label: 'Total Units', field_type: 'number', is_required: true, visible_to_buyers: true, is_system: true, is_active: true, storage_target: 'column:unit_count', ai_role_tag: 'none', sort_order: 2, options: [] },
            { id: 12, section_id: 3, section_key: 'scale_density', field_key: 'approach_road_width', label: 'Approach Route to Project', field_type: 'text', is_required: false, visible_to_buyers: true, is_system: true, is_active: true, storage_target: 'modules_data.scale_density.approachRoadWidth', ai_role_tag: 'none', sort_order: 3, options: [] },
          ],
        },
        {
          id: 7,
          section_key: 'pricing',
          title: 'Pricing',
          group_name: 'project_info_1',
          sort_order: 7,
          is_required: true,
          is_system: true,
          is_active: true,
          fields: [
            { id: 20, section_id: 7, section_key: 'pricing', field_key: 'base_rate', label: 'Base Rate', field_type: 'number', is_required: true, visible_to_buyers: true, is_system: true, is_active: true, storage_target: 'modules_data.pricing_breakdown.base_rate', ai_role_tag: 'pricing', sort_order: 1, options: [] },
            { id: 21, section_id: 7, section_key: 'pricing', field_key: 'fsi_used', label: 'FSI Used', field_type: 'text', is_required: false, visible_to_buyers: true, is_system: true, is_active: true, storage_target: 'modules_data.pricing_breakdown.fsi_used', ai_role_tag: 'pricing', sort_order: 2, options: [] },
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

    const nameInput = await screen.findByPlaceholderText('e.g., Sunshine Residency');
    fireEvent.change(nameInput, { target: { value: 'Stage 4 Parity' } });

    // Navigate to Scale & Density
    fireEvent.click(screen.getByRole('button', { name: /Scale & Density/i }));
    expect(await screen.findByTestId('schema-driven-scale-density')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Approach Route to Project/i), { target: { value: '60 ft wide' } });

    // Navigate to Pricing
    fireEvent.click(screen.getByRole('button', { name: /^Pricing$/i }));
    expect(await screen.findByTestId('schema-driven-pricing')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/FSI Used/i), { target: { value: '2.4' } });

    fireEvent.click(screen.getByRole('button', { name: /Save draft/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledTimes(1);
    });
    const sent = createSpy.mock.calls[0][0];
    expect(sent.name).toBe('Stage 4 Parity');
    expect(sent.modules_data?.scale_density?.approachRoadWidth).toBe('60 ft wide');
    expect(sent.modules_data?.pricing_breakdown?.fsi_used).toBe('2.4');
  });
});
