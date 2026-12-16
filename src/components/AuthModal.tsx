import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Building2,
  CheckCircle2,
  KeyRound,
  LogIn,
  ShieldCheck,
  UserCheck,
  UserPlus,
  X,
} from 'lucide-react';
import {
  registerPatientEmailAccount,
  sendAccountPasswordReset,
  signInWithEmailAccount,
  signInWithGoogleAccount,
} from '../lib/queueEngine';
import {
  DEMO_DOCTOR_CREDENTIALS,
  DEMO_PATIENT_CREDENTIALS,
  signInDemoSession,
} from '../lib/demoStore';
import { UserProfile, UserRole } from '../types/medibridge';
import { AuthEntryIntent } from './PublicLandingPage';

interface AuthModalProps {
  open: boolean;
  initialIntent: AuthEntryIntent;
  onClose: () => void;
  onAuthenticated: (profile: UserProfile) => void;
}

const STAFF_ROLES: Array<{ value: UserRole; label: string; description: string }> = [
  {
    value: 'receptionist',
    label: 'Receptionist',
    description: 'Walk-in & scheduled registration, check-ins, and live queue desk.',
  },
  {
    value: 'doctor',
    label: 'Doctor',
    description: 'Call next token, start/complete consultations, and update availability.',
  },
  {
    value: 'hospital_admin',
    label: 'Hospital Administrator',
    description: 'Manage departments, doctor schedules, consultation durations, and analytics.',
  },
  {
    value: 'platform_admin',
    label: 'Platform Administrator',
    description: 'System-wide queue oversight, audit trail review, and hospital verification.',
  },
];

