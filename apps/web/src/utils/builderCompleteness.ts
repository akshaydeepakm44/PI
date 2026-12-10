import schema from '../config/builderSchema.json';

export interface MissingFieldItem {
  section: string;
  sectionLabel: string;
  field: string;
  label: string;
}

export interface BuilderCompletenessResult {
  complete: boolean;
  totalRequired: number;
  completedCount: number;
  percent: number;
  missing: MissingFieldItem[];
}

export interface BuilderFormSnapshot {
  projectName: string;
  builderName: string;
  projectType: string;
  city: string;
  area: string;
  latitude: string | number | null;
  longitude: string | number | null;
  projectSizeAcres: string;
  noOfUnits: string;
  constructionStatus: string;
  possessionDate: string;
  phases: Array<any>;
  blocks: Array<any>;
  unitConfigurations: Array<any>;
  pricingBasis: string;
  baseRate: string;
  photos: Array<any>;
  contactName: string;
  contactPhone: string;
  contactEmail: string;
}

export function evaluateBuilderCompleteness(state: BuilderFormSnapshot): BuilderCompletenessResult {
  const missing: MissingFieldItem[] = [];
  const add = (section: string, sectionLabel: string, field: string, label: string) => {
    missing.push({ section, sectionLabel, field, label });
  };

  if (!state.projectName?.trim()) add('project', 'Project', 'name', 'Project Name');
  if (!state.builderName?.trim()) add('project', 'Project', 'builder', 'Builder / Developer Name');
  if (!state.projectType?.trim()) add('project', 'Project', 'property_type', 'Project Type');

  const lat = Number(state.latitude);
  const lng = Number(state.longitude);
  const hasPin = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0) && String(state.latitude ?? '').trim() !== '';
  if (!hasPin) add('project_location', 'Location', 'location_pin', 'Map-chosen location pin');
  if (!state.city?.trim()) add('project_location', 'Location', 'city', 'City');
  if (!state.area?.trim()) add('project_location', 'Location', 'locality', 'Locality / Area');

  if (!(parseFloat(state.projectSizeAcres) > 0)) add('scale_density', 'Scale & Density', 'acreage', 'Project Size (Acres)');
  if (!(parseInt(state.noOfUnits, 10) > 0)) add('scale_density', 'Scale & Density', 'unit_count', 'Total Units');

  if (!state.constructionStatus?.trim()) add('status_ownership', 'Project Status & Ownership', 'construction_status', 'Project Status');
  if (!state.possessionDate?.trim()) add('status_ownership', 'Project Status & Ownership', 'possession_date', 'Possession Date');

  const validPhases = (state.phases || []).filter(
    (p) =>
      p &&
      String(p.name || '').trim() !== '' &&
      (String(p.reraNo || '').trim() !== '' ||
        String(p.possessionDate || '').trim() !== '' ||
        String(p.startDate || '').trim() !== '' ||
        Number(p.sizeAcres) > 0)
  );
  if (validPhases.length < 1) {
    add('phases', 'Phases', 'phases', 'At least 1 phase (with RERA, dates, or acreage)');
  }

  const validBlocks = (state.blocks || []).filter(
    (b) => b && Number(b.floors) > 0 && Number(b.unitsPerFloor ?? b.units_per_floor) > 0
  );
  if (validBlocks.length < 1) {
    add('blocks', 'Blocks', 'blocks', 'At least 1 block (with floors and units)');
  }

  const validUnits = (state.unitConfigurations || []).filter(
    (u) =>
      u &&
      String(u.bhk || '').trim() !== '' &&
      Number(u.area) > 0 &&
      String(u.area_type || '').trim() !== '' &&
      Number(u.price) > 0
  );
  if (validUnits.length < 1) {
    add('unit_configuration', 'Unit Configurations', 'unit_configurations', 'At least 1 unit configuration (BHK, area, area type, price)');
  }

  if (!state.pricingBasis?.trim()) add('pricing', 'Pricing', 'pricing_basis', 'Pricing Basis');
  if (!(parseFloat(state.baseRate) > 0)) add('pricing', 'Pricing', 'base_rate', 'Base Rate');

  if (!Array.isArray(state.photos) || state.photos.length < 1) {
    add('media', 'Media', 'photos', 'At least 1 project photo');
  }

  if (!state.contactName?.trim()) add('contact', 'Contact', 'contact_name', 'Contact Name');
  if (!state.contactPhone?.trim() && !state.contactEmail?.trim()) {
    add('contact', 'Contact', 'contact_channel', 'Contact Phone or Email');
  }

  const totalRequired = schema.required_sections.reduce((acc, s) => acc + s.fields.length, 0);
  const completedCount = Math.max(0, totalRequired - missing.length);
  const percent = totalRequired > 0 ? Math.round((completedCount / totalRequired) * 100) : 100;

  return {
    complete: missing.length === 0,
    totalRequired,
    completedCount,
    percent,
    missing,
  };
}
