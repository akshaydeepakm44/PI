import React, { useEffect, useState, useCallback, useRef } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { notificationsApi } from '../../services/api';
import { NotificationItem } from '../../types';

export const NotificationBell: React.FC = () => {
  const { isAuthenticated, token, role } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [liveToast, setLiveToast] = useState<NotificationItem | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const fetchNotifications = useCallback(async () => {
    if (!isAuthenticated) {
      setItems([]);
      setUnreadCount(0);
      return;
    }
    try {
      const data = await notificationsApi.list(25);
      setItems(data.items || []);
      setUnreadCount(data.unread_count || 0);
    } catch {
      /* ignore transient fetch errors */
    }
  }, [isAuthenticated]);

  useEffect(() => {
    fetchNotifications();
    if (!isAuthenticated) return;
    const pollId = window.setInterval(fetchNotifications, 25000);
    return () => window.clearInterval(pollId);
  }, [fetchNotifications, isAuthenticated]);

  useEffect(() => {
    if (!isAuthenticated || !token || typeof EventSource === 'undefined') return;
    const es = new EventSource(notificationsApi.streamUrl(token));
    es.addEventListener('notification', (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as NotificationItem;
        setLiveToast(parsed);
        fetchNotifications();
        window.setTimeout(() => setLiveToast(null), 6000);
      } catch {
        /* ignore malformed event */
      }
    });
    es.onerror = () => {
      es.close();
    };
    return () => es.close();
  }, [isAuthenticated, token, fetchNotifications]);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    if (open) document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open]);

  if (!isAuthenticated) return null;

  const handleOpenItem = async (n: NotificationItem) => {
    if (!n.is_read) {
      try {
        await notificationsApi.markRead(n.id);
        setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
        setUnreadCount((c) => Math.max(0, c - 1));
      } catch {
        /* ignore */
      }
    }
    setOpen(false);
    if (n.link_path) navigate(n.link_path);
  };

  const handleMarkAll = async () => {
    try {
      await notificationsApi.markAllRead();
      setItems((prev) => prev.map((x) => ({ ...x, is_read: true })));
      setUnreadCount(0);
    } catch {
      /* ignore */
    }
  };

  const allPath =
    role === 'admin'
      ? '/admin/notifications'
      : role === 'seller'
      ? '/builder/application-status'
      : '/customer/notifications';

  return (
    <div className="relative" ref={menuRef}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="relative p-2 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
        aria-label="Notifications"
      >
        <Bell className="w-5 h-5" />
        {unreadCount > 0 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 bg-rose-600 text-white text-[10px] font-bold rounded-full flex items-center justify-center">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {liveToast && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm bg-slate-900 text-white rounded-xl shadow-lg p-3.5 border border-slate-700">
          <p className="text-xs font-semibold text-emerald-400">{liveToast.title}</p>
          <p className="text-xs text-slate-200 mt-1">{liveToast.message}</p>
          {liveToast.link_path && (
            <button
              type="button"
              onClick={() => {
                const target = liveToast.link_path!;
                setLiveToast(null);
                navigate(target);
              }}
              className="mt-2 text-xs font-semibold text-white underline"
            >
              View details
            </button>
          )}
        </div>
      )}

      {open && (
        <div className="absolute right-0 mt-2 w-80 bg-white rounded-xl shadow-xl border border-slate-200 z-50 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between">
            <span className="text-xs font-bold text-slate-900 uppercase tracking-wider">Notifications</span>
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAll}
                className="text-xs text-emerald-700 hover:text-emerald-900 font-medium inline-flex items-center gap-1"
              >
                <CheckCheck className="w-3.5 h-3.5" /> Mark all read
              </button>
            )}
          </div>
          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100">
            {items.length === 0 ? (
              <div className="p-4 text-xs text-slate-500 text-center">No notifications yet.</div>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => handleOpenItem(n)}
                  className={`w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors ${
                    n.is_read ? 'bg-white' : 'bg-emerald-50/40'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900">{n.title}</span>
                    {!n.is_read && <span className="w-2 h-2 rounded-full bg-emerald-600 mt-1 shrink-0" />}
                  </div>
                  <p className="text-xs text-slate-600 mt-0.5 line-clamp-2">{n.message}</p>
                </button>
              ))
            )}
          </div>
          <div className="px-4 py-2 border-t border-slate-100 bg-slate-50 text-center">
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                navigate(allPath);
              }}
              className="text-xs font-semibold text-slate-700 hover:text-slate-950"
            >
              Open Notifications
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
