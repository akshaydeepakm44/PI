import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { LocationPicker } from '../components/common/LocationPicker';
import { geocodingApi } from '../services/api';

vi.mock('leaflet', () => {
  const mapObj = {
    on: vi.fn(),
    remove: vi.fn(),
  };
  return {
    default: {
      map: vi.fn(() => mapObj),
      tileLayer: vi.fn(() => ({ addTo: vi.fn() })),
      marker: vi.fn(() => ({ addTo: vi.fn(() => ({ on: vi.fn(), getLatLng: () => ({ lat: 17.81, lng: 83.35 }) })) })),
      circle: vi.fn(() => ({ addTo: vi.fn(), remove: vi.fn() })),
      circleMarker: vi.fn(() => ({ bindPopup: vi.fn(() => ({ addTo: vi.fn() })) })),
    },
  };
});

vi.mock('../services/api', () => ({
  geocodingApi: {
    autocomplete: vi.fn(),
    reverseGeocode: vi.fn().mockResolvedValue({ display_name: 'Madhurawada, Visakhapatnam', address: { city: 'Visakhapatnam', locality: 'Madhurawada' } }),
  },
}));

describe('LocationPicker component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders accessible combobox with no lat/lng inputs, shows suggestions, and handles geolocation', async () => {
    (geocodingApi.autocomplete as any).mockResolvedValue({
      attribution: 'Search suggestions by Photon / OpenStreetMap contributors',
      results: [
        { name: 'Madhurawada', display_name: 'Madhurawada, Visakhapatnam', latitude: 17.81, longitude: 83.35, city: 'Visakhapatnam', locality: 'Madhurawada' },
      ],
    });

    const onChange = vi.fn();
    function Wrapper() {
      const [val, setVal] = React.useState<{ latitude: number | null; longitude: number | null; address: string }>({
        latitude: null,
        longitude: null,
        address: '',
      });
      return (
        <LocationPicker
          label="Project Location"
          value={val}
          onChange={(next) => {
            setVal(next);
            onChange(next);
          }}
        />
      );
    }
    render(<Wrapper />);

    // No latitude or longitude input fields
    expect(screen.queryByPlaceholderText(/17\.385/i)).toBeNull();
    expect(screen.queryByPlaceholderText(/78\.486/i)).toBeNull();

    const combo = screen.getByRole('combobox');
    fireEvent.change(combo, { target: { value: 'Madhu' } });

    await waitFor(() => expect(geocodingApi.autocomplete).toHaveBeenCalled(), { timeout: 1500 });
    const opt = await screen.findByRole('option');
    fireEvent.mouseDown(opt);
    expect(onChange).toHaveBeenCalledWith(expect.objectContaining({
      latitude: 17.81,
      longitude: 83.35,
      address: 'Madhurawada, Visakhapatnam',
    }));

    // Mock browser geolocation
    const mockGeo = {
      getCurrentPosition: vi.fn((success) =>
        success({ coords: { latitude: 17.815, longitude: 83.355, accuracy: 25 } })
      ),
    };
    Object.defineProperty(globalThis.navigator, 'geolocation', { value: mockGeo, configurable: true });
    fireEvent.click(screen.getByRole('button', { name: /Use my current location/i }));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ latitude: 17.815, longitude: 83.355 })));
    expect(await screen.findByRole('button', { name: /Confirm pin/i })).toBeTruthy();
  });
});
