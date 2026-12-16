import axios from 'axios';
import {
  AuthResponse,
  User,
  Property,
  Enquiry,
  WishlistItem,
  AIAssistanceReport,
  AdminOverview,
  ResearchJob,
  DataSource,
  DataQualityIssue,
  AuditLog,
  PropertyReportResponse,
  PropertyEvidenceLayer,
  BuyerPreferences,
  PropertyComparisonResponse
} from '../types';

const api = axios.create({
  baseURL: '/api',
  headers: {
    'Content-Type': 'application/json'
  }
});

// Interceptor to inject JWT Bearer token
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('hi_in_token');
  if (token && config.headers) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Interceptor to handle unauthorized / token expiry
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      const reqUrl = String(error.config?.url || '');
      const isAuthAttempt = reqUrl.includes('/auth/login') || reqUrl.includes('/auth/register') || reqUrl.includes('/auth/google') || reqUrl.includes('/auth/me');
      const hadAuthHeader = Boolean(error.config?.headers?.Authorization);
      if (hadAuthHeader && !isAuthAttempt) {
        // Clear token only when an authenticated request actually failed with 401
        localStorage.removeItem('hi_in_token');
        localStorage.removeItem('hi_in_user');
        try {
          sessionStorage.setItem('hiin_session_expired_msg', 'Your session expired, please sign in again');
        } catch {
          /* ignore storage errors */
        }
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new Event('auth-session-expired'));
        }
      }
    }
    return Promise.reject(error);
  }
);

// --- AUTH SERVICES ---
export const authApi = {
  login: async (email: string, password: string, portal?: 'customer' | 'builder' | 'admin'): Promise<AuthResponse> => {
    const res = await api.post<AuthResponse>('/auth/login', portal ? { email, password, portal } : { email, password });
    return res.data;
  },
  register: async (data: { email: string; password: string; full_name: string; role: string }): Promise<AuthResponse> => {
    const res = await api.post<AuthResponse>('/auth/register', data);
    return res.data;
  },
  demoLogin: async (role: 'seller' | 'buyer' | 'admin'): Promise<AuthResponse> => {
    const res = await api.post<AuthResponse>('/auth/demo-login', { role });
    return res.data;
  },
  getMe: async (): Promise<User> => {
    const res = await api.get<User>('/auth/me');
    return res.data;
  },
  updateMe: async (fullName: string): Promise<User> => {
    const res = await api.put<User>('/auth/me', { full_name: fullName });
    return res.data;
  },
  customerRegister: async (data: {
    full_name: string;
    email: string;
    phone: string;
    password: string;
    confirm_password?: string;
    accepted_terms: boolean;
  }): Promise<AuthResponse> => {
    const res = await api.post<AuthResponse>('/auth/customer/register', data);
    return res.data;
  },
  builderRegister: async (data: {
    full_name: string;
    email: string;
    phone: string;
    password: string;
    company_name: string;
    website?: string;
    address: string;
    gstin_cin?: string;
    rera_registration?: string;
    authorized_rep_name: string;
    authorized_rep_phone: string;
    documents?: Array<{ name: string; url: string; size?: number }>;
  }): Promise<AuthResponse> => {
    const res = await api.post<AuthResponse>('/auth/builder/register', data);
    return res.data;
  },
  logout: async (): Promise<void> => {
    await api.post('/auth/logout');
  },
  forgotPassword: async (email: string): Promise<any> => {
    const res = await api.post('/auth/forgot-password', { email });
    return res.data;
  },
  googleLogin: async (credential: string, portal: 'customer' | 'builder' | 'admin' = 'customer'): Promise<AuthResponse> => {
    const res = await api.post<AuthResponse>('/auth/google', { credential, portal });
    return res.data;
  }
};

export const builderApi = {
  getDashboard: async () => {
    const res = await api.get('/builder/dashboard');
    return res.data;
  },
  getApplicationStatus: async () => {
    const res = await api.get('/builder/application-status');
    return res.data;
  },
  createApplication: async (data: Record<string, any>) => {
    const res = await api.post('/builder/application', data);
    return res.data;
  },
  resubmitApplication: async (data: Record<string, any>) => {
    const res = await api.put('/builder/application', data);
    return res.data;
  },
  uploadApplicationDocument: async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    const res = await api.post('/builder/application-documents', form, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return res.data;
  },
  getProperties: async (): Promise<Property[]> => {
    const res = await api.get<Property[]>('/builder/properties');
    return res.data;
  }
};

