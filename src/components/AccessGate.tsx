import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import type { FormEvent, ReactNode } from 'react';
import {
  AlertCircle,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  Shield,
} from 'lucide-react';
import { readJsonResponse } from '../lib/api.ts';

interface AuthContextValue {
  configured: boolean;
  authenticated: boolean;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  configured: false,
  authenticated: false,
  signOut: async () => {},
});

export function useAuthentication(): AuthContextValue {
  return useContext(AuthContext);
}

interface SessionResponse {
  configured?: boolean;
  needsSetup?: boolean;
  authenticated?: boolean;
  error?: string;
}

const MIN_PASSWORD_LENGTH = 16;
const MAX_PASSWORD_LENGTH = 128;

function syncInitialThemeClass() {
  if (typeof document === 'undefined') return;
  try {
    const stored = window.localStorage.getItem('ledgerguard_theme_v1');
    if (stored === 'light') {
      document.documentElement.classList.remove('dark');
    } else {
      document.documentElement.classList.add('dark');
    }
  } catch {
    document.documentElement.classList.add('dark');
  }
}

export function AccessGate({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [configured, setConfigured] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const [setupToken, setSetupToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const checkSession = useCallback(async () => {
    setLoading(true);
    setSessionError(null);
    try {
      const response = await fetch('/api/auth/session', {
        signal: AbortSignal.timeout(8_000),
      });
      const data = await readJsonResponse<SessionResponse>(response, {
        skipUnauthorizedEvent: true,
      });
      if (!response.ok) {
        throw new Error(data.error ?? 'Unable to verify workspace session.');
      }
      setConfigured(Boolean(data.configured));
      setNeedsSetup(Boolean(data.needsSetup ?? !data.configured));
      setAuthenticated(Boolean(data.authenticated));
    } catch (error) {
      setSessionError(
        error instanceof Error
          ? error.message
          : 'Unable to reach LedgerGuard authentication service.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    syncInitialThemeClass();
    void checkSession();
  }, [checkSession]);

  useEffect(() => {
    function handleUnauthorized() {
      setAuthenticated(false);
      setConfigured(true);
      setNeedsSetup(false);
      setPassword('');
      setConfirmPassword('');
      setFormError('Your workspace session expired or was signed out. Please sign in again.');

      void fetch('/api/auth/session', { signal: AbortSignal.timeout(5_000) })
        .then((res) =>
          res.ok
            ? readJsonResponse<SessionResponse>(res, { skipUnauthorizedEvent: true })
            : null
        )
        .then((data) => {
          if (!data) return;
          setConfigured(Boolean(data.configured));
          setNeedsSetup(Boolean(data.needsSetup ?? !data.configured));
          if (data.needsSetup) {
            setFormError(null);
          }
        })
        .catch(() => {
          // Keep default sign-in prompt on network error
        });
    }

    window.addEventListener('ledgerguard:unauthorized', handleUnauthorized);
    return () => window.removeEventListener('ledgerguard:unauthorized', handleUnauthorized);
  }, []);

  const signOut = useCallback(async () => {
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
    } finally {
      try {
        window.localStorage.removeItem('ledgerguard_custom_reports_v2');
        window.localStorage.removeItem('ledgerguard_custom_reports_v1');
      } catch {
        // Ignore storage access errors during sign-out cleanup
      }
      setAuthenticated(false);
      setPassword('');
      setConfirmPassword('');
      setSetupToken('');
      setFormError(null);
    }
  }, []);

  async function handleSetupSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);

    if (!setupToken.trim()) {
      setFormError('Enter the one-time setup token from the server logs or environment.');
      return;
    }
    if (!password.trim() || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
      setFormError(
        `Access password must be ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters and not blank.`
      );
      return;
    }
    if (password !== confirmPassword) {
      setFormError('Passwords do not match.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch('/api/auth/setup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ setupToken: setupToken.trim(), password }),
      });
      const data = await readJsonResponse<SessionResponse>(response, {
        skipUnauthorizedEvent: true,
      });
      if (!response.ok || !data.authenticated) {
        setFormError(data.error ?? 'Unable to initialize workspace access password.');
        return;
      }
      setConfigured(true);
      setNeedsSetup(false);
      setAuthenticated(true);
      setSetupToken('');
      setPassword('');
      setConfirmPassword('');
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Network error during workspace setup.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleLoginSubmit(event: FormEvent) {
    event.preventDefault();
    setFormError(null);

    if (!password) {
      setFormError('Enter your workspace access password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await readJsonResponse<SessionResponse>(response, {
        skipUnauthorizedEvent: true,
      });
      if (!response.ok || !data.authenticated) {
        setFormError(data.error ?? 'Sign-in failed. Check your access password.');
        return;
      }
      setConfigured(true);
      setNeedsSetup(false);
      setAuthenticated(true);
      setPassword('');
    } catch (error) {
      setFormError(
        error instanceof Error ? error.message : 'Network error while signing in.'
      );
    } finally {
      setIsSubmitting(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] text-slate-600 dark:text-slate-300 flex items-center justify-center p-4">
        <div className="flex items-center gap-2.5 text-sm">
          <Loader2 className="w-4 h-4 animate-spin text-blue-500" aria-hidden="true" />
          <span>Verifying LedgerGuard session...</span>
        </div>
      </div>
    );
  }

  if (sessionError) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-blue-500 shrink-0" aria-hidden="true" />
            <h1 className="font-display text-base font-bold">LedgerGuard QA</h1>
          </div>
          <div
            role="alert"
            className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{sessionError}</span>
          </div>
          <button
            type="button"
            onClick={() => void checkSession()}
            className="w-full min-h-10 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors cursor-pointer"
          >
            Retry Connection
          </button>
        </div>
      </div>
    );
  }

  if (authenticated) {
    return (
      <AuthContext.Provider value={{ configured, authenticated, signOut }}>
        {children}
      </AuthContext.Provider>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090D16] text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1623] p-6 sm:p-7 space-y-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Shield className="w-5 h-5 text-blue-500 shrink-0" aria-hidden="true" />
            <span className="font-display text-base font-bold tracking-tight">
              LedgerGuard QA
            </span>
          </div>
          <Lock className="w-4 h-4 text-slate-400" aria-hidden="true" />
        </div>

        {needsSetup ? (
          <>
            <div>
              <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Initialize Workspace Password
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                Enter the one-time setup token from the server logs (or{' '}
                <span className="font-mono">LEDGERGUARD_SETUP_TOKEN</span>) and create an initial
                workspace password, or configure{' '}
                <span className="font-mono">LEDGERGUARD_ACCESS_PASSWORD</span> in your server environment.
              </p>
            </div>

            {formError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleSetupSubmit} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="setup-token"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5"
                >
                  One-Time Setup Token
                </label>
                <input
                  id="setup-token"
                  type="text"
                  value={setupToken}
                  onChange={(e) => setSetupToken(e.target.value)}
                  autoComplete="off"
                  placeholder="Paste setup token from server logs"
                  className="w-full min-h-10 px-3 py-2 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label
                  htmlFor="setup-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5"
                >
                  New Access Password
                </label>
                <div className="relative">
                  <input
                    id="setup-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="new-password"
                    placeholder="At least 16 characters"
                    className="w-full min-h-10 pl-3 pr-10 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
                <p className="mt-1 font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                  {password.length} / {MIN_PASSWORD_LENGTH}+ characters
                </p>
              </div>

              <div>
                <label
                  htmlFor="setup-confirm-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5"
                >
                  Confirm Access Password
                </label>
                <input
                  id="setup-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                  placeholder="Re-enter access password"
                  className="w-full min-h-10 px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full min-h-10 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Securing Workspace...</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-4 h-4" aria-hidden="true" />
                    <span>Initialize &amp; Enter Workspace</span>
                  </>
                )}
              </button>
            </form>
          </>
        ) : (
          <>
            <div>
              <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Workspace Sign-In
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Enter your workspace access password to access live market feeds and Gemini QA checks.
              </p>
            </div>

            {formError && (
              <div
                role="alert"
                className="rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-3 flex items-start gap-2.5 text-xs text-rose-800 dark:text-rose-200"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{formError}</span>
              </div>
            )}

            <form onSubmit={handleLoginSubmit} className="space-y-4" noValidate>
              <div>
                <label
                  htmlFor="login-password"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-200 mb-1.5"
                >
                  Access Password
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    placeholder="Enter workspace password"
                    className="w-full min-h-10 pl-3 pr-10 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                  >
                    {showPassword ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={isSubmitting}
                className="w-full min-h-10 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>Signing In...</span>
                  </>
                ) : (
                  <>
                    <KeyRound className="w-4 h-4" aria-hidden="true" />
                    <span>Unlock Workspace</span>
                  </>
                )}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