export const AuthModal: React.FC<AuthModalProps> = ({
  open,
  initialIntent,
  onClose,
  onAuthenticated,
}) => {
  const [portalType, setPortalType] = useState<'patient' | 'staff'>(
    initialIntent === 'staff_login' ? 'staff' : 'patient'
  );
  const [patientMode, setPatientMode] = useState<'login' | 'register' | 'reset'>(
    initialIntent === 'patient_register' ? 'register' : 'login'
  );
  const [staffMode, setStaffMode] = useState<'login' | 'reset'>('login');
  const [selectedStaffRole, setSelectedStaffRole] = useState<UserRole>('receptionist');

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setFullName('');
    setEmail('');
    setPassword('');
    if (initialIntent === 'staff_login') {
      setPortalType('staff');
      setStaffMode('login');
      setSelectedStaffRole('doctor');
    } else if (initialIntent === 'patient_register') {
      setPortalType('patient');
      setPatientMode('register');
    } else {
      setPortalType('patient');
      setPatientMode('login');
    }
  }, [open, initialIntent]);

  if (!open) return null;

  const requestedRole: UserRole = portalType === 'staff' ? selectedStaffRole : 'patient';

  const formatAuthError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw.includes('auth/operation-not-allowed')) {
      return 'Email/Password sign-in is not enabled in Firebase Authentication yet. Please use Google Sign-In above, or enable Email/Password in Firebase Console.';
    }
    if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password')) {
      return 'Invalid email or password. Please verify your credentials or reset your password.';
    }
    if (raw.includes('auth/user-not-found')) {
      return 'No account found with this email. Patients can register a new account or sign in with Google.';
    }
    if (raw.includes('auth/email-already-in-use')) {
      return 'An account with this email already exists. Please switch to Sign In.';
    }
    if (raw.includes('auth/popup-closed-by-user')) {
      return 'Google Sign-In popup was closed before completion.';
    }
    return raw;
  };

  const handleGoogleSignIn = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const profile = await signInWithGoogleAccount(requestedRole);
      onAuthenticated(profile);
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (!email.trim()) {
      setErrorMsg('Please enter your email address.');
      return;
    }

    setLoading(true);
    try {
      if (portalType === 'patient' && patientMode === 'register') {
        if (!fullName.trim()) {
          setErrorMsg('Please enter your full name.');
          setLoading(false);
          return;
        }
        if (password.length < 6) {
          setErrorMsg('Password must be at least 6 characters.');
          setLoading(false);
          return;
        }
        await registerPatientEmailAccount(fullName, email, password);
        setInfoMsg(
          'Registration complete. A verification email has been sent—please verify your email before signing in, or use Google Sign-In.'
        );
        setPatientMode('login');
        setPassword('');
      } else if (
        (portalType === 'patient' && patientMode === 'reset') ||
        (portalType === 'staff' && staffMode === 'reset')
      ) {
        await sendAccountPasswordReset(email);
        setInfoMsg('Password reset link sent to your email address.');
      } else {
        if (!password) {
          setErrorMsg('Please enter your password.');
          setLoading(false);
          return;
        }

        const normalizedEmail = email.trim().toLowerCase();
        if (normalizedEmail === DEMO_PATIENT_CREDENTIALS.email) {
          if (portalType !== 'patient') {
            setErrorMsg('Demo Patient credentials belong to the Patient Entry tab. Switch to Patient Entry or use Demo Doctor credentials.');
            setLoading(false);
            return;
          }
          if (password !== DEMO_PATIENT_CREDENTIALS.passcode) {
            setErrorMsg('Incorrect Demo Patient password. Click "Fill Credentials" below to populate the demo password.');
            setLoading(false);
            return;
          }
          const demoProfile = signInDemoSession('patient');
          onAuthenticated(demoProfile);
          return;
        }

        if (normalizedEmail === DEMO_DOCTOR_CREDENTIALS.email) {
          if (portalType !== 'staff') {
            setErrorMsg('Demo Doctor credentials belong to the Hospital Staff Entry tab. Switch to Hospital Staff Entry.');
            setLoading(false);
            return;
          }
          if (password !== DEMO_DOCTOR_CREDENTIALS.passcode) {
            setErrorMsg('Incorrect Demo Doctor password. Click "Fill Credentials" below to populate the demo password.');
            setLoading(false);
            return;
          }
          const demoProfile = signInDemoSession('doctor');
          onAuthenticated(demoProfile);
          return;
        }

        const profile = await signInWithEmailAccount(email, password, requestedRole);
        onAuthenticated(profile);
      }
    } catch (err) {
      setErrorMsg(formatAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleFillDemoPatient = (autoSignIn: boolean) => {
    setErrorMsg(null);
    setInfoMsg(null);
    setPortalType('patient');
    setPatientMode('login');
    setEmail(DEMO_PATIENT_CREDENTIALS.email);
    setPassword(DEMO_PATIENT_CREDENTIALS.passcode);
    if (autoSignIn) {
      const demoProfile = signInDemoSession('patient');
      onAuthenticated(demoProfile);
    } else {
      setInfoMsg('Demo Patient email & password pre-filled below. Click "Sign In to Patient Portal" to launch.');
    }
  };

  const handleFillDemoDoctor = (autoSignIn: boolean) => {
    setErrorMsg(null);
    setInfoMsg(null);
    setPortalType('staff');
    setStaffMode('login');
    setSelectedStaffRole('doctor');
    setEmail(DEMO_DOCTOR_CREDENTIALS.email);
    setPassword(DEMO_DOCTOR_CREDENTIALS.passcode);
    if (autoSignIn) {
      const demoProfile = signInDemoSession('doctor');
      onAuthenticated(demoProfile);
    } else {
      setInfoMsg('Demo Doctor email & password pre-filled below. Click "Sign In to Staff Portal" to launch.');
    }
  };

  const isResetView =
    (portalType === 'patient' && patientMode === 'reset') ||
    (portalType === 'staff' && staffMode === 'reset');

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-xs">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 id="auth-modal-title" className="font-display text-lg font-bold text-slate-900">
              MedLink Sign In
            </h2>
            <p className="text-xs text-slate-500">
              Centralized identity access for patients and healthcare staff
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            aria-label="Close authentication modal"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Entry Type Switcher */}
          <div className="grid grid-cols-2 gap-2 rounded-xl bg-slate-100 p-1">
            <button
              type="button"
              onClick={() => {
                setPortalType('patient');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                portalType === 'patient'
                  ? 'bg-white text-[#0F766E] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserCheck className="h-4 w-4" />
              <span>Patient Entry</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPortalType('staff');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                portalType === 'staff'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Building2 className="h-4 w-4" />
              <span>Hospital Staff Entry</span>
            </button>
          </div>

          {/* Staff Role Demo Selector */}
          {portalType === 'staff' && (
            <div className="rounded-xl border border-slate-200 bg-[#F8FAFC] p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <label
                  htmlFor="staff-role-select"
                  className="text-xs font-semibold uppercase tracking-wide text-slate-700"
                >
                  Staff Role Workspace
                </label>
                <span className="text-[11px] text-slate-500">
                  Demo-scoped staff workspace
                </span>
              </div>
              <select
                id="staff-role-select"
                value={selectedStaffRole}
                onChange={(e) => setSelectedStaffRole(e.target.value as UserRole)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium text-slate-900 focus:border-[#0F766E] focus:outline-none"
              >
                {STAFF_ROLES.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
              <p className="text-xs text-slate-600">
                {STAFF_ROLES.find((r) => r.value === selectedStaffRole)?.description}
              </p>
              <p className="text-[11px] text-slate-500">
                Public registration is restricted to patients. Staff workspace testing operates strictly on synthetic hospital records.
              </p>
            </div>
          )}

          {/* Google Sign-In Primary Option */}
          {!isResetView && (
            <button
              type="button"
              disabled={loading}
              onClick={handleGoogleSignIn}
              className="flex w-full items-center justify-center gap-2.5 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer"
            >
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
              <span>
                {portalType === 'staff'
                  ? `Continue with Google as ${
                      STAFF_ROLES.find((r) => r.value === selectedStaffRole)?.label
                    }`
                  : 'Continue with Google'}
              </span>
            </button>
          )}

          <div className="relative flex items-center">
            <div className="grow border-t border-slate-200" />
            <span className="mx-3 shrink-0 text-xs text-slate-400">
              {isResetView ? 'Password Recovery' : 'or use email credentials'}
            </span>
            <div className="grow border-t border-slate-200" />
          </div>

          {/* Sub-mode tabs */}
          {portalType === 'patient' ? (
            <div className="flex items-center gap-4 border-b border-slate-200 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setPatientMode('login');
                  setErrorMsg(null);
                }}
                className={`border-b-2 pb-2 transition-colors cursor-pointer ${
                  patientMode === 'login'
                    ? 'border-[#0F766E] text-[#0F766E]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Patient Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setPatientMode('register');
                  setErrorMsg(null);
                }}
                className={`border-b-2 pb-2 transition-colors cursor-pointer ${
                  patientMode === 'register'
                    ? 'border-[#0F766E] text-[#0F766E]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Patient Registration
              </button>
              <button
                type="button"
                onClick={() => {
                  setPatientMode('reset');
                  setErrorMsg(null);
                }}
                className={`border-b-2 pb-2 transition-colors cursor-pointer ${
                  patientMode === 'reset'
                    ? 'border-[#0F766E] text-[#0F766E]'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Reset Password
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-4 border-b border-slate-200 text-xs font-semibold">
              <button
                type="button"
                onClick={() => {
                  setStaffMode('login');
                  setErrorMsg(null);
                }}
                className={`border-b-2 pb-2 transition-colors cursor-pointer ${
                  staffMode === 'login'
                    ? 'border-slate-900 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Staff Login
              </button>
              <button
                type="button"
                onClick={() => {
                  setStaffMode('reset');
                  setErrorMsg(null);
                }}
                className={`border-b-2 pb-2 transition-colors cursor-pointer ${
                  staffMode === 'reset'
                    ? 'border-slate-900 text-slate-900'
                    : 'border-transparent text-slate-500 hover:text-slate-800'
                }`}
              >
                Reset Password
              </button>
            </div>
          )}

          {/* Feedback messages */}
          {errorMsg && (
            <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-600" />
              <span>{errorMsg}</span>
            </div>
          )}
          {infoMsg && (
            <div className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>{infoMsg}</span>
            </div>
          )}

          {/* Pre-filled Demo Credentials Panel (Inside Login Modal Only) */}
          {portalType === 'patient' && patientMode === 'login' && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Demo Patient Login (Illustration)
                  </p>
                  <p className="font-mono-tabular text-[11px] text-slate-600">
                    {DEMO_PATIENT_CREDENTIALS.email} · {DEMO_PATIENT_CREDENTIALS.passcode}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleFillDemoPatient(false)}
                    className="rounded-lg border border-teal-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-[#0F766E] hover:bg-teal-50 cursor-pointer"
                  >
                    Fill Fields
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFillDemoPatient(true)}
                    className="rounded-lg bg-[#0F766E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#0D655E] cursor-pointer"
                  >
                    Demo Patient Login
                  </button>
                </div>
              </div>
            </div>
          )}

          {portalType === 'staff' && staffMode === 'login' && (
            <div className="rounded-xl border border-slate-300 bg-slate-50 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    Demo Doctor Login (Illustration)
                  </p>
                  <p className="font-mono-tabular text-[11px] text-slate-600">
                    {DEMO_DOCTOR_CREDENTIALS.email} · {DEMO_DOCTOR_CREDENTIALS.passcode}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleFillDemoDoctor(false)}
                    className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-100 cursor-pointer"
                  >
                    Fill Fields
                  </button>
                  <button
                    type="button"
                    onClick={() => handleFillDemoDoctor(true)}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 cursor-pointer"
                  >
                    Demo Doctor Login
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleFormSubmit} className="space-y-3.5">
            {portalType === 'patient' && patientMode === 'register' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Enter your full name"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700">
                Email Address
              </label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={portalType === 'staff' ? 'staff@hospital.org' : 'patient@example.com'}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F766E] focus:outline-none"
              />
            </div>

            {!isResetView && (
              <div>
                <label className="block text-xs font-semibold text-slate-700">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className={`flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold text-white transition-colors disabled:opacity-60 cursor-pointer ${
                portalType === 'staff'
                  ? 'bg-slate-900 hover:bg-slate-800'
                  : 'bg-[#0F766E] hover:bg-[#0D655E]'
              }`}
            >
              {isResetView ? (
                <>
                  <KeyRound className="h-4 w-4" />
                  <span>{loading ? 'Sending...' : 'Send Password Reset Email'}</span>
                </>
              ) : portalType === 'patient' && patientMode === 'register' ? (
                <>
                  <UserPlus className="h-4 w-4" />
                  <span>{loading ? 'Creating Account...' : 'Create Patient Account'}</span>
                </>
              ) : (
                <>
                  <LogIn className="h-4 w-4" />
                  <span>
                    {loading
                      ? 'Signing In...'
                      : portalType === 'staff'
                      ? 'Sign In to Staff Portal'
                      : 'Sign In to Patient Portal'}
                  </span>
                </>
              )}
            </button>
          </form>

          <div className="flex items-center gap-2 text-[11px] text-slate-500">
            <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#0F766E]" />
            <span>
              Protected by Firebase Authentication. Patient and staff permissions are enforced server-side.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
