import React, { useRef, useState } from 'react';
import { Upload, Trash2, ArrowUp, ArrowDown, Star, Image as ImageIcon, FileText, RefreshCw } from 'lucide-react';
import schema from '../../config/builderSchema.json';
import { uploadApi } from '../../services/api';
import { AuthorizedImage } from './AuthorizedImage';

export interface MediaItem {
  url: string;
  thumb_url?: string;
  medium_url?: string;
  filename?: string;
  caption?: string;
  alt?: string;
  is_cover?: boolean;
  category?: string;
  warning?: string | null;
}

interface MediaUploaderProps {
  label: string;
  accept?: 'image' | 'pdf';
  multiple?: boolean;
  items: MediaItem[];
  onChange: (items: MediaItem[]) => void;
  emptyText?: string;
  maxItems?: number;
  allowCover?: boolean;
}

export const MediaUploader: React.FC<MediaUploaderProps> = ({
  label,
  accept = 'image',
  multiple = false,
  items,
  onChange,
  emptyText,
  maxItems = 15,
  allowCover = false,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [warningMsg, setWarningMsg] = useState<string | null>(null);
  const replaceIdxRef = useRef<number | null>(null);
  const latestItemsRef = useRef<MediaItem[]>(items);
  latestItemsRef.current = items;

  const maxBytes = accept === 'pdf' ? schema.uploads.max_doc_bytes : schema.uploads.max_image_bytes;
  const allowedExts = accept === 'pdf' ? schema.uploads.allowed_doc_exts : schema.uploads.allowed_image_exts;

  const validateFile = (file: File): string | null => {
    const ext = '.' + (file.name.split('.').pop() || '').toLowerCase();
    if (!allowedExts.includes(ext)) {
      return accept === 'pdf'
        ? 'Unsupported file type. Please upload a PDF file.'
        : 'Unsupported image format. Please upload a JPG, PNG, or WEBP file.';
    }
    if (file.size > maxBytes) {
      return `File "${file.name}" exceeds the ${Math.round(maxBytes / (1024 * 1024))} MB limit.`;
    }
    return null;
  };

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMsg(null);
    setWarningMsg(null);

    const files = Array.from(fileList);
    if (!multiple && files.length > 1) {
      files.splice(1);
    }

    for (const f of files) {
      const err = validateFile(f);
      if (err) {
        setErrorMsg(err);
        return;
      }
    }

    setUploading(true);
    setProgress(15);
    try {
      const uploadedItems: MediaItem[] = [];
      for (let i = 0; i < files.length; i++) {
        const f = files[i];
        const res: any = accept === 'pdf' ? await uploadApi.uploadDocument(f) : await uploadApi.uploadPhoto(f);
        if (res.warning) {
          setWarningMsg(res.warning);
        }
        uploadedItems.push({
          url: res.url,
          thumb_url: res.thumb_url,
          medium_url: res.medium_url,
          filename: res.filename || f.name,
          caption: '',
          alt: f.name.replace(/\.[^.]+$/, ''),
          is_cover: false,
          warning: res.warning || null,
        });
        setProgress(Math.round(((i + 1) / files.length) * 100));
      }

      const currentItems = latestItemsRef.current;
      const replaceIdx = replaceIdxRef.current;
      replaceIdxRef.current = null;
      if (replaceIdx !== null && currentItems[replaceIdx]) {
        try {
          await uploadApi.deleteFile(currentItems[replaceIdx].url);
        } catch {
          // Non-blocking cleanup
        }
        const next = [...currentItems];
        next[replaceIdx] = { ...uploadedItems[0], is_cover: currentItems[replaceIdx].is_cover };
        onChange(next);
      } else if (!multiple) {
        onChange([uploadedItems[0]]);
      } else {
        const combined = [...currentItems, ...uploadedItems].slice(0, maxItems);
        if (allowCover && combined.length > 0 && !combined.some((m) => m.is_cover)) {
          combined[0].is_cover = true;
        }
        onChange(combined);
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Upload failed. Please check the file and try again.');
    } finally {
      setUploading(false);
      setProgress(0);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const handleDelete = async (idx: number) => {
    const target = items[idx];
    if (!target) return;
    try {
      await uploadApi.deleteFile(target.url);
    } catch {
      // Non-blocking
    }
    const next = items.filter((_, i) => i !== idx);
    if (allowCover && next.length > 0 && !next.some((m) => m.is_cover)) {
      next[0].is_cover = true;
    }
    onChange(next);
  };

  const moveItem = (idx: number, dir: -1 | 1) => {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= items.length) return;
    const next = [...items];
    const tmp = next[idx];
    next[idx] = next[targetIdx];
    next[targetIdx] = tmp;
    onChange(next);
  };

  const setCover = (idx: number) => {
    onChange(items.map((m, i) => ({ ...m, is_cover: i === idx })));
  };

  const updateMeta = (idx: number, patch: Partial<MediaItem>) => {
    onChange(items.map((m, i) => (i === idx ? { ...m, ...patch } : m)));
  };

  return (
    <div className="space-y-2.5" data-testid={`uploader-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-[#333]">{label}</span>
        {multiple && <span className="text-[11px] text-slate-500">{items.length}/{maxItems}</span>}
      </div>

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        onClick={() => { replaceIdxRef.current = null; inputRef.current?.click(); }}
        className={`border-2 border-dashed rounded-xl p-4 text-center cursor-pointer transition-colors ${
          dragging ? 'border-blue-500 bg-blue-50/40' : 'border-[#ddd] bg-[#fcfcfc] hover:border-slate-400'
        }`}
      >
        <input
          ref={inputRef}
          type="file"
          accept={accept === 'pdf' ? 'application/pdf,.pdf' : 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp'}
          multiple={multiple}
          onChange={(e) => handleFiles(e.target.files)}
          className="hidden"
          aria-label={label}
        />
        <Upload size={20} className="mx-auto text-slate-400 mb-1.5" />
        <p className="text-xs font-medium text-slate-700">
          {emptyText || (accept === 'pdf' ? 'Upload a PDF (drag & drop or browse)' : 'Upload a photo (drag & drop or browse)')}
        </p>
        <p className="text-[10px] text-slate-500 mt-0.5">
          {accept === 'pdf' ? `PDF up to ${Math.round(maxBytes / (1024 * 1024))} MB` : `JPG, PNG, WEBP up to ${Math.round(maxBytes / (1024 * 1024))} MB`}
        </p>
      </div>

      {uploading && (
        <div className="w-full bg-slate-200 rounded-full h-1.5 overflow-hidden">
          <div className="bg-blue-600 h-1.5 transition-all" style={{ width: `${progress}%` }} />
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="p-2 rounded-lg bg-red-50 border border-red-200 text-xs text-red-800">
          {errorMsg}
        </div>
      )}

      {warningMsg && (
        <div role="status" className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
          {warningMsg}
        </div>
      )}

      {items.length > 0 && (
        <div className="space-y-2">
          {items.map((item, idx) => (
            <div key={`${item.url}-${idx}`} className="p-2.5 rounded-lg border border-[#e5e5e5] bg-white flex flex-col sm:flex-row gap-3 items-start sm:items-center">
              {accept === 'image' ? (
                <AuthorizedImage
                  src={item.thumb_url || item.url}
                  alt={item.alt || item.caption || item.filename || 'Uploaded photo'}
                  className="w-20 h-16 object-cover rounded border border-[#eee] shrink-0"
                />
              ) : (
                <div className="w-12 h-12 rounded bg-slate-100 flex items-center justify-center shrink-0 text-slate-600">
                  <FileText size={20} />
                </div>
              )}

              <div className="flex-1 min-w-0 space-y-1.5 w-full">
                <div className="text-xs font-medium text-slate-800 truncate flex items-center gap-1.5">
                  {accept === 'image' ? <ImageIcon size={12} /> : <FileText size={12} />}
                  <span>{item.filename || item.url}</span>
                  {item.is_cover && (
                    <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                      Cover
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={item.caption || ''}
                    onChange={(e) => updateMeta(idx, { caption: e.target.value })}
                    placeholder="Caption (optional)"
                    className="w-full px-2 py-1 rounded border border-[#ddd] text-[11px]"
                  />
                  {accept === 'image' && (
                    <input
                      type="text"
                      value={item.alt || ''}
                      onChange={(e) => updateMeta(idx, { alt: e.target.value })}
                      placeholder="Alt text"
                      className="w-full px-2 py-1 rounded border border-[#ddd] text-[11px]"
                    />
                  )}
                </div>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {allowCover && !item.is_cover && (
                  <button
                    type="button"
                    title="Set as cover"
                    onClick={() => setCover(idx)}
                    className="p-1.5 rounded border border-[#ddd] text-amber-600 hover:bg-amber-50 cursor-pointer"
                  >
                    <Star size={13} />
                  </button>
                )}
                <button
                  type="button"
                  title="Replace"
                  onClick={() => { replaceIdxRef.current = idx; inputRef.current?.click(); }}
                  className="p-1.5 rounded border border-[#ddd] text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  <RefreshCw size={13} />
                </button>
                {multiple && (
                  <>
                    <button type="button" title="Move up" onClick={() => moveItem(idx, -1)} className="p-1.5 rounded border border-[#ddd] text-slate-600 hover:bg-slate-50 cursor-pointer">
                      <ArrowUp size={13} />
                    </button>
                    <button type="button" title="Move down" onClick={() => moveItem(idx, 1)} className="p-1.5 rounded border border-[#ddd] text-slate-600 hover:bg-slate-50 cursor-pointer">
                      <ArrowDown size={13} />
                    </button>
                  </>
                )}
                <button
                  type="button"
                  title="Delete"
                  onClick={() => handleDelete(idx)}
                  className="p-1.5 rounded border border-red-200 text-red-600 hover:bg-red-50 cursor-pointer"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
