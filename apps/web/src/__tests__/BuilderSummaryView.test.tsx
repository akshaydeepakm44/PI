import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi } from 'vitest';
import { BuilderSummaryView } from '../components/seller/BuilderSummaryView';
import { BUILDER_FIELD_REGISTRY, SUMMARY_SECTIONS } from '../config/builderFieldRegistry';

describe('BuilderSummaryView (Field Registry completeness)', () => {
  it('renders every section and every field from BUILDER_FIELD_REGISTRY', () => {
    const sampleData = {
      id: 42,
      name: 'Coastal Crest',
      seller_name: 'Horizon Builders',
      seller_contact: 'sales@horizon.example',
      property_type: 'apartment',
      city: 'Visakhapatnam',
      locality: 'Madhurawada',
      address: 'Plot 10, Madhurawada',
      latitude: 17.81,
      longitude: 83.35,
      acreage: 3.2,
      unit_count: 120,
      construction_status: 'Under Construction',
      possession_date: 'Dec 2027',
      photos: [{ url: '/uploads/photos/a.jpg', caption: 'Front Gate' }],
      documents: [{ url: '/api/uploads/document/doc_1.pdf', filename: 'brochure.pdf' }],
      modules_data: {
        phases: [{ name: 'Phase 1', reraNo: 'P03280073150', phaseStatus: 'Ongoing', possessionDate: 'Dec 2027' }],
        towers: [{ name: 'Tower A', phase: 'Phase 1', floors: 12, unitsPerFloor: 10 }],
        unit_configurations: [{ label: '3 BHK East', bhk: '3 BHK', area: 1650, area_type: 'super_built_up', price: 9900000 }],
        pricing_breakdown: { pricing_basis: 'Super Built-up Area', base_rate: 6000 },
        status_ownership: { ownershipType: 'Freehold', landTitleStatus: 'Clear' },
        neighborhood_points: [{ name: 'Madhurawada Metro', category: 'metro', source: 'builder added', road_distance_km: 2.1, driving_minutes: 5, walking_minutes: 25 }],
        contact: { name: 'Horizon Sales', phone: '+91 9876543210' },
      },
    };

    const onPublish = vi.fn();
    render(
      <MemoryRouter>
        <BuilderSummaryView
          propertyData={sampleData}
          completeness={{ complete: true, totalRequired: 19, completedCount: 19, percent: 100, missing: [] }}
          onEditSection={vi.fn()}
          onPublish={onPublish}
        />
      </MemoryRouter>
    );

    for (const sec of SUMMARY_SECTIONS) {
      expect(screen.getByTestId(`summary-section-${sec.id}`)).toBeTruthy();
    }
    for (const field of BUILDER_FIELD_REGISTRY) {
      expect(screen.getAllByText(field.label).length).toBeGreaterThanOrEqual(1);
    }
    expect(screen.getAllByText(/Private, never shown to buyers/i).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/Preview as a buyer/i)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /^Submit for review$/i }));
    expect(screen.getByRole('dialog')).toBeTruthy();
  });
});
