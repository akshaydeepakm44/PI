import React, { useEffect, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { adminFeedbackApi } from '../../services/api';

export interface AdminFeedbackTarget {
  target_type: 'section_analysis' | 'advisor_read' | 'standout' | 'property_analysis_demo' | 'comparison';
  target_key: string;
  property_id?: number | null;
  demo_sample?: string | null;
  module?: string | null;
  section?: string | null;
  analytical_move?: string | null;
  prompt_version?: string | null;
  model_name?: string | null;
  generated_by?: 'llm' | 'calculation' | 'demo';
  content_snapshot: Record<string, any>;
}

interface AdminFeedbackProps {
  target: AdminFeedbackTarget;
}

const QUICK_TAGS = [
  'Useful insight',
  'Repeats the data',
  'Too generic',
  'Wrong or unclear',
  'Missing a key fact',
  'Wrong tone',
  'Too long',
  'Good wording',
];

function computeLocalHash(obj: any): string {
  const s = JSON.stringify(obj ?? {});
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return `fnv-${(h >>> 0).toString(16)}`;
}

export const AdminFeedback: React.FC<AdminFeedbackProps> = ({ target }) => {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [rating, setRating] = useState<'good' | 'average' | 'bad' | ''>('');
  const [proper, setProper] = useState<'yes' | 'partly' | 'no' | ''>('');
  const [tags, setTags] = useState<string[]>([]);
  const [description, setDescription] = useState('');
  const [preferredVersion, setPreferredVersion] = useState('');
  const [myFeedbackId, setMyFeedbackId] = useState<number | null>(null);
  const [otherReviews, setOtherReviews] = useState<any[]>([]);
  const [changedSinceReviewed, setChangedSinceReviewed] = useState(false);
  const [savedTime, setSavedTime] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const isAdmin = user?.role === 'admin';
  const currentHash = computeLocalHash(target.content_snapshot);

  useEffect(() => {
    if (!isAdmin || !open) return;
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    adminFeedbackApi
      .list({ target_key: target.target_key, current_content_hash: currentHash })
      .then((res) => {
        if (cancelled) return;
        const items = res.items || [];
        const mine = items.find((i: any) => i.reviewer_id === user?.id);
        const others = items.filter((i: any) => i.reviewer_id !== user?.id);
        setOtherReviews(others);
        if (mine) {
          setMyFeedbackId(mine.id);
          setRating(mine.rating || '');
          setProper(mine.proper || '');
          setTags(Array.isArray(mine.tags) ? mine.tags : []);
          setDescription(mine.description || '');
          setPreferredVersion(mine.preferred_version || '');
          setChangedSinceReviewed(Boolean(mine.changed_since_reviewed));
          if (mine.updated_at) {
            setSavedTime(new Date(mine.updated_at).toLocaleTimeString());
          }
        } else {
          setChangedSinceReviewed(items.some((i: any) => i.changed_since_reviewed));
        }
      })
      .catch(() => {
        if (!cancelled) {
          setErrorMsg('Backend unreachable: could not load existing admin reviews.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isAdmin, open, target.target_key, currentHash, user?.id]);

  if (!isAdmin) return null;

  const toggleTag = (tag: string) => {
    setTags((prev) => (prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag]));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rating) {
      setErrorMsg('Please select Good, Average, or Bad before saving.');
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      const saved = await adminFeedbackApi.upsert({
        target_type: target.target_type,
        target_key: target.target_key,
        property_id: target.property_id ?? null,
        demo_sample: target.demo_sample ?? null,
        module: target.module ?? null,
        section: target.section ?? null,
        analytical_move: target.analytical_move ?? null,
        prompt_version: target.prompt_version ?? null,
        model_name: target.model_name ?? null,
        generated_by: target.generated_by ?? 'llm',
        content_hash: currentHash,
        content_snapshot: target.content_snapshot,
        rating,
        proper: proper || null,
        tags,
        description: description.slice(0, 1500),
        preferred_version: preferredVersion.slice(0, 1500) || null,
      });
      setMyFeedbackId(saved.id);
      setChangedSinceReviewed(false);
      setSavedTime(new Date().toLocaleTimeString());
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      setErrorMsg(detail ? `Could not save: ${detail}` : 'Backend unreachable: feedback was NOT saved.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!myFeedbackId) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      await adminFeedbackApi.remove(myFeedbackId);
      setMyFeedbackId(null);
      setRating('');
      setProper('');
      setTags([]);
      setDescription('');
      setPreferredVersion('');
      setSavedTime(null);
    } catch {
      setErrorMsg('Backend unreachable: could not delete feedback.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mt-2 pt-2 border-t border-slate-200/70 text-xs" data-testid={`admin-feedback-${target.target_key}`}>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-800 font-semibold cursor-pointer focus:ring-2 focus:ring-teal-700 focus:outline-hidden"
        >
          <span>{open ? 'Hide review' : 'Review this'}</span>
        </button>
        {savedTime && (
          <span className="text-emerald-800 font-medium" role="status">
            Saved at {savedTime}
          </span>
        )}
        {changedSinceReviewed && (
          <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-semibold">
            Changed since reviewed
          </span>
        )}
      </div>

      {open && (
        <form onSubmit={handleSave} className="mt-3 p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
          {loading && <p className="text-slate-600">Loading existing reviews…</p>}
          {errorMsg && (
            <p className="p-2 rounded bg-red-50 border border-red-200 text-red-900 font-medium" role="alert">
              {errorMsg}
            </p>
          )}

          {/* 1. Rating */}
          <div>
            <span className="block font-semibold text-slate-800 mb-1.5">1. Rating</span>
            <div className="grid grid-cols-3 gap-2" role="group" aria-label="Analysis rating">
              {(['good', 'average', 'bad'] as const).map((opt) => {
                const label = opt.charAt(0).toUpperCase() + opt.slice(1);
                const active = rating === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setRating(opt)}
                    className={`py-2 px-3 rounded-lg border font-semibold text-sm cursor-pointer focus:ring-2 focus:ring-teal-700 focus:outline-hidden ${
                      active
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-800 border-slate-300 hover:bg-slate-100'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Proper for client */}
          <div>
            <span className="block font-semibold text-slate-800 mb-1.5">2. Is this proper for the client? (optional)</span>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Is this proper for the client">
              {(['yes', 'partly', 'no'] as const).map((opt) => {
                const label = opt.charAt(0).toUpperCase() + opt.slice(1);
                const active = proper === opt;
                return (
                  <button
                    key={opt}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setProper(active ? '' : opt)}
                    className={`px-3 py-1 rounded-md border font-medium cursor-pointer focus:ring-2 focus:ring-teal-700 focus:outline-hidden ${
                      active ? 'bg-teal-800 text-white border-teal-800' : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Quick tags */}
          <div>
            <span className="block font-semibold text-slate-800 mb-1.5">3. Quick tags (optional)</span>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_TAGS.map((tag) => {
                const active = tags.includes(tag);
                return (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleTag(tag)}
                    className={`px-2.5 py-1 rounded-full border text-[11px] font-medium cursor-pointer focus:ring-2 focus:ring-teal-700 focus:outline-hidden ${
                      active ? 'bg-indigo-800 text-white border-indigo-800' : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {tag}
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Description */}
          <div>
            <label htmlFor={`desc-${target.target_key}`} className="block font-semibold text-slate-800 mb-1">
              4. What is right or wrong, and what the client would expect instead.
            </label>
            <textarea
              id={`desc-${target.target_key}`}
              rows={3}
              maxLength={1500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Write specific notes for this item (up to 1,500 chars)..."
              className="w-full p-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:ring-2 focus:ring-teal-700 focus:outline-hidden"
            />
            <span className="text-[11px] text-slate-500">{description.length}/1500</span>
          </div>

          {/* 5. Preferred version */}
          <div>
            <label htmlFor={`pref-${target.target_key}`} className="block font-semibold text-slate-800 mb-1">
              5. How should this read instead? (optional)
            </label>
            <textarea
              id={`pref-${target.target_key}`}
              rows={2}
              maxLength={1500}
              value={preferredVersion}
              onChange={(e) => setPreferredVersion(e.target.value)}
              placeholder="Optional rewritten wording (up to 1,500 chars)..."
              className="w-full p-2 rounded-lg border border-slate-300 bg-white text-slate-900 focus:ring-2 focus:ring-teal-700 focus:outline-hidden"
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="px-3.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold cursor-pointer disabled:opacity-50 focus:ring-2 focus:ring-teal-700 focus:outline-hidden"
            >
              {saving ? 'Saving…' : myFeedbackId ? 'Update feedback' : 'Save feedback'}
            </button>
            {myFeedbackId && (
              <button
                type="button"
                disabled={saving}
                onClick={handleDelete}
                className="px-3 py-1.5 rounded-lg border border-red-300 bg-white hover:bg-red-50 text-red-800 font-semibold cursor-pointer focus:ring-2 focus:ring-red-600 focus:outline-hidden"
              >
                Delete
              </button>
            )}
          </div>

          {otherReviews.length > 0 && (
            <div className="pt-2 border-t border-slate-200 space-y-1.5">
              <p className="font-semibold text-slate-700">Other reviewers ({otherReviews.length})</p>
              {otherReviews.map((rev) => (
                <div key={rev.id} className="p-2 rounded bg-white border border-slate-200 text-slate-800">
                  <div className="flex items-center justify-between font-semibold">
                    <span>{rev.reviewer_name || 'Admin'}</span>
                    <span className="uppercase">{rev.rating}</span>
                  </div>
                  {rev.description && <p className="mt-1 text-slate-700">{rev.description}</p>}
                  {rev.preferred_version && (
                    <p className="mt-1 text-slate-600 italic">Preferred: {rev.preferred_version}</p>
                  )}
                </div>
              ))}
            </div>
          )}
        </form>
      )}
    </div>
  );
};