export const notificationsApi = {
  list: async (limit = 50) => {
    const res = await api.get(`/notifications`, { params: { limit } });
    return res.data;
  },
  markRead: async (id: number) => {
    const res = await api.patch(`/notifications/${id}/read`);
    return res.data;
  },
  markAllRead: async () => {
    const res = await api.post('/notifications/read-all');
    return res.data;
  },
  streamUrl: (token: string) => `/api/notifications/stream?token=${encodeURIComponent(token)}`
};

// --- PROPERTY SERVICES ---
export const propertyApi = {
  getProperties: async (params?: Record<string, any>): Promise<Property[]> => {
    const res = await api.get<Property[]>('/properties', { params });
    return res.data;
  },
  getProperty: async (id: number): Promise<Property> => {
    const res = await api.get<Property>(`/properties/${id}`);
    return res.data;
  },
  getSellerProperty: async (id: number): Promise<Property> => {
    const res = await api.get<Property>(`/seller/properties/${id}`);
    return res.data;
  },
  reportMapConcern: async (
    propertyId: number,
    payload: { area_label?: string; description: string; issue_kind?: string }
  ): Promise<ResearchJob> => {
    const res = await api.post<ResearchJob>(`/properties/${propertyId}/map-concern`, payload);
    return res.data;
  },
  createProperty: async (data: Partial<Property>): Promise<Property> => {
    const res = await api.post<Property>('/properties', data);
    return res.data;
  },
  updateProperty: async (id: number, data: Partial<Property> & { version?: number }): Promise<Property> => {
    const res = await api.put<Property>(`/properties/${id}`, data);
    return res.data;
  },
  publishProperty: async (id: number, version?: number): Promise<Property> => {
    const res = await api.post<Property>(`/properties/${id}/publish`, version != null ? { version } : {});
    return res.data;
  },
  unpublishProperty: async (id: number): Promise<Property> => {
    const res = await api.post<Property>(`/properties/${id}/unpublish`, {});
    return res.data;
  },
  deleteProperty: async (id: number): Promise<void> => {
    await api.delete(`/properties/${id}`);
  },
  getSellerProperties: async (): Promise<Property[]> => {
    const res = await api.get<Property[]>('/seller/properties');
    return res.data;
  },
  getSellerAnalytics: async (): Promise<any> => {
    const res = await api.get('/seller/analytics');
    return res.data;
  }
};

// --- ENQUIRY SERVICES ---
export const enquiryApi = {
  submitEnquiry: async (data: { property_id: number; message: string; buyer_name?: string; buyer_email?: string; buyer_phone?: string }): Promise<Enquiry> => {
    const res = await api.post<Enquiry>('/enquiries', data);
    return res.data;
  },
  getBuyerEnquiries: async (): Promise<Enquiry[]> => {
    const res = await api.get<Enquiry[]>('/buyer/enquiries');
    return res.data;
  },
  getSellerEnquiries: async (): Promise<Enquiry[]> => {
    const res = await api.get<Enquiry[]>('/seller/enquiries');
    return res.data;
  },
  replyToEnquiry: async (id: number, reply: string): Promise<Enquiry> => {
    const res = await api.post<Enquiry>(`/seller/enquiries/${id}/reply`, { reply });
    return res.data;
  }
};

// --- WISHLIST SERVICES ---
export const wishlistApi = {
  getWishlist: async (): Promise<WishlistItem[]> => {
    const res = await api.get<WishlistItem[]>('/wishlists');
    return res.data;
  },
  addToWishlist: async (propertyId: number): Promise<WishlistItem> => {
    const res = await api.post<WishlistItem>(`/wishlists/${propertyId}`);
    return res.data;
  },
  removeFromWishlist: async (propertyId: number): Promise<void> => {
    await api.delete(`/wishlists/${propertyId}`);
  }
};

