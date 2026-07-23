import { useState, type FormEvent } from 'react';
import { User, Hash, GraduationCap, Loader2, CheckCircle2, AlertCircle, CalendarPlus, LogIn, UserPlus } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '../lib/supabase';

type Role = 'Student' | 'Staff' | '';

type Status =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'success'; name: string }
  | { kind: 'error'; message: string };

export default function Registration() {
  const navigate = useNavigate();
  
  // Toggle between Registration and Sign-In mode
  const [isSignIn, setIsSignIn] = useState(false);

  // Form State
  const [fullName, setFullName] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [role, setRole] = useState<Role>('');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  // Validation
  const isRegistrationValid =
    fullName.trim().length > 0 &&
    idNumber.trim().length > 0 &&
    (role === 'Student' || role === 'Staff');

  const isSignInValid = idNumber.trim().length > 0;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (status.kind === 'loading') return;

    setStatus({ kind: 'loading' });
    const trimmedIdNumber = idNumber.trim();
    const trimmedFullName = fullName.trim();

    // ==========================================
    // 1. SIGN IN LOGIC (FOR RETURNING STUDENTS)
    // ==========================================
    if (isSignIn) {
      const { data: existingPerson, error: lookupError } = await supabase
        .from('people')
        .select('*')
        .eq('student_number', trimmedIdNumber)
        .maybeSingle();

      if (lookupError) {
        setStatus({ kind: 'error', message: lookupError.message });
        return;
      }

      if (!existingPerson) {
        setStatus({
          kind: 'error',
          message: 'No user found with this ID / Employee Number. Please register first.',
        });
        return;
      }

      // Store student details in localStorage for session handling if needed
      localStorage.setItem('liz_student', JSON.stringify(existingPerson));

      // Direct student to the scan/check-in page
      navigate('/scan');
      return;
    }

    // ==========================================
    // 2. REGISTRATION LOGIC (NEW USERS)
    // ==========================================
    if (!isRegistrationValid) return;

    // Pre-check: has this ID / Employee Number already registered?
    const { data: existingPerson, error: lookupError } = await supabase
      .from('people')
      .select('id')
      .eq('student_number', trimmedIdNumber)
      .maybeSingle();

    if (lookupError) {
      setStatus({ kind: 'error', message: lookupError.message });
      return;
    }

    if (existingPerson) {
      setStatus({ kind: 'error', message: 'You are already registered. Switch to Sign In below!' });
      return;
    }

    const { error } = await supabase
      .from('people')
      .insert({
        full_name: trimmedFullName,
        student_number: trimmedIdNumber,
        role,
      });

    if (error) {
      const isDuplicate =
        error.code === '23505' ||
        error.message?.toLowerCase().includes('duplicate key') ||
        error.message?.toLowerCase().includes('unique constraint');

      if (isDuplicate) {
        setStatus({ kind: 'error', message: 'You are already registered. Switch to Sign In below!' });
        return;
      }

      setStatus({ kind: 'error', message: error.message });
      return;
    }

    setStatus({ kind: 'success', name: trimmedFullName });
    setFullName('');
    setIdNumber('');
    setRole('');
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        {/* Brand */}
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-navy-700 flex items-center justify-center shadow-lg shadow-navy-900/20 mb-4">
            <GraduationCap className="w-7 h-7 text-white" strokeWidth={2} />
          </div>
          <h1 className="text-2xl font-bold text-navy-900 tracking-tight">Liz AI</h1>
          <p className="text-sm text-slate-500 mt-1">
            {isSignIn ? 'Student Check-In Portal' : 'Registration System'}
          </p>
        </div>

        {/* Mode Toggle Tabs */}
        <div className="flex bg-slate-200 p-1 rounded-xl mb-4 text-sm font-medium">
          <button
            type="button"
            onClick={() => {
              setIsSignIn(false);
              setStatus({ kind: 'idle' });
            }}
            className={`flex-1 py-2 rounded-lg flex items-center justify-center gap-2 transition ${
              !isSignIn
                ? 'bg-white text-navy-900 shadow-sm'
                : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            <UserPlus className="w-4 h-4" />
            Register
          </button>
          <button
            type="button"
            onClick={() => {
              setIsSignIn(true);
              setStatus({ kind: 'idle' });
            }}
            className={`flex-1 py-2 rounded-lg flex items-center justify-center gap-2 transition ${
              isSignIn
                ? 'bg-white text-navy-900 shadow-sm'
                : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            <LogIn className="w-4 h-4" />
            Sign In
          </button>
        </div>

        {/* Card */}
        <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-navy-900 mb-1">
            {isSignIn ? 'Welcome Back!' : 'Liz AI — Registration'}
          </h2>
          <p className="text-sm text-slate-500 mb-6">
            {isSignIn
              ? 'Enter your ID / Employee Number to log in and check in.'
              : 'Enter your details to register as a new user.'}
          </p>

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            {/* Full Name (Hidden in Sign In Mode) */}
            {!isSignIn && (
              <div>
                <label htmlFor="fullName" className="block text-sm font-medium text-navy-900 mb-1.5">
                  Full Name
                </label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                  <input
                    id="fullName"
                    type="text"
                    value={fullName}
                    onChange={(e) => {
                      setFullName(e.target.value);
                      if (status.kind !== 'idle') setStatus({ kind: 'idle' });
                    }}
                    placeholder="Jane Doe"
                    autoComplete="name"
                    className="w-full pl-10 pr-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-navy-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-navy-500 transition"
                  />
                </div>
              </div>
            )}

            {/* ID / Employee Number (Required for both) */}
            <div>
              <label htmlFor="idNumber" className="block text-sm font-medium text-navy-900 mb-1.5">
                ID / Employee Number
              </label>
              <div className="relative">
                <Hash className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400" />
                <input
                  id="idNumber"
                  type="text"
                  value={idNumber}
                  onChange={(e) => {
                    setIdNumber(e.target.value);
                    if (status.kind !== 'idle') setStatus({ kind: 'idle' });
                  }}
                  placeholder="e.g. 1234567"
                  className="w-full pl-10 pr-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-navy-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-navy-500 transition"
                />
              </div>
            </div>

            {/* Role (Hidden in Sign In Mode) */}
            {!isSignIn && (
              <div>
                <label htmlFor="role" className="block text-sm font-medium text-navy-900 mb-1.5">
                  Role
                </label>
                <select
                  id="role"
                  value={role}
                  onChange={(e) => {
                    setRole(e.target.value as Role);
                    if (status.kind !== 'idle') setStatus({ kind: 'idle' });
                  }}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-navy-500 transition appearance-none bg-[url('data:image/svg+xml;charset=US-ASCII,%3Csvg%20xmlns%3D%22http%3A//www.w3.org/2000/svg%22%20width%3D%2212%22%20height%3D%2212%22%20viewBox%3D%220%200%2024%2024%22%20fill%3D%22none%22%20stroke%3D%22%2364748b%22%20stroke-width%3D%222%22%20stroke-linecap%3D%22round%22%20stroke-linejoin%3D%22round%22%3E%3Cpolyline%20points%3D%226%209%2012%2015%2018%209%22%3E%3C/polyline%3E%3C/svg%3E')] bg-no-repeat bg-[right_0.75rem_center] pr-10"
                >
                  <option value="" disabled>
                    Select a role
                  </option>
                  <option value="Student">Student</option>
                  <option value="Staff">Staff</option>
                </select>
              </div>
            )}

            {/* Submit */}
            <button
              type="submit"
              disabled={
                status.kind === 'loading' ||
                (isSignIn ? !isSignInValid : !isRegistrationValid)
              }
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-navy-700 text-white font-medium hover:bg-navy-800 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition active:scale-[0.99]"
            >
              {status.kind === 'loading' ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  {isSignIn ? 'Signing In...' : 'Registering...'}
                </>
              ) : isSignIn ? (
                'Sign In & Check In'
              ) : (
                'Register'
              )}
            </button>

            {/* Feedback */}
            {status.kind === 'success' && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-green-50 border border-green-200 text-green-800 text-sm">
                <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                <span>
                  <span className="font-medium">{status.name}</span> has been registered successfully! You can now click <strong>Sign In</strong> above.
                </span>
              </div>
            )}

            {status.kind === 'error' && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{status.message}</span>
              </div>
            )}
          </form>
        </div>

        {/* Start a Session (For Lecturers / Organisers) */}
        <a
          href="/organiser"
          className="mt-5 w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border border-navy-200 text-navy-700 font-medium hover:bg-navy-50 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:ring-offset-2 transition active:scale-[0.99]"
        >
          <CalendarPlus className="w-5 h-5" />
          Lecturer / Organiser Portal
        </a>

        <p className="text-center text-xs text-slate-400 mt-6">
          Liz AI · Attendance System
        </p>
      </div>
    </div>
  );
}