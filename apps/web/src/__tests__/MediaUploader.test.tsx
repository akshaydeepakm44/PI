import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MediaUploader } from '../components/common/MediaUploader';
import { uploadApi } from '../services/api';

vi.mock('../services/api', () => ({
  uploadApi: {
    uploadPhoto: vi.fn(),
    uploadDocument: vi.fn(),
    deleteFile: vi.fn().mockResolvedValue(undefined),
  },
}));

describe('MediaUploader component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows empty state, rejects invalid extension, and uploads with GPS warning', async () => {
    const onChange = vi.fn();
    (uploadApi.uploadPhoto as any).mockResolvedValue({
      url: '/uploads/photos/p1.jpg',
      thumb_url: '/uploads/photos/p1_thumb.jpg',
      filename: 'site.jpg',
      warning: 'GPS location metadata was detected and stripped from this image.',
    });

    render(<MediaUploader label="Project Gallery" accept="image" multiple items={[]} onChange={onChange} />);
    expect(screen.getByText(/Upload a photo/i)).toBeTruthy();

    const input = screen.getByLabelText('Project Gallery') as HTMLInputElement;
    const badFile = new File(['abc'], 'bad.txt', { type: 'text/plain' });
    fireEvent.change(input, { target: { files: [badFile] } });
    expect(await screen.findByRole('alert')).toBeTruthy();

    const goodFile = new File(['jpgdata'], 'site.jpg', { type: 'image/jpeg' });
    fireEvent.change(input, { target: { files: [goodFile] } });
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    expect(screen.getByRole('status').textContent).toContain('GPS location metadata');
  });
});
