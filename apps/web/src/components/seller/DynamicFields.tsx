import React from 'react';
import { Info } from 'lucide-react';
import type { FormFieldSchema } from '../../services/api';

export interface DynamicFieldsProps {
  fields: FormFieldSchema[];
  values: Record<string, any>;
  onChange: (fieldKey: string, value: any) => void;
  title?: string;
  includeSystem?: boolean;
  bare?: boolean;
  dataTestId?: string;
}

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export const DynamicFields: React.FC<DynamicFieldsProps> = ({
  fields,
  values,
  onChange,
  title = 'Additional details',
  includeSystem = false,
  bare = false,
  dataTestId = 'dynamic-additional-details',
}) => {
  const visibleFields = (fields || []).filter(
    (f) => f.is_active !== false && (includeSystem ? true : !f.is_system)
  );
  if (visibleFields.length === 0) return null;

  const grid = (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4" data-testid={bare ? dataTestId : undefined}>
      {visibleFields.map((fld) => {
          const val = values?.[fld.field_key] ?? '';
          const activeOpts = (fld.options || []).filter((o) => o.is_active !== false);
          const isEmailInvalid =
            fld.field_type === 'email' &&
            typeof val === 'string' &&
            val.trim().length > 0 &&
            !EMAIL_RE.test(val.trim());

          return (
            <div key={fld.field_key} className="space-y-1.5">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor={`dyn-${fld.field_key}`}
                  className="text-xs font-semibold text-[#111111]"
                >
                  {fld.label}
                  {fld.is_required && <span className="text-rose-600 ml-0.5">*</span>}
                </label>
                {fld.tooltip && (
                  <span title={fld.tooltip} className="text-slate-400 hover:text-slate-600 cursor-help">
                    <Info size={13} />
                  </span>
                )}
              </div>

              {fld.field_type === 'select' ? (
                <select
                  id={`dyn-${fld.field_key}`}
                  value={String(val)}
                  onChange={(e) => onChange(fld.field_key, e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                >
                  <option value="">Select {fld.label}</option>
                  {activeOpts.map((opt) => (
                    <option key={opt.option_value || opt.option_label} value={opt.option_value || opt.option_label}>
                      {opt.option_label}
                    </option>
                  ))}
                </select>
              ) : fld.field_type === 'radio' ? (
                <div className="flex flex-wrap gap-3 pt-1">
                  {activeOpts.map((opt) => {
                    const oVal = opt.option_value || opt.option_label;
                    return (
                      <label key={oVal} className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer">
                        <input
                          type="radio"
                          name={`dyn-${fld.field_key}`}
                          value={oVal}
                          checked={val === oVal}
                          onChange={() => onChange(fld.field_key, oVal)}
                        />
                        {opt.option_label}
                      </label>
                    );
                  })}
                </div>
              ) : fld.field_type === 'multi_select' ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  {activeOpts.map((opt) => {
                    const oVal = opt.option_value || opt.option_label;
                    const arr: string[] = Array.isArray(val) ? val : [];
                    const checked = arr.includes(oVal);
                    return (
                      <label
                        key={oVal}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs cursor-pointer ${
                          checked
                            ? 'bg-emerald-50 border-emerald-600 text-emerald-900 font-semibold'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => {
                            const next = checked ? arr.filter((x) => x !== oVal) : [...arr, oVal];
                            onChange(fld.field_key, next);
                          }}
                        />
                        {opt.option_label}
                      </label>
                    );
                  })}
                </div>
              ) : fld.field_type === 'textarea' ? (
                <textarea
                  id={`dyn-${fld.field_key}`}
                  rows={2}
                  value={String(val)}
                  placeholder={fld.placeholder || ''}
                  onChange={(e) => onChange(fld.field_key, e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
              ) : (
                <input
                  id={`dyn-${fld.field_key}`}
                  type={
                    fld.field_type === 'number' || fld.field_type === 'area'
                      ? 'number'
                      : fld.field_type === 'email'
                      ? 'email'
                      : fld.field_type === 'date'
                      ? 'date'
                      : 'text'
                  }
                  value={String(val)}
                  placeholder={
                    fld.placeholder ||
                    (fld.field_type === 'image' ? 'Image URL' : fld.field_type === 'area' ? 'Area value' : '')
                  }
                  onChange={(e) => onChange(fld.field_key, e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                />
              )}

              {fld.help_text && (
                <p className="text-[11px] text-[#5c5c5c]">{fld.help_text}</p>
              )}
              {isEmailInvalid && (
                <p className="text-[11px] text-rose-600">Enter a valid email address.</p>
              )}
            </div>
          );
      })}
    </div>
  );

  if (bare) return grid;

  return (
    <div
      className="mt-6 p-5 rounded-xl border border-[#e5e5e5] bg-slate-50/70 space-y-4"
      data-testid={dataTestId}
    >
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-bold text-[#111111]">{title}</h3>
        <span className="text-[11px] text-[#5c5c5c]">Admin-configured fields</span>
      </div>
      {grid}
    </div>
  );
};
