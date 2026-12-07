export type FieldVisibility = 'public' | 'builder_private';

export interface RegistryField {
  id: string;
  section: string;
  sectionLabel: string;
  label: string;
  type: 'text' | 'number' | 'list' | 'table' | 'media' | 'map' | 'boolean';
  required: boolean;
  visibility: FieldVisibility;
  getValue: (data: any) => any;
}

export const SUMMARY_SECTIONS: Array<{ id: string; label: string; editTarget: string; required: boolean }> = [
  { id: 'project', label: 'Project', editTarget: 'project', required: true },
  { id: 'project_location', label: 'Location', editTarget: 'project', required: true },
  { id: 'scale_density', label: 'Scale & Density', editTarget: 'scale_density', required: true },
  { id: 'status_ownership', label: 'Status & Ownership', editTarget: 'status_ownership', required: true },
  { id: 'phases', label: 'Phases', editTarget: 'phases', required: true },
  { id: 'blocks', label: 'Blocks', editTarget: 'blocks', required: true },
  { id: 'unit_configuration', label: 'Unit Configurations', editTarget: 'unit_configuration', required: true },
  { id: 'pricing', label: 'Pricing & Offers', editTarget: 'pricing', required: true },
  { id: 'media', label: 'Media', editTarget: 'media', required: true },
  { id: 'amenities', label: 'Amenities (Indoor & Outdoor)', editTarget: 'outdoor_amenities', required: false },
  { id: 'master_plan_areas', label: 'Master-plan Areas', editTarget: 'master_plan_areas', required: false },
  { id: 'sustainability', label: 'Sustainability & Smart Infrastructure', editTarget: 'sustainability', required: false },
  { id: 'safety_security', label: 'Safety & Security', editTarget: 'safety_security', required: false },
  { id: 'neighborhood', label: 'Neighbourhood & Commute Points', editTarget: 'neighborhood', required: false },
  { id: 'documents', label: 'Documents', editTarget: 'media', required: false },
  { id: 'contact', label: 'Contact', editTarget: 'project', required: true },
];

