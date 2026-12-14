import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import App from '../App';
import { propertyApi, wishlistApi, enquiryApi, notificationsApi } from '../services/api';

vi.mock('../context/AuthContext', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  useAuth: () => ({
    user: {
      id: 77,
      full_name: 'Aarav Sharma',
      email: 'aarav@example.com',
      phone: '9876543210',
      role: 'buyer',
      is_active: true,
      created_at: '2026-01-01T00:00:00Z',
    },
    role: 'buyer',
    token: 'test-token',
    isAuthenticated: true,
    isLoading: false,
    login: vi.fn(),
    logout: vi.fn(),
    refreshUser: vi.fn(),
    setSession: vi.fn(),
    demoLogin: vi.fn(),
  }),
}));

const sampleProperty = {
  id: 10,
  seller_id: 5,
  name: 'Emerald Heights',
  property_type: 'apartment' as const,
  state: 'Telangana',
  district: 'Rangareddy',
  city: 'Hyderabad',
  locality: 'Kokapet',
  address: 'Plot 12, Kokapet',
  latitude: 0,
  longitude: 0,
  area: 1650,
  area_unit: 'sq ft',
  asking_price: '₹1.25 Cr',
  price_unit: 'INR',
  total_price: 12500000,
  availability_date: 'Dec 2027',
  description: 'Spacious lakeside residences with clubhouse and landscaped podium.',
  amenities: ['Clubhouse', 'Gym'],
  utilities: ['24x7 Power'],
  floors: 22,
  towers: 3,
  unit_count: 240,
  construction_status: 'Under Construction',
  photos: [{ url: '/design/buyer-1.jpeg', caption: 'Elevation' }],
  brochure_url: 'https://example.com/brochure.pdf',
  documents: [{ name: 'RERA Certificate', url: 'https://example.com/rera.pdf' }],
  seller_name: 'Vertex Infra',
  seller_contact: '9000000001',
  possession_date: 'Dec 2027',
  rera_number: 'P02400009999',
  verification_status: 'Verified',
  status: 'published' as const,
  is_demo: false,
  views_count: 14,
  created_at: '2026-12-01T00:00:00Z',
  updated_at: '2026-12-01T00:00:00Z',
  modules_data: {
    unit_configurations: [
      { bhk: '3 BHK', carpet_area: '1220 sq ft', area: '1650 sq ft', price: '₹1.25 Cr', facing: 'East' },
    ],
    outdoor_amenities: { swimmingPool: true, childrensPlayArea: true },
  },
};

describe('Customer Portal Redesign', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.spyOn(propertyApi, 'getProperties').mockResolvedValue([sampleProperty]);
    vi.spyOn(propertyApi, 'getProperty').mockResolvedValue(sampleProperty);
    vi.spyOn(wishlistApi, 'getWishlist').mockResolvedValue([]);
    vi.spyOn(wishlistApi, 'addToWishlist').mockResolvedValue({
      id: 1,
      property_id: 10,
      created_at: '2026-12-01T00:00:00Z',
      property: sampleProperty,
    });
    vi.spyOn(enquiryApi, 'getBuyerEnquiries').mockResolvedValue([]);
    vi.spyOn(enquiryApi, 'submitEnquiry').mockResolvedValue({
      id: 55,
      property_id: 10,
      buyer_id: 77,
      buyer_name: 'Aarav Sharma',
      buyer_email: 'aarav@example.com',
      message: 'Please share floor plans.',
      status: 'pending',
      created_at: '2026-12-09T00:00:00Z',
      updated_at: '2026-12-09T00:00:00Z',
    });
    vi.spyOn(notificationsApi, 'list').mockResolvedValue({ items: [], unread_count: 0 });
  });

  it('renders dedicated Customer Dashboard and sidebar navigation without builder/admin links', async () => {
    window.history.pushState({}, '', '/customer/dashboard');
    render(<App />);

    expect(await screen.findByText(/Welcome back, Aarav Sharma/i)).toBeTruthy();
    expect(screen.getAllByText('Explore Properties').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Saved Properties').length).toBeGreaterThan(0);
    expect(screen.getAllByText('My Enquiries').length).toBeGreaterThan(0);
    expect(screen.getAllByText('My Profile').length).toBeGreaterThan(0);
    expect(screen.queryByText('Builder Applications')).toBeNull();
    expect(screen.queryByText('Listing Approvals')).toBeNull();
    expect(screen.queryByText('Public Website')).toBeNull();
  });

  it('renders Customer Explore Properties with DirectoryPage inside CustomerLayout', async () => {
    window.history.pushState({}, '', '/customer/properties');
    render(<App />);

    expect(await screen.findByText('Emerald Heights')).toBeTruthy();
    expect(screen.getAllByText('Explore Properties').length).toBeGreaterThan(0);
    // Links stay inside /customer/properties/:id
    const link = screen.getByRole('link', { name: 'Emerald Heights' });
    expect(link.getAttribute('href')).toBe('/customer/properties/10');
  });

  it('renders Customer Property Details using PropertyDetailPage inside CustomerLayout and submits a real enquiry', async () => {
    window.history.pushState({}, '', '/customer/properties/10');
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Emerald Heights', level: 1 })).toBeTruthy();
    expect(screen.getAllByText('Surroundings').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Master plan').length).toBeGreaterThan(0);
    expect(screen.getByRole('link', { name: /Back to all projects/i }).getAttribute('href')).toBe('/customer/properties');

    fireEvent.click(screen.getAllByRole('button', { name: /Talk to the developer/i })[0]);
    fireEvent.change(screen.getByPlaceholderText(/Enter mobile number/i), { target: { value: '9876543210' } });
    const msgBox = document.querySelector('textarea') as HTMLTextAreaElement;
    fireEvent.change(msgBox, { target: { value: 'Please share floor plans and site visit timings.' } });
    fireEvent.click(screen.getByRole('button', { name: /Submit Request/i }));

    await waitFor(() => {
      expect(enquiryApi.submitEnquiry).toHaveBeenCalledWith(
        expect.objectContaining({
          property_id: 10,
          buyer_phone: '9876543210',
          message: 'Please share floor plans and site visit timings.',
        })
      );
    });
  });
});
