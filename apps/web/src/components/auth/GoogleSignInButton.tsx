import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { authApi } from '../../services/api';
import { useAuth } from '../../context/AuthContext';

declare global {
  interface Window {
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            callback: (resp: { credential?: string }) => void;
          }) => void;
          renderButton: (
            el: HTMLElement,
            opts: { theme?: string; size?: string; width?: number | string; text?: string; shape?: string }
          ) => void;
        };
      };
    };
  }
}

interface GoogleSignInButtonProps {
  portal: 'customer' | 'builder' | 'admin';
  onError?: (msg: string) => void;
}

export const GoogleSignInButton: React.FC<GoogleSignInButtonProps> = ({ portal, onError }) => {
  const clientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  const btnRef = useRef<HTMLDivElement>(null);
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!clientId) return;

    const initGsi = () => {
      const gsi = window.google?.accounts?.id;
      if (!gsi || !btnRef.current) return;
      gsi.initialize({
        client_id: clientId,
        callback: async (resp: { credential?: string }) => {
          if (!resp?.credential) {
            onError?.('Google did not return a credential.');
            return;
          }
          setBusy(true);
          try {
            const authRes = await authApi.googleLogin(resp.credential, portal);
            const expectedRole = portal === 'builder' ? 'seller' : portal === 'admin' ? 'admin' : 'buyer';
            if (authRes.user.role !== expectedRole) {
              onError?.(`This Google account is registered as ${authRes.user.role === 'seller' ? 'a Builder' : authRes.user.role === 'admin' ? 'an Admin' : 'a Customer'}. Please use the matching portal.`);
              return;
            }
            setSession(authRes.access_token, authRes.user);
            if (authRes.user.role === 'admin') {
              navigate('/admin/dashboard');
            } else if (authRes.user.role === 'seller') {
              if (authRes.user.builder_status && authRes.user.builder_status !== 'approved') {
                navigate('/builder/application-status');
              } else {
                navigate('/builder/dashboard');
              }
            } else {
              navigate('/customer/dashboard');
            }
          } catch (err: any) {
            onError?.(err?.response?.data?.detail || 'Google sign-in failed.');
          } finally {
            setBusy(false);
          }
        },
      });
      btnRef.current.innerHTML = '';
      gsi.renderButton(btnRef.current, {
        theme: 'outline',
        size: 'large',
        width: 340,
        text: 'continue_with',
        shape: 'rectangular',
      });
    };

    if (window.google?.accounts?.id) {
      initGsi();
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', initGsi);
      return () => existing.removeEventListener('load', initGsi);
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.addEventListener('load', initGsi);
    document.head.appendChild(script);
    return () => script.removeEventListener('load', initGsi);
  }, [clientId, portal, setSession, navigate, onError]);

  if (!clientId) {
    return (
      <div className="space-y-2">
        <div className="relative flex py-1 items-center">
          <div className="flex-grow border-t border-slate-200" />
          <span className="flex-shrink mx-3 text-[11px] uppercase text-slate-400 font-semibold">or</span>
          <div className="flex-grow border-t border-slate-200" />
        </div>
        <button
          type="button"
          onClick={() =>
            onError?.('Google Sign-In requires VITE_GOOGLE_CLIENT_ID and HTTPS domain configuration on the server.')
          }
          className="w-full py-2.5 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold inline-flex items-center justify-center gap-2.5 transition-colors"
        >
          <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.37 24 12 24Z"
            />
            <path
              fill="#FBBC05"
              d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
            />
            <path
              fill="#EA4335"
              d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.37 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
            />
          </svg>
          <span>Continue with Google</span>
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <div className="relative flex py-1 items-center">
        <div className="flex-grow border-t border-slate-200" />
        <span className="flex-shrink mx-3 text-[11px] uppercase text-slate-400 font-semibold">or</span>
        <div className="flex-grow border-t border-slate-200" />
      </div>
      <div className="flex justify-center">
        <div ref={btnRef} className={busy ? 'opacity-60 pointer-events-none' : ''} />
      </div>
      {busy && <p className="text-center text-xs text-slate-500">Verifying Google account...</p>}
    </div>
  );
};