// --- ADMIN SERVICES ---
export const adminApi = {
  getOverview: async (): Promise<AdminOverview> => {
    const res = await api.get<AdminOverview>('/admin/overview');
    return res.data;
  },
  getDashboard: async () => {
    const res = await api.get('/admin/dashboard');
    return res.data;
  },
  getBuilders: async (statusFilter?: string) => {
    const res = await api.get('/admin/builders', { params: statusFilter ? { status: statusFilter } : undefined });
    return res.data;
  },
  getPendingBuilders: async () => {
    const res = await api.get('/admin/builders/pending');
    return res.data;
  },
  getBuilderDetail: async (appId: number) => {
    const res = await api.get(`/admin/builders/${appId}`);
    return res.data;
  },
  approveBuilder: async (appId: number, reason = '') => {
    const res = await api.patch(`/admin/builders/${appId}/approve`, { reason });
    return res.data;
  },
  rejectBuilder: async (appId: number, reason: string) => {
    const res = await api.patch(`/admin/builders/${appId}/reject`, { reason });
    return res.data;
  },
  suspendBuilder: async (appId: number, reason: string) => {
    const res = await api.patch(`/admin/builders/${appId}/suspend`, { reason });
    return res.data;
  },
  requestBuilderInfo: async (appId: number, reason: string) => {
    const res = await api.patch(`/admin/builders/${appId}/request-info`, { reason });
    return res.data;
  },
  getCustomers: async () => {
    const res = await api.get('/admin/customers');
    return res.data;
  },
  getProperties: async (): Promise<Property[]> => {
    const res = await api.get<Property[]>('/admin/properties');
    return res.data;
  },
  updateListingStatus: async (propertyId: number, status: string, reason?: string): Promise<Property> => {
    const res = await api.patch<Property>(`/admin/properties/${propertyId}/status`, { status, reason });
    return res.data;
  },
  getResearchJobs: async (): Promise<ResearchJob[]> => {
    const res = await api.get<ResearchJob[]>('/admin/jobs');
    return res.data;
  },
  retryResearchJob: async (jobId: number): Promise<ResearchJob> => {
    const res = await api.post<ResearchJob>(`/admin/jobs/${jobId}/retry`);
    return res.data;
  },
  resolveResearchJob: async (jobId: number, resolutionNote?: string): Promise<ResearchJob> => {
    const res = await api.patch<ResearchJob>(`/admin/jobs/${jobId}/resolve`, {
      resolution_note: resolutionNote || undefined
    });
    return res.data;
  },
  getDataSources: async (): Promise<DataSource[]> => {
    const res = await api.get<DataSource[]>('/admin/sources');
    return res.data;
  },
  pingLiveSources: async (): Promise<DataSource[]> => {
    const res = await api.post<DataSource[]>('/admin/sources/live-check');
    return res.data;
  },
  getDomainPolicies: async (): Promise<{ default_unknown_policy: string; domains: Array<any>; deny_domains: string[]; portal_domains: string[] }> => {
    const res = await api.get('/admin/domain-policies');
    return res.data;
  },
  getDomainReviewQueue: async (): Promise<Array<any>> => {
    const res = await api.get('/admin/domain-review-queue');
    return res.data;
  },
  getDomainReviewShortcut: async (domains?: string[]): Promise<{ count: number; domains: Array<any> }> => {
    const res = await api.get('/admin/domain-review-shortcut', {
      params: domains && domains.length ? { domains: domains.join(',') } : undefined,
    });
    return res.data;
  },
  updateDomainPolicy: async (
    domain: string,
    payload: { policy: 'allow' | 'user_content_only' | 'blocked'; reviewer_name: string; terms_url: string; notes?: string }
  ) => {
    const res = await api.put(`/admin/domain-policies/${encodeURIComponent(domain)}`, payload);
    return res.data;
  },
  getQualityIssues: async (): Promise<DataQualityIssue[]> => {
    const res = await api.get<DataQualityIssue[]>('/admin/issues');
    return res.data;
  },
  resolveQualityIssue: async (issueId: number): Promise<DataQualityIssue> => {
    const res = await api.patch<DataQualityIssue>(`/admin/issues/${issueId}/resolve`);
    return res.data;
  },
  getAuditLogs: async (): Promise<AuditLog[]> => {
    const res = await api.get<AuditLog[]>('/admin/audit-logs');
    return res.data;
  }
};

