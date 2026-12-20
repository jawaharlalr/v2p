import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Mail,
  Lock,
  User,
  AlertCircle,
  Eye,
  EyeOff,
  ArrowLeft,
  ArrowRight,
  Info,
} from 'lucide-react';
import { useAuth, formatAuthError } from '../context/AuthContext';
import BrandLogo from '../components/BrandLogo';

function BackToHomeLink() {
  return (
    <div className="mb-4">
      <Link
        to="/"
        className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 hover:border-slate-900 hover:text-slate-900 transition-colors"
      >
        <ArrowLeft className="h-4 w-4" />
        <span>Back to Home</span>
      </Link>
    </div>
  );
}

function SignedInAccountCard({ user, onNavigate, onLogout }) {
  const emailFallback = user.email ? user.email.split('@')[0] : 'Vision2Print User';
  const displayName = user.displayName || emailFallback;

  return (
    <div className="mx-auto flex min-h-[85vh] max-w-md flex-col justify-center px-4 py-8 sm:px-6">
      <BackToHomeLink />
      <div className="workshop-card rounded-xl p-6 sm:p-8">
        <div className="flex items-center gap-3 border-b border-slate-200 pb-4">
          <span className="flex h-11 w-11 items-center justify-center rounded-lg bg-orange-100 text-orange-700 font-bold uppercase">
            {displayName.charAt(0)}
          </span>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-extrabold text-slate-900">{displayName}</h1>
            <p className="truncate text-xs text-slate-500">{user.email}</p>
          </div>
        </div>

        <div className="mt-5 space-y-2.5">
          <button
            type="button"
            onClick={() => onNavigate('/orders')}
            className="btn-secondary w-full justify-between"
          >
            <span>View Production Status &amp; Orders</span>
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/cart')}
            className="btn-secondary w-full justify-between"
          >
            <span>Open Print Cart</span>
            <ArrowRight className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="btn-primary w-full justify-center mt-2"
          >
            <span>Log out</span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Login() {
  const {
    user,
    isFirebaseConfigured,
    loginWithEmail,
    registerWithEmail,
    loginWithGoogle,
    logout,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [mode, setMode] = useState('signin'); // 'signin' | 'signup'
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [error, setError] = useState('');

  const fromPath = location.state?.from?.pathname || '';
  const redirectPath = fromPath || '/quote';
  const infoMessage = location.state?.message || '';

  useEffect(() => {
    if (user && fromPath) {
      navigate(fromPath, { replace: true });
    }
  }, [user, fromPath, navigate]);

  if (user && !fromPath) {
    return (
      <SignedInAccountCard
        user={user}
        onNavigate={navigate}
        onLogout={async () => {
          await logout();
        }}
      />
    );
  }

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }

    if (mode === 'signup' && password.length < 6) {
      setError('Password must be at least 6 characters long.');
      return;
    }

    setSubmitting(true);
    try {
      if (mode === 'signin') {
        await loginWithEmail(email.trim(), password);
      } else {
        await registerWithEmail(email.trim(), password, fullName);
      }
      navigate(redirectPath, { replace: true });
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleAuth = async () => {
    setError('');
    setGoogleSubmitting(true);
    try {
      await loginWithGoogle();
      navigate(redirectPath, { replace: true });
    } catch (err) {
      setError(formatAuthError(err));
    } finally {
      setGoogleSubmitting(false);
    }
  };

  return (
    <div className="mx-auto flex min-h-[88vh] max-w-md flex-col justify-center px-4 py-8 sm:px-6">
      <BackToHomeLink />
      <div className="workshop-card rounded-xl p-6 sm:p-8">
        <div className="flex flex-col items-center text-center">
          <BrandLogo variant="full" />
        </div>

        {/* Mode Toggle */}
        <div className="mt-6 grid grid-cols-2 rounded-lg bg-zinc-100 p-1 border border-slate-200">
          <button
            type="button"
            onClick={() => {
              setMode('signin');
              setError('');
            }}
            className={`min-h-[44px] rounded-md text-sm font-bold transition-colors ${
              mode === 'signin'
                ? 'bg-white text-orange-700 border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError('');
            }}
            className={`min-h-[44px] rounded-md text-sm font-bold transition-colors ${
              mode === 'signup'
                ? 'bg-white text-orange-700 border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Sign Up
          </button>
        </div>

        {!isFirebaseConfigured && (
          <div className="mt-4 flex items-start gap-2.5 rounded-lg bg-amber-50 p-3.5 text-xs text-amber-800 border border-amber-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
            <div>
              <p className="font-bold">Firebase Setup Required</p>
              <p className="mt-0.5 leading-relaxed">
                {process.env.NODE_ENV === 'production' ? (
                  <>
                    Firebase environment variables (<code className="font-mono">REACT_APP_FIREBASE_*</code>) were missing during build. Add them in your hosting provider&apos;s environment variables and redeploy.
                  </>
                ) : (
                  <>
                    Update <code className="font-mono font-semibold">.env</code> with your Firebase
                    project credentials (<code className="font-mono">REACT_APP_FIREBASE_*</code>) and
                    restart the dev server.
                  </>
                )}
              </p>
            </div>
          </div>
        )}

        {infoMessage && (
          <div className="mt-4 flex items-start gap-2 rounded-lg bg-orange-50 p-3.5 text-xs font-medium text-orange-800 border border-orange-200">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" />
            <span>{infoMessage}</span>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2 rounded-lg bg-red-50 p-3.5 text-xs font-medium text-red-700 border border-red-200"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-fullname" className="block text-xs font-bold text-slate-700 mb-1.5">
                Full Name
              </label>
              <div className="relative">
                <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="auth-fullname"
                  type="text"
                  autoComplete="name"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Arjun Mehta"
                  className="workshop-input pl-10"
                />
              </div>
            </div>
          )}

          <div>
            <label htmlFor="auth-email" className="block text-xs font-bold text-slate-700 mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="auth-email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="engineer@company.in"
                className="workshop-input pl-10"
              />
            </div>
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-bold text-slate-700 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'signin' ? 'Enter your password' : 'At least 6 characters'}
                className="workshop-input pl-10 pr-11"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                className="absolute right-1.5 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:text-slate-700"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || googleSubmitting}
            className="btn-primary w-full justify-center py-3 text-sm"
          >
            {submitting ? (
              <>
                <span
                  aria-hidden="true"
                  className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white border-t-transparent"
                />
                <span>Loading</span>
              </>
            ) : (
              <>
                <span>{mode === 'signin' ? 'Sign In' : 'Create Account'}</span>
                <ArrowRight className="h-4 w-4" />
              </>
            )}
          </button>
        </form>

        <div className="my-5 flex items-center gap-3">
          <div className="h-px flex-1 bg-stone-200" />
          <span className="font-mono text-xs font-semibold uppercase tracking-wider text-slate-400">
            or
          </span>
          <div className="h-px flex-1 bg-stone-200" />
        </div>

        <button
          type="button"
          onClick={handleGoogleAuth}
          disabled={submitting || googleSubmitting}
          className="btn-secondary w-full justify-center py-3 text-sm"
        >
          {googleSubmitting ? (
            <>
              <span
                aria-hidden="true"
                className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-orange-600 border-t-transparent"
              />
              <span>Loading</span>
            </>
          ) : (
            <svg className="h-4 w-4" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
              />
              <path
                fill="#FBBC05"
                d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
              />
            </svg>
          )}
          <span>Continue with Google</span>
        </button>
      </div>
    </div>
  );
}
