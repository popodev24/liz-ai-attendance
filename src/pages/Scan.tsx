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
  Bluetooth,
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
  | { kind: 'enter_student'; scanType: ScanType; isQrScan: boolean }
  | { kind: 'bluetooth_scan'; person: Person; scanType: ScanType }
  | { kind: 'loading_bluetooth'; person: Person; scanType: ScanType }
  | { kind: 'bluetooth_error'; person: Person; scanType: ScanType; message: string }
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
  const isQrScan = Boolean(rawSessionId);

  const [activeSessionId, setActiveSessionId] = useState<string | null>(rawSessionId);
  const [sessionName, setSessionName] = useState<string>('this session');
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });

  const loggedInStudentStr = localStorage.getItem('liz_student');
  const initialStudent: Person | null = loggedInStudentStr ? JSON.parse(loggedInStudentStr) : null;
  const [studentInput, setStudentInput] = useState<string>(initialStudent?.student_number ?? '');

  // Step 1: Validate session if QR scan, otherwise prepare for student entry
  useEffect(() => {
    let cancelled = false;

    async function initializeScan() {
      try {
        if (isQrScan && rawSessionId) {
          const { data: session } = await supabase
            .from('sessions')
            .select('session_name, active')
            .eq('id', rawSessionId)
            .single();

          if (cancelled) return;

          if (session) {
            setSessionName(session.session_name ?? 'this session');
            setActiveSessionId(rawSessionId);
          } else {
            setPhase({ kind: 'inactive' });
            return;
          }
        }

        if (cancelled) return;
        setPhase({ kind: 'enter_student', scanType, isQrScan });
      } catch (err) {
        console.error('Initialization error:', err);
        if (!cancelled) {
          setPhase({ kind: 'error', message: 'An error occurred initializing the attendance session.' });
        }
      }
    }

    initializeScan();
    return () => {
      cancelled = true;
    };
  }, [rawSessionId, scanType, isQrScan]);

  // Step 2: Handle Student Number entry & lookup
  const handleLookupStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentInput.trim()) return;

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

      if (isQrScan && activeSessionId) {
        // Proceed directly with QR check/confirmation
        await evaluateSessionAndStatus(person, activeSessionId, sessionName);
      } else {
        // App check-in without QR scan requires Bluetooth verification
        setPhase({ kind: 'bluetooth_scan', person, scanType });
      }
    } catch (err: any) {
      console.error('Student lookup error:', err);
      setPhase({ kind: 'error', message: err.message || 'Failed to lookup student.' });
    }
  };

  // Step 2b: Bluetooth Pairing & Verification for App Check-Ins
  const handleBluetoothPairing = async (person: Person) => {
    setPhase({ kind: 'loading_bluetooth', person, scanType });

    try {
      if (!(navigator as any).bluetooth) {
        setPhase({ 
          kind: 'error', 
          message: 'Web Bluetooth is not supported in this browser. Please use Chrome or Edge, or scan the QR code directly.' 
        });
        return;
      }

      // Request Bluetooth device selection
      const device = await (navigator as any).bluetooth.requestDevice({
        acceptAllDevices: true,
      });

      const deviceName = device.name ?? '';
      
      // Verify teacher's bluetooth contains 'lizai' (case-insensitive)
      if (deviceName.toLowerCase().includes('lizai') || deviceName.toLowerCase().includes('liz')) {
        // Find active session
        const { data: activeSession } = await supabase
          .from('sessions')
          .select('id, session_name')
          .eq('active', true)
          .order('started_at', { ascending: false })
          .limit(1)
          .maybeSingle();

        if (!activeSession) {
          setPhase({ kind: 'inactive' });
          return;
        }

        setActiveSessionId(activeSession.id);
        const sName = activeSession.session_name ?? 'this session';
        setSessionName(sName);

        await evaluateSessionAndStatus(person, activeSession.id, sName);
      } else {
        setPhase({
          kind: 'bluetooth_error',
          person,
          scanType,
          message: `Selected device "${deviceName || 'Unknown'}" is not a valid teacher beacon. Please select the teacher's Bluetooth device that has lizai in it.`,
        });
      }
    } catch (err: any) {
      console.error('Bluetooth pairing error:', err);
      if (err.name === 'NotFoundError') {
        // User cancelled browser bluetooth picker
        setPhase({ kind: 'bluetooth_scan', person, scanType });
      } else {
        setPhase({ kind: 'error', message: err.message || 'Bluetooth connection failed.' });
      }
    }
  };

  // Helper to evaluate existing check-in status and set ready state
  const evaluateSessionAndStatus = async (person: Person, sessionId: string, sName: string) => {
    const { data: existingCheckin } = await supabase
      .from('checkins')
      .select('*')
      .eq('session_id', sessionId)
      .eq('person_id', person.id)
      .maybeSingle();

    if (scanType === 'checkin') {
      if (existingCheckin && existingCheckin.status === 'checked_in') {
        setPhase({ kind: 'already_scanned', person, sessionName: sName });
      } else if (existingCheckin && existingCheckin.status === 'present') {
        setPhase({ kind: 'already_present', person, sessionName: sName });
      } else {
        setPhase({ kind: 'ready_checkin', person, sessionName: sName });
      }
    } else {
      // Checkout scan
      if (!existingCheckin || existingCheckin.status !== 'checked_in') {
        if (existingCheckin && existingCheckin.status === 'present') {
          setPhase({ kind: 'already_present', person, sessionName: sName });
        } else {
          setPhase({ kind: 'did_not_check_in', person, sessionName: sName });
        }
      } else {
        setPhase({ kind: 'ready_checkout', person, sessionName: sName });
      }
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
            checkin_method: isQrScan ? 'qr' : 'bluetooth',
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
        // Checkout action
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
            checkin_method: isQrScan ? 'qr' : 'bluetooth',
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
          <p className="text-sm text-zinc-400 mt-1">Attendance Verification System</p>
        </div>

        {phase.kind === 'loading' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 flex flex-col items-center">
            <Loader2 className="w-8 h-8 animate-spin text-navy-400 mb-3" />
            <p className="text-sm text-zinc-400">Loading attendance session...</p>
          </div>
        )}

        {phase.kind === 'inactive' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 text-center max-w-md mx-auto">
            <div className="w-14 h-14 rounded-full bg-red-950 flex items-center justify-center mx-auto mb-4">
              <XCircle className="w-8 h-8 text-red-400" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">No Active Session Found</h2>
            <p className="text-sm text-zinc-400 mb-6">
              There is no active class session available at this time.
            </p>
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-4 h-4" /> Back to Home
            </Link>
          </div>
        )}

        {phase.kind === 'enter_student' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-6 sm:p-8 max-w-md mx-auto">
            <div className="w-12 h-12 rounded-xl bg-green-500/10 text-green-400 flex items-center justify-center mx-auto mb-3">
              {phase.isQrScan ? <QrCode className="w-6 h-6" /> : <Bluetooth className="w-6 h-6" />}
            </div>
            <h2 className="text-xl font-bold text-white text-center mb-1">
              {phase.scanType === 'checkin' ? 'Check-In' : 'Check-Out'} ({phase.isQrScan ? 'QR Code' : 'Bluetooth Student'})
            </h2>
            <p className="text-sm text-zinc-400 text-center mb-6">
              {phase.isQrScan ? `Session: ${sessionName}` : 'Enter your credentials to begin verification'}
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

        {phase.kind === 'bluetooth_scan' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-6 sm:p-8 max-w-md mx-auto text-center">
            <div className="w-12 h-12 rounded-xl bg-blue-500/10 text-blue-400 flex items-center justify-center mx-auto mb-3">
              <Bluetooth className="w-6 h-6 animate-pulse" />
            </div>
            <h2 className="text-xl font-bold text-white mb-1">Bluetooth Teacher Pairing</h2>
            <p className="text-sm text-zinc-400 mb-6">
              Student: <strong className="text-zinc-200">{phase.person.full_name}</strong> ({phase.person.student_number})
            </p>

            <div className="p-4 bg-zinc-800/50 rounded-xl border border-zinc-700/60 mb-6 space-y-4 text-left">
              <p className="text-xs text-zinc-300">
                App sign-ins require pairing with the teacher's Bluetooth beacon. Click below to scan and select the teacher's device containing <strong>lizai</strong>.
              </p>
              <button
                onClick={() => handleBluetoothPairing(phase.person)}
                className="w-full py-4 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center justify-center gap-2 shadow-lg shadow-blue-600/30 transition text-sm"
              >
                <Bluetooth className="w-5 h-5" />
                <span>Scan & Select Teacher's Bluetooth (lizai)</span>
              </button>
            </div>

            <Link to="/" className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-3.5 h-3.5" /> Cancel / Back to Dashboard
            </Link>
          </div>
        )}

        {phase.kind === 'loading_bluetooth' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-8 flex flex-col items-center max-w-md mx-auto text-center">
            <Loader2 className="w-8 h-8 animate-spin text-blue-400 mb-3" />
            <h2 className="text-lg font-semibold text-white mb-1">Scanning Bluetooth Devices...</h2>
            <p className="text-sm text-zinc-400">Please select the teacher's Bluetooth device in the browser prompt.</p>
          </div>
        )}

        {phase.kind === 'bluetooth_error' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-6 sm:p-8 max-w-md mx-auto text-center">
            <div className="w-12 h-12 rounded-xl bg-red-500/10 text-red-400 flex items-center justify-center mx-auto mb-3">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-semibold text-white mb-2">Invalid Bluetooth Device</h2>
            <p className="text-sm text-zinc-400 mb-6">{phase.message}</p>
            
            <button
              onClick={() => handleBluetoothPairing(phase.person)}
              className="w-full py-3.5 px-6 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold flex items-center justify-center gap-2 shadow-lg shadow-blue-600/30 transition text-sm mb-4"
            >
              <Bluetooth className="w-5 h-5" />
              <span>Try Scanning Again</span>
            </button>

            <Link to="/" className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-navy-400 transition">
              <ArrowLeft className="w-3.5 h-3.5" /> Back to Dashboard
            </Link>
          </div>
        )}

        {phase.kind === 'ready_checkin' && (
          <div className="bg-zinc-900 rounded-2xl shadow-xl border border-zinc-800 p-6 sm:p-8 max-w-lg mx-auto text-center">
            <div className="w-12 h-12 rounded-xl bg-green-500/10 text-green-400 flex items-center justify-center mx-auto mb-3">
              <CheckCircle2 className="w-6 h-6" />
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
              <CheckCircle2 className="w-6 h-6" />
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