import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Heart,
  MessageSquare,
  Bell,
  Compass,
  ArrowRight,
  MapPin,
  Search,
  Scale,
  Clock,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { wishlistApi, enquiryApi, propertyApi, notificationsApi } from '../../services/api';
import { LoadingSpinner } from '../../components/common/LoadingSpinner';
import { Badge } from '../../components/common/Badge';
import { CustomerPropertyCard } from '../../components/customer/CustomerPropertyCard';

export const CustomerDashboardPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [searchQuery, setSearchQuery] = useState('');

  const {
    data: wishlist = [],
    isLoading: wLoading,
    isError: wError,
    refetch: refetchWishlist,
  } = useQuery({
    queryKey: ['user-wishlist'],
    queryFn: () => wishlistApi.getWishlist(),
  });

  const {
    data: enquiries = [],
    isLoading: eLoading,
    isError: eError,
    refetch: refetchEnquiries,
  } = useQuery({
    queryKey: ['buyer-enquiries'],
    queryFn: () => enquiryApi.getBuyerEnquiries(),
  });

  const {
    data: properties = [],
    isLoading: pLoading,
    isError: pError,
    refetch: refetchProperties,
  } = useQuery({
    queryKey: ['customer-properties-list'],
    queryFn: () => propertyApi.getProperties(),
    refetchOnMount: 'always',
    staleTime: 0,
  });

  const { data: notifData } = useQuery({
    queryKey: ['customer-notifs-preview'],
    queryFn: () => notificationsApi.list(5),
  });

  const savedIdSet = useMemo(() => {
    const ids = new Set<number>();
    wishlist.forEach((w: any) => {
      const pid = w.property?.id || w.property_id;
      if (pid) ids.add(pid);
    });
    return ids;
  }, [wishlist]);

  const toggleSaveMutation = useMutation({
    mutationFn: async (propertyId: number) => {
      if (savedIdSet.has(propertyId)) {
        await wishlistApi.removeFromWishlist(propertyId);
      } else {
        await wishlistApi.addToWishlist(propertyId);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['user-wishlist'] });
    },
  });

  const handleToggleSave = (propertyId: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    toggleSaveMutation.mutate(propertyId);
  };

  const recentlyViewedProperties = useMemo(() => {
    try {
      const raw = localStorage.getItem(`hiin_recently_viewed_${user?.id || 'anon'}`);
      if (!raw) return [];
      const ids: number[] = JSON.parse(raw);
      if (!Array.isArray(ids)) return [];
      return ids
        .map((id) => properties.find((p) => p.id === id))
        .filter((p): p is NonNullable<typeof p> => Boolean(p))
        .slice(0, 3);
    } catch {
      return [];
    }
  }, [properties, user?.id]);

  const recommendedProperties = useMemo(() => {
    return [...properties]
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
      .slice(0, 6);
  }, [properties]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = searchQuery.trim();
    navigate(q ? `/customer/properties?search=${encodeURIComponent(q)}` : '/customer/properties');
  };

  if (wLoading || eLoading || pLoading) {
    return <LoadingSpinner message="Loading your customer dashboard..." />;
  }

  const notifications = notifData?.items || [];
  const hasAnyError = wError || eError || pError;

  return (
    <div className="space-y-6">
      {hasAnyError && (
        <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center justify-between gap-3">
          <span className="inline-flex items-center gap-2 font-medium">
            <AlertCircle size={15} />
            Some dashboard data could not be loaded from the server.
          </span>
          <button
            type="button"
            onClick={() => {
              refetchWishlist();
              refetchEnquiries();
              refetchProperties();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 text-white font-semibold hover:bg-rose-800 cursor-pointer"
          >
            <RefreshCw size={12} /> Retry
          </button>
        </div>
      )}

      {/* Personalized Welcome & Search */}
      <section className="bg-white rounded-2xl border border-[#e6e6e6] p-6 sm:p-7 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#1e6b3a] mb-1">
              Customer Overview
            </p>
            <h1 className="text-2xl sm:text-3xl font-heading font-normal text-[#111111]">
              Welcome back, {user?.full_name || 'Customer'}
            </h1>
            <p className="text-sm text-[#666666] mt-1">
              Explore verified listings, track builder responses, and compare shortlisted homes.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <Link
              to="/customer/compare"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-[#e6e6e6] bg-[#fcfcfc] hover:bg-[#f2f2f2] text-[#111111] text-xs font-semibold transition-colors"
            >
              <Scale className="w-4 h-4" />
              <span>Compare Properties</span>
            </Link>
            <Link
              to="/customer/properties"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#111111] hover:bg-[#2a2a2a] text-white text-xs font-semibold transition-colors"
            >
              <Compass className="w-4 h-4" />
              <span>Explore Properties</span>
            </Link>
          </div>
        </div>

        {/* Search Bar */}
        <form onSubmit={handleSearchSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#767676]" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by project name, locality, city, or builder..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-[#f6f7f9] border border-[#e6e6e6] text-sm text-[#111111] placeholder:text-[#767676] focus:outline-none focus:bg-white focus:border-[#111111]"
            />
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-[#1e6b3a] hover:bg-[#17522d] text-white text-xs font-semibold transition-colors cursor-pointer shrink-0"
          >
            Find Properties
          </button>
        </form>
      </section>

      {/* Summary Stats */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <Link
          to="/customer/saved"
          className="bg-white rounded-2xl border border-[#e6e6e6] p-5 hover:border-[#111111]/40 transition-colors"
        >
          <div className="flex items-center justify-between text-[#666666] text-xs font-medium">
            <span>Saved Properties</span>
            <Heart className="w-4 h-4 text-rose-600" />
          </div>
          <p className="text-3xl font-heading font-normal text-[#111111] mt-2">{wishlist.length}</p>
          <p className="text-[11px] text-[#767676] mt-1">Synced to your account</p>
        </Link>

        <Link
          to="/customer/enquiries"
          className="bg-white rounded-2xl border border-[#e6e6e6] p-5 hover:border-[#111111]/40 transition-colors"
        >
          <div className="flex items-center justify-between text-[#666666] text-xs font-medium">
            <span>My Enquiries</span>
            <MessageSquare className="w-4 h-4 text-[#1e6b3a]" />
          </div>
          <p className="text-3xl font-heading font-normal text-[#111111] mt-2">{enquiries.length}</p>
          <p className="text-[11px] text-[#767676] mt-1">
            {enquiries.filter((e: any) => e.seller_reply).length} builder replies
          </p>
        </Link>

        <Link
          to="/customer/notifications"
          className="bg-white rounded-2xl border border-[#e6e6e6] p-5 hover:border-[#111111]/40 transition-colors"
        >
          <div className="flex items-center justify-between text-[#666666] text-xs font-medium">
            <span>Unread Notifications</span>
            <Bell className="w-4 h-4 text-amber-600" />
          </div>
          <p className="text-3xl font-heading font-normal text-[#111111] mt-2">
            {notifData?.unread_count || 0}
          </p>
          <p className="text-[11px] text-[#767676] mt-1">Real-time alerts</p>
        </Link>

        <Link
          to="/customer/properties"
          className="bg-white rounded-2xl border border-[#e6e6e6] p-5 hover:border-[#111111]/40 transition-colors"
        >
          <div className="flex items-center justify-between text-[#666666] text-xs font-medium">
            <span>Live Listings</span>
            <Compass className="w-4 h-4 text-[#111111]" />
          </div>
          <p className="text-3xl font-heading font-normal text-[#111111] mt-2">{properties.length}</p>
          <p className="text-[11px] text-[#767676] mt-1">Published in directory</p>
        </Link>
      </section>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Recommended / Recently Added + Recently Viewed */}
        <div className="xl:col-span-8 space-y-6">
          {/* Recently Added / Recommended */}
          <section className="bg-white rounded-2xl border border-[#e6e6e6] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-heading font-normal text-[#111111]">
                  Recommended & Recently Added
                </h2>
                <p className="text-xs text-[#666666]">Latest verified projects published by builders.</p>
              </div>
              <Link
                to="/customer/properties"
                className="text-xs font-semibold text-[#111111] hover:text-[#1e6b3a] inline-flex items-center gap-1 shrink-0"
              >
                <span>View all</span>
                <ArrowRight size={14} />
              </Link>
            </div>

            {recommendedProperties.length === 0 ? (
              <div className="py-10 text-center text-sm text-[#666666] bg-[#f8f9fa] rounded-xl border border-dashed border-[#e6e6e6]">
                No published properties available yet.
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {recommendedProperties.map((prop) => (
                  <CustomerPropertyCard
                    key={prop.id}
                    property={prop}
                    isSaved={savedIdSet.has(prop.id)}
                    onToggleSave={handleToggleSave}
                    saving={toggleSaveMutation.isPending}
                  />
                ))}
              </div>
            )}
          </section>

          {/* Recently Viewed */}
          <section className="bg-white rounded-2xl border border-[#e6e6e6] p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock size={16} className="text-[#666666]" />
                <h2 className="text-lg font-heading font-normal text-[#111111]">Recently Viewed</h2>
              </div>
            </div>
            {recentlyViewedProperties.length === 0 ? (
              <p className="text-xs text-[#666666] py-3">
                Properties you open will appear here for quick access.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {recentlyViewedProperties.map((prop) => (
                  <CustomerPropertyCard
                    key={prop.id}
                    property={prop}
                    isSaved={savedIdSet.has(prop.id)}
                    onToggleSave={handleToggleSave}
                    saving={toggleSaveMutation.isPending}
                  />
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Right Rail: Saved Summary, Enquiries, Notifications */}
        <aside className="xl:col-span-4 space-y-6">
          {/* Saved Properties Summary */}
          <section className="bg-white rounded-2xl border border-[#e6e6e6] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-heading font-normal text-[#111111]">Saved Shortlist</h2>
              <Link to="/customer/saved" className="text-xs font-semibold text-[#1e6b3a] hover:underline">
                View all
              </Link>
            </div>
            {wishlist.length === 0 ? (
              <p className="text-xs text-[#666666] py-3">
                Click the heart icon on any property to save it to your shortlist.
              </p>
            ) : (
              <div className="divide-y divide-[#eeeeee]">
                {wishlist.slice(0, 4).map((w: any) => {
                  const prop = w.property || w;
                  const pid = prop.id || w.property_id;
                  return (
                    <Link
                      key={w.id || pid}
                      to={`/customer/properties/${pid}`}
                      className="py-2.5 flex items-center justify-between gap-2 hover:bg-[#f8f9fa] px-2 -mx-2 rounded-lg transition-colors"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#111111] truncate">
                          {prop.name || `Property #${pid}`}
                        </p>
                        <p className="text-[11px] text-[#666666] flex items-center gap-1 truncate">
                          <MapPin size={11} className="shrink-0" />
                          <span>
                            {prop.locality || 'Location'}
                            {prop.city ? `, ${prop.city}` : ''}
                          </span>
                        </p>
                      </div>
                      <span className="text-xs font-semibold text-[#1e6b3a] shrink-0">
                        {prop.asking_price || 'View'}
                      </span>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* Recent Enquiries */}
          <section className="bg-white rounded-2xl border border-[#e6e6e6] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-heading font-normal text-[#111111]">Recent Enquiries</h2>
              <Link to="/customer/enquiries" className="text-xs font-semibold text-[#1e6b3a] hover:underline">
                View all
              </Link>
            </div>
            {enquiries.length === 0 ? (
              <p className="text-xs text-[#666666] py-3">
                No enquiries submitted yet. Open any property to message its builder.
              </p>
            ) : (
              <div className="space-y-2.5">
                {enquiries.slice(0, 3).map((enq: any) => (
                  <Link
                    key={enq.id}
                    to={`/customer/properties/${enq.property_id}`}
                    className="block p-3 rounded-xl bg-[#f8f9fa] border border-[#eeeeee] hover:border-[#111111]/30 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#111111] truncate">
                        {enq.property_name || `Property #${enq.property_id}`}
                      </span>
                      <Badge variant={enq.seller_reply ? 'verified' : 'warn'} className="text-[10px]">
                        {enq.seller_reply ? 'Replied' : enq.status}
                      </Badge>
                    </div>
                    <p className="text-[11px] text-[#666666] mt-1 line-clamp-2">
                      {enq.seller_reply ? `Reply: ${enq.seller_reply}` : enq.message}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </section>

          {/* Recent Notifications */}
          <section className="bg-white rounded-2xl border border-[#e6e6e6] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-heading font-normal text-[#111111]">Notifications</h2>
              <Link to="/customer/notifications" className="text-xs font-semibold text-[#1e6b3a] hover:underline">
                View all
              </Link>
            </div>
            {notifications.length === 0 ? (
              <p className="text-xs text-[#666666] py-2">No notifications yet.</p>
            ) : (
              <div className="space-y-2">
                {notifications.slice(0, 3).map((n: any) => (
                  <div key={n.id} className="p-3 rounded-xl bg-[#f8f9fa] border border-[#eeeeee]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-[#111111] truncate">{n.title}</span>
                      {!n.is_read && <Badge variant="info">New</Badge>}
                    </div>
                    <p className="text-[11px] text-[#666666] mt-1 line-clamp-2">{n.message}</p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  );
};
