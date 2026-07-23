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
  | { kind: 'ready'; person: Person; sessionName: string; scanType: ScanType }
  | { kind: 'submitting' }
  | { kind: 'checkin_success'; person: Person; time: string; sessionName: string }
  | { kind: 'checkout_success'; person: Person; time: string; sessionName: string }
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
  
  const typeParam = params.get('type');
  const scanType: ScanType = typeParam === 'checkout' ? 'checkout' : 'checkin';

  const [activeSessionId, setActiveSessionId] = useState<string | null>(rawSessionId);
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });

  const loggedInStudentStr = localStorage.getItem('liz_student');
  const loggedInStudent: Person | null = loggedInStudentStr ? JSON.parse(loggedInStudentStr) : null;

  // Validate session and student on mount
  useEffect(() => {
    let cancelled = false;

    async function validateQRScan() {
      try {
        if (!loggedInStudent) {
          setPhase({ kind: 'error', message: 'Please sign in to your student account first before scanning.' });
          return;
        }

        let currentSessionId: string | null = rawSessionId;
        let sessionName = 'this session';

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
            sessionName = activeSession.session_name ?? 'this session';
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
            sessionName = session.session_name ?? 'this session';
            setActiveSessionId(currentSessionId);
          } else {
            setPhase({ kind: 'inactive' });
            return;
          }
        }

        if (cancelled) return;
        setPhase({ kind: 'ready', person: loggedInStudent, sessionName, scanType });
      } catch (err) {
        console.error('QR validation error:', err);
        if (!cancelled) {
          setPhase({ kind: 'error', message: 'An error occurred processing the QR scan.' });
        }
      }
    }

    validateQRScan();
    return () => {
      cancelled = true;
    };
  }, [rawSessionId, scanType, loggedInStudent]);

  const handleConfirmQR = async () => {
    if (!activeSessionId || !loggedInStudent) return;

    setPhase({ kind: 'submitting' });
    const nowIso = new Date().toISOString();

    try {
      const { data: existingCheckin } = await supabase
        .from('checkins')
        .select('id, status')
        .eq('session_id', activeSessionId)
        .eq('person_id', loggedInStudent.id)
        .maybeSingle();

      if (scanType === 'checkin') {
        if (!existingCheckin) {
          const { error: insertError } = await supabase.from('checkins').insert({
            session_id: activeSessionId,
            person_id: loggedInStudent.id,
            scanned_at: nowIso,
            status: 'checked_in',
            checkin_method: 'qr',
          });
          if (insertError) throw insertError;
        }
        
        // Fetch session name for display
        const { data: sessData } = await supabase.from('sessions').select('session_name').eq('id', activeSessionId).single();
        const sName = sessData?.session_name ?? 'this session';

        setPhase({ kind: 'checkin_success', person: loggedInStudent, time: nowIso, sessionName: sName });
      } else {
        // Checkout
        if (existingCheckin && existingCheckin.status === 'checked_in') {
          const { error: updateError } = await supabase
            .from('checkins')
            .update({
              checked_out_at: nowIso,
              status: 'present',
              checkin_method: 'qr',
            })
            .eq('id', existingCheckin.id);

          if (updateError) throw updateError;
        } else if (!existingCheckin) {
          // If they missed check-in but are checking out
          const { error: insertError } = await supabase.from('checkins').insert({
            session_id: activeSessionId,
            person_id: loggedInStudent.id,
            scanned_at: nowIso,
            checked_out_at: nowIso,
            status: 'present',
            checkin_method: 'qr',
          });
          if (insertError) throw insertError;
        }

        const { data: sessData } = await supabase.from('sessions').select('session_name').eq('id', activeSessionId).single();
        const sName = sessData?.session_name ?? 'this session';

        setPhase({ kind: 'checkout_success', person: loggedInStudent, time: nowIso, sessionName: sName });
      }
    } catch (err: any) {
      console.error('QR submission error:', err);
      setPhase({ kind: 'error', message: err.message || 'Failed to record attendance via QR.' });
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
            <p className="text-sm text-zinc-400">Verifying QR session...</p>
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

        {phase.kind === 'ready' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-6 sm:p-8 max-w-lg mx-auto text-center">
            <div className="w-12 h-12 rounded-xl bg-green-500/10 text-green-400 flex items-center justify-center mx-auto mb-3">
              <QrCode className="w-6 h-6" />
            </div>
            <h2 className="text-xl font-bold text-white mb-1">
              {phase.scanType === 'checkin' ? 'QR Code Check-In' : 'QR Code Check-Out'}
            </h2>
            <p className="text-sm text-zinc-400 mb-6">
              Session: <strong className="text-zinc-200">{phase.sessionName}</strong>
            </p>

            <div className="p-4 bg-zinc-800/50 rounded-xl border border-zinc-700/60 mb-6 space-y-4">
              <div className="text-xs text-zinc-400 flex items-center justify-center gap-1.5">
                <UserCheck className="w-4 h-4 text-navy-400" />
                <span>Student: <strong className="text-zinc-200">{phase.person.full_name}</strong> ({phase.person.student_number})</span>
              </div>

              <button
                onClick={handleConfirmQR}
                className="w-full py-4 px-6 rounded-xl bg-green-600 hover:bg-green-500 text-white font-semibold flex items-center justify-center gap-2 shadow-lg shadow-green-600/30 transition"
              >
                <CheckCircle2 className="w-5 h-5" />
                <span>Confirm {phase.scanType === 'checkin' ? 'Check-In' : 'Check-Out'}</span>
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
            <div className="w-16 h-16 rounded-full bg-green-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-10 h-10 text-green-400" />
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