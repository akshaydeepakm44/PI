import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileText, ExternalLink } from 'lucide-react';
import { builderApi } from '../../services/api';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Badge } from '../../components/common/Badge';

export const BuilderDocumentsPage: React.FC = () => {
  const { data: props = [], isLoading: pLoading } = useQuery({
    queryKey: ['builder-properties'],
    queryFn: () => builderApi.getProperties(),
  });
  const { data: appData, isLoading: aLoading } = useQuery({
    queryKey: ['builder-application-status'],
    queryFn: () => builderApi.getApplicationStatus(),
  });

  if (pLoading || aLoading) return <LoadingSpinner message="Loading documents..." />;

  const appDocs = appData?.application?.documents || [];

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-slate-900">Builder Documents</h1>

      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
        <h2 className="text-base font-bold text-slate-900">Company Onboarding Documents</h2>
        {appDocs.length === 0 ? (
          <p className="text-sm text-slate-500">No company onboarding documents attached.</p>
        ) : (
          <div className="divide-y divide-slate-100">
            {appDocs.map((d: any, idx: number) => (
              <div key={idx} className="py-2.5 flex items-center justify-between text-sm">
                <span className="flex items-center gap-2 font-medium text-slate-800">
                  <FileText className="w-4 h-4 text-slate-500" /> {d.name}
                </span>
                {d.url && (
                  <a href={d.url} target="_blank" rel="noreferrer" className="text-xs font-semibold text-emerald-800 inline-flex items-center gap-1 hover:underline">
                    Open <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <h2 className="text-base font-bold text-slate-900">Property Listing Documents</h2>
        {props.every((p) => !p.documents || p.documents.length === 0) ? (
          <p className="text-sm text-slate-500">No property PDFs uploaded yet.</p>
        ) : (
          <div className="space-y-4">
            {props
              .filter((p) => p.documents && p.documents.length > 0)
              .map((p) => (
                <div key={p.id} className="border border-slate-200 rounded-lg p-4 space-y-2">
                  <p className="text-sm font-bold text-slate-900">{p.name}</p>
                  <div className="divide-y divide-slate-100">
                    {p.documents.map((doc, i) => (
                      <div key={i} className="py-2 flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800">{doc.name}</span>
                        <div className="flex items-center gap-3">
                          <Badge variant={doc.tag === 'ok' ? 'ok' : doc.tag === 'warn' ? 'warn' : 'info'}>
                            {doc.tag || 'info'}
                          </Badge>
                          <a href={doc.url} target="_blank" rel="noreferrer" className="text-emerald-800 font-semibold hover:underline">
                            Open
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>
    </div>
  );
};