// --- PHASE 2 LOCATION INTELLIGENCE SERVICES ---
export const intelligenceApi = {
  getPropertyIntelligence: async (propertyId: number): Promise<any> => {
    const res = await api.get(`/intelligence/properties/${propertyId}`);
    return res.data;
  },
  refreshPropertyIntelligence: async (propertyId: number): Promise<any> => {
    const res = await api.post(`/intelligence/properties/${propertyId}/refresh`);
    return res.data;
  },
  getPropertyEvidence: async (propertyId: number): Promise<PropertyEvidenceLayer> => {
    const res = await api.get<PropertyEvidenceLayer>(`/intelligence/properties/${propertyId}/evidence`);
    return res.data;
  },
  getPropertyReport: async (propertyId: number): Promise<PropertyReportResponse> => {
    const res = await api.get<PropertyReportResponse>(`/intelligence/properties/${propertyId}/report`);
    return res.data;
  },
  generatePropertyReport: async (
    propertyId: number,
    buyerPreferences?: BuyerPreferences,
    forceRefresh: boolean = false
  ): Promise<PropertyReportResponse> => {
    const res = await api.post<PropertyReportResponse>(`/intelligence/properties/${propertyId}/report/generate`, {
      buyer_preferences: buyerPreferences,
      force_refresh: forceRefresh
    });
    return res.data;
  },
  getPricingIntelligence: async (propertyId: number): Promise<any> => {
    const res = await api.get(`/intelligence/properties/${propertyId}/pricing-intelligence`);
    return res.data;
  },
  getModuleIntelligence: async (propertyId: number, module: string): Promise<any> => {
    const res = await api.get(`/intelligence/properties/${propertyId}/module-intelligence`, {
      params: { module }
    });
    return res.data;
  },
  compareProperties: async (
    propertyIds: number[],
    buyerPreferences?: BuyerPreferences
  ): Promise<PropertyComparisonResponse> => {
    const res = await api.post<PropertyComparisonResponse>('/intelligence/compare', {
      property_ids: propertyIds,
      buyer_preferences: buyerPreferences
    });
    return res.data;
  }
};

// --- PHASE 2 GEOCODING SERVICES ---
export const geocodingApi = {
  searchAddress: async (q: string, limit: number = 5): Promise<any[]> => {
    const res = await api.get('/geocoding/search', { params: { q, limit } });
    return res.data;
  },
  autocomplete: async (
    q: string,
    limit: number = 6,
    signal?: AbortSignal,
    lat?: number | null,
    lon?: number | null
  ): Promise<{ attribution: string; results: any[] }> => {
    const params: any = { q, limit };
    if (lat != null && lon != null) {
      params.lat = lat;
      params.lon = lon;
    }
    const res = await api.get('/geocoding/autocomplete', { params, signal });
    return res.data;
  },
  nearby: async (lat: number, lon: number, category: string, radius_m: number = 2000): Promise<{ attribution: string; results: any[] }> => {
    const res = await api.get('/geocoding/nearby', { params: { lat, lon, category, radius_m } });
    return res.data;
  },
  reverseGeocode: async (lat: number, lon: number): Promise<any> => {
    const res = await api.get('/geocoding/reverse', { params: { lat, lon } });
    return res.data;
  }
};

// --- PHASE 2 ROUTING SERVICES ---
export const routingApi = {
  computeRoute: async (data: {
    origin_lat: number;
    origin_lon: number;
    dest_lat: number;
    dest_lon: number;
    destination_name?: string;
  }): Promise<any> => {
    const res = await api.post('/routing/route', data);
    return res.data;
  },
  pointMetrics: async (data: {
    origin_lat: number;
    origin_lon: number;
    dest_lat: number;
    dest_lon: number;
    destination_name?: string;
  }): Promise<{ route_unavailable: boolean; road_distance_km: number | null; driving_minutes: number | null; walking_minutes: number | null }> => {
    const res = await api.post('/routing/point-metrics', data);
    return res.data;
  }
};


