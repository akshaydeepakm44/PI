import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { BuilderPage } from '../pages/seller/BuilderPage';
import { propertyApi } from '../services/api';

vi.mock('../services/api', () => ({
  propertyApi: {
    getSellerProperties: vi.fn().mockResolvedValue([]),
    createProperty: vi.fn().mockResolvedValue({ id: 99, status: 'draft', version: 1 }),
    updateProperty: vi.fn().mockResolvedValue({ id: 99, status: 'draft', version: 2 }),
    getProperty: vi.fn(),
  },
  intelligenceApi: {
    getPropertyResearch: vi.fn().mockResolvedValue(null),
  },
}));

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 1, full_name: 'Test Builder', email: 'builder@test.local', role: 'seller' },
    isAuthenticated: true,
    logout: vi.fn(),
  }),
}));

describe('BuilderPage Step 1 Diagnosis (Problems 1, 4, 6)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('Problem 1: Publish button must be disabled until all required sections are complete', () => {
    render(
      <MemoryRouter>
        <BuilderPage />
      </MemoryRouter>
    );
    const publishBtn = screen.getByRole('button', { name: /Submit for review/i });
    expect((publishBtn as HTMLButtonElement).disabled).toBe(true);
  });

  it('Problem 4: Summary must not show hardcoded ₹8,600 / sq ft and must show Scale & Density / Status', () => {
    render(
      <MemoryRouter>
        <BuilderPage />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByText(/View Summary/i));
    expect(screen.queryByText(/₹8,600 \/ sq ft/)).toBeNull();
    expect(screen.getAllByText(/Scale & Density/i).length).toBeGreaterThan(0);
  });

  it('Problem 6: Saving Unit Configuration must send unit_configurations in modules_data', async () => {
    render(
      <MemoryRouter>
        <BuilderPage />
      </MemoryRouter>
    );
    const nameInput = screen.getByPlaceholderText(/e\.g\., Sunshine Residency/i);
    fireEvent.change(nameInput, { target: { value: 'Orbit Test Project' } });
    fireEvent.click(screen.getByText(/Unit Level Info/i));
    fireEvent.click(screen.getByText(/Unit Configuration/i));
    fireEvent.click(screen.getByRole('button', { name: /Save Unit Configuration/i }));

    await waitFor(() => {
      expect(propertyApi.createProperty).toHaveBeenCalled();
    });
    const payload = (propertyApi.createProperty as any).mock.calls[0][0];
    expect(Array.isArray(payload.modules_data?.unit_configurations)).toBe(true);
    expect(payload.modules_data.unit_configurations.length).toBeGreaterThan(0);
  });
});
