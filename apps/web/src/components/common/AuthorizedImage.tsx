import React, { useEffect, useState } from 'react';
import api from '../../services/api';

interface AuthorizedImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  src?: string;
}

/**
 * Renders an <img> that attaches the Bearer token for protected /uploads/ URLs
 * (such as draft/unpublished builder photos) while passing through public/data/blob URLs directly.
 */
export const AuthorizedImage: React.FC<AuthorizedImageProps> = ({ src, alt = '', ...rest }) => {
  const [resolvedSrc, setResolvedSrc] = useState<string | undefined>(src);

  useEffect(() => {
    if (!src) {
      setResolvedSrc(undefined);
      return;
    }

    const isProtectedUpload = src.startsWith('/uploads/');
    const token = typeof window !== 'undefined' ? localStorage.getItem('hi_in_token') : null;
    if (!isProtectedUpload || !token || token === 'hiin_public_token') {
      setResolvedSrc(src);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;

    api
      .get(src, { baseURL: '', responseType: 'blob' })
      .then((res) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(res.data);
        setResolvedSrc(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setResolvedSrc(src);
      });

    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [src]);

  return <img src={resolvedSrc} alt={alt} {...rest} />;
};
