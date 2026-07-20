import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  GraduationCap,
  BarChart2,
  Lock,
  KeyRound,
  Play,
  QrCode,
  Pause,
  LogOut,
  Users,
  CheckCircle2,
  Clock,
  AlertCircle,
  Square,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Home,
  FileSpreadsheet,
} from 'lucide-react';
import { supabase } from '../lib/supabase';

// Explicit South African Standard Time (SAST, UTC+2) Formatter
function formatTime(iso: string | null): string {
  if (!iso) return '--:--:--';

  // Ensure UTC string format so Date doesn't treat it as local machine time
  let utcString = iso;
  if (!utcString.endsWith('Z') && !utcString.includes('+')) {
    utcString += 'Z';
  }

  const date = new Date(utcString);

  return new Intl.DateTimeFormat('en-ZA', {
    timeZone: 'Africa/Johannesburg',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

// Cross-browser dual-fallback UUIDv4 / Token Generator
function generateToken(): string {
  if (typeof window !== 'undefined' && window.crypto && typeof window.crypto.randomUUID === 'function') {
    try {
      return window.crypto.randomUUID();
    } catch {
      // Fallback if environment crypto fails
    }
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

type Session = {
  id: string;
  session_name: string;
  organiser_name: string;
  started_at: string;
  active: boolean;
  current_qr_token: string;
};

type SessionStage = 'checkin' | 'paused' | 'checkout' | 'ended';

type AttendeeRecord = {
  id: string;
  scanned_at: string;
  checked_out_at: string | null;
  status: 'checked_in' | 'present';
  people: {
    full_name: string;
    student_number: string;
    role: string;
  } | null;
};

const REQUIRED_PASSCODE = '1234';
const QR_ROTATION_INTERVAL_MS = 15000; // 15 seconds

export default function Organiser() {
  // Passcode Auth State
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [passcodeError, setPasscodeError] = useState('');

  // Session & Stage State
  const [moduleName, setModuleName] = useState('');
  const [lecturerName, setLecturerName] = useState('');
  const [currentSession, setCurrentSession] = useState<Session | null>(null);
  const [sessionStage, setSessionStage] = useState<SessionStage>('paused');
  
  // Realtime Attendee Data
  const [attendees, setAttendees] = useState<AttendeeRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  // Rotation Timer Reference
  const rotationTimerRef = useRef<NodeJS.Timeout | null>(null);

  // 1. Passcode Authentication
  function handlePasscodeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (passcode.trim() === REQUIRED_PASSCODE) {
      setIsAuthenticated(true);
      setPasscodeError('');
    } else {
      setPasscodeError('Incorrect passcode. Please try again.');
    }
  }

  // 2. Fetch Check-ins and Subscribe to Realtime INSERT & UPDATE
  useEffect(() => {
    if (!currentSession?.id) return;

    let isMounted = true;

    // Helper to fetch full record with nested people details
    async function fetchSingleCheckin(checkinId: string): Promise<AttendeeRecord | null> {
      const { data, error } = await supabase
        .from('checkins')
        .select(`
          id,
          scanned_at,
          checked_out_at,
          status,
          people (
            full_name,
            student_number,
            role
          )
        `)
        .eq('id', checkinId)
        .single();

      if (error || !data) {
        console.error('Error fetching checkin record:', error?.message);
        return null;
      }
      return data as unknown as AttendeeRecord;
    }

    // Initial full fetch
    async function loadCheckins() {
      const { data, error } = await supabase
        .from('checkins')
        .select(`
          id,
          scanned_at,
          checked_out_at,
          status,
          people (
            full_name,
            student_number,
            role
          )
        `)
        .eq('session_id', currentSession!.id)
        .order('scanned_at', { ascending: false });

      if (error) {
        console.error('Error fetching checkins:', error.message);
      } else if (data && isMounted) {
        setAttendees(data as unknown as AttendeeRecord[]);
      }
    }

    loadCheckins();

    // Listen for both INSERT and UPDATE on checkins table
    const channel = supabase
      .channel(`realtime:checkins:${currentSession.id}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'checkins',
          filter: `session_id=eq.${currentSession.id}`,
        },
        async (payload) => {
          const newRecord = await fetchSingleCheckin(payload.new.id);
          if (newRecord && isMounted) {
            setAttendees((prev) => {
              if (prev.some((item) => item.id === newRecord.id)) {
                return prev.map((item) => (item.id === newRecord.id ? newRecord : item));
              }
              return [newRecord, ...prev];
            });
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'checkins',
          filter: `session_id=eq.${currentSession.id}`,
        },
        async (payload) => {
          const updatedRecord = await fetchSingleCheckin(payload.new.id);
          if (updatedRecord && isMounted) {
            setAttendees((prev) =>
              prev.map((item) => (item.id === updatedRecord.id ? updatedRecord : item))
            );
          }
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, [currentSession?.id]);

  // 3. QR Token Rotation Engine (15s Interval)
  useEffect(() => {
    if (!currentSession || !currentSession.active) {
      if (rotationTimerRef.current) clearInterval(rotationTimerRef.current);
      return;
    }

    if (sessionStage === 'checkin' || sessionStage === 'checkout') {
      rotationTimerRef.current = setInterval(async () => {
        const newToken = generateToken();
        const { error } = await supabase
          .from('sessions')
          .update({ current_qr_token: newToken })
          .eq('id', currentSession.id);

        if (!error) {
          setCurrentSession((prev) => (prev ? { ...prev, current_qr_token: newToken } : null));
        } else {
          console.error('Failed to rotate QR token:', error.message);
        }
      }, QR_ROTATION_INTERVAL_MS);
    } else {
      if (rotationTimerRef.current) clearInterval(rotationTimerRef.current);
    }

    return () => {
      if (rotationTimerRef.current) clearInterval(rotationTimerRef.current);
    };
  }, [currentSession?.id, currentSession?.active, sessionStage]);

  // 4. Start Session
  async function handleStartSession(e: React.FormEvent) {
    e.preventDefault();
    if (!moduleName.trim() || !lecturerName.trim()) return;

    setLoading(true);
    setErrorMessage('');

    const initialToken = generateToken();

    try {
      const { data, error } = await supabase
        .from('sessions')
        .insert({
          session_name: moduleName.trim(),
          organiser_name: lecturerName.trim(),
          active: true,
          current_qr_token: initialToken,
        })
        .select()
        .single();

      if (error) {
        console.error('Session creation failed:', error);
        setErrorMessage(`Database error: ${error.message}`);
      } else if (data) {
        setCurrentSession(data);
        setSessionStage('checkin');
      }
    } catch (err) {
      console.error('Unexpected error:', err);
      setErrorMessage('Failed to start session. Check network connection.');
    } finally {
      setLoading(false);
    }
  }

  // 5. Change Stage Manual Trigger
  async function handleUpdateStage(newStage: SessionStage) {
    if (!currentSession || !currentSession.active) return;

    setLoading(true);
    setErrorMessage('');
    
    const newToken = generateToken();

    try {
      const { error } = await supabase
        .from('sessions')
        .update({ current_qr_token: newToken })
        .eq('id', currentSession.id);

      if (error) {
        setErrorMessage(`Failed to change stage: ${error.message}`);
      } else {
        setCurrentSession((prev) => (prev ? { ...prev, current_qr_token: newToken } : null));
        setSessionStage(newStage);
      }
    } catch (err) {
      console.error('Stage transition error:', err);
      setErrorMessage('Failed to transition stage.');
    } finally {
      setLoading(false);
    }
  }

  // 6. End Session
  async function handleEndSession() {
    if (!currentSession) return;

    const confirmEnd = window.confirm(
      'Are you sure you want to end this session? All QR scans will be permanently closed, but you can still view the live attendance list and generate reports.'
    );

    if (!confirmEnd) return;

    setLoading(true);

    try {
      const { error } = await supabase
        .from('sessions')
        .update({ active: false })
        .eq('id', currentSession.id);

      if (error) {
        setErrorMessage(`Error closing attendance: ${error.message}`);
      } else {
        setCurrentSession((prev) => (prev ? { ...prev, active: false } : null));
        setSessionStage('ended');
      }
    } catch (err) {
      console.error('Error ending session:', err);
      setErrorMessage('Could not complete end of session request.');
    } finally {
      setLoading(false);
    }
  }

  // 7. Reset Organiser to Home/Login
  function handleGoHome() {
    if (rotationTimerRef.current) clearInterval(rotationTimerRef.current);
    setCurrentSession(null);
    setSessionStage('paused');
    setAttendees([]);
    setModuleName('');
    setLecturerName('');
    setIsAuthenticated(false);
    setPasscode('');
  }

  // Dynamic Counter Metrics
  const checkedInCount = attendees.filter((a) => a.status === 'checked_in').length;
  const fullyPresentCount = attendees.filter((a) => a.status === 'present').length;

  const baseUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const qrUrl = currentSession
    ? `${baseUrl}/scan?session=${currentSession.id}&token=${currentSession.current_qr_token}&type=${
        sessionStage === 'checkout' ? 'checkout' : 'checkin'
      }`
    : '';

  // --------------------------------------------------------------------
  // SCREEN A: LECTURER LOGIN
  // --------------------------------------------------------------------
  if (!isAuthenticated) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center px-4 py-12">
        <div className="w-full max-w-md">
          <div className="flex flex-col items-center mb-8 text-center">
            <div className="w-16 h-16 rounded-2xl bg-navy-600 flex items-center justify-center shadow-lg shadow-navy-600/30 mb-4 border border-navy-500/30">
              <GraduationCap className="w-8 h-8 text-white" strokeWidth={2} />
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Liz AI</h1>
            <p className="text-sm text-slate-400 mt-1">Lecturer Portal Authentication</p>
          </div>

          <div className="bg-slate-900 rounded-2xl shadow-2xl border border-slate-800 p-8">
            <div className="flex items-center gap-3 mb-6">
              <div className="w-10 h-10 rounded-xl bg-slate-800 flex items-center justify-center text-navy-400 border border-slate-700">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-white">Security Passcode Required</h2>
                <p className="text-xs text-slate-400">Enter organiser passcode to access control suite.</p>
              </div>
            </div>

            <form onSubmit={handlePasscodeSubmit} className="space-y-5">
              <div>
                <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                  Organiser Passcode
                </label>
                <div className="relative">
                  <KeyRound className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                  <input
                    type="password"
                    value={passcode}
                    onChange={(e) => {
                      setPasscode(e.target.value);
                      if (passcodeError) setPasscodeError('');
                    }}
                    placeholder="Enter passcode (default: 1234)"
                    autoFocus
                    required
                    className="w-full pl-11 pr-4 py-3 rounded-xl border border-slate-700 bg-slate-800 text-white text-sm placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-navy-500 transition"
                  />
                </div>
              </div>

              {passcodeError && (
                <div className="flex items-center gap-2 p-3 rounded-lg bg-red-950/80 border border-red-900 text-red-300 text-xs">
                  <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                  <span>{passcodeError}</span>
                </div>
              )}

              <button
                type="submit"
                className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-navy-600 text-white text-sm font-semibold hover:bg-navy-500 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:ring-offset-2 focus:ring-offset-slate-900 transition active:scale-[0.99]"
              >
                <Lock className="w-4 h-4" /> Unlock Dashboard
              </button>
            </form>

            <div className="mt-6 pt-6 border-t border-slate-800/80 text-center">
              <Link to="/" className="text-xs text-slate-400 hover:text-white transition">
                ← Return to Student Registration
              </Link>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --------------------------------------------------------------------
  // SCREEN B: DASHBOARD
  // --------------------------------------------------------------------
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md sticky top-0 z-50">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-navy-600 flex items-center justify-center text-white shadow-md shadow-navy-600/30">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-white leading-tight">Liz AI</h1>
              <p className="text-[11px] text-slate-400">Lecturer Command Suite</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <Link
              to="/reports"
              className="flex items-center gap-2 text-xs font-semibold bg-slate-800 hover:bg-slate-700 text-slate-200 px-3.5 py-2 rounded-lg border border-slate-700 transition"
            >
              <BarChart2 className="w-4 h-4 text-navy-400" />
              <span>Attendance Reports</span>
            </Link>

            <button
              onClick={handleGoHome}
              className="flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-white px-3 py-2 rounded-lg hover:bg-slate-800 transition"
              title="Return Home / Lock Portal"
            >
              <Home className="w-4 h-4" />
              <span className="hidden sm:inline">Home</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {errorMessage && (
          <div className="mb-6 flex items-center gap-3 p-4 rounded-xl bg-red-950/80 border border-red-800 text-red-200 text-sm">
            <AlertCircle className="w-5 h-5 shrink-0 text-red-400" />
            <span className="flex-1">{errorMessage}</span>
            <button
              onClick={() => setErrorMessage('')}
              className="text-xs text-red-400 hover:text-red-200 font-bold"
            >
              Dismiss
            </button>
          </div>
        )}

        {!currentSession ? (
          /* CREATE SESSION FORM */
          <div className="max-w-xl mx-auto">
            <div className="bg-slate-900 rounded-2xl p-8 shadow-2xl border border-slate-800">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-12 h-12 rounded-xl bg-navy-600/20 text-navy-400 border border-navy-500/30 flex items-center justify-center">
                  <Play className="w-6 h-6 ml-0.5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">Initialize Lecture Session</h2>
                  <p className="text-xs text-slate-400">Configure session details to project dynamic QR codes.</p>
                </div>
              </div>

              <form onSubmit={handleStartSession} className="space-y-5">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                    Module / Session Name
                  </label>
                  <input
                    type="text"
                    required
                    value={moduleName}
                    onChange={(e) => setModuleName(e.target.value)}
                    placeholder="e.g. Computer Science 101"
                    className="w-full px-4 py-3 rounded-xl border border-slate-700 bg-slate-800 text-white text-sm placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-navy-500 transition"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                    Lecturer Name
                  </label>
                  <input
                    type="text"
                    required
                    value={lecturerName}
                    onChange={(e) => setLecturerName(e.target.value)}
                    placeholder="e.g. Dr. A. Smith"
                    className="w-full px-4 py-3 rounded-xl border border-slate-700 bg-slate-800 text-white text-sm placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-navy-500 transition"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl bg-navy-600 text-white text-sm font-bold hover:bg-navy-500 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:ring-offset-2 focus:ring-offset-slate-900 disabled:opacity-50 transition active:scale-[0.99]"
                >
                  {loading ? (
                    <RefreshCw className="w-5 h-5 animate-spin" />
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-white" /> Start Live Session
                    </>
                  )}
                </button>
              </form>
            </div>
          </div>
        ) : (
          /* ACTIVE / ENDED DASHBOARD VIEW */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            {/* Left Column: Stage Actions & Display */}
            <div className="lg:col-span-7 space-y-6">
              {/* Session Overview Header */}
              <div className="bg-slate-900 rounded-2xl p-6 border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-xl">
                <div>
                  {currentSession.active ? (
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium bg-emerald-950 border border-emerald-800 text-emerald-400 mb-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                      Live Attendance Active
                    </div>
                  ) : (
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium bg-slate-800 border border-slate-700 text-slate-400 mb-2">
                      <Square className="w-3 h-3 text-red-400 fill-red-400" />
                      Attendance Permanently Closed
                    </div>
                  )}
                  <h2 className="text-xl font-bold text-white">{currentSession.session_name}</h2>
                  <p className="text-xs text-slate-400 mt-0.5">Lecturer: {currentSession.organiser_name}</p>
                </div>

                {currentSession.active && (
                  <button
                    onClick={handleEndSession}
                    disabled={loading}
                    className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-red-950/80 hover:bg-red-900 border border-red-800/80 text-red-300 text-xs font-semibold transition shrink-0"
                  >
                    <Square className="w-3.5 h-3.5 fill-red-300" /> End Session
                  </button>
                )}
              </div>

              {/* 4-Stage Control Panel */}
              <div className="bg-slate-900 rounded-2xl p-6 border border-slate-800 shadow-xl">
                <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-4">
                  Session Controls
                </h3>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <button
                    onClick={() => handleUpdateStage('checkin')}
                    disabled={!currentSession.active || loading}
                    className={`flex flex-col items-center justify-center p-3.5 rounded-xl border-2 transition text-center disabled:opacity-30 disabled:cursor-not-allowed ${
                      sessionStage === 'checkin'
                        ? 'border-navy-500 bg-navy-950/60 text-white shadow-lg shadow-navy-900/40'
                        : 'border-slate-800 hover:border-slate-700 bg-slate-800/40 text-slate-400'
                    }`}
                  >
                    <QrCode className={`w-5 h-5 mb-1.5 ${sessionStage === 'checkin' ? 'text-navy-400' : 'text-slate-500'}`} />
                    <span className="text-xs font-bold">1. Check-In</span>
                  </button>

                  <button
                    onClick={() => handleUpdateStage('paused')}
                    disabled={!currentSession.active || loading}
                    className={`flex flex-col items-center justify-center p-3.5 rounded-xl border-2 transition text-center disabled:opacity-30 disabled:cursor-not-allowed ${
                      sessionStage === 'paused'
                        ? 'border-amber-500 bg-amber-950/60 text-white shadow-lg shadow-amber-900/40'
                        : 'border-slate-800 hover:border-slate-700 bg-slate-800/40 text-slate-400'
                    }`}
                  >
                    <Pause className={`w-5 h-5 mb-1.5 ${sessionStage === 'paused' ? 'text-amber-400' : 'text-slate-500'}`} />
                    <span className="text-xs font-bold">2. Pause</span>
                  </button>

                  <button
                    onClick={() => handleUpdateStage('checkout')}
                    disabled={!currentSession.active || loading}
                    className={`flex flex-col items-center justify-center p-3.5 rounded-xl border-2 transition text-center disabled:opacity-30 disabled:cursor-not-allowed ${
                      sessionStage === 'checkout'
                        ? 'border-emerald-500 bg-emerald-950/60 text-white shadow-lg shadow-emerald-900/40'
                        : 'border-slate-800 hover:border-slate-700 bg-slate-800/40 text-slate-400'
                    }`}
                  >
                    <LogOut className={`w-5 h-5 mb-1.5 ${sessionStage === 'checkout' ? 'text-emerald-400' : 'text-slate-500'}`} />
                    <span className="text-xs font-bold">3. Check-Out</span>
                  </button>

                  <button
                    onClick={handleEndSession}
                    disabled={!currentSession.active || loading}
                    className={`flex flex-col items-center justify-center p-3.5 rounded-xl border-2 transition text-center disabled:opacity-30 disabled:cursor-not-allowed ${
                      sessionStage === 'ended'
                        ? 'border-red-500 bg-red-950/60 text-white shadow-lg shadow-red-900/40'
                        : 'border-slate-800 hover:border-slate-700 bg-slate-800/40 text-slate-400'
                    }`}
                  >
                    <Square className={`w-5 h-5 mb-1.5 ${sessionStage === 'ended' ? 'text-red-400 fill-red-400' : 'text-slate-500'}`} />
                    <span className="text-xs font-bold">4. End Session</span>
                  </button>
                </div>
              </div>

              {/* Main Display Box */}
              <div className="bg-slate-900 rounded-2xl p-8 border border-slate-800 shadow-2xl flex flex-col items-center justify-center text-center">
                {sessionStage === 'checkin' && currentSession.active && (
                  <>
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium bg-navy-950 border border-navy-800 text-navy-300 mb-2">
                      <QrCode className="w-4 h-4" /> Entrance Check-In Active
                    </div>
                    <p className="text-xs text-slate-400 mb-6 flex items-center gap-1.5">
                      <RefreshCw className="w-3 h-3 animate-spin text-navy-400" />
                      Token auto-rotates every 15 seconds
                    </p>
                    <div className="p-5 bg-white rounded-2xl shadow-2xl border-4 border-navy-500/30">
                      <QRCodeSVG value={qrUrl} size={230} level="H" />
                    </div>
                  </>
                )}

                {sessionStage === 'paused' && currentSession.active && (
                  <div className="py-12 flex flex-col items-center">
                    <div className="w-16 h-16 rounded-2xl bg-amber-950/80 border border-amber-800 flex items-center justify-center text-amber-400 mb-4 shadow-xl">
                      <Lock className="w-8 h-8" />
                    </div>
                    <h4 className="text-lg font-bold text-white mb-1">Check-In Session Paused</h4>
                    <p className="text-xs text-slate-400 max-w-sm">
                      QR code display is locked. Select <strong>Check-Out</strong> when lecture ends.
                    </p>
                  </div>
                )}

                {sessionStage === 'checkout' && currentSession.active && (
                  <>
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-medium bg-emerald-950 border border-emerald-800 text-emerald-300 mb-2">
                      <LogOut className="w-4 h-4" /> Class Check-Out Active
                    </div>
                    <p className="text-xs text-slate-400 mb-6 flex items-center gap-1.5">
                      <RefreshCw className="w-3 h-3 animate-spin text-emerald-400" />
                      Token auto-rotates every 15 seconds
                    </p>
                    <div className="p-5 bg-white rounded-2xl shadow-2xl border-4 border-emerald-500/30">
                      <QRCodeSVG value={qrUrl} size={230} level="H" />
                    </div>
                  </>
                )}

                {/* ENDED COMPLETION SCREEN */}
                {sessionStage === 'ended' && (
                  <div className="py-8 flex flex-col items-center max-w-md">
                    <div className="w-16 h-16 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-center text-emerald-400 mb-4 shadow-xl">
                      <CheckCircle2 className="w-8 h-8" />
                    </div>
                    <h3 className="text-xl font-bold text-white mb-2">Lecture Attendance Closed</h3>
                    <p className="text-xs text-slate-400 mb-8 leading-relaxed">
                      Attendance for <strong>{currentSession.session_name}</strong> is permanently closed.
                      No further QR scans will be accepted. You may review metrics or export reports below.
                    </p>

                    <div className="flex flex-col sm:flex-row items-center gap-3 w-full">
                      <Link
                        to="/reports"
                        className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-navy-600 hover:bg-navy-500 text-white text-xs font-bold transition"
                      >
                        <FileSpreadsheet className="w-4 h-4" /> Generate Reports
                      </Link>
                      <button
                        onClick={handleGoHome}
                        className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 transition"
                      >
                        <Home className="w-4 h-4" /> Home
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Right Column: Metrics & Live Attendee Stream */}
            <div className="lg:col-span-5 space-y-6">
              {/* Metric Cards */}
              <div className="grid grid-cols-2 gap-4">
                <div className="bg-slate-900 rounded-2xl p-5 border border-slate-800 shadow-xl">
                  <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-wider mb-2">
                    <Clock className="w-4 h-4" /> Checked In
                  </div>
                  <p className="text-3xl font-extrabold text-white">{checkedInCount}</p>
                  <p className="text-[11px] text-slate-500 mt-1">Pending Check-Out</p>
                </div>

                <div className="bg-slate-900 rounded-2xl p-5 border border-slate-800 shadow-xl">
                  <div className="flex items-center gap-2 text-emerald-400 text-xs font-bold uppercase tracking-wider mb-2">
                    <CheckCircle2 className="w-4 h-4" /> Fully Present
                  </div>
                  <p className="text-3xl font-extrabold text-white">{fullyPresentCount}</p>
                  <p className="text-[11px] text-slate-500 mt-1">Completed both scans</p>
                </div>
              </div>

              {/* Roster Feed */}
              <div className="bg-slate-900 rounded-2xl border border-slate-800 shadow-xl flex flex-col h-[520px]">
                <div className="p-5 border-b border-slate-800 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users className="w-5 h-5 text-navy-400" />
                    <h3 className="text-sm font-bold text-white">Live Attendee Stream</h3>
                  </div>
                  <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-400 border border-slate-700 font-mono">
                    Total: {attendees.length}
                  </span>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
                  {attendees.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500">
                      <UserCheck className="w-10 h-10 mb-2 opacity-30" />
                      <p className="text-xs font-medium">No attendance records yet.</p>
                      <p className="text-[11px] text-slate-600 mt-1">
                        Scans update here instantly in real-time.
                      </p>
                    </div>
                  ) : (
                    attendees.map((record) => (
                      <div
                        key={record.id}
                        className="bg-slate-800/60 hover:bg-slate-800 border border-slate-700/60 rounded-xl p-3.5 flex items-center justify-between transition"
                      >
                        <div>
                          <p className="text-sm font-semibold text-white">
                            {record.people?.full_name || 'Registered Student'}
                          </p>
                          <p className="text-xs font-mono text-slate-400 mt-0.5">
                            ID: {record.people?.student_number || 'N/A'}
                          </p>
                        </div>

                        <div className="text-right">
                          {record.status === 'present' ? (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-950 text-emerald-400 border border-emerald-800">
                              <CheckCircle2 className="w-3 h-3" /> Fully Present
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2.5 py-1 rounded-full bg-amber-950 text-amber-300 border border-amber-800">
                              <Clock className="w-3 h-3" /> Checked In
                            </span>
                          )}
                          <p className="text-[10px] text-slate-500 mt-1">
                            {formatTime(record.status === 'present' ? record.checked_out_at : record.scanned_at)}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}