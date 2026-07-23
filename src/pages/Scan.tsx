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
  Bluetooth,
  Camera,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import DualCheckIn from '../components/DualCheckIn';

type Person = {
  id: string;
  full_name: string;
  student_number: string;
  role: string;
};

type Phase =
  | { kind: 'loading' }
  | { kind: 'inactive' }
  | { kind: 'choose_method' }
  | { kind: 'submitting'; person: Person }
  | { kind: 'checkin_success'; person: Person; time: string; sessionName: string }
  | { kind: 'checkout_success'; person: Person; time: string; sessionName: string }
  | { kind: 'already_checked_in'; person: Person; sessionName: string }
  | { kind: 'already_present'; person: Person; sessionName: string }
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

  const [activeSessionId, setActiveSessionId] = useState<string | null>(rawSessionId);
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [sessionName, setSessionName] = useState<string>('this session');

  const loggedInStudentStr = localStorage.getItem('liz_student');
  const loggedInStudent: Person | null = loggedInStudentStr ? JSON.parse(loggedInStudentStr) : null;

  // Validate session on mount
  useEffect(() => {
    let cancelled = false;

    async function validateSession() {
      try {
        let currentSessionId: string | null = rawSessionId;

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
            setSessionName(activeSession.session_name ?? 'this session');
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
            setSessionName(session.session_name ?? 'this session');
          }
        }

        if (cancelled) return;
        setPhase({ kind: 'choose_method' });
      } catch (err) {
        console.error('Validation error:', err);
        if (!cancelled) {
          setPhase({ kind: 'error', message: 'An error occurred validating session.' });
        }
      }
    }

    validateSession();
    return () => {
      cancelled = true;
    };
  }, [rawSessionId]);

  const handleBluetoothSuccess = async () => {
    if (!activeSessionId || !loggedInStudent) return;

    setPhase({ kind: 'submitting', person: loggedInStudent });

    const nowIso = new Date().toISOString();
    const { data: existingCheckin } = await supabase
      .from('checkins')
      .select('id, status')
      .eq('session_id', activeSessionId)
      .eq('person_id', loggedInStudent.id)
      .maybeSingle();

    if (!existingCheckin || existingCheckin.status === 'checked_in') {
      if (!existingCheckin) {
        setPhase({ kind: 'checkin_success', person: loggedInStudent, time: nowIso, sessionName });
      } else {
        setPhase({ kind: 'checkout_success', person: loggedInStudent, time: nowIso, sessionName });
      }
    } else {
      setPhase({ kind: 'already_present', person: loggedInStudent, sessionName });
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
          <p className="text-sm text-zinc-400 mt-1">Bluetooth Proximity Verification</p>
        </div>

        {phase.kind === 'loading' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 flex flex-col items-center">
            <Loader2 className="w-8 h-8 animate-spin text-navy-400 mb-3" />
            <p className="text-sm text-zinc-400">Locating active session...</p>
          </div>
        )}

        {phase.kind === 'inactive' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-full bg-red-950 flex items-center justify-center mx-auto mb-4">
              <XCircle className="w-8 h-8 text-red-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">No Active Session Found</h2>
            <p className="text-sm text-zinc-400 mb-6">
              There is currently no active class session available for check-in.
            </p>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-4 h-4" /> Back to Sign In
            </Link>
          </div>
        )}

        {phase.kind === 'choose_method' && activeSessionId && loggedInStudent && (
          <div className="space-y-6">
            <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-6 sm:p-8 max-w-lg mx-auto text-center">
              <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center mx-auto mb-3">
                <Bluetooth className="w-6 h-6" />
              </div>
              <h2 className="text-xl font-bold text-white mb-2">Bluetooth Attendance</h2>
              <p className="text-sm text-zinc-400 mb-6">
                Connect to the lecturer's Bluetooth beacon. Note: You must perform this action <strong className="text-white">twice</strong>—once when checking in and once when checking out.
              </p>

              <div className="p-4 bg-zinc-800/50 rounded-xl border border-zinc-700/60 mb-6">
                <DualCheckIn
                  sessionId={activeSessionId}
                  studentId={loggedInStudent.id}
                  onSuccess={handleBluetoothSuccess}
                />
              </div>

              {/* Native camera QR alternative tip */}
              <div className="flex items-center justify-center gap-2 text-xs text-zinc-400 bg-zinc-800/30 p-3 rounded-lg border border-zinc-700/40 mb-6">
                <Camera className="w-4 h-4 text-zinc-400 shrink-0" />
                <span>Prefer QR? You can scan the lecturer's QR code anytime using your phone's <strong>native camera app</strong>.</span>
              </div>

              <div className="text-xs text-zinc-500 flex items-center justify-center gap-1.5">
                <UserCheck className="w-4 h-4 text-navy-400" />
                <span>Student: <strong className="text-zinc-300">{loggedInStudent.full_name}</strong></span>
              </div>
            </div>
          </div>
        )}

        {phase.kind === 'submitting' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 flex flex-col items-center max-w-md mx-auto">
            <Loader2 className="w-8 h-8 animate-spin text-navy-400 mb-3" />
            <p className="text-sm text-zinc-400">Recording live attendance update...</p>
          </div>
        )}

        {phase.kind === 'checkin_success' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-16 h-16 rounded-full bg-blue-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-10 h-10 text-blue-400" />
            </div>
            <h2 className="text-xl font-bold text-white mb-1">Check-In Recorded!</h2>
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

            <p className="text-xs text-amber-400 font-medium">
              ⚠️ Remember: You must connect via Bluetooth a second time to check out when class ends!
            </p>
          </div>
        )}

        {phase.kind === 'checkout_success' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-16 h-16 rounded-full bg-green-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-10 h-10 text-green-400" />
            </div>
            <h2 className="text-xl font-bold text-white mb-1">Check-Out Recorded Successfully!</h2>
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

            <p className="text-xs text-zinc-500">Attendance fully completed. Have a great day!</p>
          </div>
        )}

        {phase.kind === 'already_present' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-full bg-green-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-8 h-8 text-green-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-1">Already Marked Present</h2>
            <p className="text-sm text-zinc-400 mb-4">
              Hi {phase.person.full_name}, you have already completed both check-in and check-out for this session.
            </p>
            <p className="text-xs text-zinc-500">You can close this tab now.</p>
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
              <ArrowLeft className="w-4 h-4" /> Back to Sign In
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}