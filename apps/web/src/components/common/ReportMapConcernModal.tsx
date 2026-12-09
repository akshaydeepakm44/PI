import React, { useState, useEffect } from 'react';
import { AlertTriangle, X, Send, CheckCircle2 } from 'lucide-react';
import { propertyApi } from '../../services/api';
import { Property } from '../../types';

interface ReportMapConcernModalProps {
  isOpen: boolean;
  onClose: () => void;
  properties: Property[];
  defaultPropertyId?: number;
  defaultIssueKind?: 'map_error' | 'area_concern';
}

export const ReportMapConcernModal: React.FC<ReportMapConcernModalProps> = ({
  isOpen,
  onClose,
  properties,
  defaultPropertyId,
  defaultIssueKind = 'map_error',
}) => {
  const [selectedPropertyId, setSelectedPropertyId] = useState<number>(
    defaultPropertyId || properties[0]?.id || 0
  );
  const [areaLabel, setAreaLabel] = useState('');
  const [issueKind, setIssueKind] = useState<'map_error' | 'area_concern'>(defaultIssueKind);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (isOpen) {
      const nextId = defaultPropertyId || properties[0]?.id || 0;
      setSelectedPropertyId(nextId);
      const matched = properties.find((p) => p.id === nextId);
      setAreaLabel(matched ? `${matched.locality || ''}, ${matched.city || ''}`.replace(/^,\s*|,\s*$/g, '') : '');
      setIssueKind(defaultIssueKind);
      setDescription('');
      setError(null);
      setSubmitted(false);
    }
  }, [isOpen, defaultPropertyId, defaultIssueKind, properties]);

  if (!isOpen) return null;

  const handlePropertyChange = (id: number) => {
    setSelectedPropertyId(id);
    const matched = properties.find((p) => p.id === id);
    if (matched) {
      setAreaLabel(`${matched.locality || ''}, ${matched.city || ''}`.replace(/^,\s*|,\s*$/g, ''));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!selectedPropertyId) {
      setError('Please select a property or area to report.');
      return;
    }
    if (description.trim().length < 5) {
      setError('Please enter a description of at least 5 characters.');
      return;
    }
    setSubmitting(true);
    try {
      await propertyApi.reportMapConcern(selectedPropertyId, {
        area_label: areaLabel.trim() || undefined,
        description: description.trim(),
        issue_kind: issueKind,
      });
      setSubmitted(true);
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Could not submit your concern. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-map-concern-title"
    >
      <div className="w-full max-w-lg bg-white rounded-2xl border border-slate-200 shadow-xl p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-amber-100 text-amber-800 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-5 h-5" />
            </div>
            <div>
              <h2 id="report-map-concern-title" className="text-base font-bold text-slate-900">
                Report Map / Area Concern to Admin
              </h2>
              <p className="text-xs text-slate-500">
                Describe the map or location issue so an administrator can review and resolve it.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {submitted ? (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Concern sent to Admin</p>
                <p className="text-xs text-emerald-800 mt-0.5">
                  Your report has been logged for review under Admin Research Jobs.
                </p>
              </div>
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium">
                {error}
              </div>
            )}

            {properties.length > 1 && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Property / Project</label>
                <select
                  value={selectedPropertyId}
                  onChange={(e) => handlePropertyChange(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  {properties.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.locality}, {p.city})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Area / Locality</label>
                <input
                  type="text"
                  value={areaLabel}
                  onChange={(e) => setAreaLabel(e.target.value)}
                  placeholder="e.g. Kokapet, Hyderabad"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Concern Type</label>
                <select
                  value={issueKind}
                  onChange={(e) => setIssueKind(e.target.value as 'map_error' | 'area_concern')}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                >
                  <option value="map_error">Map not generated / wrong pin</option>
                  <option value="area_concern">Area / neighbourhood concern</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Report Description (Reason)
              </label>
              <textarea
                rows={4}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Explain what went wrong with the map or what concern you noticed in this area..."
                className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-500"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg border border-slate-200 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold disabled:opacity-60 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{submitting ? 'Sending...' : 'Send to Admin'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