// --- FEATURE INTELLIGENCE SERVICES (4-MOVES EVIDENCE LAYER) ---
export const featureIntelligenceApi = {
  getFeatureIntelligence: async (
    propertyId: number,
    module: string,
    refresh = false,
    simulateUnavailable = false
  ): Promise<any> => {
    const res = await api.get(`/properties/${propertyId}/feature-intelligence`, {
      params: { module, refresh, simulate_unavailable: simulateUnavailable }
    });
    return res.data;
  },
  askFeatureFollowup: async (
    propertyId: number,
    payload: {
      module: string;
      finding_claim: string;
      question: string;
      finding_id?: string;
    }
  ): Promise<{ answer: string; source: string; property_id: number; module: string }> => {
    const res = await api.post(`/properties/${propertyId}/feature-intelligence/followup`, payload);
    return res.data;
  },
  getAdvisorRead: async (
    propertyId: number,
    buyerProfile?: any,
    refresh = false,
    simulateUnavailable = false
  ): Promise<any> => {
    const res = await api.post(`/properties/${propertyId}/feature-intelligence/advisor`, {
      buyer_profile: buyerProfile,
      refresh,
      simulate_unavailable: simulateUnavailable
    });
    return res.data;
  }
};

// --- UPLOAD SERVICES ---
export const uploadApi = {
  uploadPhoto: async (file: File): Promise<{ url: string; thumb_url?: string; medium_url?: string; filename: string; warning?: string | null }> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await api.post('/uploads/photo', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return res.data;
  },
  uploadDocument: async (file: File): Promise<{ url: string; file_id?: string; filename: string; warning?: string | null }> => {
    const formData = new FormData();
    formData.append('file', file);
    const res = await api.post('/uploads/document', formData, {
      headers: { 'Content-Type': 'multipart/form-data' }
    });
    return res.data;
  },
  deleteFile: async (url: string): Promise<void> => {
    await api.delete('/uploads/file', { params: { url } });
  },
};

// --- ADMIN FEEDBACK & REVIEW QUEUE ---
export const adminFeedbackApi = {
  list: async (params?: Record<string, any>) => {
    const res = await api.get('/admin/feedback', { params });
    return res.data;
  },
  upsert: async (payload: Record<string, any>) => {
    const res = await api.post('/admin/feedback', payload);
    return res.data;
  },
  update: async (id: number, payload: Record<string, any>) => {
    const res = await api.put(`/admin/feedback/${id}`, payload);
    return res.data;
  },
  remove: async (id: number) => {
    const res = await api.delete(`/admin/feedback/${id}`);
    return res.data;
  },
  summary: async () => {
    const res = await api.get('/admin/feedback/summary');
    return res.data;
  },
  queue: async (params?: Record<string, any>) => {
    const res = await api.get('/admin/analysis-queue', { params });
    return res.data;
  },
  exportUrl: (format: 'csv' | 'json', params?: Record<string, any>) => {
    const qs = new URLSearchParams({ format, ...(params || {}) }).toString();
    return `/api/admin/feedback/export?${qs}`;
  }
};

