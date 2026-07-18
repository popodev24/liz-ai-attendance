import { useState, type FormEvent } from 'react';
import { User, Hash, GraduationCap, Loader2, CheckCircle2, AlertCircle, CalendarPlus } from 'lucide-react';
import { supabase } from '../lib/supabase';

type Role = 'Student' | 'Staff' | '';

type Status =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'success'; name: string }
  | { kind: 'error'; message: string };

// Postgres unique_violation error code
const UNIQUE_VIOLATION_CODE = '23505';

export default function Registration() {
  const [fullName, setFullName] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [role, setRole] = useState<Role>('');
  const [status, setStatus] = useState<Status>({ kind: 'idle' });

  const isValid =
    fullName.trim().length > 0 &&
    idNumber.trim().length > 0 &&
    (role === 'Student' || role === 'Staff');

 async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isValid || status.kind === 'loading') return;

    setStatus({ kind: 'loading' });

    const trimmedIdNumber = idNumber.trim();
    const trimmedFullName = fullName.trim();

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
      setStatus({ kind: 'error', message: 'You are already registered.' });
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
      // Catch duplicate registrations however Postgres reports them,
      // whether via error code or the raw constraint message.
      const isDuplicate =
        error.code === '23505' ||
        error.message?.toLowerCase().includes('duplicate key') ||
        error.message?.toLowerCase().includes('unique constraint');

      if (isDuplicate) {
        setStatus({ kind: 'error', message: 'You are already registered.' });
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
          <p className="text-sm text-slate-500 mt-1">Registration</p>
        </div>

        {/* Card */}
        <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-navy-900 mb-1">Liz AI — Registration</h2>
          <p className="text-sm text-slate-500 mb-6">Enter your details to register.</p>

          <form onSubmit={handleSubmit} className="space-y-5" noValidate>
            {/* Full Name */}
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

            {/* ID / Employee Number */}
            <div>
              <label htmlFor="idNumber" className="block text-sm font-medium text-navy-900 mb-1.5">
                ID / Employee Number
              </label>
              <div className="relative">
                <Hash className="absolute left-3 top-1/2 --translate-y-1/2 w-5 h-5 text-slate-400" />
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

            {/* Role */}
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

            {/* Submit */}
            <button
              type="submit"
              disabled={!isValid || status.kind === 'loading'}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-navy-700 text-white font-medium hover:bg-navy-800 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition active:scale-[0.99]"
            >
              {status.kind === 'loading' ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Registering...
                </>
              ) : (
                'Register'
              )}
            </button>

            {/* Feedback */}
            {status.kind === 'success' && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-green-50 border border-green-200 text-green-800 text-sm">
                <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
                <span>
                  <span className="font-medium">{status.name}</span> has been registered successfully.
                </span>
              </div>
            )}

            {status.kind === 'error' && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>
                  {status.message}
                </span>
              </div>
            )}
          </form>
        </div>

        {/* Start a Session */}
        <a
          href="/organiser"
          className="mt-5 w-full flex items-center justify-center gap-2 py-2.5 rounded-lg border border-navy-200 text-navy-700 font-medium hover:bg-navy-50 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:ring-offset-2 transition active:scale-[0.99]"
        >
          <CalendarPlus className="w-5 h-5" />
          Start a Session
        </a>

        <p className="text-center text-xs text-slate-400 mt-6">
          Liz AI · Registration System
        </p>
      </div>
    </div>
  );
}