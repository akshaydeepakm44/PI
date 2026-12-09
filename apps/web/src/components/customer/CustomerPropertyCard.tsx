import React from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Heart, Building2, Calendar, Maximize2, ArrowUpRight } from 'lucide-react';
import { Property } from '../../types';

interface CustomerPropertyCardProps {
  property: Property;
  isSaved: boolean;
  onToggleSave: (propertyId: number, e: React.MouseEvent) => void;
  saving?: boolean;
  viewMode?: 'grid' | 'list';
}

export const CustomerPropertyCard: React.FC<CustomerPropertyCardProps> = ({
  property,
  isSaved,
  onToggleSave,
  saving = false,
  viewMode = 'grid',
}) => {
  const photoUrl =
    property.photos && property.photos.length > 0 && property.photos[0]?.url
      ? property.photos[0].url
      : null;

  const unitConfigs: any[] = Array.isArray(property.modules_data?.unit_configurations)
    ? property.modules_data.unit_configurations
    : [];
  const bhkLabels = Array.from(
    new Set(
      unitConfigs
        .map((u) => (u?.bhk ? String(u.bhk).trim() : ''))
        .filter(Boolean)
    )
  ).slice(0, 3);

  const areaLabel = property.area
    ? `${property.area.toLocaleString('en-IN')} ${property.area_unit || 'sq ft'}`
    : null;

  if (viewMode === 'list') {
    return (
      <article className="bg-white rounded-2xl border border-[#e6e6e6] hover:border-[#111111]/40 hover:shadow-md transition-all overflow-hidden flex flex-col sm:flex-row">
        <Link
          to={`/customer/properties/${property.id}`}
          className="sm:w-72 h-52 sm:h-auto bg-[#f2f2f2] relative shrink-0 block overflow-hidden group"
        >
          {photoUrl ? (
            <img
              src={photoUrl}
              alt={property.name}
              loading="lazy"
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-[#767676] text-xs gap-1.5">
              <Building2 size={24} className="text-[#949494]" />
              <span>No photo uploaded</span>
            </div>
          )}
          {property.construction_status && (
            <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-white/95 text-[#111111] text-[10px] font-semibold shadow-2xs">
              {property.construction_status}
            </span>
          )}
        </Link>

        <div className="flex-1 p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-medium uppercase tracking-wider text-[#1e6b3a] bg-[#eaf5ee] border border-[#bfddc9] px-2 py-0.5 rounded-full">
                  {property.property_type?.replace('_', ' ') || 'Property'}
                </span>
                {property.rera_number && (
                  <span className="text-[10px] font-mono text-[#666666] bg-[#f7f7f7] px-2 py-0.5 rounded border border-[#e6e6e6]">
                    RERA: {property.rera_number}
                  </span>
                )}
              </div>
              <Link to={`/customer/properties/${property.id}`} className="block mt-2 group">
                <h3 className="text-xl font-heading font-normal text-[#111111] group-hover:text-[#1e6b3a] transition-colors truncate">
                  {property.name}
                </h3>
              </Link>
              <p className="text-xs text-[#666666] flex items-center gap-1 mt-1">
                <MapPin size={13} className="shrink-0 text-[#767676]" />
                <span className="truncate">
                  {property.locality}, {property.city}
                </span>
              </p>
              {property.seller_name && (
                <p className="text-xs text-[#767676] mt-1">by {property.seller_name}</p>
              )}
            </div>

            <div className="flex flex-col items-end gap-2 shrink-0">
              <button
                type="button"
                onClick={(e) => onToggleSave(property.id, e)}
                disabled={saving}
                aria-label={isSaved ? `Remove ${property.name} from saved` : `Save ${property.name}`}
                className={`p-2 rounded-full border transition-colors cursor-pointer ${
                  isSaved
                    ? 'bg-rose-50 border-rose-200 text-rose-600'
                    : 'bg-white border-[#e6e6e6] text-[#666666] hover:text-rose-600 hover:border-rose-200'
                }`}
              >
                <Heart size={16} fill={isSaved ? 'currentColor' : 'none'} />
              </button>
              <p className="text-lg font-heading font-normal text-[#111111]">
                {property.asking_price || 'Price on request'}
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 flex-wrap pt-3 border-t border-[#eeeeee] text-xs text-[#666666]">
            <div className="flex items-center gap-4 flex-wrap">
              {bhkLabels.length > 0 && (
                <span className="font-medium text-[#111111]">{bhkLabels.join(' · ')}</span>
              )}
              {areaLabel && (
                <span className="inline-flex items-center gap-1">
                  <Maximize2 size={12} /> {areaLabel}
                </span>
              )}
              {property.possession_date && (
                <span className="inline-flex items-center gap-1">
                  <Calendar size={12} /> {property.possession_date}
                </span>
              )}
            </div>
            <Link
              to={`/customer/properties/${property.id}`}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#111111] hover:text-[#1e6b3a]"
            >
              <span>View Details</span>
              <ArrowUpRight size={14} />
            </Link>
          </div>
        </div>
      </article>
    );
  }

  return (
    <article className="bg-white rounded-2xl border border-[#e6e6e6] hover:border-[#111111]/40 hover:shadow-md transition-all overflow-hidden flex flex-col group">
      <div className="relative aspect-[16/10] bg-[#f2f2f2] overflow-hidden">
        <Link to={`/customer/properties/${property.id}`} className="block w-full h-full">
          {photoUrl ? (
            <img
              src={photoUrl}
              alt={property.name}
              loading="lazy"
              className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center text-[#767676] text-xs gap-1.5">
              <Building2 size={24} className="text-[#949494]" />
              <span>No photo uploaded</span>
            </div>
          )}
        </Link>

        {property.construction_status && (
          <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-white/95 text-[#111111] text-[10px] font-semibold shadow-2xs">
            {property.construction_status}
          </span>
        )}

        <button
          type="button"
          onClick={(e) => onToggleSave(property.id, e)}
          disabled={saving}
          aria-label={isSaved ? `Remove ${property.name} from saved` : `Save ${property.name}`}
          className={`absolute top-3 right-3 p-2 rounded-full shadow-2xs transition-colors cursor-pointer ${
            isSaved
              ? 'bg-rose-600 text-white'
              : 'bg-white/95 text-[#333333] hover:text-rose-600'
          }`}
        >
          <Heart size={15} fill={isSaved ? 'currentColor' : 'none'} />
        </button>
      </div>

      <Link to={`/customer/properties/${property.id}`} className="p-4 flex-1 flex flex-col justify-between gap-3">
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="text-base font-heading font-normal text-[#111111] group-hover:text-[#1e6b3a] transition-colors truncate">
              {property.name}
            </h3>
          </div>
          <p className="text-sm font-semibold text-[#1e6b3a] mt-0.5">
            {property.asking_price || 'Price on request'}
          </p>
          <p className="text-xs text-[#666666] flex items-center gap-1 mt-1.5 truncate">
            <MapPin size={12} className="shrink-0 text-[#767676]" />
            <span className="truncate">
              {property.locality}, {property.city}
            </span>
          </p>
        </div>

        <div className="pt-3 border-t border-[#eeeeee] flex items-center justify-between text-[11px] text-[#666666] gap-2">
          <span className="truncate">
            {bhkLabels.length > 0 ? bhkLabels.join(' · ') : property.property_type?.replace('_', ' ')}
          </span>
          <span className="shrink-0 font-medium text-[#111111]">
            {areaLabel || property.possession_date || 'View →'}
          </span>
        </div>
      </Link>
    </article>
  );
};
