import React from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, CheckCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { notificationsApi } from '../../services/api';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Badge } from '../../components/common/Badge';

export const NotificationsPage: React.FC<{ title?: string }> = ({ title = 'Notifications' }) => {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const { data, isLoading } = useQuery({
    queryKey: ['notifications-page'],
    queryFn: () => notificationsApi.list(100),
  });

  if (isLoading) return <LoadingSpinner message="Loading notifications..." />;

  const items = data?.items || [];

  const handleMarkAll = async () => {
    await notificationsApi.markAllRead();
    queryClient.invalidateQueries({ queryKey: ['notifications-page'] });
  };

  const handleClick = async (n: any) => {
    if (!n.is_read) {
      await notificationsApi.markRead(n.id);
      queryClient.invalidateQueries({ queryKey: ['notifications-page'] });
    }
    if (n.link_path) navigate(n.link_path);
  };

  return (
    <div className="max-w-[1184px] mx-auto px-6 sm:px-10 py-8 space-y-5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <Bell className="w-5 h-5 text-[#111111]" />
          <h1 className="text-2xl font-heading font-normal text-[#111111]">{title}</h1>
        </div>
        {items.some((i: any) => !i.is_read) && (
          <button
            type="button"
            onClick={handleMarkAll}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold"
          >
            <CheckCheck className="w-4 h-4" />
            <span>Mark all read</span>
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-500">
          No notifications yet.
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-slate-200 divide-y divide-slate-100">
          {items.map((n: any) => (
            <button
              key={n.id}
              type="button"
              onClick={() => handleClick(n)}
              className={`w-full text-left p-4 hover:bg-slate-50 transition-colors ${n.is_read ? '' : 'bg-emerald-50/40'}`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-900">{n.title}</span>
                <div className="flex items-center gap-2">
                  {!n.is_read && <Badge variant="info">Unread</Badge>}
                  <span className="text-[11px] text-slate-400">
                    {n.created_at ? new Date(n.created_at).toLocaleString() : ''}
                  </span>
                </div>
              </div>
              <p className="text-xs text-slate-600 mt-1">{n.message}</p>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
