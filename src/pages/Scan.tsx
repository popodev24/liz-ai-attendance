import { useState, useEffect, type FormEvent } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  GraduationCap,
  ArrowLeft,
  AlertCircle,
  Hash,
  Loader2,
  CheckCircle2,
  UserCheck,
  Clock,
  XCircle,
} from 'lucide-react';
import { supabase } from '../lib/supabase';

type Session = {
  id: string;
  session_name: string;
  organiser_name: string;
  started_at: string;
  active: boolean;
};

type Person = {
  id: string;
  full_name: string;
  id_number: string;
  role: string;
};

type Phase =
  | { kind: 'loading' }
  | { kind: 'inactive' }
  | { kind: 'lookup' }
  | { kind: 'checking_in'; person: Person }
  | { kind: 'success'; person: Person; scannedAt: string; sessionName: string }
  | { kind: 'already'; person: Person; sessionName: string }
  | { kind: 'error'; message: string };

export default function Scan() {
  const [params] = useSearchParams();
  const sessionId = params.get('session');

  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [idNumber, setIdNumber] = useState('');
  const [lookupError, setLookupError] = useState('');

  // Validate session on mount
  useEffect(() => {
    let cancelled = false;

    async function validate() {
      if (!sessionId) {
        if (!cancelled) setPhase({ kind: 'inactive' });
        return;
      }

      const { data: session } = await supabase
        .from('sessions')
        .select('id, session_name, organiser_name, started_at, active')
        .eq('id', sessionId)
        .single();

      if (cancelled) return;

      if (!session || !session.active) {
        setPhase({ kind: 'inactive' });
        return;
      }

      setPhase({ kind: 'lookup' });
    }

    validate();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  async function handleLookup(e: FormEvent) {
    e.preventDefault();
    if (!sessionId || !idNumber.trim()) return;

    setLookupError('');

    const { data: person } = await supabase
      .from('people')
      .select('id, full_name, id_number, role')
      .eq('id_number', idNumber.trim())
      .single();

    if (!person) {
      setLookupError('No one found with that ID number. Make sure you registered first.');
      return;
    }

    // Check for existing check-in
    const { data: existing } = await supabase
      .from('checkins')
      .select('id')
      .eq('session_id', sessionId)
      .eq('person_id', person.id)
      .maybeSingle();

    if (existing) {
      const { data: session } = await supabase
        .from('sessions')
        .select('session_name')
        .eq('id', sessionId)
        .single();

      setPhase({
        kind: 'already',
        person: person as Person,
        sessionName: session?.session_name ?? 'this session',
      });
      return;
    }

    // Create check-in
    setPhase({ kind: 'checking_in', person: person as Person });

    const scannedAt = new Date().toISOString();
    const { error } = await supabase.from('checkins').insert({
      session_id: sessionId,
      person_id: person.id,
      scanned_at: scannedAt,
    });

    if (error) {
      setPhase({ kind: 'error', message: error.message });
      return;
    }

    const { data: session } = await supabase
      .from('sessions')
      .select('session_name')
      .eq('id', sessionId)
      .single();

    setPhase({
      kind: 'success',
      person: person as Person,
      scannedAt,
      sessionName: session?.session_name ?? 'this session',
    });
  }

  function formatTime(iso: string) {
    return new Date(iso).toLocaleString([], {
      weekday: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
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
          <p className="text-sm text-slate-500 mt-1">Check-in</p>
        </div>

        {/* Loading */}
        {phase.kind === 'loading' && (
          <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-8 flex flex-col items-center">
            <Loader2 className="w-8 h-8 animate-spin text-navy-500 mb-3" />
            <p className="text-sm text-slate-500">Validating session...</p>
          </div>
        )}

        {/* Inactive / not found */}
        {phase.kind === 'inactive' && (
          <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-8 text-center">
            <div className="w-14 h-14 rounded-full bg-red-50 flex items-center justify-center mx-auto mb-4">
              <XCircle className="w-8 h-8 text-red-500" />
            </div>
            <h2 className="text-lg font-semibold text-navy-900 mb-2">Session Unavailable</h2>
            <p className="text-sm text-slate-500 mb-6">
              This session is no longer active or doesn't exist.
            </p>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-navy-700 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Registration
            </Link>
          </div>
        )}

        {/* Lookup form */}
        {phase.kind === 'lookup' && (
          <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-6 sm:p-8">
            <h2 className="text-lg font-semibold text-navy-900 mb-1">Check In</h2>
            <p className="text-sm text-slate-500 mb-6">
              Enter your ID / Employee Number to mark yourself present.
            </p>

            <form onSubmit={handleLookup} className="space-y-5" noValidate>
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
                      if (lookupError) setLookupError('');
                    }}
                    placeholder="e.g. 1234567"
                    autoComplete="off"
                    autoFocus
                    className="w-full pl-10 pr-3 py-3 rounded-lg border border-slate-200 bg-slate-50 text-navy-900 text-lg placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-navy-500 transition"
                  />
                </div>
              </div>

              {lookupError && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <span>{lookupError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={!idNumber.trim()}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-lg bg-navy-700 text-white font-medium hover:bg-navy-800 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition active:scale-[0.99]"
              >
                <UserCheck className="w-5 h-5" />
                Check In
              </button>
            </form>
          </div>
        )}

        {/* Checking in */}
        {phase.kind === 'checking_in' && (
          <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-8 flex flex-col items-center">
            <Loader2 className="w-8 h-8 animate-spin text-navy-500 mb-3" />
            <p className="text-sm text-slate-500">Marking you present...</p>
          </div>
        )}

        {/* Success */}
        {phase.kind === 'success' && (
          <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-8 text-center animate-[fadeIn_0.4s_ease-out]">
            <div className="w-16 h-16 rounded-full bg-green-50 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-10 h-10 text-green-500" />
            </div>
            <h2 className="text-xl font-bold text-navy-900 mb-1">You're marked present</h2>
            <p className="text-base text-slate-600 mb-5">for {phase.sessionName}</p>

            <div className="bg-slate-50 rounded-xl p-4 mb-6 text-left space-y-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-navy-600" />
                <span className="text-sm text-slate-500">Name</span>
                <span className="ml-auto text-sm font-medium text-navy-900">{phase.person.full_name}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-navy-600" />
                <span className="text-sm text-slate-500">Time</span>
                <span className="ml-auto text-sm font-medium text-navy-900">{formatTime(phase.scannedAt)}</span>
              </div>
            </div>

            <p className="text-xs text-slate-400">You can close this page now.</p>
          </div>
        )}

        {/* Already checked in */}
        {phase.kind === 'already' && (
          <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-8 text-center animate-[fadeIn_0.4s_ease-out]">
            <div className="w-14 h-14 rounded-full bg-navy-50 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-8 h-8 text-navy-500" />
            </div>
            <h2 className="text-lg font-semibold text-navy-900 mb-1">You're already marked present</h2>
            <p className="text-sm text-slate-500 mb-1">for {phase.sessionName}</p>
            <p className="text-sm text-slate-500 mb-6">
              Nice to see you, {phase.person.full_name}!
            </p>
            <p className="text-xs text-slate-400">You can close this page now.</p>
          </div>
        )}

        {/* Error */}
        {phase.kind === 'error' && (
          <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-8 text-center">
            <div className="w-14 h-14 rounded-full bg-red-50 flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-8 h-8 text-red-500" />
            </div>
            <h2 className="text-lg font-semibold text-navy-900 mb-2">Something went wrong</h2>
            <p className="text-sm text-slate-500 mb-6">{phase.message}</p>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-navy-700 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Registration
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
