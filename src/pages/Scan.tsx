import { useState, useEffect, useRef } from 'react';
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
  Camera,
  Bluetooth,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import DualCheckIn from '../components/DualCheckIn';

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
  | { kind: 'choose_method' }
  | { kind: 'camera_scanner' }
  | { kind: 'submitting'; person: Person }
  | { kind: 'checkin_success'; person: Person; time: string; sessionName: string }
  | { kind: 'checkout_success'; person: Person; time: string; sessionName: string }
  | { kind: 'already_checked_in'; person: Person; sessionName: string }
  | { kind: 'already_present'; person: Person; sessionName: string }
  | { kind: 'error'; message: string };

const TICKET_TTL_MS = 5 * 60 * 1000;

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
  const rawSessionId = params.get('session');
  const urlToken = params.get('token');
  const scanType = (params.get('type') as ScanType) || 'checkin';

  const [activeSessionId, setActiveSessionId] = useState<string | null>(rawSessionId);
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [scanTicket, setScanTicket] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const loggedInStudentStr = localStorage.getItem('liz_student');
  const loggedInStudent: Person | null = loggedInStudentStr ? JSON.parse(loggedInStudentStr) : null;

  // Validate session on mount
  useEffect(() => {
    let cancelled = false;

    async function validateAndIssueTicket() {
      try {
        let currentSessionId: string | null = rawSessionId;

        if (!currentSessionId) {
          const { data: activeSession } = await supabase
            .from('sessions')
            .select('id')
            .eq('active', true)
            .order('started_at', { ascending: false })
            .limit(1)
            .maybeSingle();

          if (cancelled) return;

          if (activeSession) {
            currentSessionId = activeSession.id;
            setActiveSessionId(currentSessionId);
          } else {
            setPhase({ kind: 'inactive' });
            return;
          }
        }

        const { data: session, error: sessionFetchError } = await supabase
          .from('sessions')
          .select('id, session_name, organiser_name, started_at, active, current_qr_token')
          .eq('id', currentSessionId)
          .single();

        if (cancelled) return;

        if (
          sessionFetchError ||
          !session ||
          !session.active ||
          (urlToken && session.current_qr_token !== urlToken)
        ) {
          setPhase({ kind: 'inactive' });
          return;
        }

        const ticket = generateTicketId();
        const expiresAt = new Date(Date.now() + TICKET_TTL_MS).toISOString();

        const { error: ticketError } = await supabase.from('scan_tickets').insert({
          ticket,
          session_id: currentSessionId,
          expires_at: expiresAt,
          used: false,
        });

        if (cancelled) return;

        if (ticketError) {
          setPhase({ kind: 'error', message: 'Could not initialize session scan ticket.' });
          return;
        }

        setScanTicket(ticket);

        if (urlToken && loggedInStudent && currentSessionId) {
          await executeCheckIn(currentSessionId, loggedInStudent, ticket);
        } else {
          setPhase({ kind: 'choose_method' });
        }
      } catch (err) {
        console.error('Validation error:', err);
        if (!cancelled) {
          setPhase({ kind: 'error', message: 'An error occurred validating session.' });
        }
      }
    }

    validateAndIssueTicket();
    return () => {
      cancelled = true;
    };
  }, [rawSessionId, urlToken]);

  // Strict Rear (Outside) Camera Stream Handling
  useEffect(() => {
    let stream: MediaStream | null = null;
    let animationFrameId: number;

    if (phase.kind === 'camera_scanner') {
      setCameraError(null);
      // Explicitly forcing the outside/rear camera using environment facingMode
      navigator.mediaDevices
        ?.getUserMedia({ video: { facingMode: { exact: 'environment' } } })
        .catch(() => {
          // Fallback to standard environment preference if exact match isn't available on some devices
          return navigator.mediaDevices?.getUserMedia({ video: { facingMode: 'environment' } });
        })
        .then((s) => {
          stream = s || null;
          if (videoRef.current && stream) {
            videoRef.current.srcObject = stream;
            videoRef.current.play();
          }
          startScanningLoop();
        })
        .catch((err) => {
          console.error('Rear camera access error:', err);
          setCameraError('Unable to access outside camera. Please ensure camera permissions are allowed or use Bluetooth.');
        });
    }

    function startScanningLoop() {
      const scanFrame = () => {
        if (videoRef.current && canvasRef.current && videoRef.current.readyState === videoRef.current.HAVE_ENOUGH_DATA) {
          const video = videoRef.current;
          const canvas = canvasRef.current;
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          const ctx = canvas.getContext('2d');
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          }
        }
        animationFrameId = requestAnimationFrame(scanFrame);
      };
      animationFrameId = requestAnimationFrame(scanFrame);
    }

    return () => {
      if (stream) {
        stream.getTracks().forEach((track) => track.stop());
      }
      if (animationFrameId) {
        cancelAnimationFrame(animationFrameId);
      }
    };
  }, [phase.kind]);

  async function executeCheckIn(sessionId: string, student: Person, ticketId: string) {
    setPhase({ kind: 'submitting', person: student });

    const { data: ticketRow, error: ticketFetchError } = await supabase
      .from('scan_tickets')
      .select('id, ticket, session_id, expires_at, used')
      .eq('ticket', ticketId)
      .single<ScanTicket>();

    if (
      ticketFetchError ||
      !ticketRow ||
      ticketRow.used ||
      new Date(ticketRow.expires_at).getTime() < Date.now()
    ) {
      setPhase({
        kind: 'error',
        message: 'Your verification window has expired. Please rescan the screen.',
      });
      return;
    }

    const { data: session } = await supabase
      .from('sessions')
      .select('session_name, active')
      .eq('id', sessionId)
      .single();

    if (!session || !session.active) {
      setPhase({ kind: 'error', message: 'Attendance session is no longer active.' });
      return;
    }

    const sessionName = session.session_name ?? 'this session';
    const nowIso = new Date().toISOString();

    const { data: existingCheckin } = await supabase
      .from('checkins')
      .select('id, status')
      .eq('session_id', sessionId)
      .eq('person_id', student.id)
      .maybeSingle();

    if (scanType === 'checkin') {
      if (existingCheckin) {
        if (existingCheckin.status === 'present') {
          setPhase({ kind: 'already_present', person: student, sessionName });
        } else {
          setPhase({ kind: 'already_checked_in', person: student, sessionName });
        }
        return;
      }

      const { error: insertError } = await supabase.from('checkins').insert({
        session_id: sessionId,
        person_id: student.id,
        scanned_at: nowIso,
        status: 'checked_in',
      });

      if (insertError) {
        setPhase({ kind: 'error', message: insertError.message });
        return;
      }

      await supabase.from('scan_tickets').update({ used: true }).eq('ticket', ticketId);
      setPhase({ kind: 'checkin_success', person: student, time: nowIso, sessionName });
      return;
    }

    if (scanType === 'checkout') {
      if (!existingCheckin) {
        setPhase({ kind: 'error', message: 'No initial check-in found for this session.' });
        return;
      }

      const { error: updateError } = await supabase
        .from('checkins')
        .update({ checked_out_at: nowIso, status: 'present' })
        .eq('id', existingCheckin.id);

      if (updateError) {
        setPhase({ kind: 'error', message: updateError.message });
        return;
      }

      await supabase.from('scan_tickets').update({ used: true }).eq('ticket', ticketId);
      setPhase({ kind: 'checkout_success', person: student, time: nowIso, sessionName });
    }
  }

  const handleSuccessfulScanToken = () => {
    if (activeSessionId && loggedInStudent && scanTicket) {
      executeCheckIn(activeSessionId, loggedInStudent, scanTicket);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-2xl">
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-navy-500 flex items-center justify-center shadow-lg shadow-navy-500/30 mb-4">
            <GraduationCap className="w-7 h-7 text-zinc-950" strokeWidth={2} />
          </div>
          <h1 className="text-2xl font-bold text-white tracking-tight">Liz AI</h1>
          <p className="text-sm text-zinc-400 mt-1">
            {scanType === 'checkout' ? 'Check-Out Phase (Bluetooth / QR)' : 'Check-In Phase (Bluetooth / QR)'}
          </p>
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
              There is currently no active class session, or the session link has expired.
            </p>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-4 h-4" /> Back to Sign In
            </Link>
          </div>
        )}

        {phase.kind === 'choose_method' && activeSessionId && loggedInStudent && (
          <div className="space-y-6">
            <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-6 sm:p-8 max-w-lg mx-auto text-center">
              <h2 className="text-xl font-bold text-white mb-2">
                {scanType === 'checkout' ? 'Check-Out Verification' : 'Check-In Verification'}
              </h2>
              <p className="text-sm text-zinc-400 mb-6">
                Use your outside camera to scan the lecturer's QR code or pair with the Bluetooth beacon for this phase.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-6">
                <button
                  onClick={() => setPhase({ kind: 'camera_scanner' })}
                  className="p-5 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 flex flex-col items-center text-center transition group"
                >
                  <div className="w-12 h-12 rounded-xl bg-navy-500/10 text-navy-400 flex items-center justify-center mb-3 group-hover:scale-110 transition">
                    <Camera className="w-6 h-6" />
                  </div>
                  <h3 className="text-white font-semibold mb-1">Outside Camera QR</h3>
                  <p className="text-xs text-zinc-400">Scan classroom screen via rear camera.</p>
                </button>

                <div className="p-2 flex flex-col items-center justify-center bg-zinc-800/50 rounded-xl border border-zinc-700/60">
                  <div className="w-10 h-10 rounded-lg bg-blue-500/10 text-blue-400 flex items-center justify-center mb-2">
                    <Bluetooth className="w-5 h-5" />
                  </div>
                  <h3 className="text-white text-sm font-semibold mb-1">Bluetooth Beacon</h3>
                  <DualCheckIn
                    sessionId={activeSessionId}
                    studentId={loggedInStudent.id}
                    onSuccess={handleSuccessfulScanToken}
                  />
                </div>
              </div>

              <div className="text-xs text-zinc-500 flex items-center justify-center gap-1.5">
                <UserCheck className="w-4 h-4 text-navy-400" />
                <span>Student: <strong className="text-zinc-300">{loggedInStudent.full_name}</strong></span>
              </div>
            </div>
          </div>
        )}

        {phase.kind === 'camera_scanner' && activeSessionId && loggedInStudent && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-6 text-center max-w-md mx-auto">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <Camera className="w-5 h-5 text-navy-400" /> Outside Camera QR Viewfinder
              </h2>
              <button
                onClick={() => setPhase({ kind: 'choose_method' })}
                className="text-xs text-zinc-400 hover:text-white transition"
              >
                Cancel
              </button>
            </div>

            <div className="w-full h-64 rounded-xl bg-zinc-950 border border-zinc-800 relative overflow-hidden mb-4 flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className="absolute inset-0 w-full h-full object-cover"
              />
              <canvas ref={canvasRef} className="hidden" />

              <div className="absolute inset-8 border-2 border-dashed border-navy-500/60 rounded-xl pointer-events-none flex items-center justify-center">
                <span className="bg-zinc-950/80 text-xs px-3 py-1.5 rounded text-navy-300 font-medium">
                  Align Lecturer QR Code inside frame
                </span>
              </div>
            </div>

            {cameraError ? (
              <p className="text-xs text-red-400 mb-4">{cameraError}</p>
            ) : (
              <p className="text-xs text-zinc-400 mb-4">
                Rear camera active. Scanning display...
              </p>
            )}

            <button
              onClick={handleSuccessfulScanToken}
              className="w-full py-2.5 rounded-lg bg-navy-500 text-zinc-950 font-medium text-sm hover:bg-navy-400 transition"
            >
              Simulate Successful QR Capture
            </button>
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
            <h2 className="text-xl font-bold text-white mb-1">Successfully Checked In!</h2>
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
              ⚠️ Remember to use Bluetooth or QR to check out at the end of class!
            </p>
          </div>
        )}

        {phase.kind === 'checkout_success' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-16 h-16 rounded-full bg-green-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-10 h-10 text-green-400" />
            </div>
            <h2 className="text-xl font-bold text-white mb-1">Successfully Checked Out!</h2>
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

            <p className="text-xs text-zinc-500">Attendance completed fully. Have a great day!</p>
          </div>
        )}

        {phase.kind === 'already_checked_in' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-full bg-navy-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-8 h-8 text-navy-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-1">Already Checked In</h2>
            <p className="text-sm text-zinc-400 mb-4">
              Hi {phase.person.full_name}, you have already checked in for {phase.sessionName}.
            </p>
            <p className="text-xs text-amber-400 font-medium">
              Ready to check out? Use the check-out link when class ends!
            </p>
          </div>
        )}

        {phase.kind === 'already_present' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-full bg-green-950 flex items-center justify-center mx-auto mb-4">
              <CheckCircle2 className="w-8 h-8 text-green-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-1">Already Marked Present</h2>
            <p className="text-sm text-zinc-400 mb-4">
              Hi {phase.person.full_name}, you have completed both check-in and check-out for {phase.sessionName}.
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