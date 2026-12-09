import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Heart, MessageSquare, Bell, Compass, ArrowRight, MapPin } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { wishlistApi, enquiryApi, propertyApi, notificationsApi } from '../../services/api';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Badge } from '../../components/common/Badge';

export const CustomerDashboardPage: React.FC = () => {
  const { user } = useAuth();

  const { data: wishlist = [], isLoading: wLoading } = useQuery({
    queryKey: ['user-wishlist'],
    queryFn: () => wishlistApi.getWishlist(),
  });

  const { data: enquiries = [], isLoading: eLoading } = useQuery({
    queryKey: ['buyer-enquiries'],
    queryFn: () => enquiryApi.getBuyerEnquiries(),
  });

  const { data: properties = [] } = useQuery({
    queryKey: ['customer-suggestions'],
    queryFn: () => propertyApi.getProperties(),
  });

  const { data: notifData } = useQuery({
    queryKey: ['customer-notifs-preview'],
    queryFn: () => notificationsApi.list(5),
  });

  if (wLoading || eLoading) {
    return <LoadingSpinner message="Loading your customer dashboard..." />;
  }

  const notifications = notifData?.items || [];

  return (
    <div className="space-y-6">
      <div className="bg-white rounded-xl border border-slate-200 p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Welcome, {user?.full_name || 'Customer'}</h1>
          <p className="text-sm text-slate-500 mt-1">
            Track your saved properties, builder replies, and explore verified listings.
          </p>
        </div>
        <Link
          to="/customer/properties"
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#10261a] text-white text-sm font-semibold hover:bg-[#193b28]"
        >
          <Compass className="w-4 h-4" />
          <span>Explore Properties</span>
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Link to="/customer/saved" className="bg-white rounded-xl border border-slate-200 p-5 hover:border-slate-300">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
            <span>Saved Properties</span>
            <Heart className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-2">{wishlist.length}</p>
        </Link>

        <Link to="/buyer/enquiries" className="bg-white rounded-xl border border-slate-200 p-5 hover:border-slate-300">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
            <span>My Enquiries</span>
            <MessageSquare className="w-4 h-4 text-emerald-700" />
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-2">{enquiries.length}</p>
        </Link>

        <Link to="/customer/notifications" className="bg-white rounded-xl border border-slate-200 p-5 hover:border-slate-300">
          <div className="flex items-center justify-between text-slate-500 text-xs font-semibold uppercase">
            <span>Unread Notifications</span>
            <Bell className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-3xl font-bold text-slate-900 mt-2">{notifData?.unread_count || 0}</p>
        </Link>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Saved Properties</h2>
            <Link to="/customer/saved" className="text-xs font-semibold text-emerald-800 hover:underline">
              View all
            </Link>
          </div>
          {wishlist.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">
              No saved properties yet. Open any property dossier and click &ldquo;Save project&rdquo;.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {wishlist.slice(0, 4).map((w: any) => {
                const prop = w.property || w;
                const pid = prop.id || w.property_id;
                return (
                  <Link
                    key={w.id || pid}
                    to={`/buyer/properties/${pid}`}
                    className="py-3 flex items-center justify-between hover:bg-slate-50 px-2 rounded-lg"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">{prop.name || `Property #${pid}`}</p>
                      <p className="text-xs text-slate-500 flex items-center gap-1">
                        <MapPin className="w-3 h-3" /> {prop.locality || 'Location'} {prop.city ? `, ${prop.city}` : ''}
                      </p>
                    </div>
                    <span className="text-xs font-semibold text-emerald-800">{prop.asking_price || 'View'}</span>
                  </Link>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">Recent Notifications</h2>
            <Link to="/customer/notifications" className="text-xs font-semibold text-emerald-800 hover:underline">
              View all
            </Link>
          </div>
          {notifications.length === 0 ? (
            <p className="text-sm text-slate-500 py-4">No notifications yet.</p>
          ) : (
            <div className="space-y-2.5">
              {notifications.map((n: any) => (
                <div key={n.id} className="p-3 rounded-lg bg-slate-50 border border-slate-100">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-900">{n.title}</span>
                    {!n.is_read && <Badge variant="info">New</Badge>}
                  </div>
                  <p className="text-xs text-slate-600 mt-1">{n.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-bold text-slate-900">Published Listings</h2>
          <Link to="/customer/properties" className="text-xs font-semibold text-emerald-800 inline-flex items-center gap-1 hover:underline">
            <span>Browse directory</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
        {properties.length === 0 ? (
          <p className="text-sm text-slate-500">No published properties available yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {properties.slice(0, 3).map((p: any) => (
              <Link
                key={p.id}
                to={`/buyer/properties/${p.id}`}
                className="border border-slate-200 rounded-xl p-4 hover:border-emerald-700 transition-colors"
              >
                <p className="text-sm font-bold text-slate-900">{p.name}</p>
                <p className="text-xs text-slate-500 mt-1">
                  {p.locality}, {p.city}
                </p>
                <p className="text-xs font-semibold text-emerald-800 mt-2">{p.asking_price}</p>
              </Link>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
