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

// Session type removed: not used in this file

type Person = {
  id: string;
  full_name: string;
  student_number: string;
  role: string;
};

type ScanTicket = {
  id: string;
  ticket: string;
  session_id: string;
  expires_at: string;
  used: boolean;
  created_at: string;
};

type Phase =
  | { kind: 'loading' }
  | { kind: 'inactive' }
  | { kind: 'lookup' }
  | { kind: 'checking_in'; person: Person }
  | { kind: 'success'; person: Person; scannedAt: string; sessionName: string }
  | { kind: 'already'; person: Person; sessionName: string }
  | { kind: 'error'; message: string };

// How long a scan ticket remains valid after the QR code has been validated,
// giving the student enough time to type their student number.
const TICKET_TTL_MS = 5 * 60 * 1000; // 5 minutes

// Fallback UUID generator for non-secure contexts (http, some in-app browsers)
// where crypto.randomUUID() is unavailable.
function generateTicketId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export default function Scan() {
  const [params] = useSearchParams();
  const sessionId = params.get('session');
  const urlToken = params.get('token');

  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [idNumber, setIdNumber] = useState('');
  const [lookupError, setLookupError] = useState('');
  const [scanTicket, setScanTicket] = useState<string | null>(null);

  // Validate session and token on mount, then issue a scan ticket
  useEffect(() => {
    let cancelled = false;

    async function validate() {
      try {
        if (!sessionId || !urlToken) {
          if (!cancelled) setPhase({ kind: 'inactive' });
          return;
        }

        // Fetch the session from Supabase
        const { data: session, error: sessionFetchError } = await supabase
          .from('sessions')
          .select('id, session_name, organiser_name, started_at, active, current_qr_token')
          .eq('id', sessionId)
          .single();

        if (cancelled) return;

        if (sessionFetchError) {
          console.error('Session fetch error:', sessionFetchError);
          setPhase({ kind: 'error', message: 'Could not load session. Please rescan the QR code.' });
          return;
        }

        // Match against the current QR rotation token at scan time
        if (!session || !session.active || session.current_qr_token !== urlToken) {
          setPhase({ kind: 'inactive' });
          return;
        }

        // QR is valid: issue a one-time scan ticket so the student doesn't
        // get invalidated if the QR rotates while they're typing.
        const ticket = generateTicketId();
        const expiresAt = new Date(Date.now() + TICKET_TTL_MS).toISOString();

        const { error: ticketError } = await supabase.from('scan_tickets').insert({
          ticket,
          session_id: sessionId,
          expires_at: expiresAt,
          used: false,
        });

        if (cancelled) return;

        if (ticketError) {
          console.error('Ticket insert error:', ticketError);
          setPhase({ kind: 'error', message: 'Could not start check-in. Please rescan the QR code.' });
          return;
        }

        setScanTicket(ticket);
        setPhase({ kind: 'lookup' });
      } catch (err) {
        console.error('Unexpected error during validation:', err);
        if (!cancelled) {
          setPhase({ kind: 'error', message: 'Something went wrong validating this session.' });
        }
      }
    }

    validate();
    return () => {
      cancelled = true;
    };
  }, [sessionId, urlToken]);

  async function handleLookup(e: FormEvent) {
    e.preventDefault();
    if (!sessionId || !idNumber.trim() || !scanTicket) return;

    setLookupError('');

    const { data: person } = await supabase
      .from('people')
      .select('id, full_name, student_number, role')
      .eq('student_number', idNumber.trim())
      .single();

    if (!person) {
      setLookupError('No one found with that number. Make sure you registered first.');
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

    // 1. Validate the scan ticket instead of re-checking the rotating QR token
    const { data: ticketRow, error: ticketFetchError } = await supabase
      .from('scan_tickets')
      .select('id, ticket, session_id, expires_at, used, created_at')
      .eq('ticket', scanTicket)
      .single<ScanTicket>();

    if (ticketFetchError || !ticketRow) {
      setPhase({ kind: 'error', message: 'Invalid or expired QR code. Please scan the live screen!' });
      return;
    }

    if (ticketRow.used) {
      setPhase({ kind: 'error', message: 'This check-in link has already been used.' });
      return;
    }

    if (new Date(ticketRow.expires_at).getTime() < Date.now()) {
      setPhase({ kind: 'error', message: 'Invalid or expired QR code. Please scan the live screen!' });
      return;
    }

    // 2. Insert the attendance record
    const { error } = await supabase.from('checkins').insert({
      session_id: sessionId,
      person_id: person.id,
      scanned_at: scannedAt,
    });

    if (error) {
      setPhase({ kind: 'error', message: error.message });
      return;
    }

    // 3. Mark the scan ticket as used
    await supabase
      .from('scan_tickets')
      .update({ used: true })
      .eq('ticket', scanTicket);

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
    <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        {/* Brand */}
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-navy-500 flex items-center justify-center shadow-lg shadow-navy-500/30 mb-4">
            <GraduationCap className="w-7 h-7 text-zinc-950" strokeWidth={2} />
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Liz AI</h1>
          <p className="text-sm text-zinc-400 mt-1">Check-in</p>
        </div>

               {/* Loading Phase */}
        {phase.kind === 'loading' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl shadow-black/40 border border-zinc-800 p-8 flex flex-col items-center">
            <Loader2 className="w-8 h-8 animate-spin text-navy-400 mb-3" />
            <p className="text-sm text-zinc-400">Validating session...</p>
          </div>
        )}

        {/* Lookup Phase - This is what was missing! */}
    

        {/* Inactive / not found */}
        {phase.kind === 'inactive' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl shadow-black/40 border border-zinc-800 p-8 text-center">
            <div className="w-14 h-14 rounded-full bg-red-950 flex items-center justify-center mx-auto mb-4">
              <XCircle className="w-8 h-8 text-red-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">Session Unavailable</h2>
            <p className="text-sm text-zinc-400 mb-6">
              This session is no longer active or doesn't exist.
            </p>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Registration
            </Link>
          </div>
        )}

        {/* Lookup form */}
        {phase.kind === 'lookup' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl shadow-black/40 border border-zinc-800 p-6 sm:p-8">
            <h2 className="text-lg font-semibold text-white mb-1">Check In</h2>
            <p className="text-sm text-zinc-400 mb-6">
              Enter your ID / Employee Number to mark yourself present.
            </p>

            <form onSubmit={handleLookup} className="space-y-5" noValidate>
              <div>
                <label htmlFor="idNumber" className="block text-sm font-medium text-white mb-1.5">
                  ID / Employee Number
                </label>
                <div className="relative">
                  <Hash className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-zinc-500" />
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
                    className="w-full pl-10 pr-3 py-3 rounded-lg border border-zinc-700 bg-zinc-800 text-white text-lg placeholder:text-zinc-500 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-navy-500 transition"
                  />
                </div>
              </div>

              {lookupError && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-red-950 border border-red-900 text-red-300 text-sm">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <span>{lookupError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={!idNumber.trim()}
                className="w-full flex items-center justify-center gap-2 py-3 rounded-lg bg-navy-500 text-zinc-950 font-medium hover:bg-navy-400 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:ring-offset-2 focus:ring-offset-zinc-900 disabled:opacity-50 disabled:cursor-not-allowed transition active:scale-[0.99]"
              >
                <UserCheck className="w-5 h-5" />
                Check In
              </button>
            </form>
          </div>
        )}

        {/* Checking in */}
        {phase.kind === 'checking_in' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl shadow-black/40 border border-zinc-800 p-8 flex flex-col items-center">
            <Loader2 className="w-8 h-8 animate-spin text-navy-400 mb-3" />
            <p className="text-sm text-zinc-400">Marking you present...</p>
          </div>
        )}

        {/* Success */}
        {phase.kind === 'success' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl shadow-black/40 border border-zinc-800 p-8 text-center animate-[fadeIn_0.4s_ease-out]">
            <div className="w-16 h-16 rounded-full bg-green-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-10 h-10 text-green-400" />
            </div>
            <h2 className="text-xl font-bold text-white mb-1">You're marked present</h2>
            <p className="text-base text-zinc-300 mb-5">for {phase.sessionName}</p>

            <div className="bg-zinc-800 rounded-xl p-4 mb-6 text-left space-y-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-navy-400" />
                <span className="text-sm text-zinc-400">Name</span>
                <span className="ml-auto text-sm font-medium text-white">{phase.person.full_name}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-navy-400" />
                <span className="text-sm text-zinc-400">Time</span>
                <span className="ml-auto text-sm font-medium text-white">{formatTime(phase.scannedAt)}</span>
              </div>
            </div>

            <p className="text-xs text-zinc-500">You can close this page now.</p>
          </div>
        )}

        {/* Already checked in */}
        {phase.kind === 'already' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl shadow-black/40 border border-zinc-800 p-8 text-center animate-[fadeIn_0.4s_ease-out]">
            <div className="w-14 h-14 rounded-full bg-navy-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-8 h-8 text-navy-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-1">You're already marked present</h2>
            <p className="text-sm text-zinc-400 mb-1">for {phase.sessionName}</p>
            <p className="text-sm text-zinc-400 mb-6">
              Nice to see you, {phase.person.full_name}!
            </p>
            <p className="text-xs text-zinc-500">You can close this page now.</p>
          </div>
        )}

        {/* Error */}
        {phase.kind === 'error' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl shadow-black/40 border border-zinc-800 p-8 text-center">
            <div className="w-14 h-14 rounded-full bg-red-950 flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-8 h-8 text-red-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">Something went wrong</h2>
            <p className="text-sm text-zinc-400 mb-6">{phase.message}</p>
            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition"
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