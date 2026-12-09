import React, { useState, useMemo } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { propertyApi } from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import {
  MapPin,
  Bookmark,
  Calendar,
  Layers,
  Building2,
  SlidersHorizontal,
  Search,
  Check,
  ChevronDown,
  ArrowUpDown,
  Home,
  ArrowRight
} from 'lucide-react';

interface ProjectListItem {
  id: number;
  slug: string;
  name: string;
  city: string;
  location: string;
  builder: string;
  possession: string;
  status: string;
  bhk: string;
  acres: string;
  homes: string;
  floors: string;
  towers: string;
  price: string;
  rate: string;
  gallery: string[];
  configs: {
    bhk: number;
    price: string;
    size: string;
  }[];
}

const PROJECTS_DATA: ProjectListItem[] = [];

export const DirectoryPage: React.FC = () => {
  const { isAuthenticated } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [search, setSearch] = useState(searchParams.get('search') || '');
  const [localityFilter, setLocalityFilter] = useState(searchParams.get('locality') || 'All');
  const [statusFilter, setStatusFilter] = useState<'all' | 'ready' | 'under_construction'>('all');
  const [bhkFilter, setBhkFilter] = useState<number | 'all'>('all');
  const [sortBy, setSortBy] = useState<'relevance' | 'price-asc' | 'price-desc' | 'possession'>('relevance');
  const [savedIds, setSavedIds] = useState<number[]>([]);
  const [activePhotoIdx, setActivePhotoIdx] = useState<Record<number, number>>({});

  const toggleSave = (id: number, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!isAuthenticated) {
      navigate('/customer/login', { state: { from: { pathname: `/properties/${id}` } } });
      return;
    }
    setSavedIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handlePhotoDot = (projectId: number, index: number, e: React.MouseEvent) => {
    e.stopPropagation();
    setActivePhotoIdx(prev => ({ ...prev, [projectId]: index }));
  };

  const { data: apiProperties = [] } = useQuery({
    queryKey: ['directory-properties'],
    queryFn: () => propertyApi.getProperties()
  });

  const liveProjects: ProjectListItem[] = useMemo(() => apiProperties.map((prop) => {
    const unitConfigs = Array.isArray(prop.modules_data?.unit_configurations)
      ? prop.modules_data.unit_configurations
      : [];
    const configs = unitConfigs
      .map((u: any) => {
        const match = String(u?.bhk || '').match(/(\d+)/);
        const bhk = match ? parseInt(match[1], 10) : 0;
        return bhk > 0
          ? {
              bhk,
              price: String(u?.price || prop.asking_price || 'Price on request'),
              size: String(u?.area || prop.area || ''),
            }
          : null;
      })
      .filter((c): c is { bhk: number; price: string; size: string } => c !== null);
    return {
      id: prop.id,
      slug: String(prop.id),
      name: prop.name,
      city: prop.city || 'Not provided',
      location: prop.locality || 'Not provided',
      builder: prop.seller_name || 'Not provided',
      possession: prop.possession_date ? `Possession ${prop.possession_date}` : 'Not provided',
      status: prop.construction_status || 'Published',
      bhk: prop.property_type || 'Apartment',
      acres: prop.area ? `${prop.area} ${prop.area_unit || 'sq ft'}` : 'Not provided',
      homes: prop.unit_count ? prop.unit_count.toLocaleString() : 'Not provided',
      floors: prop.floors ? String(prop.floors) : 'Not provided',
      towers: prop.towers ? String(prop.towers) : 'Not provided',
      price: prop.asking_price || 'Not provided',
      rate: prop.total_price && prop.area ? `₹${Math.round(prop.total_price / prop.area).toLocaleString('en-IN')} / sq ft` : 'Not provided',
      gallery: (prop.photos && prop.photos.length > 0) ? prop.photos.map((ph: any) => typeof ph === 'string' ? ph : ph.url) : ['/design/buyer-1.jpeg'],
      configs,
    };
  }), [apiProperties]);

  const filteredProjects = useMemo(() => {
    return liveProjects.filter(project => {
      if (search) {
        const q = search.toLowerCase();
        const matches =
          project.name.toLowerCase().includes(q) ||
          project.location.toLowerCase().includes(q) ||
          project.builder.toLowerCase().includes(q);
        if (!matches) return false;
      }
      if (localityFilter !== 'All' && project.location.toLowerCase() !== localityFilter.toLowerCase()) {
        return false;
      }
      if (statusFilter === 'ready' && project.status !== 'Ready to move') {
        return false;
      }
      if (statusFilter === 'under_construction' && project.status !== 'Under construction') {
        return false;
      }
      if (bhkFilter !== 'all') {
        const hasBhk = project.configs.some(c => c.bhk === bhkFilter);
        if (!hasBhk) return false;
      }
      return true;
    }).sort((a, b) => {
      if (sortBy === 'price-asc') {
        const pA = a.id === 1 ? 1.12 : a.id === 4 ? 1.58 : a.id === 5 ? 1.52 : 0.98;
        const pB = b.id === 1 ? 1.12 : b.id === 4 ? 1.58 : b.id === 5 ? 1.52 : 0.98;
        return pA - pB;
      }
      if (sortBy === 'price-desc') {
        const pA = a.id === 1 ? 1.62 : a.id === 4 ? 2.30 : a.id === 5 ? 2.65 : 1.45;
        const pB = b.id === 1 ? 1.62 : b.id === 4 ? 2.30 : b.id === 5 ? 2.65 : 1.45;
        return pB - pA;
      }
      return 0;
    });
  }, [liveProjects, search, localityFilter, statusFilter, bhkFilter, sortBy]);

  return (
    <main className="project-listing">
      <h1>New projects in Hyderabad</h1>

      {/* Filter Bar matching client portal */}
      <div className="listing-filter-bar" aria-label="Project filters">
        <button
          type="button"
          className={localityFilter !== 'All' ? 'active' : ''}
          onClick={() => {
            const locs = ['All', 'Gopanapally', 'Kokapet', 'Tellapur', 'Puppalaguda', 'Narsingi'];
            const currentIdx = locs.indexOf(localityFilter);
            const nextLoc = locs[(currentIdx + 1) % locs.length];
            setLocalityFilter(nextLoc);
          }}
        >
          <span>{localityFilter === 'All' ? 'Locality' : localityFilter}</span>
          <ChevronDown size={14} />
        </button>

        <button
          type="button"
          className={bhkFilter !== 'all' ? 'active' : ''}
          onClick={() => {
            const bhks: (number | 'all')[] = ['all', 2, 3, 4];
            const currentIdx = bhks.indexOf(bhkFilter);
            const nextBhk = bhks[(currentIdx + 1) % bhks.length];
            setBhkFilter(nextBhk);
          }}
        >
          <span>{bhkFilter === 'all' ? 'Configuration' : `${bhkFilter} BHK`}</span>
          <ChevronDown size={14} />
        </button>

        <div className="listing-status-filters">
          <button
            type="button"
            className={statusFilter === 'ready' ? 'active' : ''}
            aria-pressed={statusFilter === 'ready'}
            onClick={() => setStatusFilter(prev => prev === 'ready' ? 'all' : 'ready')}
          >
            Ready to move
          </button>
          <button
            type="button"
            className={statusFilter === 'under_construction' ? 'active' : ''}
            aria-pressed={statusFilter === 'under_construction'}
            onClick={() => setStatusFilter(prev => prev === 'under_construction' ? 'all' : 'under_construction')}
          >
            Under construction
          </button>
        </div>

        <button
          type="button"
          className="listing-all-filters"
          onClick={() => {
            setLocalityFilter('All');
            setStatusFilter('all');
            setBhkFilter('all');
            setSearch('');
          }}
        >
          <SlidersHorizontal size={16} />
          Reset filters
        </button>
      </div>

      {/* Results Toolbar */}
      <div className="listing-results-toolbar">
        <div className="listing-results-summary">
          <p role="status">
            Showing {filteredProjects.length} {filteredProjects.length === 1 ? 'project' : 'projects'}
          </p>
          {localityFilter !== 'All' && (
            <button
              className="listing-applied-filter"
              onClick={() => setLocalityFilter('All')}
            >
              {localityFilter} ✕
            </button>
          )}
          {statusFilter !== 'all' && (
            <button
              className="listing-applied-filter"
              onClick={() => setStatusFilter('all')}
            >
              {statusFilter === 'ready' ? 'Ready to move' : 'Under construction'} ✕
            </button>
          )}
          {bhkFilter !== 'all' && (
            <button
              className="listing-applied-filter"
              onClick={() => setBhkFilter('all')}
            >
              {bhkFilter} BHK ✕
            </button>
          )}
        </div>

        <div className="listing-sort">
          <select
            className="bg-transparent text-xs font-semibold text-[#111111] border border-[#e6e6e6] rounded-md px-3 py-1.5 cursor-pointer focus:outline-none"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as any)}
          >
            <option value="relevance">Sort: Relevance</option>
            <option value="price-asc">Sort: Price low to high</option>
            <option value="price-desc">Sort: Price high to low</option>
            <option value="possession">Sort: Possession date</option>
          </select>
        </div>
      </div>

      {/* Results Project Cards List */}
      <div className="listing-results">
        {filteredProjects.map((project) => {
          const currentImgIdx = activePhotoIdx[project.id] || 0;
          const currentImg = project.gallery[currentImgIdx] || project.gallery[0];
          const isSaved = savedIds.includes(project.id);

          return (
            <article
              key={project.id}
              className="listing-card cursor-pointer hover:border-[#10261a]/60 transition-colors"
              onClick={() => navigate(`/properties/${project.id}`)}
            >
              {/* Card Left: Gallery with Photo Dots */}
              <div className="listing-card-gallery">
                <Link
                  to={`/properties/${project.id}`}
                  aria-label={`View ${project.name}`}
                  onClick={(e) => e.stopPropagation()}
                >
                  <img
                    src={currentImg}
                    alt={`${project.name}, project view`}
                    loading="lazy"
                  />
                </Link>
                <div className="listing-photo-dots" aria-label={`${project.name} photos`}>
                  {project.gallery.map((img, dotIdx) => (
                    <button
                      key={img}
                      type="button"
                      className={currentImgIdx === dotIdx ? 'active' : ''}
                      onClick={(e) => handlePhotoDot(project.id, dotIdx, e)}
                      aria-label={`Show photo ${dotIdx + 1}`}
                      aria-pressed={currentImgIdx === dotIdx}
                    />
                  ))}
                </div>
              </div>

              {/* Card Right: Content */}
              <div className="listing-card-content">
                <div className="listing-card-title">
                  <div>
                    <p className="listing-locality">
                      <MapPin size={15} />
                      {project.location}, {project.city}
                    </p>
                    <h2>
                      <Link to={`/properties/${project.id}`}>
                        {project.name}
                      </Link>
                    </h2>
                    <p className="listing-builder">
                      <span>{project.builder[0]}</span>
                      {project.builder}
                    </p>
                  </div>

                  <button
                    type="button"
                    className="p-2 text-[#767676] hover:text-[#10261a] transition-colors"
                    onClick={(e) => toggleSave(project.id, e)}
                    aria-label={isSaved ? 'Remove from Saved' : 'Save project'}
                  >
                    <Bookmark
                      size={20}
                      fill={isSaved ? '#10261a' : 'none'}
                      color={isSaved ? '#10261a' : 'currentColor'}
                    />
                  </button>
                </div>

                <div className="listing-card-price">
                  <small>Price range</small>
                  <strong>{project.price}</strong>
                  <small>{project.rate}</small>
                </div>

                <dl className="listing-facts">
                  <div>
                    <dt>
                      <Calendar size={14} /> Possession
                    </dt>
                    <dd>{project.possession.replace('Possession ', '')}</dd>
                  </div>
                  <div>
                    <dt>
                      <Layers size={14} /> Acres
                    </dt>
                    <dd>{project.acres}</dd>
                  </div>
                  <div>
                    <dt>
                      <Home size={14} /> Homes
                    </dt>
                    <dd>{project.homes}</dd>
                  </div>
                  <div>
                    <dt>
                      <Building2 size={14} /> Floors
                    </dt>
                    <dd>{project.floors}</dd>
                  </div>
                  <div>
                    <dt>
                      <Building2 size={14} /> Towers
                    </dt>
                    <dd>{project.towers}</dd>
                  </div>
                </dl>

                <div className="listing-configs">
                  <p>{project.configs.length} configurations</p>
                  <div>
                    {project.configs.map((c) => (
                      <Link
                        key={c.bhk}
                        to={`/properties/${project.id}#units`}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <span>
                          <Home size={14} />
                          {c.bhk} BHK
                        </span>
                        <p>
                          <small>from</small> <strong>₹{c.price}</strong>
                        </p>
                        <small>{c.size}</small>
                      </Link>
                    ))}
                  </div>
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </main>
  );
};
