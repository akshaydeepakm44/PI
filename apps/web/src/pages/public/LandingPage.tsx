import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { propertyApi } from '../../services/api';
import { getPropertyCoverPhoto } from '../../utils/propertyMedia';
import {
  Search,
  MapPin,
  ArrowRight,
  ArrowUpRight,
  Bookmark,
  Columns,
  Route,
  Sparkles,
  ShieldCheck,
  Building2,
  CheckCircle2,
  ChevronRight
} from 'lucide-react';

export const LandingPage: React.FC = () => {
  const [searchQuery, setSearchQuery] = useState('');
  const navigate = useNavigate();

  const { data: properties = [] } = useQuery({
    queryKey: ['landing-properties'],
    queryFn: () => propertyApi.getProperties()
  });

  const featuredProjects = properties.slice(0, 3);
  const spotlight = properties[0] || null;

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      navigate(`/directory?search=${encodeURIComponent(searchQuery.trim())}`);
    } else {
      navigate('/directory');
    }
  };

  const handleLocalityClick = (locality: string) => {
    navigate(`/directory?locality=${encodeURIComponent(locality)}`);
  };

  return (
    <div className="portal-home">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-hero-copy">
          <p className="home-eyebrow">
            <MapPin size={15} /> Real-time property directory
          </p>
          <h1 id="home-title">
            A home that fits.
            <br />
            <span>A life that flows.</span>
          </h1>
          <p className="home-hero-description">
            Explore verified property listings, builder documents, and evidence-backed location analysis in one place.
          </p>

          <form className="home-search" role="search" onSubmit={handleSearch}>
            <label htmlFor="home-project-search">Where would you like to live?</label>
            <div>
              <Search size={21} className="text-[#5c5c5c]" />
              <input
                id="home-project-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="City, locality, project or builder"
              />
              <button type="submit" aria-label="Find homes">
                <span>Find homes</span>
                <ArrowRight size={20} />
              </button>
            </div>
          </form>

          {properties.length > 0 && (
            <div className="home-popular">
              <span>Explore</span>
              {Array.from(new Set(properties.map((p) => p.locality).filter(Boolean))).slice(0, 3).map((locality) => (
                <button
                  key={locality}
                  type="button"
                  onClick={() => handleLocalityClick(locality)}
                  className="inline-flex items-center gap-1 cursor-pointer hover:underline"
                >
                  {locality}
                  <ArrowUpRight size={13} />
                </button>
              ))}
            </div>
          )}

          <div className="mt-6 flex items-center gap-3 flex-wrap text-xs text-[#5c5c5c]">
            <Link to="/directory" className="inline-flex items-center gap-1.5 font-medium hover:text-[#111111]">
              <Building2 size={14} />
              <span>Browse all listings</span>
            </Link>
            <span>·</span>
            <Link to="/builder" className="inline-flex items-center gap-1.5 font-medium hover:text-[#111111]">
              <span>Builder Console</span>
              <ArrowUpRight size={13} />
            </Link>
          </div>
        </div>

        <div className="home-hero-visual">
          <img
            src="/design/hero.jpeg"
            alt="Landscaped courtyard with contemporary apartments and space to unwind"
            fetchPriority="high"
          />
          <span className="home-image-label">A little closer to your everyday.</span>
          {spotlight && (
            <Link to={`/properties/${spotlight.id}`} className="home-spotlight">
              <div>
                <small>Published listing</small>
                <strong>{spotlight.name}</strong>
                <span>{spotlight.locality}, {spotlight.city}</span>
              </div>
              <span className="home-spotlight-arrow">
                <ArrowUpRight size={23} />
              </span>
            </Link>
          )}
        </div>
      </section>

      <section className="home-featured" aria-labelledby="home-featured-title">
        <div className="home-section-heading">
          <div>
            <p className="home-eyebrow">Published properties</p>
            <h2 id="home-featured-title">Latest listings</h2>
            <p>Properties published by builders in the database.</p>
          </div>
          <Link to="/directory" className="inline-flex items-center gap-1.5 font-medium hover:underline text-sm">
            View all projects <ArrowRight size={18} />
          </Link>
        </div>

        {featuredProjects.length === 0 ? (
          <div className="p-8 rounded-xl border border-slate-200 bg-white text-center text-sm text-slate-600">
            No published properties yet. Builders can add and publish properties from the{' '}
            <Link to="/builder" className="underline font-semibold text-slate-900">Builder Console</Link>.
          </div>
        ) : (
          <div className="home-project-grid">
            {featuredProjects.map((project) => {
              const photoUrl = getPropertyCoverPhoto(project);
              return (
                <Link
                  key={project.id}
                  to={`/properties/${project.id}`}
                  className="home-project group"
                >
                  <div className="home-project-image">
                    {photoUrl ? (
                      <img src={photoUrl} alt={project.name} loading="lazy" />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-[#f2f2f2] text-[#767676] text-xs gap-1.5">
                        <Building2 size={24} className="opacity-50" />
                        <span>No photo uploaded</span>
                      </div>
                    )}
                    <span>{project.construction_status || 'Published'}</span>
                  </div>
                  <div className="home-project-copy">
                    <p>
                      <MapPin size={14} className="inline mr-1 text-[#5c5c5c]" />
                      {project.locality}, {project.city}
                    </p>
                    <h3 className="group-hover:text-[#1e6b3a] transition-colors">{project.name}</h3>
                    <small>by {project.seller_name}</small>
                    <div>
                      <strong>{project.asking_price || 'Price on request'}</strong>
                      <ArrowUpRight size={20} className="text-[#5c5c5c] group-hover:text-[#1e6b3a] transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
                    </div>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      <section className="home-tools" aria-label="Tools for your home search">
        <div>
          <p className="home-eyebrow">Make room for what matters</p>
          <h2>A clearer way to find home.</h2>
        </div>

        {[
          {
            icon: Bookmark,
            title: 'Keep your favourites',
            desc: 'Save the projects and unit plans you want to come back to.',
            link: '/dashboard'
          },
          {
            icon: Columns,
            title: 'See the whole picture',
            desc: 'Compare prices, spaces and neighbourhoods side by side.',
            link: '/compare'
          },
          {
            icon: Route,
            title: 'Check your daily drive',
            desc: 'Measure real road distances from each property to your places.',
            link: '/commute'
          },
          {
            icon: Sparkles,
            title: 'Evidence-first intelligence',
            desc: 'Every figure traces to builder entries, documents, or live providers.',
            link: '/directory'
          }
        ].map((tool) => {
          const Icon = tool.icon;
          return (
            <Link key={tool.title} to={tool.link} className="home-tool group">
              <div className="flex items-center justify-between mb-2">
                <Icon size={20} className="text-[#1e6b3a]" />
                <ChevronRight size={16} className="text-slate-400 group-hover:translate-x-0.5 transition-transform" />
              </div>
              <h3>{tool.title}</h3>
              <p>{tool.desc}</p>
            </Link>
          );
        })}
      </section>
    </div>
  );
};
