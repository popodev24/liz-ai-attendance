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
  | { kind: 'no_student_profile' }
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

  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;

    async function processQrScan() {
      try {
        if (!rawSessionId) {
          setPhase({ kind: 'inactive' });
          return;
        }

        const loggedInStudentStr = localStorage.getItem('liz_student');
        if (!loggedInStudentStr) {
          setPhase({ kind: 'no_student_profile' });
          return;
        }

        const person: Person = JSON.parse(loggedInStudentStr);

        const { data: session, error: sessionError } = await supabase
          .from('sessions')
          .select('session_name, active')
          .eq('id', rawSessionId)
          .single();

        if (cancelled) return;

        if (sessionError || !session) {
          setPhase({ kind: 'inactive' });
          return;
        }

        const sessionName = session.session_name ?? 'this session';
        const nowIso = new Date().toISOString();

        const { data: existingCheckin } = await supabase
          .from('checkins')
          .select('*')
          .eq('session_id', rawSessionId)
          .eq('person_id', person.id)
          .maybeSingle();

        if (scanType === 'checkin') {
          if (!existingCheckin) {
            const { error: insertError } = await supabase.from('checkins').insert({
              session_id: rawSessionId,
              person_id: person.id,
              scanned_at: nowIso,
              status: 'checked_in',
              checkin_method: 'qr',
            });
            if (insertError) throw insertError;
            if (!cancelled) setPhase({ kind: 'checkin_success', person, time: nowIso, sessionName });
          } else if (existingCheckin.status === 'checked_in') {
            if (!cancelled) setPhase({ kind: 'already_scanned', person, sessionName });
          } else {
            if (!cancelled) setPhase({ kind: 'already_present', person, sessionName });
          }
        } else {
          if (!existingCheckin || existingCheckin.status !== 'checked_in') {
            if (existingCheckin && existingCheckin.status === 'present') {
              if (!cancelled) setPhase({ kind: 'already_present', person, sessionName });
            } else {
              if (!cancelled) setPhase({ kind: 'did_not_check_in', person, sessionName });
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

          if (!cancelled) setPhase({ kind: 'checkout_success', person, time: nowIso, sessionName });
        }
      } catch (err: any) {
        console.error('QR Scan processing error:', err);
        if (!cancelled) {
          setPhase({ kind: 'error', message: err.message || 'Failed to process attendance scan.' });
        }
      }
    }

    processQrScan();
    return () => {
      cancelled = true;
    };
  }, [rawSessionId, scanType]);

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-2xl">
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-navy-500 flex items-center justify-center shadow-lg shadow-navy-500/30 mb-4">
            <GraduationCap className="w-7 h-7 text-zinc-950" strokeWidth={2} />
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Liz AI Attendance</h1>
          <p className="text-sm text-zinc-400 mt-1">Attendance Verification System</p>
        </div>

        {phase.kind === 'loading' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 flex flex-col items-center max-w-md mx-auto text-center">
            <Loader2 className="w-8 h-8 animate-spin text-navy-400 mb-3" />
            <p className="text-sm text-zinc-400">Processing QR Code scan...</p>
          </div>
        )}

        {phase.kind === 'inactive' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-full bg-red-950 flex items-center justify-center mx-auto mb-4">
              <XCircle className="w-8 h-8 text-red-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">Invalid or Inactive Session</h2>
            <p className="text-sm text-zinc-400 mb-6">
              The QR code scanned is either invalid or the class session has ended.
            </p>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-4 h-4" /> Back to Home
            </Link>
          </div>
        )}

        {phase.kind === 'no_student_profile' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-full bg-amber-950 flex items-center justify-center mx-auto mb-4">
              <AlertCircle className="w-8 h-8 text-amber-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">Student Profile Not Found</h2>
            <p className="text-sm text-zinc-400 mb-6">
              Please register or set up your student profile on the dashboard before scanning class QR codes.
            </p>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-4 h-4" /> Go to Dashboard
            </Link>
          </div>
        )}

        {phase.kind === 'submitting' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 flex flex-col items-center max-w-md mx-auto text-center">
            <Loader2 className="w-8 h-8 animate-spin text-navy-400 mb-3" />
            <p className="text-sm text-zinc-400">Recording attendance...</p>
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

            <p className="text-xs text-amber-400 font-medium mb-6">
              ⚠️ You are checked in. Do not forget to check out when class ends to be marked present.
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
            <p className="text-sm text-zinc-300 mb-6">You have already scanned for this session.</p>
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
            <h2 className="text-xl font-bold text-white mb-1">Check-Out Recorded!</h2>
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
            <p className="text-sm text-zinc-300 mb-6">You're already marked present for this session.</p>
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
            <p className="text-sm text-zinc-300 mb-6">You did not check in at the start of the session.</p>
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