import schema from '../config/builderSchema.json';
import type { FormSectionSchema } from '../services/api';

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
  reraNo?: string;
  projectUSP?: string;
  projectOverview?: string;
  address?: string;
  approachRoadWidth?: string;
  dynamicFields?: Record<string, any>;
}

const CORE_SYSTEM_KEYS = new Set([
  'name',
  'builder',
  'property_type',
  'location_pin',
  'city',
  'locality',
  'acreage',
  'unit_count',
  'construction_status',
  'possession_date',
  'blocks',
  'unit_configurations',
  'pricing_basis',
  'base_rate',
  'photos',
  'contact_name',
  'contact_channel',
]);

export function evaluateBuilderCompleteness(
  state: BuilderFormSnapshot,
  dynamicSchemaSections?: FormSectionSchema[]
): BuilderCompletenessResult {
  const schemaFieldMap = new Map<string, { is_required: boolean; is_active: boolean; label: string; section_key: string; section_title: string }>();
  if (Array.isArray(dynamicSchemaSections)) {
    for (const sec of dynamicSchemaSections) {
      for (const fld of sec.fields || []) {
        schemaFieldMap.set(fld.field_key, {
          is_required: Boolean(fld.is_required),
          is_active: Boolean(sec.is_active && fld.is_active),
          label: fld.label,
          section_key: sec.section_key,
          section_title: sec.title,
        });
      }
    }
  }

  const isCoreRequired = (key: string): boolean => {
    const entry = schemaFieldMap.get(key);
    if (!entry) return true;
    return entry.is_active && entry.is_required;
  };

  const labelFor = (key: string, fallback: string): string => schemaFieldMap.get(key)?.label || fallback;

  const missing: MissingFieldItem[] = [];
  const add = (section: string, sectionLabel: string, field: string, label: string) => {
    missing.push({ section, sectionLabel, field, label });
  };

  let coreRequiredCount = 0;
  const checkCore = (section: string, sectionLabel: string, field: string, fallbackLabel: string, isMissing: boolean) => {
    if (!isCoreRequired(field)) return;
    coreRequiredCount += 1;
    if (isMissing) {
      add(section, sectionLabel, field, labelFor(field, fallbackLabel));
    }
  };

  checkCore('project', 'Project', 'name', 'Project Name', !state.projectName?.trim());
  checkCore('project', 'Project', 'builder', 'Builder / Developer Name', !state.builderName?.trim());
  checkCore('project', 'Project', 'property_type', 'Project Type', !state.projectType?.trim());

  const lat = Number(state.latitude);
  const lng = Number(state.longitude);
  const hasPin = Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0) && String(state.latitude ?? '').trim() !== '';
  checkCore('project_location', 'Location', 'location_pin', 'Map-chosen location pin', !hasPin);
  checkCore('project_location', 'Location', 'city', 'City', !state.city?.trim());
  checkCore('project_location', 'Location', 'locality', 'Locality / Area', !state.area?.trim());

  checkCore('scale_density', 'Scale & Density', 'acreage', 'Project Size (Acres)', !(parseFloat(state.projectSizeAcres) > 0));
  checkCore('scale_density', 'Scale & Density', 'unit_count', 'Total Units', !(parseInt(state.noOfUnits, 10) > 0));

  checkCore('status_ownership', 'Project Status & Ownership', 'construction_status', 'Project Status', !state.constructionStatus?.trim());
  checkCore('status_ownership', 'Project Status & Ownership', 'possession_date', 'Possession Date', !state.possessionDate?.trim());

  const allBlocks = state.blocks || [];
  const validBlocks = allBlocks.filter(
    (b) => b && Number(b.floors) > 0 && Number(b.unitsPerFloor ?? b.units_per_floor) > 0
  );
  checkCore('blocks', 'Blocks', 'blocks', 'At least 1 block (with floors and units)', validBlocks.length < 1 || validBlocks.length < allBlocks.length);

  const validUnits = (state.unitConfigurations || []).filter(
    (u) =>
      u &&
      String(u.bhk || '').trim() !== '' &&
      Number(u.area) > 0 &&
      String(u.area_type || '').trim() !== '' &&
      Number(u.price) > 0
  );
  checkCore('unit_configuration', 'Unit Configurations', 'unit_configurations', 'At least 1 unit configuration (BHK, area, area type, price)', validUnits.length < 1);

  checkCore('pricing', 'Pricing', 'pricing_basis', 'Pricing Basis', !state.pricingBasis?.trim());
  checkCore('pricing', 'Pricing', 'base_rate', 'Base Rate', !(parseFloat(state.baseRate) > 0));

  checkCore('media', 'Media', 'photos', 'At least 1 project photo', !Array.isArray(state.photos) || state.photos.length < 1);

  checkCore('contact', 'Contact', 'contact_name', 'Contact Name', !state.contactName?.trim());
  checkCore('contact', 'Contact', 'contact_channel', 'Contact Phone or Email', !state.contactPhone?.trim() && !state.contactEmail?.trim());

  let extraRequiredCount = 0;
  if (Array.isArray(dynamicSchemaSections)) {
    for (const sec of dynamicSchemaSections) {
      if (!sec.is_active) continue;
      for (const fld of sec.fields || []) {
        if (CORE_SYSTEM_KEYS.has(fld.field_key)) continue;
        if (!fld.is_active || !fld.is_required) continue;
        extraRequiredCount += 1;
        let val: any = state.dynamicFields?.[fld.field_key];
        if (fld.field_key === 'rera_number') val = state.reraNo;
        else if (fld.field_key === 'usp') val = state.projectUSP;
        else if (fld.field_key === 'overview') val = state.projectOverview;
        else if (fld.field_key === 'approach_road_width') val = state.approachRoadWidth;
        const isEmpty =
          val === undefined ||
          val === null ||
          (typeof val === 'string' && val.trim() === '') ||
          (Array.isArray(val) && val.length === 0);
        if (isEmpty) {
          add(sec.section_key, sec.title, fld.field_key, fld.label);
        }
      }
    }
  }

  const totalRequired =
    (coreRequiredCount || schema.required_sections.reduce((acc, s) => acc + s.fields.length, 0)) + extraRequiredCount;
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