// --- PROPERTY ANALYSIS (LIVE WEB SEARCH & EXTRACTION) ---
export const propertyAnalysisApi = {
  getConfig: async () => {
    const res = await api.get('/v1/property-analysis/config');
    return res.data;
  },
  extractLink: async (url: string) => {
    const res = await api.post('/v1/property-analysis/extract-link', { url });
    return res.data;
  },
  extractText: async (text: string, source_url?: string) => {
    const res = await api.post('/v1/property-analysis/extract-text', { text, source_url });
    return res.data;
  },
  extractPdf: async (file: File, source_url?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (source_url) form.append('source_url', source_url);
    const res = await api.post('/v1/property-analysis/extract-pdf', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },
  extractScreenshot: async (file: File, source_url?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (source_url) form.append('source_url', source_url);
    const res = await api.post('/v1/property-analysis/extract-screenshot', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },
  searchSources: async (payload: {
    project_name: string;
    locality?: string;
    city?: string;
    builder?: string;
    selected_project?: string;
    source_url?: string;
    job_id?: number | null;
    include_extended?: boolean;
  }) => {
    const res = await api.post('/v1/property-analysis/search-sources', payload, { timeout: 60000 });
    return res.data;
  },
  confirmDetails: async (jobId: number, payload: { fields: Record<string, any>; latitude?: number | null; longitude?: number | null }) => {
    const res = await api.post(`/v1/property-analysis/${jobId}/confirm`, payload);
    return res.data;
  },
  runJob: async (jobId: number) => {
    const res = await api.post(`/v1/property-analysis/${jobId}/run`, {}, { timeout: 120000 });
    return res.data;
  },
  getJob: async (jobId: number) => {
    const res = await api.get(`/v1/property-analysis/${jobId}`);
    return res.data;
  },
  cancelJob: async (jobId: number) => {
    const res = await api.post(`/v1/property-analysis/${jobId}/cancel`);
    return res.data;
  }
};

export interface FormFieldOptionSchema {
  id?: number;
  option_value?: string;
  option_label: string;
  sort_order?: number;
  is_active: boolean;
}

export interface FormFieldSchema {
  id: number;
  section_id: number;
  section_key: string;
  field_key: string;
  label: string;
  field_type: string;
  tooltip?: string | null;
  help_text?: string | null;
  placeholder?: string | null;
  is_required: boolean;
  visible_to_buyers: boolean;
  is_system: boolean;
  is_active: boolean;
  storage_target: string;
  ai_role_tag: string;
  validation?: Record<string, any> | null;
  sort_order: number;
  options: FormFieldOptionSchema[];
}

export interface FormSectionSchema {
  id: number;
  section_key: string;
  title: string;
  description?: string | null;
  group_name: string;
  sort_order: number;
  is_required: boolean;
  is_system: boolean;
  is_active: boolean;
  fields: FormFieldSchema[];
}

export interface ActiveFormSchemaResponse {
  version: number;
  published_at?: string | null;
  notes?: string | null;
  uploads: Record<string, any>;
  sections: FormSectionSchema[];
  ai_role_tags: string[];
  field_types: string[];
}

export const formSchemaApi = {
  getActive: async (): Promise<ActiveFormSchemaResponse> => {
    const res = await api.get('/form-schema/active');
    return res.data;
  },
  getDraft: async () => {
    const res = await api.get('/admin/form-schema/draft');
    return res.data;
  },
  createSection: async (payload: { title: string; description?: string; group_name?: string; is_required?: boolean }) => {
    const res = await api.post('/admin/form-schema/sections', payload);
    return res.data;
  },
  updateSection: async (sectionId: number, payload: { title?: string; description?: string; group_name?: string; is_required?: boolean; is_active?: boolean }) => {
    const res = await api.patch(`/admin/form-schema/sections/${sectionId}`, payload);
    return res.data;
  },
  reorderSections: async (sectionIds: number[]) => {
    const res = await api.put('/admin/form-schema/sections/reorder', { section_ids: sectionIds });
    return res.data;
  },
  createField: async (payload: Record<string, any>) => {
    const res = await api.post('/admin/form-schema/fields', payload);
    return res.data;
  },
  updateField: async (fieldId: number, payload: Record<string, any>) => {
    const res = await api.patch(`/admin/form-schema/fields/${fieldId}`, payload);
    return res.data;
  },
  reorderFields: async (sectionId: number, fieldIds: number[]) => {
    const res = await api.put('/admin/form-schema/fields/reorder', { section_id: sectionId, field_ids: fieldIds });
    return res.data;
  },
  softDeleteField: async (fieldId: number) => {
    const res = await api.delete(`/admin/form-schema/fields/${fieldId}`);
    return res.data;
  },
  replaceOptions: async (fieldId: number, options: FormFieldOptionSchema[]) => {
    const res = await api.put(`/admin/form-schema/fields/${fieldId}/options`, { options });
    return res.data;
  },
  getDiff: async () => {
    const res = await api.get('/admin/form-schema/diff');
    return res.data;
  },
  publish: async (notes?: string) => {
    const res = await api.post('/admin/form-schema/publish', { notes });
    return res.data;
  },
  rollback: async (versionNumber: number) => {
    const res = await api.post(`/admin/form-schema/rollback/${versionNumber}`);
    return res.data;
  },
};

export default api;
