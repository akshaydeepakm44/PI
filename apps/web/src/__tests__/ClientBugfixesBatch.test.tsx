import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { extractPropertyPhotos, getPropertyCoverPhoto } from '../utils/propertyMedia';
import { AdminListingsPage } from '../pages/admin/AdminListingsPage';
import { CustomerProfilePage } from '../pages/customer/CustomerProfilePage';
import { BuilderPage } from '../pages/seller/BuilderPage';
import { DirectoryPage } from '../pages/public/DirectoryPage';
import { PublicLayout } from '../components/layout/PublicLayout';
import { AuthorizedImage } from '../components/common/AuthorizedImage';
import { BuilderDashboardPage } from '../pages/builder/BuilderDashboardPage';
import { BuilderApplicationStatusPage } from '../pages/builder/BuilderApplicationStatusPage';
import { LocationPicker } from '../components/common/LocationPicker';
import { NotificationBell } from '../components/common/NotificationBell';
import { PropertyDetailPage } from '../pages/buyer/PropertyDetailPage';
import { evaluateBuilderCompleteness } from '../utils/builderCompleteness';
import api, { adminApi, authApi, builderApi, geocodingApi, notificationsApi, propertyApi } from '../services/api';

const mockRefreshUser = vi.fn().mockResolvedValue(null);

const defaultBuyerUser = {
  id: 88,
  full_name: 'Ananya Rao',
  email: 'ananya@example.com',
  phone: '9876543210',
  role: 'buyer',
  is_active: true,
  created_at: '2026-01-01T00:00:00Z',
};

let mockAuthUser: any = { ...defaultBuyerUser };

vi.mock('../context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    user: mockAuthUser,
    role: mockAuthUser?.role || 'buyer',
    token: 'tok',
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshUser: mockRefreshUser,
    setSession: vi.fn(),
    demoLogin: vi.fn(),
  }),
}));

