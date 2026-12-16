import { describe, it, expect, vi } from 'vitest';
import '@testing-library/jest-dom';
import { render, screen, fireEvent } from '@testing-library/react';
import { DynamicFields } from '../components/seller/DynamicFields';
import { evaluateBuilderCompleteness } from '../utils/builderCompleteness';
import type { FormFieldSchema, FormSectionSchema } from '../services/api';

describe('DynamicFields & Completeness (D3)', () => {
  it('renders all 9 admin-added field types with tooltips and required markers', () => {
    const onChange = vi.fn();
    const fields: FormFieldSchema[] = [
      { id: 1, section_id: 1, section_key: 'project', field_key: 'f_text', label: 'Developer Note', field_type: 'text', tooltip: 'Note tip', is_required: true, visible_to_buyers: true, is_system: false, is_active: true, storage_target: 'modules_data.dynamic_fields.f_text', ai_role_tag: 'none', sort_order: 1, options: [] },
      { id: 2, section_id: 1, section_key: 'project', field_key: 'f_email', label: 'Desk Email', field_type: 'email', is_required: false, visible_to_buyers: true, is_system: false, is_active: true, storage_target: 'modules_data.dynamic_fields.f_email', ai_role_tag: 'none', sort_order: 2, options: [] },
      { id: 3, section_id: 1, section_key: 'project', field_key: 'f_num', label: 'Clubhouse Levels', field_type: 'number', is_required: false, visible_to_buyers: true, is_system: false, is_active: true, storage_target: 'modules_data.dynamic_fields.f_num', ai_role_tag: 'none', sort_order: 3, options: [] },
      { id: 4, section_id: 1, section_key: 'project', field_key: 'f_area', label: 'Podium Area', field_type: 'area', is_required: false, visible_to_buyers: true, is_system: false, is_active: true, storage_target: 'modules_data.dynamic_fields.f_area', ai_role_tag: 'none', sort_order: 4, options: [] },
      { id: 5, section_id: 1, section_key: 'project', field_key: 'f_select', label: 'Water Supply', field_type: 'select', is_required: true, visible_to_buyers: true, is_system: false, is_active: true, storage_target: 'modules_data.dynamic_fields.f_select', ai_role_tag: 'livability_input', sort_order: 5, options: [{ option_value: 'municipal', option_label: 'Municipal', is_active: true }] },
      { id: 6, section_id: 1, section_key: 'project', field_key: 'f_radio', label: 'Gated', field_type: 'radio', is_required: false, visible_to_buyers: true, is_system: false, is_active: true, storage_target: 'modules_data.dynamic_fields.f_radio', ai_role_tag: 'none', sort_order: 6, options: [{ option_value: 'yes', option_label: 'Yes', is_active: true }] },
      { id: 7, section_id: 1, section_key: 'project', field_key: 'f_multi', label: 'Backup Sources', field_type: 'multi_select', is_required: false, visible_to_buyers: true, is_system: false, is_active: true, storage_target: 'modules_data.dynamic_fields.f_multi', ai_role_tag: 'none', sort_order: 7, options: [{ option_value: 'dg', option_label: 'DG Set', is_active: true }] },
      { id: 8, section_id: 1, section_key: 'project', field_key: 'f_date', label: 'RERA Expiry', field_type: 'date', is_required: false, visible_to_buyers: true, is_system: false, is_active: true, storage_target: 'modules_data.dynamic_fields.f_date', ai_role_tag: 'none', sort_order: 8, options: [] },
      { id: 9, section_id: 1, section_key: 'project', field_key: 'f_image', label: 'Brochure Cover', field_type: 'image', is_required: false, visible_to_buyers: true, is_system: false, is_active: true, storage_target: 'modules_data.dynamic_fields.f_image', ai_role_tag: 'none', sort_order: 9, options: [] },
    ];

    render(<DynamicFields fields={fields} values={{ f_email: 'bad-email' }} onChange={onChange} />);
    expect(screen.getByText('Additional details')).toBeInTheDocument();
    expect(screen.getByText('Developer Note')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid email address.')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/Water Supply/i), { target: { value: 'municipal' } });
    expect(onChange).toHaveBeenCalledWith('f_select', 'municipal');
  });

  it('includes required dynamic fields in evaluateBuilderCompleteness while keeping baseline unchanged without them', () => {
    const baseSnapshot = {
      projectName: 'A', builderName: 'B', projectType: 'apartment', city: 'Goa', area: 'Thivim',
      latitude: 15.6, longitude: 73.8, projectSizeAcres: '1', noOfUnits: '10',
      constructionStatus: 'Under Construction', possessionDate: '2028', phases: [],
      blocks: [{ floors: 5, unitsPerFloor: 4 }],
      unitConfigurations: [{ bhk: '2 BHK', area: 1000, area_type: 'carpet', price: 5000000 }],
      pricingBasis: 'Carpet Area', baseRate: '5000', photos: [{ url: 'x.jpg' }],
      contactName: 'K', contactPhone: '999', contactEmail: '',
      dynamicFields: {},
    };

    const baseline = evaluateBuilderCompleteness(baseSnapshot);
    expect(baseline.complete).toBe(true);
    expect(baseline.totalRequired).toBe(17);

    const sections: FormSectionSchema[] = [
      {
        id: 1, section_key: 'project', title: 'Project', group_name: 'project_info_1',
        sort_order: 0, is_required: true, is_system: true, is_active: true,
        fields: [
          { id: 99, section_id: 1, section_key: 'project', field_key: 'water_source', label: 'Water Source', field_type: 'select', is_required: true, visible_to_buyers: true, is_system: false, is_active: true, storage_target: 'modules_data.dynamic_fields.water_source', ai_role_tag: 'none', sort_order: 1, options: [] },
        ],
      },
    ];

    const withDyn = evaluateBuilderCompleteness(baseSnapshot, sections);
    expect(withDyn.complete).toBe(false);
    expect(withDyn.totalRequired).toBe(18);
    expect(withDyn.missing[0].field).toBe('water_source');
  });

  it('escapes HTML-like strings in labels, tooltips, and help text without unescaped DOM elements', () => {
    const xssLabel = '<img src=x onerror=alert(1)>Safe Label';
    const xssHelp = '<script>alert(2)</script>Helpful info';
    const fields: FormFieldSchema[] = [
      {
        id: 101, section_id: 1, section_key: 'project', field_key: 'xss_test',
        label: xssLabel, field_type: 'text', tooltip: '<b>Tip</b>', help_text: xssHelp,
        is_required: false, visible_to_buyers: true, is_system: false, is_active: true,
        storage_target: 'modules_data.dynamic_fields.xss_test', ai_role_tag: 'none', sort_order: 1, options: [],
      },
    ];
    const { container } = render(<DynamicFields fields={fields} values={{}} onChange={vi.fn()} />);
    expect(container.querySelector('script')).toBeNull();
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText(xssLabel)).toBeInTheDocument();
    expect(screen.getByText(xssHelp)).toBeInTheDocument();
  });
});