export const BUILDER_FIELD_REGISTRY: RegistryField[] = [
  // 1. Project
  { id: 'project.name', section: 'project', sectionLabel: 'Project', label: 'Project Name', type: 'text', required: true, visibility: 'public', getValue: (d) => d.name },
  { id: 'project.builder', section: 'project', sectionLabel: 'Project', label: 'Builder / Developer', type: 'text', required: true, visibility: 'public', getValue: (d) => d.seller_name },
  { id: 'project.type', section: 'project', sectionLabel: 'Project', label: 'Project Type', type: 'text', required: true, visibility: 'public', getValue: (d) => d.property_type },
  { id: 'project.rera', section: 'project', sectionLabel: 'Project', label: 'RERA Number', type: 'text', required: false, visibility: 'public', getValue: (d) => d.rera_number || d.survey_number },
  { id: 'project.usp', section: 'project', sectionLabel: 'Project', label: 'Project USP', type: 'text', required: false, visibility: 'public', getValue: (d) => d.usp },
  { id: 'project.overview', section: 'project', sectionLabel: 'Project', label: 'Project Overview', type: 'text', required: false, visibility: 'public', getValue: (d) => d.overview || d.description },

  // 2. Location
  { id: 'location.city', section: 'project_location', sectionLabel: 'Location', label: 'City', type: 'text', required: true, visibility: 'public', getValue: (d) => d.city },
  { id: 'location.locality', section: 'project_location', sectionLabel: 'Location', label: 'Locality', type: 'text', required: true, visibility: 'public', getValue: (d) => d.locality },
  { id: 'location.address', section: 'project_location', sectionLabel: 'Location', label: 'Address', type: 'text', required: false, visibility: 'public', getValue: (d) => d.address },
  { id: 'location.pin', section: 'project_location', sectionLabel: 'Location', label: 'Map Pin', type: 'map', required: true, visibility: 'public', getValue: (d) => (d.latitude && d.longitude ? 'Location set on map' : null) },

  // 3. Scale & Density
  { id: 'scale.acreage', section: 'scale_density', sectionLabel: 'Scale & Density', label: 'Project Size (Acres)', type: 'number', required: true, visibility: 'public', getValue: (d) => d.acreage || d.area },
  { id: 'scale.units', section: 'scale_density', sectionLabel: 'Scale & Density', label: 'Total Units', type: 'number', required: true, visibility: 'public', getValue: (d) => d.unit_count },

  // 4. Status & Ownership
  { id: 'status.construction', section: 'status_ownership', sectionLabel: 'Status & Ownership', label: 'Project Status', type: 'text', required: true, visibility: 'public', getValue: (d) => d.construction_status },
  { id: 'status.possession', section: 'status_ownership', sectionLabel: 'Status & Ownership', label: 'Possession Date', type: 'text', required: true, visibility: 'public', getValue: (d) => d.possession_date },
  { id: 'status.ownership_type', section: 'status_ownership', sectionLabel: 'Status & Ownership', label: 'Ownership Type (Private, never shown to buyers)', type: 'text', required: false, visibility: 'builder_private', getValue: (d) => d.modules_data?.status_ownership?.ownershipType },
  { id: 'status.land_title', section: 'status_ownership', sectionLabel: 'Status & Ownership', label: 'Land Title Status (Private, never shown to buyers)', type: 'text', required: false, visibility: 'builder_private', getValue: (d) => d.modules_data?.status_ownership?.landTitleStatus },

  // 5. Phases
  { id: 'phases.list', section: 'phases', sectionLabel: 'Phases', label: 'Project Phases', type: 'table', required: true, visibility: 'public', getValue: (d) => d.modules_data?.phases },

  // 6. Blocks
  { id: 'blocks.list', section: 'blocks', sectionLabel: 'Blocks', label: 'Towers & Blocks', type: 'table', required: true, visibility: 'public', getValue: (d) => d.modules_data?.towers },

  // 7. Unit Configurations
  { id: 'units.list', section: 'unit_configuration', sectionLabel: 'Unit Configurations', label: 'Unit Configurations', type: 'table', required: true, visibility: 'public', getValue: (d) => d.modules_data?.unit_configurations },

  // 8. Pricing & Offers
  { id: 'pricing.basis', section: 'pricing', sectionLabel: 'Pricing & Offers', label: 'Pricing Basis', type: 'text', required: true, visibility: 'public', getValue: (d) => d.modules_data?.pricing_breakdown?.pricing_basis || d.modules_data?.pricing_basis },
  { id: 'pricing.base_rate', section: 'pricing', sectionLabel: 'Pricing & Offers', label: 'Base Rate (₹ / sq ft)', type: 'number', required: true, visibility: 'public', getValue: (d) => d.modules_data?.pricing_breakdown?.base_rate },
  { id: 'pricing.floor_rise', section: 'pricing', sectionLabel: 'Pricing & Offers', label: 'Floor Rise Premium', type: 'number', required: false, visibility: 'public', getValue: (d) => d.modules_data?.pricing_breakdown?.floor_rise },
  { id: 'pricing.offers', section: 'pricing', sectionLabel: 'Pricing & Offers', label: 'Special Offers', type: 'list', required: false, visibility: 'public', getValue: (d) => d.modules_data?.offers },

  // 9. Media
  { id: 'media.photos', section: 'media', sectionLabel: 'Media', label: 'Project Photos', type: 'media', required: true, visibility: 'public', getValue: (d) => d.photos },

  // 10. Amenities
  { id: 'amenities.outdoor', section: 'amenities', sectionLabel: 'Amenities (Indoor & Outdoor)', label: 'Outdoor Amenities', type: 'text', required: false, visibility: 'public', getValue: (d) => d.modules_data?.outdoor_amenities?.centralGreenArea || (d.modules_data?.outdoor_amenities?.swimmingPool ? 'Swimming Pool' : null) },
  { id: 'amenities.indoor', section: 'amenities', sectionLabel: 'Amenities (Indoor & Outdoor)', label: 'Indoor Amenities', type: 'text', required: false, visibility: 'public', getValue: (d) => d.modules_data?.indoor_amenities?.multipurposeHall?.desc || d.modules_data?.indoor_amenities?.indoorGym?.desc },

  // 11. Master-plan Areas
  { id: 'master_plan.acreage', section: 'master_plan_areas', sectionLabel: 'Master-plan Areas', label: 'Master-plan Site Acreage', type: 'number', required: false, visibility: 'public', getValue: (d) => d.modules_data?.master_plan?.acreage || d.acreage },

  // 12. Sustainability
  { id: 'sustainability.solar', section: 'sustainability', sectionLabel: 'Sustainability & Smart Infrastructure', label: 'Solar Power', type: 'text', required: false, visibility: 'public', getValue: (d) => d.modules_data?.sustainability?.solarPower },
  { id: 'sustainability.rainwater', section: 'sustainability', sectionLabel: 'Sustainability & Smart Infrastructure', label: 'Rainwater Harvesting', type: 'text', required: false, visibility: 'public', getValue: (d) => d.modules_data?.sustainability?.rainwater },

  // 13. Safety & Security
  { id: 'safety.cctv', section: 'safety_security', sectionLabel: 'Safety & Security', label: 'CCTV Coverage', type: 'text', required: false, visibility: 'public', getValue: (d) => d.modules_data?.safety?.cctvCoverage },
  { id: 'safety.fire_noc', section: 'safety_security', sectionLabel: 'Safety & Security', label: 'Fire NOC Status', type: 'text', required: false, visibility: 'public', getValue: (d) => d.modules_data?.safety?.fireNocStatus },

  // 14. Neighbourhood & Commute Points
  { id: 'neighborhood.points', section: 'neighborhood', sectionLabel: 'Neighbourhood & Commute Points', label: 'Neighbourhood Points', type: 'table', required: false, visibility: 'public', getValue: (d) => d.modules_data?.neighborhood_points },

  // 15. Documents
  { id: 'documents.list', section: 'documents', sectionLabel: 'Documents', label: 'Project Documents (PDF)', type: 'list', required: false, visibility: 'builder_private', getValue: (d) => d.documents },

  // 16. Contact
  { id: 'contact.name', section: 'contact', sectionLabel: 'Contact', label: 'Contact Name', type: 'text', required: true, visibility: 'public', getValue: (d) => d.modules_data?.contact?.name || d.seller_name },
  { id: 'contact.channel', section: 'contact', sectionLabel: 'Contact', label: 'Contact Phone / Email', type: 'text', required: true, visibility: 'public', getValue: (d) => d.modules_data?.contact?.phone || d.modules_data?.contact?.email || d.seller_contact },
];
