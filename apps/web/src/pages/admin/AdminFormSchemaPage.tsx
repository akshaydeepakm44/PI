import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Search,
  GripVertical,
  Pencil,
  Trash2,
  Eye,
  UploadCloud,
  RotateCcw,
  Check,
  X,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import {
  formSchemaApi,
  FormFieldOptionSchema,
  FormFieldSchema,
  FormSectionSchema,
} from '../../services/api';

const FIELD_TYPE_CHIPS: Array<{ value: string; label: string }> = [
  { value: 'text', label: 'Text' },
  { value: 'email', label: 'Email' },
  { value: 'number', label: 'Num' },
  { value: 'area', label: 'Area' },
  { value: 'select', label: 'Select' },
  { value: 'date', label: 'Date' },
  { value: 'image', label: 'Image' },
  { value: 'radio', label: 'Radio' },
  { value: 'multi_select', label: 'Multi Select' },
];

const AI_ROLE_OPTIONS = [
  'none',
  'surroundings_claim',
  'commute_destination',
  'livability_input',
  'orientation',
  'pricing',
  'amenity',
];

const formatApiError = (e: any, fallback: string): string => {
  const detail = e?.response?.data?.detail;
  if (!detail) return fallback;
  if (typeof detail === 'string') return detail;
  if (Array.isArray(detail)) {
    return detail.map((d: any) => (typeof d === 'string' ? d : d?.msg || JSON.stringify(d))).filter(Boolean).join(' · ') || fallback;
  }
  if (typeof detail === 'object') return detail.message || detail.msg || fallback;
  return String(detail);
};

