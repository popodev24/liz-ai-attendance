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
  LogOut,
} from 'lucide-react';
import { supabase } from '../lib/supabase';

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

type ScanType = 'checkin' | 'checkout';

type Phase =
  | { kind: 'loading' }
  | { kind: 'inactive' }
  | { kind: 'lookup' }
  | { kind: 'submitting'; person: Person }
  | { kind: 'checkin_success'; person: Person; time: string; sessionName: string }
  | { kind: 'checkout_success'; person: Person; time: string; sessionName: string }
  | { kind: 'already_checked_in'; person: Person; sessionName: string }
  | { kind: 'already_present'; person: Person; sessionName: string }
  | { kind: 'error'; message: string };

const TICKET_TTL_MS = 5 * 60 * 1000; // 5 minutes form completion window

function generateTicketId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID();
    } catch {
      // Fallback
    }
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function formatTime(iso: string) {
  return new Intl.DateTimeFormat('en-ZA', {
    timeZone: 'Africa/Johannesburg',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

export default function Scan() {
  const [params] = useSearchParams();
  const sessionId = params.get('session');
  const urlToken = params.get('token');
  const scanType = (params.get('type') as ScanType) || 'checkin';

  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [idNumber, setIdNumber] = useState('');
  const [lookupError, setLookupError] = useState('');
  const [scanTicket, setScanTicket] = useState<string | null>(null);

  // Validate live QR token on scan load and issue a 5-minute ticket
  useEffect(() => {
    let cancelled = false;

    async function validateAndIssueTicket() {
      try {
        if (!sessionId || !urlToken) {
          if (!cancelled) setPhase({ kind: 'inactive' });
          return;
        }

        const { data: session, error: sessionFetchError } = await supabase
          .from('sessions')
          .select('id, session_name, organiser_name, started_at, active, current_qr_token')
          .eq('id', sessionId)
          .single();

        if (cancelled) return;

        if (sessionFetchError || !session || !session.active || session.current_qr_token !== urlToken) {
          setPhase({ kind: 'inactive' });
          return;
        }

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
          setPhase({ kind: 'error', message: 'Could not initialize scan verification. Please rescan.' });
          return;
        }

        setScanTicket(ticket);
        setPhase({ kind: 'lookup' });
      } catch (err) {
        console.error('Unexpected validation error:', err);
        if (!cancelled) {
          setPhase({ kind: 'error', message: 'An error occurred validating session.' });
        }
      }
    }

    validateAndIssueTicket();
    return () => {
      cancelled = true;
    };
  }, [sessionId, urlToken]);

  async function handleLookup(e: FormEvent) {
    e.preventDefault();
    if (!sessionId || !idNumber.trim() || !scanTicket) return;

    setLookupError('');

    const { data: peopleData } = await supabase
    .rpc('verify_person', { p_student_number: idNumber.trim() });

    const person = peopleData && peopleData.length > 0 ? peopleData[0] : null;

    if (!person) {
      setLookupError('No registered student found with that ID. Please register first.');
      return;
    }

    setPhase({ kind: 'submitting', person: person as Person });

    // Validate ticket expiration & usage state
    const { data: ticketRow, error: ticketFetchError } = await supabase
      .from('scan_tickets')
      .select('id, ticket, session_id, expires_at, used')
      .eq('ticket', scanTicket)
      .single<ScanTicket>();

    if (
      ticketFetchError ||
      !ticketRow ||
      ticketRow.used ||
      new Date(ticketRow.expires_at).getTime() < Date.now()
    ) {
      setPhase({
        kind: 'error',
        message: 'Your 5-minute verification window has expired. Please rescan the active screen.',
      });
      return;
    }

    const { data: session } = await supabase
      .from('sessions')
      .select('session_name, active')
      .eq('id', sessionId)
      .single();

    if (!session || !session.active) {
      setPhase({
        kind: 'error',
        message: 'Attendance for this session has been closed by the lecturer.',
      });
      return;
    }

    const sessionName = session.session_name ?? 'this session';
    const nowIso = new Date().toISOString();

    const { data: existingCheckin } = await supabase
      .from('checkins')
      .select('id, status, scanned_at, checked_out_at')
      .eq('session_id', sessionId)
      .eq('person_id', person.id)
      .maybeSingle();

    // STAGE 1: CHECK-IN
    if (scanType === 'checkin') {
      if (existingCheckin) {
        if (existingCheckin.status === 'present') {
          setPhase({ kind: 'already_present', person: person as Person, sessionName });
        } else {
          setPhase({ kind: 'already_checked_in', person: person as Person, sessionName });
        }
        return;
      }

      const { error: insertError } = await supabase.from('checkins').insert({
        session_id: sessionId,
        person_id: person.id,
        scanned_at: nowIso,
        status: 'checked_in',
      });

      if (insertError) {
        setPhase({ kind: 'error', message: insertError.message });
        return;
      }

      // Mark ticket as completed
      await supabase.from('scan_tickets').update({ used: true }).eq('ticket', scanTicket);
      setPhase({ kind: 'checkin_success', person: person as Person, time: nowIso, sessionName });
      return;
    }

    // STAGE 3: CHECK-OUT
    if (scanType === 'checkout') {
      if (!existingCheckin) {
        setPhase({
          kind: 'error',
          message: 'No initial check-in found for this session. Please speak with your lecturer.',
        });
        return;
      }

      if (existingCheckin.status === 'present') {
        setPhase({ kind: 'already_present', person: person as Person, sessionName });
        return;
      }

      const { data: updatedCheckin, error: updateError } = await supabase
        .from('checkins')
        .update({
          checked_out_at: nowIso,
          status: 'present',
        })
        .eq('id', existingCheckin.id)
        .select();

      if (updateError) {
        setPhase({
          kind: 'error',
          message: updateError.message,
        });
        return;
      }

      if (!updatedCheckin || updatedCheckin.length === 0) {
        setPhase({
          kind: 'error',
          message: 'No attendance record was updated.',
        });
        return;
      }

      // Mark ticket as completed
      await supabase.from('scan_tickets').update({ used: true }).eq('ticket', scanTicket);
      setPhase({ kind: 'checkout_success', person: person as Person, time: nowIso, sessionName });
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-navy-500 flex items-center justify-center shadow-lg shadow-navy-500/30 mb-4">
            <GraduationCap className="w-7 h-7 text-zinc-950" strokeWidth={2} />
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Liz AI</h1>
          <p className="text-sm text-zinc-400 mt-1">
            {scanType === 'checkout' ? 'Check-Out Phase' : 'Check-In Phase'}
          </p>
        </div>

        {phase.kind === 'loading' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 flex flex-col items-center">
            <Loader2 className="w-8 h-8 animate-spin text-navy-400 mb-3" />
            <p className="text-sm text-zinc-400">Verifying session token...</p>
          </div>
        )}

        {phase.kind === 'inactive' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center">
            <div className="w-14 h-14 rounded-full bg-red-950 flex items-center justify-center mx-auto mb-4">
              <XCircle className="w-8 h-8 text-red-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">QR Code Expired or Session Inactive</h2>
            <p className="text-sm text-zinc-400 mb-6">
              This QR code is no longer active. Please scan the current live screen.
            </p>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-4 h-4" /> Back to Registration
            </Link>
          </div>
        )}

        {phase.kind === 'lookup' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-6 sm:p-8">
            <h2 className="text-lg font-semibold text-white mb-1">
              {scanType === 'checkout' ? 'Check Out' : 'Check In'}
            </h2>
            <p className="text-sm text-zinc-400 mb-6">Enter your ID / Employee number to submit.</p>

            <form onSubmit={handleLookup} className="space-y-5" noValidate>
              <div>
                <label htmlFor="idNumber" className="block text-sm font-medium text-white mb-1.5">
                  Student / Employee ID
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
                {scanType === 'checkout' ? (
                  <>
                    <LogOut className="w-5 h-5" /> Complete Check-Out
                  </>
                ) : (
                  <>
                    <UserCheck className="w-5 h-5" /> Confirm Check-In
                  </>
                )}
              </button>
            </form>
          </div>
        )}

        {phase.kind === 'submitting' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 flex flex-col items-center">
            <Loader2 className="w-8 h-8 animate-spin text-navy-400 mb-3" />
            <p className="text-sm text-zinc-400">Submitting attendance record...</p>
          </div>
        )}

        {phase.kind === 'checkin_success' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center">
            <div className="w-16 h-16 rounded-full bg-blue-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-10 h-10 text-blue-400" />
            </div>
            <h2 className="text-xl font-bold text-white mb-1">Checked In Successfully!</h2>
            <p className="text-base text-zinc-300 mb-5">for {phase.sessionName}</p>

            <div className="bg-zinc-800 rounded-xl p-4 mb-6 text-left space-y-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-navy-400" />
                <span className="text-sm text-zinc-400">Student</span>
                <span className="ml-auto text-sm font-medium text-white">{phase.person.full_name}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-navy-400" />
                <span className="text-sm text-zinc-400">Check-In Time</span>
                <span className="ml-auto text-sm font-medium text-white">{formatTime(phase.time)}</span>
              </div>
            </div>

            <p className="text-xs text-amber-400 font-medium">
              ⚠️ Remember: You must scan again at the end of class to be marked fully present!
            </p>
          </div>
        )}

        {phase.kind === 'checkout_success' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center">
            <div className="w-16 h-16 rounded-full bg-green-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-10 h-10 text-green-400" />
            </div>
            <h2 className="text-xl font-bold text-white mb-1">Fully Marked Present!</h2>
            <p className="text-base text-zinc-300 mb-5">for {phase.sessionName}</p>

            <div className="bg-zinc-800 rounded-xl p-4 mb-6 text-left space-y-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-navy-400" />
                <span className="text-sm text-zinc-400">Student</span>
                <span className="ml-auto text-sm font-medium text-white">{phase.person.full_name}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-navy-400" />
                <span className="text-sm text-zinc-400">Check-Out Time</span>
                <span className="ml-auto text-sm font-medium text-white">{formatTime(phase.time)}</span>
              </div>
            </div>

            <p className="text-xs text-zinc-500">Attendance completed. Have a great day!</p>
          </div>
        )}

        {phase.kind === 'already_checked_in' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center">
            <div className="w-14 h-14 rounded-full bg-navy-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-8 h-8 text-navy-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-1">Already Checked In</h2>
            <p className="text-sm text-zinc-400 mb-4">
              Hi {phase.person.full_name}, you have already checked in for {phase.sessionName}.
            </p>
            <p className="text-xs text-amber-400 font-medium">
              Don't forget to scan the Check-Out QR code at the end of class!
            </p>
          </div>
        )}

        {phase.kind === 'already_present' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center">
            <div className="w-14 h-14 rounded-full bg-green-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-8 h-8 text-green-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-1">Already Marked Present</h2>
            <p className="text-sm text-zinc-400 mb-4">
              Hi {phase.person.full_name}, you've already completed both scans for {phase.sessionName}.
            </p>
            <p className="text-xs text-zinc-500">You can close this tab now.</p>
          </div>
        )}

        {phase.kind === 'error' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center">
            <div className="w-14 h-14 rounded-full bg-red-950 flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-8 h-8 text-red-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">Notice</h2>
            <p className="text-sm text-zinc-400 mb-6">{phase.message}</p>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-4 h-4" /> Back to Registration
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}