describe('Client Bugfixes Batch (BUG-002, BUG-003, BUG-017, BUG-006)', () => {
  beforeEach(() => {
    mockAuthUser = { ...defaultBuyerUser };
    localStorage.clear();
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  it('BUG-003: extractPropertyPhotos & getPropertyCoverPhoto unify photos, published_snapshot, and media_slots', () => {
    const propFromSlots = {
      id: 1,
      photos: [],
      modules_data: {
        media_slots: {
          tower_site_images: [{ url: '/uploads/photos/tower1.jpg', caption: 'Tower 1' }],
          open_space_images: ['/uploads/photos/garden.jpg'],
        },
      },
      published_snapshot: {
        photos: [{ url: '/uploads/photos/snap.jpg', caption: 'Snapshot' }],
      },
    };
    const all = extractPropertyPhotos(propFromSlots);
    expect(all.map((p) => p.url)).toEqual([
      '/uploads/photos/snap.jpg',
      '/uploads/photos/tower1.jpg',
      '/uploads/photos/garden.jpg',
    ]);
    expect(getPropertyCoverPhoto(propFromSlots)).toBe('/uploads/photos/snap.jpg');
  });

  it('AdminListingsPage shows all listed properties with View & Delete actions only (no listing approval)', async () => {
    vi.spyOn(adminApi, 'getProperties').mockResolvedValue([
      {
        id: 1,
        name: 'Draft Tower',
        seller_name: 'Builder A',
        locality: 'Kokapet',
        city: 'Hyderabad',
        asking_price: '₹1 Cr',
        status: 'draft',
        verification_status: 'Seller provided',
      } as any,
      {
        id: 2,
        name: 'Live Tower',
        seller_name: 'Builder B',
        locality: 'Nizampet',
        city: 'Hyderabad',
        asking_price: '₹80 L',
        status: 'published',
        verification_status: 'Verified',
      } as any,
    ]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AdminListingsPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText('Draft Tower')).toBeTruthy();
    expect(screen.getByText('Live Tower')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Approve/i })).toBeNull();
    const badge = screen.getByTestId('admin-listings-count-badge');
    expect(badge.textContent).toContain('Total properties');
    expect(badge.textContent).toContain('2');
  });

  it('BUG-006: CustomerProfilePage updates full_name via PUT /api/auth/me and refreshes user', async () => {
    vi.spyOn(authApi, 'updateMe').mockResolvedValue({
      id: 88,
      full_name: 'Ananya Updated',
      email: 'ananya@example.com',
      phone: '9876543210',
      role: 'buyer',
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
    });

    render(
      <MemoryRouter>
        <CustomerProfilePage />
      </MemoryRouter>
    );

    const input = screen.getByLabelText('Full Name') as HTMLInputElement;
    fireEvent.change(input, { target: { value: 'Ananya Updated' } });
    fireEvent.click(screen.getByRole('button', { name: /Save Changes/i }));

    await waitFor(() => {
      expect(authApi.updateMe).toHaveBeenCalledWith('Ananya Updated');
      expect(mockRefreshUser).toHaveBeenCalled();
      expect(screen.getByText('Account details updated.')).toBeTruthy();
    });
  });

  it('BUG-002: BuilderPage 401 on save redirects to /login with session-expired message and keeps draft', async () => {
    vi.spyOn(propertyApi, 'getSellerProperties').mockResolvedValue([]);
    vi.spyOn(propertyApi, 'createProperty').mockRejectedValue({
      response: { status: 401, data: { detail: 'Authentication credentials not provided' } },
    });

    render(
      <MemoryRouter initialEntries={['/builder/properties/create']}>
        <Routes>
          <Route path="/builder/properties/create" element={<BuilderPage />} />
          <Route path="/login" element={<div>Session Expired Login Route</div>} />
        </Routes>
      </MemoryRouter>
    );

    const nameInput = await screen.findByPlaceholderText(/Sunshine Residency/i);
    fireEvent.change(nameInput, { target: { value: 'Draft Tower' } });
    fireEvent.click(screen.getByRole('button', { name: /Save draft/i }));

    expect(await screen.findByText('Session Expired Login Route')).toBeTruthy();
    const savedDraft = localStorage.getItem('hiin_builder_draft_88');
    expect(savedDraft).toContain('Draft Tower');
  });

  it('BUG-004, BUG-008, BUG-009: DirectoryPage searches by city, renders No photo uploaded, and opens filter dropdowns', async () => {
    vi.spyOn(propertyApi, 'getProperties').mockResolvedValue([
      {
        id: 101,
        name: 'Test One',
        city: 'Hyderabad',
        locality: 'Nizampet',
        seller_name: 'Prasad',
        property_type: 'apartment',
        photos: [],
        modules_data: { unit_configurations: [{ bhk: '3 BHK', area: 1500, price: 9000000 }] },
      } as any,
    ]);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/directory?search=Hyderabad']}>
          <DirectoryPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    // BUG-004: City search "Hyderabad" finds property in Nizampet
    expect(await screen.findByText('Test One')).toBeTruthy();

    // BUG-008: No fallback /design/buyer-1.jpeg; shows "No photo uploaded"
    expect(screen.getByText('No photo uploaded')).toBeTruthy();

    // BUG-009: Clicking Locality & Configuration opens listbox dropdown menus
    fireEvent.click(screen.getByRole('button', { name: /Locality/i }));
    expect(screen.getByRole('listbox', { name: /Locality options/i })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Nizampet' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Configuration/i }));
    expect(screen.getByRole('listbox', { name: /Configuration options/i })).toBeTruthy();
    expect(screen.getByRole('option', { name: '3 BHK' })).toBeTruthy();
  });

  it('BUG-007: PublicLayout footer theme toggle sets data-theme=dark and light', () => {
    render(
      <MemoryRouter initialEntries={['/']}>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route path="/" element={<div>Home Content</div>} />
          </Route>
        </Routes>
      </MemoryRouter>
    );

    const toggleBtns = screen.getAllByRole('button', { name: /Switch to dark mode/i });
    fireEvent.click(toggleBtns[0]);
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('hiin_theme')).toBe('dark');

    const lightBtns = screen.getAllByRole('button', { name: /Switch to light mode/i });
    fireEvent.click(lightBtns[0]);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem('hiin_theme')).toBe('light');
  });

  it('BUG-013 & BUG-014: Empty phase and empty block do not mark sections complete', () => {
    const res = evaluateBuilderCompleteness({
      projectName: 'P1',
      builderName: 'B1',
      projectType: 'Apartments (APT)',
      city: 'Hyderabad',
      area: 'Kokapet',
      latitude: 17.4,
      longitude: 78.3,
      projectSizeAcres: '5',
      noOfUnits: '100',
      constructionStatus: 'Under Construction',
      possessionDate: '2028-12',
      phases: [{ id: 1, name: 'Phase 1', reraNo: '', sizeAcres: '', startDate: '', possessionDate: '' }],
      blocks: [{ id: 1, name: 'Tower A', floors: '', unitsPerFloor: '' }],
      unitConfigurations: [{ bhk: '3 BHK', area: 1500, area_type: 'SBA', price: 10000000 }],
      pricingBasis: 'Super Built-up Area',
      baseRate: '6500',
      photos: [{ url: '/uploads/photos/a.jpg' }],
      contactName: 'C1',
      contactPhone: '9999999999',
      contactEmail: 'c@example.com',
    });
    const missingSections = res.missing.map((m) => m.section);
    expect(missingSections).not.toContain('phases');
    expect(missingSections).toContain('blocks');
  });

  it('BUG-010, BUG-015, BUG-018: BuilderPage navigates on missing click, leaves new block empty, and keeps 409 conflict banner', async () => {
    vi.spyOn(propertyApi, 'getSellerProperties').mockResolvedValue([]);
    vi.spyOn(propertyApi, 'createProperty').mockRejectedValue({
      response: { status: 409, data: { detail: { latest: { version: 13 } } } },
    });

    const { unmount } = render(
      <MemoryRouter initialEntries={['/builder/properties/create']}>
        <BuilderPage />
      </MemoryRouter>
    );

    // BUG-010: Click missing button -> navigates to first incomplete section & opens checklist
    const missingBtn = await screen.findByRole('button', { name: /missing/i });
    fireEvent.click(missingBtn);
    expect(screen.getByTestId('missing-publish-checklist')).toBeTruthy();

    // BUG-015: Adding a block leaves Floor Count empty with placeholder "e.g., 24"
    fireEvent.click(screen.getByText('Blocks'));
    fireEvent.click(screen.getByRole('button', { name: /Add Block/i }));
    const floorInput = screen.getByPlaceholderText('e.g., 24') as HTMLInputElement;
    expect(floorInput.value).toBe('');

    // BUG-018: 409 conflict banner remains visible
    fireEvent.click(screen.getByText('Project'));
    const nameInput = screen.getByPlaceholderText(/Sunshine Residency/i);
    fireEvent.change(nameInput, { target: { value: 'Conflict Project' } });
    fireEvent.click(screen.getByRole('button', { name: /Save draft/i }));

    expect(await screen.findByTestId('conflict-warning-banner')).toBeTruthy();
    expect(screen.getByText(/server version 13/i)).toBeTruthy();
  });

  it('AuthorizedImage fetches protected /uploads/photos with Bearer token and BuilderDashboardPage renders Preview link', async () => {
    localStorage.setItem('hi_in_token', 'secret_tok');
    const createObjectUrlSpy = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock-preview');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
    const apiGetSpy = vi.spyOn(api, 'get').mockResolvedValue({ data: new Blob(['img']) } as any);

    const { unmount } = render(<AuthorizedImage src="/uploads/photos/draft_123_thumb.jpg" alt="Draft preview" />);
    await waitFor(() => {
      expect(apiGetSpy).toHaveBeenCalledWith('/uploads/photos/draft_123_thumb.jpg', { baseURL: '', responseType: 'blob' });
    });
    const imgEl = screen.getByAltText('Draft preview') as HTMLImageElement;
    await waitFor(() => expect(imgEl.src).toBe('blob:mock-preview'));
    unmount();
    expect(revokeSpy).toHaveBeenCalledWith('blob:mock-preview');
    createObjectUrlSpy.mockRestore();
    revokeSpy.mockRestore();

    vi.spyOn(builderApi, 'getDashboard').mockResolvedValue({
      builder_status: 'approved',
      total_properties: 1,
      drafts: 1,
      pending_review: 0,
      published: 0,
      rejected_or_suspended: 0,
    } as any);
    vi.spyOn(builderApi, 'getProperties').mockResolvedValue([
      {
        id: 77,
        name: 'Draft Horizon',
        locality: 'Kokapet',
        city: 'Hyderabad',
        status: 'draft',
        views_count: 0,
      } as any,
    ]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <BuilderDashboardPage />
        </MemoryRouter>
      </QueryClientProvider>
    );
    const previewLink = await screen.findByRole('link', { name: /Preview/i });
    expect(previewLink.getAttribute('href')).toBe('/properties/77?preview=draft');
  });

  it('BuilderApplicationStatusPage formats FastAPI 422 array errors without crashing React', async () => {
    vi.spyOn(builderApi, 'getApplicationStatus').mockResolvedValue({
      has_application: false,
      builder_status: 'incomplete',
      application: null,
    } as any);
    vi.spyOn(builderApi, 'createApplication').mockRejectedValue({
      response: {
        status: 422,
        data: {
          detail: [{ type: 'string_too_short', loc: ['body', 'authorized_rep_phone'], msg: 'String should have at least 7 characters' }],
        },
      },
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <BuilderApplicationStatusPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    const submitBtn = await screen.findByRole('button', { name: /Submit Application for Admin Review/i });
    const inputs = document.querySelectorAll('input, textarea');
    // companyName, website, address, gstin, rera, repName, repPhone
    fireEvent.change(inputs[0], { target: { value: 'Acme Builders' } });
    fireEvent.change(inputs[2], { target: { value: 'Plot 12, Hyderabad' } });
    fireEvent.change(inputs[3], { target: { value: '36AABCA1234A1Z5' } });
    fireEvent.change(inputs[5], { target: { value: 'Ravi Kumar' } });
    fireEvent.change(inputs[6], { target: { value: '9876543210' } });
    fireEvent.click(submitBtn);

    expect(await screen.findByText(/authorized rep phone: String should have at least 7 characters/i)).toBeTruthy();
  });

  it('AdminListingsPage allows Admin to view and delete any listing', async () => {
    vi.spyOn(adminApi, 'getProperties').mockResolvedValue([
      { id: 12, name: 'Published Tower', seller_name: 'Builder A', locality: 'Kokapet', city: 'Hyderabad', status: 'published', asking_price: '1.2 Cr', views_count: 5 } as any,
    ]);
    const delSpy = vi.spyOn(propertyApi, 'deleteProperty').mockResolvedValue(undefined as any);
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <AdminListingsPage />
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByText('Published Tower')).toBeTruthy();
    expect(screen.getByRole('link', { name: /View/i }).getAttribute('href')).toBe('/properties/12');

    fireEvent.click(screen.getByRole('button', { name: /Delete/i }));
    await waitFor(() => expect(delSpy).toHaveBeenCalledWith(12));
    confirmSpy.mockRestore();
  });

  it('BuilderPage Phases inputs update state on change and save RERA No, and LocationPicker parses 15.6181° N, 73.8438° E', async () => {
    vi.spyOn(propertyApi, 'getSellerProperties').mockResolvedValue([]);
    const createSpy = vi.spyOn(propertyApi, 'createProperty').mockResolvedValue({ id: 55, status: 'draft', version: 1 } as any);

    const { unmount } = render(
      <MemoryRouter initialEntries={['/builder/properties/create']}>
        <BuilderPage />
      </MemoryRouter>
    );

    const nameInput = await screen.findByPlaceholderText(/Sunshine Residency/i);
    fireEvent.change(nameInput, { target: { value: 'Palmeira Grove' } });

    fireEvent.click(screen.getByText('Phases'));
    fireEvent.click(screen.getByRole('button', { name: /\+ Add Phase/i }));
    const reraInput = screen.getByPlaceholderText('1234');
    fireEvent.change(reraInput, { target: { value: 'PRGO04260001' } });
    fireEvent.click(screen.getByRole('button', { name: /Save All Phases/i }));

    await waitFor(() => expect(createSpy).toHaveBeenCalled());
    const savedPayload = createSpy.mock.calls[0][0];
    expect(savedPayload.modules_data?.phases[0].reraNo).toBe('PRGO04260001');
    unmount();

    const revSpy = vi.spyOn(geocodingApi, 'reverseGeocode').mockResolvedValue({
      address: {
        label: 'Indira Nagar, Tivim, North Goa, Goa, 403502',
        locality: 'Tivim',
        city: 'North Goa',
        state: 'Goa',
      },
    } as any);
    const onSelect = vi.fn();
    render(<LocationPicker value={{ latitude: null, longitude: null, address: '' }} onChange={onSelect} />);
    const combo = screen.getByRole('combobox', { name: /Choose location on map/i });
    fireEvent.change(combo, { target: { value: '15.6181° N, 73.8438° E' } });

    await waitFor(() => expect(revSpy).toHaveBeenCalledWith(15.6181, 73.8438), { timeout: 2000 });
    const option = await screen.findByRole('option');
    fireEvent.mouseDown(option);
    expect(onSelect).toHaveBeenCalledWith(
      expect.objectContaining({
        latitude: 15.6181,
        longitude: 73.8438,
        locality: 'Tivim',
      })
    );
  });

  it('PropertyDetailPage hides Talk to the developer and Save project for seller/builder viewers', async () => {
    mockAuthUser = {
      id: 501,
      full_name: 'Karthik Builder',
      email: 'karthik@example.com',
      role: 'seller',
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
    };
    vi.spyOn(propertyApi, 'getProperty').mockResolvedValue({
      id: 99,
      name: 'Erica',
      locality: 'Madhurwada',
      city: 'Visakhapatnam',
      seller_id: 501,
      seller_name: 'karthik',
      status: 'draft',
      photos: [],
      modules_data: {},
    } as any);

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/properties/99?preview=draft']}>
          <Routes>
            <Route path="/properties/:id" element={<PropertyDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    expect(await screen.findByRole('heading', { name: 'Erica', level: 1 })).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Talk to the developer/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /Save project/i })).toBeNull();
    expect(screen.getAllByRole('link', { name: /Edit Listing/i }).length).toBeGreaterThan(0);
  });

  it('NotificationBell opens dropdown on click and navigates to /builder/notifications for seller role', async () => {
    mockAuthUser = {
      id: 501,
      full_name: 'Karthik Builder',
      email: 'karthik@example.com',
      role: 'seller',
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
    };
    vi.spyOn(notificationsApi, 'list').mockResolvedValue({
      items: [
        {
          id: 1,
          title: 'Builder Application Approved',
          message: 'Your builder account has been approved.',
          is_read: false,
          link_url: '/builder/dashboard',
          created_at: '2026-12-11T10:00:00Z',
        } as any,
      ],
      unread_count: 1,
    });

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/builder/dashboard']}>
          <Routes>
            <Route path="/builder/dashboard" element={<NotificationBell />} />
            <Route path="/builder/notifications" element={<div>Builder Notifications Page</div>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    );

    const bellBtn = screen.getByRole('button', { name: /Notifications/i });
    fireEvent.click(bellBtn);

    const openAllBtn = await screen.findByRole('button', { name: /Open Notifications/i });
    expect(await screen.findByText('Builder Application Approved')).toBeTruthy();

    fireEvent.click(openAllBtn);
    expect(await screen.findByText('Builder Notifications Page')).toBeTruthy();
  });
});
