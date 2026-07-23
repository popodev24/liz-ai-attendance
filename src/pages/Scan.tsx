import { useState, useEffect } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  GraduationCap,
  ArrowLeft,
  AlertCircle,
  Loader2,
  CheckCircle2,
  UserCheck,
  Clock,
  XCircle,
  QrCode,
  Search,
} from 'lucide-react';
import { supabase } from '../lib/supabase';

type Person = {
  id: string;
  full_name: string;
  student_number: string;
  role: string;
};

type ScanType = 'checkin' | 'checkout';

type Phase =
  | { kind: 'loading' }
  | { kind: 'inactive' }
  | { kind: 'enter_student'; sessionName: string; scanType: ScanType }
  | { kind: 'ready_checkin'; person: Person; sessionName: string }
  | { kind: 'ready_checkout'; person: Person; sessionName: string }
  | { kind: 'submitting' }
  | { kind: 'checkin_success'; person: Person; time: string; sessionName: string }
  | { kind: 'already_scanned'; person: Person; sessionName: string }
  | { kind: 'checkout_success'; person: Person; time: string; sessionName: string }
  | { kind: 'already_present'; person: Person; sessionName: string }
  | { kind: 'did_not_check_in'; person: Person; sessionName: string }
  | { kind: 'error'; message: string };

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
  const rawSessionId = params.get('session');
  const typeParam = params.get('type');
  const scanType: ScanType = typeParam === 'checkout' ? 'checkout' : 'checkin';

  const [activeSessionId, setActiveSessionId] = useState<string | null>(rawSessionId);
  const [sessionName, setSessionName] = useState<string>('this session');
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });

  const loggedInStudentStr = localStorage.getItem('liz_student');
  const initialStudent: Person | null = loggedInStudentStr ? JSON.parse(loggedInStudentStr) : null;
  const [studentInput, setStudentInput] = useState<string>(initialStudent?.student_number ?? '');

  // Step 1: Validate session on mount
  useEffect(() => {
    let cancelled = false;

    async function validateSession() {
      try {
        let currentSessionId: string | null = rawSessionId;
        let sName = 'this session';

        if (!currentSessionId) {
          const { data: activeSession } = await supabase
            .from('sessions')
            .select('id, session_name')
            .eq('active', true)
            .order('started_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (cancelled) return;

          if (activeSession) {
            currentSessionId = activeSession.id;
            setActiveSessionId(currentSessionId);
            sName = activeSession.session_name ?? 'this session';
          } else {
            setPhase({ kind: 'inactive' });
            return;
          }
        } else {
          const { data: session } = await supabase
            .from('sessions')
            .select('session_name, active')
            .eq('id', currentSessionId)
            .single();

          if (session) {
            sName = session.session_name ?? 'this session';
            setActiveSessionId(currentSessionId);
          } else {
            setPhase({ kind: 'inactive' });
            return;
          }
        }

        if (cancelled) return;
        setSessionName(sName);
        setPhase({ kind: 'enter_student', sessionName: sName, scanType });
      } catch (err) {
        console.error('Session validation error:', err);
        if (!cancelled) {
          setPhase({ kind: 'error', message: 'An error occurred validating the session.' });
        }
      }
    }

    validateSession();
    return () => {
      cancelled = true;
    };
  }, [rawSessionId, scanType]);

  // Step 2: Handle Student Number entry & lookup
  const handleLookupStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentInput.trim() || !activeSessionId) return;

    setPhase({ kind: 'loading' });

    try {
      const { data: person, error: personError } = await supabase
        .from('people')
        .select('*')
        .eq('student_number', studentInput.trim())
        .maybeSingle();

      if (personError) throw personError;

      if (!person) {
        setPhase({ kind: 'error', message: 'Student number not found. Please check your student or ID number and try again.' });
        return;
      }

      // Save student to local storage for convenience
      localStorage.setItem('liz_student', JSON.stringify(person));

      // Check existing check-in status for this session
      const { data: existingCheckin } = await supabase
        .from('checkins')
        .select('*')
        .eq('session_id', activeSessionId)
        .eq('person_id', person.id)
        .maybeSingle();

      if (scanType === 'checkin') {
        if (existingCheckin && existingCheckin.status === 'checked_in') {
          setPhase({ kind: 'already_scanned', person, sessionName });
        } else if (existingCheckin && existingCheckin.status === 'present') {
          setPhase({ kind: 'already_present', person, sessionName });
        } else {
          setPhase({ kind: 'ready_checkin', person, sessionName });
        }
      } else {
        // Checkout scan - enforce that they must have a valid checked_in record
        if (!existingCheckin || existingCheckin.status !== 'checked_in') {
          if (existingCheckin && existingCheckin.status === 'present') {
            setPhase({ kind: 'already_present', person, sessionName });
          } else {
            setPhase({ kind: 'did_not_check_in', person, sessionName });
          }
        } else {
          setPhase({ kind: 'ready_checkout', person, sessionName });
        }
      }
    } catch (err: any) {
      console.error('Student lookup error:', err);
      setPhase({ kind: 'error', message: err.message || 'Failed to lookup student.' });
    }
  };

  // Step 3: Confirm Check-In or Check-Out
  const handleConfirmAction = async (person: Person, actionType: ScanType) => {
    if (!activeSessionId) return;

    setPhase({ kind: 'submitting' });
    const nowIso = new Date().toISOString();

    try {
      const { data: existingCheckin } = await supabase
        .from('checkins')
        .select('*')
        .eq('session_id', activeSessionId)
        .eq('person_id', person.id)
        .maybeSingle();

      if (actionType === 'checkin') {
        if (!existingCheckin) {
          const { error: insertError } = await supabase.from('checkins').insert({
            session_id: activeSessionId,
            person_id: person.id,
            scanned_at: nowIso,
            status: 'checked_in',
            checkin_method: 'qr',
          });
          if (insertError) throw insertError;
        } else if (existingCheckin.status === 'checked_in') {
          setPhase({ kind: 'already_scanned', person, sessionName });
          return;
        } else {
          setPhase({ kind: 'already_present', person, sessionName });
          return;
        }
        setPhase({ kind: 'checkin_success', person, time: nowIso, sessionName });
      } else {
        // Checkout action - enforce restriction
        if (!existingCheckin || existingCheckin.status !== 'checked_in') {
          if (existingCheckin && existingCheckin.status === 'present') {
            setPhase({ kind: 'already_present', person, sessionName });
          } else {
            setPhase({ kind: 'did_not_check_in', person, sessionName });
          }
          return;
        }

        const { error: updateError } = await supabase
          .from('checkins')
          .update({
            checked_out_at: nowIso,
            status: 'present',
            checkin_method: 'qr',
          })
          .eq('id', existingCheckin.id);
        if (updateError) throw updateError;

        setPhase({ kind: 'checkout_success', person, time: nowIso, sessionName });
      }
    } catch (err: any) {
      console.error('Confirmation error:', err);
      setPhase({ kind: 'error', message: err.message || 'Failed to record attendance.' });
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-2xl">
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-navy-500 flex items-center justify-center shadow-lg shadow-navy-500/30 mb-4">
            <GraduationCap className="w-7 h-7 text-zinc-950" strokeWidth={2} />
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Liz AI Attendance</h1>
          <p className="text-sm text-zinc-400 mt-1">QR Code Proximity Verification</p>
        </div>

        {phase.kind === 'loading' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 flex flex-col items-center">
            <Loader2 className="w-8 h-8 animate-spin text-navy-400 mb-3" />
            <p className="text-sm text-zinc-400">Loading QR session...</p>
          </div>
        )}

        {phase.kind === 'inactive' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-full bg-red-950 flex items-center justify-center mx-auto mb-4">
              <XCircle className="w-8 h-8 text-red-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">No Active Session Found</h2>
            <p className="text-sm text-zinc-400 mb-6">
              The scanned QR code does not point to an active class session.
            </p>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-4 h-4" /> Back to Home
            </Link>
          </div>
        )}

        {phase.kind === 'enter_student' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-6 sm:p-8 max-w-md mx-auto">
            <div className="w-12 h-12 rounded-xl bg-green-500/10 text-green-400 flex items-center justify-center mx-auto mb-3">
              <QrCode className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-bold text-white text-center mb-1">
              {phase.scanType === 'checkin' ? 'QR Code Check-In' : 'QR Code Check-Out'}
            </h2>
            <p className="text-sm text-zinc-400 text-center mb-6">
              Session: <strong className="text-zinc-200">{phase.sessionName}</strong>
            </p>

            <form onSubmit={handleLookupStudent} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Enter your Student or ID Number
                </label>
                <div className="relative">
                  <span className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-zinc-500">
                    <Search className="w-4 h-4" />
                  </span>
                  <input
                    type="text"
                    required
                    value={studentInput}
                    onChange={(e) => setStudentInput(e.target.value)}
                    placeholder="e.g. STU12345"
                    className="w-full pl-10 pr-4 py-3 bg-zinc-800/80 border border-zinc-700 rounded-xl text-white placeholder-zinc-500 focus:outline-none focus:border-navy-500 text-sm"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-3.5 px-6 rounded-xl bg-green-600 hover:bg-green-500 text-white font-semibold flex items-center justify-center gap-2 shadow-lg shadow-green-600/30 transition text-sm"
              >
                <span>Continue</span>
              </button>
            </form>

            <div className="mt-6 text-center">
              <Link to="/" className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-navy-400 transition">
                <ArrowLeft className="w-3.5 h-3.5" /> Back to Dashboard
              </Link>
            </div>
          </div>
        )}

        {phase.kind === 'ready_checkin' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-6 sm:p-8 max-w-lg mx-auto text-center">
            <div className="w-12 h-12 rounded-xl bg-green-500/10 text-green-400 flex items-center justify-center mx-auto mb-3">
              <QrCode className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-bold text-white mb-1">Confirm Check-In</h2>
            <p className="text-sm text-zinc-400 mb-6">
              Session: <strong className="text-zinc-200">{phase.sessionName}</strong>
            </p>

            <div className="p-4 bg-zinc-800/50 rounded-xl border border-zinc-700/60 mb-6 space-y-4">
              <div className="text-xs text-zinc-400 flex items-center justify-center gap-1.5">
                <UserCheck className="w-4 h-4 text-navy-400" />
                <span>Student: <strong className="text-zinc-200">{phase.person.full_name}</strong> ({phase.person.student_number})</span>
              </div>

              <button
                onClick={() => handleConfirmAction(phase.person, 'checkin')}
                className="w-full py-4 px-6 rounded-xl bg-green-600 hover:bg-green-500 text-white font-semibold flex items-center justify-center gap-2 shadow-lg shadow-green-600/30 transition"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>Confirm Check-In</span>
              </button>
            </div>

            <Link to="/" className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-3.5 h-3.5" /> Cancel / Back to Dashboard
            </Link>
          </div>
        )}

        {phase.kind === 'ready_checkout' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-6 sm:p-8 max-w-lg mx-auto text-center">
            <div className="w-12 h-12 rounded-xl bg-green-500/10 text-green-400 flex items-center justify-center mx-auto mb-3">
              <QrCode className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-bold text-white mb-1">Confirm Check-Out</h2>
            <p className="text-sm text-zinc-400 mb-6">
              Session: <strong className="text-zinc-200">{phase.sessionName}</strong>
            </p>

            <div className="p-4 bg-zinc-800/50 rounded-xl border border-zinc-700/60 mb-6 space-y-4">
              <div className="text-xs text-zinc-400 flex items-center justify-center gap-1.5">
                <UserCheck className="w-4 h-4 text-navy-400" />
                <span>Student: <strong className="text-zinc-200">{phase.person.full_name}</strong> ({phase.person.student_number})</span>
              </div>

              <button
                onClick={() => handleConfirmAction(phase.person, 'checkout')}
                className="w-full py-4 px-6 rounded-xl bg-green-600 hover:bg-green-500 text-white font-semibold flex items-center justify-center gap-2 shadow-lg shadow-green-600/30 transition"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>Confirm Check-Out</span>
              </button>
            </div>

            <Link to="/" className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-3.5 h-3.5" /> Cancel / Back to Dashboard
            </Link>
          </div>
        )}

        {phase.kind === 'submitting' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 flex flex-col items-center max-w-md mx-auto">
            <Loader2 className="w-8 h-8 animate-spin text-navy-400 mb-3" />
            <p className="text-sm text-zinc-400">Recording attendance via QR...</p>
          </div>
        )}

        {phase.kind === 'checkin_success' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-16 h-16 rounded-full bg-blue-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-10 h-10 text-blue-400" />
            </div>
            <h2 className="text-xl font-bold text-white mb-1">Check-In Recorded via QR!</h2>
            <p className="text-base text-zinc-300 mb-5">for {phase.sessionName}</p>

            <div className="bg-zinc-800 rounded-xl p-4 mb-6 text-left space-y-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-navy-400" />
                <span className="text-sm text-zinc-400">Student</span>
                <span className="ml-auto text-sm font-medium text-white">{phase.person.full_name}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-navy-400" />
                <span className="text-sm text-zinc-400">Time Recorded</span>
                <span className="ml-auto text-sm font-medium text-white">{formatTime(phase.time)}</span>
              </div>
            </div>

            <p className="text-xs text-amber-400 font-medium mb-6">
              ⚠️ You are checked in. Do not forget to check out to be marked present.
            </p>

            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-4 h-4" /> Return to Dashboard
            </Link>
          </div>
        )}

        {phase.kind === 'already_scanned' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-full bg-amber-950 flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-8 h-8 text-amber-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">Already Checked In</h2>
            <p className="text-sm text-zinc-300 mb-6">You have already scanned, you are signed in.</p>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-4 h-4" /> Return to Dashboard
            </Link>
          </div>
        )}

        {phase.kind === 'checkout_success' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-16 h-16 rounded-full bg-green-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-10 h-10 text-green-400" />
            </div>
            <h2 className="text-xl font-bold text-white mb-1">Check-Out Recorded via QR!</h2>
            <p className="text-base text-zinc-300 mb-5">for {phase.sessionName}</p>

            <div className="bg-zinc-800 rounded-xl p-4 mb-6 text-left space-y-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-5 h-5 text-navy-400" />
                <span className="text-sm text-zinc-400">Student</span>
                <span className="ml-auto text-sm font-medium text-white">{phase.person.full_name}</span>
              </div>
              <div className="flex items-center gap-2">
                <Clock className="w-5 h-5 text-navy-400" />
                <span className="text-sm text-zinc-400">Time Recorded</span>
                <span className="ml-auto text-sm font-medium text-white">{formatTime(phase.time)}</span>
              </div>
            </div>

            <p className="text-xs text-green-400 font-medium mb-6">
              You've checked out. You are now marked present.
            </p>

            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-4 h-4" /> Return to Dashboard
            </Link>
          </div>
        )}

        {phase.kind === 'already_present' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-full bg-green-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-8 h-8 text-green-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">Already Marked Present</h2>
            <p className="text-sm text-zinc-300 mb-6">You're already marked present.</p>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-4 h-4" /> Return to Dashboard
            </Link>
          </div>
        )}

        {phase.kind === 'did_not_check_in' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-full bg-red-950 flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-8 h-8 text-red-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">Did Not Check In</h2>
            <p className="text-sm text-zinc-300 mb-6">You did not check in. Talk to your lecturer.</p>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-4 h-4" /> Return to Dashboard
            </Link>
          </div>
        )}

        {phase.kind === 'error' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-full bg-red-950 flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-8 h-8 text-red-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">Notice</h2>
            <p className="text-sm text-zinc-400 mb-6">{phase.message}</p>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-4 h-4" /> Back to Home
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}