import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { BuilderPage } from '../pages/seller/BuilderPage';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 42, full_name: 'Builder User', email: 'builder@example.com', role: 'seller' },
    role: 'seller',
    isAuthenticated: true,
    isLoading: false,
  }),
}));

vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/api')>();
  return {
    ...actual,
    propertyApi: {
      ...actual.propertyApi,
      getSellerProperties: vi.fn().mockResolvedValue([]),
      getProperties: vi.fn().mockResolvedValue([]),
    },
  };
});

describe('BuilderPage draft reload persistence', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('persists entered project fields across page reload (unmount/remount)', async () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/builder/properties/create']}>
        <BuilderPage />
      </MemoryRouter>
    );

    const nameInput = await screen.findByPlaceholderText(/Sunshine Residency/i);
    fireEvent.change(nameInput, { target: { value: 'Sunrise Towers' } });

    const cityInput = screen.getByPlaceholderText(/e\.g\. Hyderabad/i);
    fireEvent.change(cityInput, { target: { value: 'Hyderabad' } });

    unmount();

    render(
      <MemoryRouter initialEntries={['/builder/properties/create']}>
        <BuilderPage />
      </MemoryRouter>
    );

    const restoredName = (await screen.findByPlaceholderText(/Sunshine Residency/i)) as HTMLInputElement;
    const restoredCity = screen.getByPlaceholderText(/e\.g\. Hyderabad/i) as HTMLInputElement;
    expect(restoredName.value).toBe('Sunrise Towers');
    expect(restoredCity.value).toBe('Hyderabad');
  });
});
