import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { authApi } from '../../services/api';
import {
  Heart,
  Columns,
  Navigation,
  Settings,
  PanelLeftClose,
  PanelLeft,
  Bookmark,
  Check,
  ArrowRight,
  MapPin,
  ExternalLink,
  Trash2,
  Share2,
  CheckSquare,
  Square
} from 'lucide-react';

interface ShortlistedProject {
  id: string;
  propId: number;
  name: string;
  location: string;
  builder: string;
  possession: string;
  bhks: string[];
  acres: string;
  towers: string;
  commuteTime: string;
  commuteDest: string;
  price: string;
  rate: string;
  image: string;
}

const INITIAL_SHORTLISTED_PROJECTS: ShortlistedProject[] = [];

export const DashboardPage: React.FC<{ initialTab?: string }> = ({ initialTab = 'projects' }) => {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const tabParam = searchParams.get('tab') || initialTab;
  const [activeTab, setActiveTab] = useState<'projects' | 'units' | 'comparison' | 'commute' | 'settings'>(
    (tabParam as any) || 'projects'
  );

  const [panelCollapsed, setPanelCollapsed] = useState(false);
  const { user, refreshUser } = useAuth();
  const [accountName, setAccountName] = useState(user?.full_name || '');
  const [accountSaving, setAccountSaving] = useState(false);
  const [accountNotice, setAccountNotice] = useState<string | null>(null);
  const [accountError, setAccountError] = useState<string | null>(null);
  useEffect(() => {
    if (user?.full_name) setAccountName(user.full_name);
  }, [user?.full_name]);
  const [selectedIds, setSelectedIds] = useState<string[]>(['ramky', 'aurelia', 'sattva']);
  const [projects, setProjects] = useState<ShortlistedProject[]>(INITIAL_SHORTLISTED_PROJECTS);

  const toggleSelect = (id: string) => {
    setSelectedIds(prev =>
      prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id]
    );
  };

  const handleClearSelection = () => {
    setSelectedIds([]);
  };

  const handleRemoveProject = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setProjects(prev => prev.filter(p => p.id !== id));
    setSelectedIds(prev => prev.filter(x => x !== id));
  };

  const handleCompareClick = () => {
    setActiveTab('comparison');
  };

  return (
    <div className={`buyer-shell ${panelCollapsed ? 'panel-collapsed' : ''} ${activeTab === 'comparison' ? 'buyer-shell--comparison' : ''}`}>
      {/* Left Sidebar matching Image 3 */}
      <aside className="dashboard-panel" aria-label="Dashboard navigation">
        <div className="dashboard-panel-title">
          <strong>{!panelCollapsed && 'Dashboard'}</strong>
          <button
            type="button"
            className="icon-button"
            aria-label={panelCollapsed ? 'Expand side panel' : 'Collapse side panel'}
            onClick={() => setPanelCollapsed(!panelCollapsed)}
          >
            <PanelLeftClose size={17} />
          </button>
        </div>

        {/* Shortlists Section */}
        <button
          type="button"
          className={`panel-shortlists ${['projects', 'units'].includes(activeTab) ? 'active' : ''}`}
          title="Shortlists"
          onClick={() => setActiveTab('projects')}
        >
          <Heart size={17} />
          <strong>Shortlists</strong>
        </button>

        {/* Projects Sub-item */}
        <button
          type="button"
          title="Saved projects"
          className={`panel-sub ${activeTab === 'projects' ? 'active' : ''}`}
          onClick={() => setActiveTab('projects')}
        >
          <span>Projects</span>
          <small>{projects.length}</small>
        </button>

        {/* Units Sub-item */}
        <button
          type="button"
          title="Saved units"
          className={`panel-sub ${activeTab === 'units' ? 'active' : ''}`}
          onClick={() => setActiveTab('units')}
        >
          <span>Units</span>
          <small>0</small>
        </button>

        {/* Comparison Nav item */}
        <button
          type="button"
          title="Comparison"
          className={activeTab === 'comparison' ? 'active' : ''}
          onClick={() => setActiveTab('comparison')}
        >
          <Columns size={17} />
          <span>Comparison</span>
        </button>

        {/* My Commute Nav item */}
        <button
          type="button"
          title="My Commute"
          className={activeTab === 'commute' ? 'active' : ''}
          onClick={() => setActiveTab('commute')}
        >
          <Navigation size={17} />
          <span>My Commute</span>
        </button>

        {/* Settings Nav item */}
        <button
          type="button"
          title="Settings"
          className={`panel-settings ${activeTab === 'settings' ? 'active' : ''}`}
          onClick={() => setActiveTab('settings')}
        >
          <Settings size={17} />
          <span>Settings</span>
        </button>
      </aside>

      {/* Main Content matching Image 3 */}
      <main className="buyer-content">
        {activeTab === 'projects' && (
          <>
            <div className="buyer-heading">
              <div>
                <h1>Shortlists</h1>
                <p>Projects and units you've kept. Pick 2 to 5 projects to compare them side by side.</p>
              </div>
            </div>

            <div className="buyer-section-bar">
              <h2>Projects</h2>

              {/* The exact black bar matching Image 3! */}
              {selectedIds.length > 0 && (
                <div className="selection-actions" role="region" aria-label="Selected projects">
                  <span aria-live="polite">{selectedIds.length} selected</span>
                  <button type="button" onClick={handleClearSelection}>Clear</button>
                  <button
                    type="button"
                    className="button button--primary"
                    disabled={selectedIds.length < 2}
                    onClick={handleCompareClick}
                  >
                    Compare
                  </button>
                </div>
              )}
            </div>

            {/* List of Shortlisted Projects matching Image 3 */}
            {projects.length === 0 ? (
              <div className="buyer-empty p-12 text-center bg-white rounded-xl border border-[#dedede]">
                <Bookmark size={30} className="mx-auto text-slate-400 mb-3" />
                <h2 className="text-lg font-bold text-[#111111]">No projects saved yet</h2>
                <p className="text-xs text-slate-500 mb-4">
                  Tap the bookmark star on any project and it will be kept here, ready to compare.
                </p>
                <Link to="/directory" className="button button--primary inline-block">
                  Find projects
                </Link>
              </div>
            ) : (
              <div className="buyer-projects buyer-projects--shortlist">
                {projects.map((p) => {
                  const isSelected = selectedIds.includes(p.id);
                  return (
                    <article key={p.id} className="buyer-project">
                      {/* Photo with Star bookmark */}
                      <div className="buyer-project-photo">
                        <img src={p.image} alt={p.name} />
                        <button
                          type="button"
                          className="icon-button"
                          title={`Remove ${p.name} from Shortlists`}
                          aria-label={`Remove ${p.name} from Shortlists`}
                          onClick={(e) => handleRemoveProject(p.id, e)}
                        >
                          <Bookmark size={16} fill="currentColor" />
                        </button>
                      </div>

                      {/* Name & builder */}
                      <div className="buyer-project-name">
                        <h3>{p.name}</h3>
                        <p>{p.location} · {p.builder}</p>
                        <small>{p.possession}</small>
                      </div>

                      {/* Specs & Commute */}
                      <div className="buyer-project-spec">
                        <div className="buyer-bhk">
                          {p.bhks.map((bhk) => (
                            <span key={bhk}>{bhk} BHK</span>
                          ))}
                        </div>
                        <p>
                          <span className="mobile-bhk">{p.bhks.join('–')} BHK · </span>
                          {p.acres} acres · {p.towers} towers
                        </p>
                        <small>
                          <Navigation size={13} className="inline mr-1" />
                          {p.commuteTime} mins to {p.commuteDest}
                        </small>
                      </div>

                      {/* Pricing */}
                      <div className="buyer-project-price">
                        <strong>{p.price}</strong>
                        <small>{p.rate}</small>
                      </div>

                      {/* Actions */}
                      <div className="buyer-project-actions">
                        <label>
                          <input
                            type="checkbox"
                            checked={isSelected}
                            onChange={() => toggleSelect(p.id)}
                          />
                          Compare
                        </label>
                        <button
                          type="button"
                          className="button button--compact"
                          onClick={() => navigate(`/properties/${p.propId}`)}
                        >
                          View project
                        </button>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* Tab 2: Units */}
        {activeTab === 'units' && (
          <>
            <div className="buyer-heading">
              <div>
                <h1>Shortlists</h1>
                <p>Saved unit layouts and configurations.</p>
              </div>
            </div>

            <div className="buyer-section-bar">
              <h2>Units</h2>
            </div>

            <div className="p-12 text-center bg-white rounded-xl border border-[#dedede] space-y-3">
              <Bookmark size={30} className="mx-auto text-slate-400" />
              <h2 className="text-lg font-bold text-[#111111]">No unit plans saved yet</h2>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Explore project unit plans and tap the bookmark button on 2 BHK or 3 BHK layouts to save them here.
              </p>
              <Link to="/properties/1#units" className="button button--primary inline-block text-xs">
                Browse Ramky Kingston Unit Plans
              </Link>
            </div>
          </>
        )}

        {/* Tab 3: Comparison */}
        {activeTab === 'comparison' && (
          <>
            <div className="buyer-heading">
              <div>
                <h1>Comparison</h1>
                <p className="comparison-description">Compare prices, spaces and specifications side by side.</p>
              </div>
              <button
                type="button"
                className="button button--secondary button--compact"
                onClick={() => setActiveTab('projects')}
              >
                ← Back to Shortlists
              </button>
            </div>

            <div className="overflow-x-auto bg-white rounded-xl border border-[#dedede] p-6">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#eee]">
                    <th className="py-3 px-4 font-bold text-slate-500 uppercase font-mono text-[11px] w-48">Specification</th>
                    {projects.map((p) => (
                      <th key={p.id} className="py-3 px-4 font-bold text-[#111111] text-sm">
                        {p.name}
                        <span className="block text-xs font-normal text-slate-500">{p.location}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#f2f2f2]">
                  <tr>
                    <td className="py-3 px-4 font-semibold text-slate-600">Price Range</td>
                    {projects.map((p) => (
                      <td key={p.id} className="py-3 px-4 font-bold text-[#10261a]">{p.price}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-semibold text-slate-600">Rate / sq ft</td>
                    {projects.map((p) => (
                      <td key={p.id} className="py-3 px-4">{p.rate}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-semibold text-slate-600">Configurations</td>
                    {projects.map((p) => (
                      <td key={p.id} className="py-3 px-4">{p.bhks.map(b => `${b} BHK`).join(', ')}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-semibold text-slate-600">Site Area & Towers</td>
                    {projects.map((p) => (
                      <td key={p.id} className="py-3 px-4">{p.acres} acres · {p.towers} towers</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-semibold text-slate-600">Saved Commutes</td>
                    {projects.map((p) => (
                      <td key={p.id} className="py-3 px-4 font-mono font-medium text-[#1e6b3a]">{p.commuteTime} mins</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-semibold text-slate-600">Possession</td>
                    {projects.map((p) => (
                      <td key={p.id} className="py-3 px-4">{p.possession}</td>
                    ))}
                  </tr>
                  <tr>
                    <td className="py-3 px-4 font-semibold text-slate-600">Action</td>
                    {projects.map((p) => (
                      <td key={p.id} className="py-3 px-4">
                        <Link to={`/properties/${p.propId}`} className="button button--secondary button--compact inline-block">
                          View details
                        </Link>
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
            </div>
          </>
        )}

        {/* Tab 4: My Commute */}
        {activeTab === 'commute' && (
          <>
            <div className="buyer-heading">
              <div>
                <h1>My Commute</h1>
                <p>The places you go to most. Each card shows the time and distance from your closest shortlisted home.</p>
              </div>
            </div>

            <div className="p-6 bg-white rounded-xl border border-[#dedede] text-xs text-slate-600">No saved commute calculations yet. Visit <Link to="/commute" className="underline font-semibold">My Commute</Link> to add real routes.</div>
          </>
        )}

        {/* Tab 5: Settings / Account */}
        {activeTab === 'settings' && (
          <>
            <div className="buyer-heading">
              <div>
                <h1>Account & Preferences</h1>
                <p>Your details, what you're looking for and how we reach you.</p>
              </div>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setAccountNotice(null);
                setAccountError(null);
                if (accountName.trim().length < 2) {
                  setAccountError('Full name must be at least 2 characters.');
                  return;
                }
                setAccountSaving(true);
                try {
                  await authApi.updateMe(accountName.trim());
                  await refreshUser();
                  setAccountNotice('Account details updated.');
                } catch (err: any) {
                  setAccountError(err?.response?.data?.detail || 'Could not update account details.');
                } finally {
                  setAccountSaving(false);
                }
              }}
              className="max-w-xl bg-white p-6 rounded-xl border border-[#dedede] space-y-4 text-xs"
            >
              {accountNotice && (
                <div className="p-2.5 rounded-lg bg-[#eaf5ee] border border-[#bfddc9] text-[#10261a] font-medium">
                  {accountNotice}
                </div>
              )}
              {accountError && (
                <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 font-medium">
                  {accountError}
                </div>
              )}
              <div>
                <label className="font-semibold block mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  minLength={2}
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  className="w-full p-2.5 rounded-lg border border-[#ddd] bg-[#fcfcfc]"
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Email Address (read-only)</label>
                <input
                  type="email"
                  disabled
                  value={user?.email || ''}
                  className="w-full p-2.5 rounded-lg border border-[#ddd] bg-slate-100 text-slate-500"
                />
              </div>
              <div>
                <label className="font-semibold block mb-1">Phone Number</label>
                <input
                  type="tel"
                  disabled
                  value={user?.phone || 'Not provided'}
                  className="w-full p-2.5 rounded-lg border border-[#ddd] bg-slate-100 text-slate-500"
                />
              </div>
              <div className="pt-2">
                <button type="submit" disabled={accountSaving} className="button button--primary cursor-pointer disabled:opacity-60">
                  {accountSaving ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </>
        )}
      </main>

      {/* Powered by Netlify Floating Pill */}
      <div className="fixed bottom-4 right-4 z-40">
        <a
          href="https://portal-property.netlify.app"
          target="_blank"
          rel="noopener noreferrer"
          className="px-3 py-1.5 rounded-full bg-[#10261a] text-white text-[11px] font-semibold flex items-center gap-1.5 shadow-lg hover:bg-[#1e6b3a] transition-colors"
        >
          <span className="w-2 h-2 rounded-full bg-[#8bcaa0]"></span>
          <span>Powered by Netlify</span>
        </a>
      </div>
    </div>
  );
};