export const AdminFormSchemaPage: React.FC = () => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [publishedVersion, setPublishedVersion] = useState<number>(1);
  const [pendingChangesCount, setPendingChangesCount] = useState<number>(0);
  const [sections, setSections] = useState<FormSectionSchema[]>([]);
  const [versions, setVersions] = useState<Array<{ version_number: number; notes?: string; published_at?: string }>>([]);
  const [selectedSectionId, setSelectedSectionId] = useState<number | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Section create/edit
  const [newSectionTitle, setNewSectionTitle] = useState('');
  const [newSectionGroup, setNewSectionGroup] = useState('project_info_1');
  const [showNewSectionModal, setShowNewSectionModal] = useState(false);

  // Field editor modal
  const [editingField, setEditingField] = useState<Partial<FormFieldSchema> | null>(null);
  const [isCreatingField, setIsCreatingField] = useState(false);
  const [fieldOptions, setFieldOptions] = useState<FormFieldOptionSchema[]>([]);
  const [savingField, setSavingField] = useState(false);

  // Diff & Publish modal
  const [diffData, setDiffData] = useState<any | null>(null);
  const [publishNotes, setPublishNotes] = useState('');
  const [publishing, setPublishing] = useState(false);

  // Drag state
  const [dragFieldId, setDragFieldId] = useState<number | null>(null);

  const loadDraft = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await formSchemaApi.getDraft();
      setPublishedVersion(data.published_version || 1);
      setPendingChangesCount(typeof data.pending_changes_count === 'number' ? data.pending_changes_count : 0);
      setSections(data.sections || []);
      setVersions(data.versions || []);
      if (!selectedSectionId && data.sections?.length > 0) {
        setSelectedSectionId(data.sections[0].id);
      }
    } catch (e: any) {
      setError(formatApiError(e, 'Failed to load form schema'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDraft();
  }, []);

  const selectedSection = useMemo(
    () => sections.find((s) => s.id === selectedSectionId) || sections[0] || null,
    [sections, selectedSectionId]
  );

  const filteredFields = useMemo(() => {
    if (!selectedSection) return [];
    const q = searchQuery.trim().toLowerCase();
    return selectedSection.fields.filter((f) => {
      if (statusFilter === 'active' && !f.is_active) return false;
      if (statusFilter === 'inactive' && f.is_active) return false;
      if (!q) return true;
      return (
        f.label.toLowerCase().includes(q) ||
        f.field_key.toLowerCase().includes(q) ||
        f.field_type.toLowerCase().includes(q)
      );
    });
  }, [selectedSection, searchQuery, statusFilter]);

  const handleToggleSection = async (sec: FormSectionSchema) => {
    try {
      await formSchemaApi.updateSection(sec.id, { is_active: !sec.is_active });
      setNotice(`Section "${sec.title}" ${sec.is_active ? 'disabled' : 'enabled'}.`);
      await loadDraft();
    } catch (e: any) {
      setError(formatApiError(e, 'Failed to update section'));
    }
  };

  const handleCreateSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSectionTitle.trim()) return;
    try {
      const created = await formSchemaApi.createSection({
        title: newSectionTitle.trim(),
        group_name: newSectionGroup,
      });
      setNewSectionTitle('');
      setShowNewSectionModal(false);
      setNotice(`Created section "${created.title}".`);
      await loadDraft();
      setSelectedSectionId(created.id);
    } catch (e: any) {
      setError(formatApiError(e, 'Failed to create section'));
    }
  };

  const openCreateField = () => {
    if (!selectedSection) return;
    setIsCreatingField(true);
    setEditingField({
      section_id: selectedSection.id,
      label: '',
      field_type: 'text',
      tooltip: '',
      help_text: '',
      placeholder: '',
      is_required: false,
      visible_to_buyers: true,
      is_active: true,
      ai_role_tag: 'none',
    });
    setFieldOptions([{ option_label: 'Option 1', option_value: 'option_1', is_active: true }]);
  };

  const openEditField = (fld: FormFieldSchema) => {
    setIsCreatingField(false);
    setEditingField({ ...fld });
    setFieldOptions(
      Array.isArray(fld.options) && fld.options.length > 0
        ? fld.options.map((o) => ({ ...o }))
        : []
    );
  };

  const handleSaveField = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingField || !editingField.label?.trim()) return;
    setSavingField(true);
    setError(null);
    try {
      const needsOptions = ['select', 'radio', 'multi_select'].includes(editingField.field_type || 'text');
      const cleanedOptions = needsOptions
        ? fieldOptions
            .filter((o) => o.option_label.trim())
            .map((o) => ({
              option_label: o.option_label.trim(),
              option_value: o.option_value?.trim() || undefined,
              is_active: o.is_active !== false,
            }))
        : undefined;

      if (isCreatingField) {
        await formSchemaApi.createField({
          section_id: editingField.section_id,
          label: editingField.label.trim(),
          field_type: editingField.field_type || 'text',
          tooltip: editingField.tooltip || undefined,
          help_text: editingField.help_text || undefined,
          placeholder: editingField.placeholder || undefined,
          is_required: Boolean(editingField.is_required),
          visible_to_buyers: editingField.visible_to_buyers !== false,
          ai_role_tag: editingField.ai_role_tag || 'none',
          options: cleanedOptions,
        });
        setNotice(`Added field "${editingField.label.trim()}" to draft.`);
      } else if (editingField.id) {
        await formSchemaApi.updateField(editingField.id, {
          label: editingField.label.trim(),
          field_type: editingField.is_system ? undefined : editingField.field_type,
          tooltip: editingField.tooltip ?? '',
          help_text: editingField.help_text ?? '',
          placeholder: editingField.placeholder ?? '',
          is_required: Boolean(editingField.is_required),
          visible_to_buyers: editingField.visible_to_buyers !== false,
          is_active: editingField.is_active !== false,
          ai_role_tag: editingField.ai_role_tag || 'none',
          options: cleanedOptions,
        });
        setNotice(`Updated field "${editingField.label.trim()}".`);
      }
      setEditingField(null);
      await loadDraft();
    } catch (e: any) {
      setError(formatApiError(e, 'Failed to save field'));
    } finally {
      setSavingField(false);
    }
  };

  const handleToggleField = async (fld: FormFieldSchema) => {
    try {
      await formSchemaApi.updateField(fld.id, { is_active: !fld.is_active });
      setNotice(`Field "${fld.label}" ${fld.is_active ? 'deactivated' : 'activated'}.`);
      await loadDraft();
    } catch (e: any) {
      setError(formatApiError(e, 'Failed to toggle field'));
    }
  };

  const handleSoftDeleteField = async (fld: FormFieldSchema) => {
    try {
      const res = await formSchemaApi.softDeleteField(fld.id);
      setNotice(
        res?.deleted
          ? `Field "${fld.label}" permanently deleted.`
          : `Field "${fld.label}" deactivated (stored data preserved).`
      );
      await loadDraft();
    } catch (e: any) {
      setError(formatApiError(e, 'Failed to delete field'));
    }
  };

  const handleMoveField = async (fld: FormFieldSchema, direction: -1 | 1) => {
    if (!selectedSection) return;
    const ids = selectedSection.fields.map((f) => f.id);
    const idx = ids.indexOf(fld.id);
    const nextIdx = idx + direction;
    if (idx < 0 || nextIdx < 0 || nextIdx >= ids.length) return;
    const copy = [...ids];
    [copy[idx], copy[nextIdx]] = [copy[nextIdx], copy[idx]];
    try {
      await formSchemaApi.reorderFields(selectedSection.id, copy);
      await loadDraft();
    } catch (e: any) {
      setError(formatApiError(e, 'Failed to reorder fields'));
    }
  };

  const handleDropField = async (targetFieldId: number) => {
    if (!selectedSection || dragFieldId == null || dragFieldId === targetFieldId) return;
    const ids = selectedSection.fields.map((f) => f.id);
    const fromIdx = ids.indexOf(dragFieldId);
    const toIdx = ids.indexOf(targetFieldId);
    if (fromIdx < 0 || toIdx < 0) return;
    const copy = [...ids];
    const [moved] = copy.splice(fromIdx, 1);
    copy.splice(toIdx, 0, moved);
    setDragFieldId(null);
    try {
      await formSchemaApi.reorderFields(selectedSection.id, copy);
      await loadDraft();
    } catch (e: any) {
      setError(formatApiError(e, 'Failed to reorder fields'));
    }
  };

  const handleOpenDiff = async () => {
    try {
      const diff = await formSchemaApi.getDiff();
      setDiffData(diff);
    } catch (e: any) {
      setError(formatApiError(e, 'Failed to load diff'));
    }
  };

  const handlePublish = async () => {
    setPublishing(true);
    try {
      const res = await formSchemaApi.publish(publishNotes || undefined);
      setDiffData(null);
      setPublishNotes('');
      setNotice(`Published form schema v${res.version}.`);
      await loadDraft();
    } catch (e: any) {
      setError(formatApiError(e, 'Publish failed'));
    } finally {
      setPublishing(false);
    }
  };

  const handleRollback = async (verNum: number) => {
    try {
      const res = await formSchemaApi.rollback(verNum);
      setNotice(`Restored version ${verNum} as new version ${res.version}.`);
      await loadDraft();
    } catch (e: any) {
      setError(formatApiError(e, 'Rollback failed'));
    }
  };

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">Master Data</p>
          <h1 className="text-2xl font-bold text-slate-900">Builder Form Schema &amp; Fields</h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Active published version: <strong>v{publishedVersion}</strong> · Draft edits apply to builders after publishing.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleOpenDiff}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Eye size={14} /> Preview Diff &amp; Publish
          </button>
          <button
            type="button"
            onClick={() => setShowNewSectionModal(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
          >
            <Plus size={14} /> New Section
          </button>
        </div>
      </div>

      {pendingChangesCount > 0 && (
        <div
          role="status"
          className="p-3 rounded-xl bg-amber-50 border border-amber-300 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-3"
        >
          <span>
            <strong>Draft changes not live</strong> — {pendingChangesCount} pending change{pendingChangesCount === 1 ? '' : 's'}. Publish to apply to builders and buyers.
          </span>
          <button
            type="button"
            onClick={handleOpenDiff}
            className="px-3 py-1.5 rounded-lg bg-amber-700 text-white font-semibold hover:bg-amber-800"
          >
            Publish to apply
          </button>
        </div>
      )}
      {error && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)}><X size={14} /></button>
        </div>
      )}
      {notice && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center justify-between gap-3">
          <span>
            {notice}
            {pendingChangesCount > 0 && (
              <> <strong>Click &ldquo;Preview Diff &amp; Publish&rdquo;</strong> to make draft edits live for builders and buyers.</>
            )}
          </span>
          <button type="button" onClick={() => setNotice(null)}><X size={14} /></button>
        </div>
      )}

      {loading ? (
        <div className="p-10 text-center text-sm text-slate-500 bg-white rounded-2xl border border-slate-200">
          Loading form schema...
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Panel: Sections List */}
          <aside className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 p-4 space-y-2 h-fit">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 px-1 mb-2">
              Sections ({sections.length})
            </h2>
            <div className="space-y-1.5">
              {sections.map((sec) => {
                const selected = selectedSection?.id === sec.id;
                return (
                  <div
                    key={sec.id}
                    className={`flex items-center justify-between gap-2 p-2.5 rounded-xl border transition-colors cursor-pointer ${
                      selected
                        ? 'border-emerald-600 bg-emerald-50/70'
                        : 'border-slate-200 hover:bg-slate-50'
                    }`}
                    onClick={() => setSelectedSectionId(sec.id)}
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-semibold text-slate-900 truncate">{sec.title}</span>
                        {sec.is_system && (
                          <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-600">
                            System
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-slate-500">
                        {sec.fields.filter((f) => f.is_active).length} active fields
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleToggleSection(sec);
                      }}
                      className={`px-2 py-1 rounded-full text-[10px] font-semibold ${
                        sec.is_active
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-slate-200 text-slate-600'
                      }`}
                    >
                      {sec.is_active ? 'On' : 'Off'}
                    </button>
                  </div>
                );
              })}
            </div>
          </aside>

          {/* Right Panel: Fields Table */}
          <div className="lg:col-span-8 space-y-4">
            {selectedSection && (
              <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">{selectedSection.title}</h2>
                    <p className="text-xs text-slate-500">
                      Key: <code className="bg-slate-100 px-1.5 py-0.5 rounded">{selectedSection.section_key}</code>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={openCreateField}
                    data-testid="add-field-btn"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800"
                  >
                    <Plus size={14} /> Add Field
                  </button>
                </div>

                {/* Search & Filter Bar */}
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative flex-1 min-w-[200px]">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Search fields by label, key, or type..."
                      className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-lg focus:outline-none focus:border-emerald-600"
                    />
                  </div>
                  {(['all', 'active', 'inactive'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setStatusFilter(st)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border capitalize ${
                        statusFilter === st
                          ? 'bg-emerald-700 text-white border-emerald-700'
                          : 'bg-white text-slate-600 border-slate-200'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>

                {/* Fields Table */}
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500 uppercase text-[10px]">
                        <th className="py-2 pr-2">Order</th>
                        <th className="py-2 pr-3">Label / Key</th>
                        <th className="py-2 pr-3">Type</th>
                        <th className="py-2 pr-3">AI Tag</th>
                        <th className="py-2 pr-3">Buyers</th>
                        <th className="py-2 pr-3">Status</th>
                        <th className="py-2 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredFields.map((fld) => (
                        <tr
                          key={fld.id}
                          draggable
                          onDragStart={() => setDragFieldId(fld.id)}
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => handleDropField(fld.id)}
                          className="border-b border-slate-100 hover:bg-slate-50/70"
                        >
                          <td className="py-2.5 pr-2">
                            <div className="flex items-center gap-1 text-slate-400">
                              <GripVertical size={14} className="cursor-grab" />
                              <button type="button" onClick={() => handleMoveField(fld, -1)} aria-label="Move up">
                                <ArrowUp size={12} />
                              </button>
                              <button type="button" onClick={() => handleMoveField(fld, 1)} aria-label="Move down">
                                <ArrowDown size={12} />
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 pr-3">
                            <div className="font-semibold text-slate-900 flex items-center gap-1.5 flex-wrap">
                              <span>{fld.label}</span>
                              {fld.is_required && (
                                <span className="text-rose-600" title="Required to publish">*</span>
                              )}
                              {fld.is_system && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 text-[10px] font-semibold text-slate-600">
                                  System
                                </span>
                              )}
                              {fld.is_required && (
                                <span className="px-1.5 py-0.5 rounded bg-rose-50 text-[10px] font-semibold text-rose-700">
                                  Required
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-500 font-mono">{fld.field_key}</div>
                            {Array.isArray((fld as any).validation?.sub_fields) && (
                              <div className="mt-1 text-[10px] text-slate-500">
                                Sub-fields: {((fld as any).validation.sub_fields as Array<{ label: string; required?: boolean }>)
                                  .map((sf) => `${sf.label}${sf.required ? ' *' : ''}`)
                                  .join(', ')}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pr-3">
                            <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-medium">
                              {fld.field_type}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3 text-slate-600">{fld.ai_role_tag}</td>
                          <td className="py-2.5 pr-3">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                fld.visible_to_buyers !== false
                                  ? 'bg-sky-100 text-sky-800'
                                  : 'bg-slate-100 text-slate-500'
                              }`}
                            >
                              {fld.visible_to_buyers !== false ? 'Visible' : 'Hidden'}
                            </span>
                          </td>
                          <td className="py-2.5 pr-3">
                            <button
                              type="button"
                              onClick={() => handleToggleField(fld)}
                              className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${
                                fld.is_active
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-200 text-slate-600'
                              }`}
                            >
                              {fld.is_active ? 'Active' : 'Inactive'}
                            </button>
                          </td>
                          <td className="py-2.5 text-right space-x-1">
                            <button
                              type="button"
                              onClick={() => openEditField(fld)}
                              className="p-1.5 text-slate-600 hover:text-emerald-700 rounded hover:bg-emerald-50"
                              aria-label={`Edit ${fld.label}`}
                            >
                              <Pencil size={13} />
                            </button>
                            {fld.is_system ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => handleToggleField(fld)}
                                  className="px-2 py-1 text-[10px] font-semibold rounded border border-slate-200 text-slate-700 hover:bg-slate-100"
                                  aria-label={`${fld.is_active ? 'Deactivate' : 'Activate'} ${fld.label}`}
                                  title="System field: cannot be permanently deleted; deactivate to hide while preserving stored data."
                                >
                                  {fld.is_active ? 'Deactivate' : 'Activate'}
                                </button>
                                <span
                                  title="Delete unavailable for system fields (core builder data depends on this key). Use Deactivate instead."
                                  className="inline-flex items-center p-1.5 text-slate-300 cursor-not-allowed"
                                  aria-label={`Delete unavailable for ${fld.label}`}
                                >
                                  <Trash2 size={13} />
                                </span>
                              </>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleSoftDeleteField(fld)}
                                className="p-1.5 text-slate-600 hover:text-rose-700 rounded hover:bg-rose-50"
                                aria-label={`Delete ${fld.label}`}
                                title="Delete permanently (if unused) or deactivate (if stored property data exists)"
                              >
                                <Trash2 size={13} />
                              </button>
                            )}
                          </td>
                        </tr>
                      ))}
                      {filteredFields.length === 0 && (
                        <tr>
                          <td colSpan={7} className="py-6 text-center text-slate-400">
                            No fields match this filter.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* Version History */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Published Schema Versions
              </h3>
              <div className="space-y-1.5">
                {versions.slice(0, 5).map((v) => (
                  <div key={v.version_number} className="flex items-center justify-between text-xs py-1.5 border-b border-slate-100 last:border-b-0">
                    <div>
                      <strong>v{v.version_number}</strong>
                      <span className="text-slate-500 ml-2">{v.notes || 'Published'}</span>
                    </div>
                    {v.version_number !== publishedVersion && (
                      <button
                        type="button"
                        onClick={() => handleRollback(v.version_number)}
                        title="Restores this version as a new published version so version history remains auditable."
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 hover:bg-slate-50 text-[11px] font-medium"
                      >
                        <RotateCcw size={11} /> Rollback
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* New Section Modal */}
      {showNewSectionModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleCreateSection} className="bg-white rounded-2xl w-full max-w-md p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">Create Form Section</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Section Title</label>
              <input
                type="text"
                required
                value={newSectionTitle}
                onChange={(e) => setNewSectionTitle(e.target.value)}
                placeholder="e.g. Vaastu & Orientation"
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Sidebar Group</label>
              <select
                value={newSectionGroup}
                onChange={(e) => setNewSectionGroup(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
              >
                <option value="project_info_1">Project Info 1</option>
                <option value="project_info_2">Project Info 2</option>
                <option value="unit_level_info">Unit Level Info</option>
              </select>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowNewSectionModal(false)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold">
                Cancel
              </button>
              <button type="submit" className="px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold">
                Create Section
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Field Editor Modal */}
      {editingField && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <form onSubmit={handleSaveField} className="bg-white rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-bold text-slate-900">
                {isCreatingField ? 'Add Form Field' : `Edit Field · ${editingField.field_key}`}
              </h3>
              <button type="button" onClick={() => setEditingField(null)} className="p-1 text-slate-400 hover:text-slate-700">
                <X size={18} />
              </button>
            </div>

            {!editingField.is_system && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Field Type</label>
                <div className="flex flex-wrap gap-1.5">
                  {FIELD_TYPE_CHIPS.map((chip) => {
                    const active = editingField.field_type === chip.value;
                    return (
                      <button
                        key={chip.value}
                        type="button"
                        onClick={() => setEditingField({ ...editingField, field_type: chip.value })}
                        className={`px-3 py-1.5 rounded-lg border text-xs font-semibold ${
                          active
                            ? 'bg-emerald-700 text-white border-emerald-700'
                            : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        {chip.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Label *</label>
                <input
                  type="text"
                  required
                  value={editingField.label || ''}
                  onChange={(e) => setEditingField({ ...editingField, label: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">AI Role Tag</label>
                <select
                  value={editingField.ai_role_tag || 'none'}
                  onChange={(e) => setEditingField({ ...editingField, ai_role_tag: e.target.value })}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                >
                  {AI_ROLE_OPTIONS.map((tag) => (
                    <option key={tag} value={tag}>{tag}</option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tooltip</label>
                <input
                  type="text"
                  value={editingField.tooltip || ''}
                  onChange={(e) => setEditingField({ ...editingField, tooltip: e.target.value })}
                  placeholder="Short hover tip"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Info / Help Text</label>
                <input
                  type="text"
                  value={editingField.help_text || ''}
                  onChange={(e) => setEditingField({ ...editingField, help_text: e.target.value })}
                  placeholder="Guidance shown below input"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-4 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(editingField.is_required)}
                  onChange={(e) => setEditingField({ ...editingField, is_required: e.target.checked })}
                />
                Required to publish
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingField.visible_to_buyers !== false}
                  onChange={(e) => setEditingField({ ...editingField, visible_to_buyers: e.target.checked })}
                />
                Visible to buyers
              </label>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={editingField.is_active !== false}
                  onChange={(e) => setEditingField({ ...editingField, is_active: e.target.checked })}
                />
                Active (shown in builder)
              </label>
            </div>

            {['select', 'radio', 'multi_select'].includes(editingField.field_type || '') && (
              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">Options</span>
                  <button
                    type="button"
                    onClick={() =>
                      setFieldOptions([...fieldOptions, { option_label: '', option_value: '', is_active: true }])
                    }
                    className="text-xs font-semibold text-emerald-700 hover:underline"
                  >
                    + Add Option
                  </button>
                </div>
                <div className="space-y-1.5">
                  {fieldOptions.map((opt, idx) => (
                    <div key={idx} className="flex items-center gap-2">
                      <input
                        type="text"
                        value={opt.option_label}
                        onChange={(e) => {
                          const next = [...fieldOptions];
                          next[idx] = { ...next[idx], option_label: e.target.value };
                          setFieldOptions(next);
                        }}
                        placeholder={`Option ${idx + 1}`}
                        className="flex-1 px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                      />
                      <button
                        type="button"
                        onClick={() => setFieldOptions(fieldOptions.filter((_, i) => i !== idx))}
                        className="p-1 text-slate-400 hover:text-rose-600"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingField(null)}
                className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingField}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50"
              >
                <Check size={14} /> {savingField ? 'Saving...' : isCreatingField ? 'Create' : 'Update'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Diff & Publish Modal */}
      {diffData && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg p-6 space-y-4 shadow-xl">
            <h3 className="text-lg font-bold text-slate-900">Schema Changes &amp; Publish</h3>
            {!diffData.has_changes ? (
              <p className="text-xs text-slate-600">Draft matches published v{diffData.published_version} with no pending changes.</p>
            ) : (
              <div className="text-xs space-y-2 bg-slate-50 p-3 rounded-xl border border-slate-200 max-h-60 overflow-y-auto">
                {diffData.added_sections?.length > 0 && (
                  <p><strong>Added sections:</strong> {diffData.added_sections.join(', ')}</p>
                )}
                {diffData.added_fields?.length > 0 && (
                  <p><strong>Added fields:</strong> {diffData.added_fields.map((f: any) => f.label).join(', ')}</p>
                )}
                {diffData.deactivated_fields?.length > 0 && (
                  <p><strong>Deactivated fields:</strong> {diffData.deactivated_fields.map((f: any) => f.label).join(', ')}</p>
                )}
                {diffData.modified_fields?.length > 0 && (
                  <p><strong>Modified fields:</strong> {diffData.modified_fields.map((f: any) => `${f.label} (${f.changed.join('/')})`).join(', ')}</p>
                )}
              </div>
            )}
            {diffData.has_changes && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Release Notes (optional)</label>
                <input
                  type="text"
                  value={publishNotes}
                  onChange={(e) => setPublishNotes(e.target.value)}
                  placeholder="e.g. Added Vaastu & Water Source fields"
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>
            )}
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDiffData(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold">
                {diffData.has_changes ? 'Cancel' : 'Close'}
              </button>
              <button
                type="button"
                disabled={publishing || !diffData.has_changes}
                onClick={handlePublish}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <UploadCloud size={14} /> {publishing ? 'Publishing...' : 'Publish New Version'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
