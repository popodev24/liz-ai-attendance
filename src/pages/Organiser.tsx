import { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  GraduationCap,
  BarChart2,
  Lock,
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
  UserPlus,
  BookOpen,
  Eye,
  EyeOff,
  X,
  CheckCircle,
  HelpCircle,
  Bluetooth,
  Radio,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import PilotAgreement from './PilotAgreement';

// Explicit South African Standard Time (SAST, UTC+2) Formatter
function formatTime(iso: string | null): string {
  if (!iso) return '--:--:--';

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

// Full masking helper: converts every character to an asterisk (e.g. BR123456 -> ********)
function maskId(id: string): string {
  if (!id) return '';
  return '*'.repeat(id.length);
}

// Cross-browser dual-fallback UUIDv4 / Token Generator
function generateToken(): string {
  if (typeof window !== 'undefined' && window.crypto && typeof window.crypto.randomUUID === 'function') {
    try {
      return window.crypto.randomUUID();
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

type Session = {
  id: string;
  session_name: string;
  organiser_name: string;
  teacher_id?: string;
  module_code?: string;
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
  checkin_method?: 'qr' | 'bluetooth' | 'manual';
  people: {
    full_name: string;
    student_number: string;
    role: string;
  } | null;
};

type TeacherProfile = {
  teacher_id: string;
  first_name: string;
  last_name: string;
  status: 'approved' | 'pending' | 'rejected';
  agreed_to_terms?: boolean;
};

type ToastNotification = {
  type: 'success' | 'info' | 'error';
  title: string;
  message: string;
} | null;

const QR_ROTATION_INTERVAL_MS = 15000;

export default function Organiser() {
  const [portalMode, setPortalMode] = useState<'choose' | 'register' | 'login' | 'active'>('choose');

  // Direct Input Refs for Instant Unflickering Masking
  const loginPasswordRef = useRef<HTMLInputElement>(null);
  const regPasswordRef = useRef<HTMLInputElement>(null);

  // Input Security States
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [authError, setAuthError] = useState('');
  
  // Registration Form State
  const [regFirstName, setRegFirstName] = useState('');
  const [regLastName, setRegLastName] = useState('');
  const [regModulesStr, setRegModulesStr] = useState('');

  // Toast Notification & Confirmation Modal States
  const [toast, setToast] = useState<ToastNotification>(null);
  const [showEndConfirmModal, setShowEndConfirmModal] = useState(false);

  // Active Lecturer State & Metrics
  const [authenticatedTeacher, setAuthenticatedTeacher] = useState<TeacherProfile | null>(null);
  const [hasAgreedToTerms, setHasAgreedToTerms] = useState(false);
  const [assignedModules, setAssignedModules] = useState<string[]>([]);
  const [selectedModule, setSelectedModule] = useState('');
  const [totalLecturerSessions, setTotalLecturerSessions] = useState(0);
  const [moduleSessionCounts, setModuleSessionCounts] = useState<Record<string, number>>({});

  // Session & Stage State
  const [currentSession, setCurrentSession] = useState<Session | null>(null);
  const [sessionStage, setSessionStage] = useState<SessionStage>('paused');

  // Lecturer Bluetooth Beacon State
  const [isBtBroadcasting, setIsBtBroadcasting] = useState(false);
  
  // Realtime Attendee Data
  const [attendees, setAttendees] = useState<AttendeeRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');

  const rotationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Auto-dismiss toast after 6 seconds
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 6000);
      return () => clearTimeout(timer);
    }
  }, [toast]);

  // Bluetooth Beacon Toggle Handler
  function toggleBluetoothBeacon() {
    if (!('bluetooth' in (navigator as any))) {
      alert('Web Bluetooth is not supported on this browser or device.');
      return;
    }
    setIsBtBroadcasting(!isBtBroadcasting);
  }

  // 1. One-Time Teacher Registration Handler
  async function handleRegisterSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setLoading(true);

    const rawRegId = regPasswordRef.current?.value || '';
    const cleanId = rawRegId.trim().toUpperCase().replace(/\s+/g, '');

    if (cleanId.length > 8) {
      setAuthError('Teacher ID must not exceed 8 characters.');
      setLoading(false);
      return;
    }

    try {
      const isAutoApproved = cleanId.startsWith('BR');
      const initialStatus = isAutoApproved ? 'approved' : 'pending';

      const { data: newTeacherRow, error: tError } = await supabase
        .from('teachers')
        .insert([
          {
            teacher_id: cleanId,
            first_name: regFirstName.trim(),
            last_name: regLastName.trim(),
            status: initialStatus,
          },
        ])
        .select('approval_token')
        .single();

      if (tError) {
        if (tError.code === '23505') {
          setAuthError('This Teacher ID is already registered. Please proceed to Start Session.');
        } else {
          setAuthError(`Registration failed: ${tError.message}`);
        }
        setLoading(false);
        return;
      }

      const modulesArray = regModulesStr
        .split(',')
        .map((m) => m.trim().toUpperCase())
        .filter(Boolean);

      if (modulesArray.length > 0) {
        const moduleRows = modulesArray.map((mCode) => ({
          teacher_id: cleanId,
          module_code: mCode,
        }));
        await supabase.from('teacher_modules').insert(moduleRows);
      }

      // Trigger admin notification if status is pending
      if (initialStatus === 'pending' && newTeacherRow?.approval_token) {
        await fetch('/.netlify/functions/notify-admin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            first_name: regFirstName.trim(),
            last_name: regLastName.trim(),
            teacher_id: cleanId,
            approval_token: newTeacherRow.approval_token,
          }),
        });
      }

      if (isAutoApproved) {
        setToast({
          type: 'success',
          title: 'Account Automatically Approved!',
          message: 'Rosebank Braam ID recognized. You may now enter your passcode to start a session.',
        });
      } else {
        setToast({
          type: 'info',
          title: 'Registration Submitted',
          message: 'Your account is pending admin approval verification.',
        });
      }

      setRegFirstName('');
      setRegLastName('');
      if (regPasswordRef.current) regPasswordRef.current.value = '';
      setRegModulesStr('');
      setPortalMode('login');
      setTimeout(() => {
        if (loginPasswordRef.current) loginPasswordRef.current.value = cleanId;
      }, 50);
    } catch (err) {
      console.error('Registration error:', err);
      setAuthError('An unexpected error occurred during registration.');
    } finally {
      setLoading(false);
    }
  }

  // 2. Authenticate Teacher ID & Load Session Metrics
  async function handleTeacherLookup(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setLoading(true);

    const rawLoginId = loginPasswordRef.current?.value || '';
    const cleanId = rawLoginId.trim().toUpperCase().replace(/\s+/g, '');

    if (!cleanId) {
      setAuthError('Please enter your Teacher ID.');
      setLoading(false);
      return;
    }

    if (cleanId.length > 8) {
      setAuthError('Teacher ID cannot exceed 8 characters.');
      setLoading(false);
      return;
    }

    try {
      const { data: tData, error: tError } = await supabase
        .from('teachers')
        .select('teacher_id, first_name, last_name, status, agreed_to_terms')
        .eq('teacher_id', cleanId)
        .single();

      if (tError || !tData) {
        setAuthError('Teacher ID not found. Please register first.');
        setLoading(false);
        return;
      }

      if (tData.status === 'pending') {
        setAuthError('Your account is currently pending Admin approval.');
        setLoading(false);
        return;
      }

      if (tData.status === 'rejected') {
        setAuthError('Account unauthorized or revoked. Please contact Admin.');
        setLoading(false);
        return;
      }

      const { data: mData } = await supabase
        .from('teacher_modules')
        .select('module_code')
        .eq('teacher_id', cleanId);

      const { count: totalSessionsCount } = await supabase
        .from('sessions')
        .select('*', { count: 'exact', head: true })
        .eq('teacher_id', cleanId);

      const { data: moduleSessionsData } = await supabase
        .from('sessions')
        .select('module_code')
        .eq('teacher_id', cleanId);

      const countsMap: Record<string, number> = {};
      moduleSessionsData?.forEach((row) => {
        if (row.module_code) {
          countsMap[row.module_code] = (countsMap[row.module_code] || 0) + 1;
        }
      });

      const mods = mData ? mData.map((m) => m.module_code) : [];
      
      setAuthenticatedTeacher(tData as TeacherProfile);
      setHasAgreedToTerms(!!tData.agreed_to_terms);
      setAssignedModules(mods);
      if (mods.length > 0) setSelectedModule(mods[0]);
      
      setTotalLecturerSessions(totalSessionsCount || 0);
      setModuleSessionCounts(countsMap);

      setPortalMode('active');
    } catch (err) {
      console.error('Authentication error:', err);
      setAuthError('Failed to authenticate ID. Please check connection.');
    } finally {
      setLoading(false);
    }
  }

  // 3. Realtime Checkins Sync
  useEffect(() => {
    if (!currentSession?.id) return;

    let isMounted = true;

    async function fetchSingleCheckin(checkinId: string): Promise<AttendeeRecord | null> {
      const { data, error } = await supabase
        .from('checkins')
        .select(`
          id,
          scanned_at,
          checked_out_at,
          status,
          checkin_method,
          people (
            full_name,
            student_number,
            role
          )
        `)
        .eq('id', checkinId)
        .single();

      if (error || !data) return null;
      return data as unknown as AttendeeRecord;
    }

    async function loadCheckins() {
      const { data, error } = await supabase
        .from('checkins')
        .select(`
          id,
          scanned_at,
          checked_out_at,
          status,
          checkin_method,
          people (
            full_name,
            student_number,
            role
          )
        `)
        .eq('session_id', currentSession!.id)
        .order('scanned_at', { ascending: false });

      if (!error && data && isMounted) {
        setAttendees(data as unknown as AttendeeRecord[]);
      }
    }

    loadCheckins();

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

  // 4. QR Token Rotation Engine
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
        }
      }, QR_ROTATION_INTERVAL_MS);
    } else {
      if (rotationTimerRef.current) clearInterval(rotationTimerRef.current);
    }

    return () => {
      if (rotationTimerRef.current) clearInterval(rotationTimerRef.current);
    };
  }, [currentSession?.id, currentSession?.active, sessionStage]);

  // 5. Start Session Handler
  async function handleStartSession(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedModule || !authenticatedTeacher) return;

    setLoading(true);
    setErrorMessage('');

    const initialToken = generateToken();
    const fullLecturerName = `${authenticatedTeacher.first_name} ${authenticatedTeacher.last_name}`;

    try {
      const { data, error } = await supabase
        .from('sessions')
        .insert({
          session_name: selectedModule,
          organiser_name: fullLecturerName,
          teacher_id: authenticatedTeacher.teacher_id,
          module_code: selectedModule,
          active: true,
          current_qr_token: initialToken,
        })
        .select()
        .single();

      if (error) {
        setErrorMessage(`Database error: ${error.message}`);
      } else if (data) {
        setCurrentSession(data);
        setSessionStage('checkin');
        
        setTotalLecturerSessions((prev) => prev + 1);
        setModuleSessionCounts((prev) => ({
          ...prev,
          [selectedModule]: (prev[selectedModule] || 0) + 1,
        }));
      }
    } catch (err) {
      setErrorMessage('Failed to start session. Check network connection.');
    } finally {
      setLoading(false);
    }
  }

  // 6. Stage Switcher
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
      setErrorMessage('Failed to transition stage.');
    } finally {
      setLoading(false);
    }
  }

  // 7. Confirmed End Session Trigger
  async function confirmEndSession() {
    if (!currentSession) return;

    setShowEndConfirmModal(false);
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
      setErrorMessage('Could not complete end of session request.');
    } finally {
      setLoading(false);
    }
  }

  function handleGoHome() {
    if (rotationTimerRef.current) clearInterval(rotationTimerRef.current);
    setCurrentSession(null);
    setSessionStage('paused');
    setAttendees([]);
    setAuthenticatedTeacher(null);
    setHasAgreedToTerms(false);
    if (loginPasswordRef.current) loginPasswordRef.current.value = '';
    setAuthError('');
    setPortalMode('choose');
  }

  const checkedInCount = attendees.filter((a) => a.status === 'checked_in').length;
  const fullyPresentCount = attendees.filter((a) => a.status === 'present').length;

  const baseUrl = typeof window !== 'undefined' ? window.location.origin : '';
  const qrUrl = currentSession
    ? `${baseUrl}/scan?session=${currentSession.id}&token=${currentSession.current_qr_token}&type=${
        sessionStage === 'checkout' ? 'checkout' : 'checkin'
      }`
    : '';

  // --------------------------------------------------------------------
  // SCREEN A: CHOOSE MODE / REGISTER / AUTHENTICATE
  // --------------------------------------------------------------------
  if (portalMode !== 'active') {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center px-4 py-12 relative overflow-hidden">
        {/* IN-APP TOAST NOTIFICATION BANNER */}
        {toast && (
          <div className="fixed top-5 right-5 left-5 sm:left-auto sm:w-96 z-50 animate-in fade-in slide-in-from-top-4 duration-300">
            <div
              className={`p-4 rounded-xl border shadow-2xl flex items-start gap-3 ${
                toast.type === 'success'
                  ? 'bg-emerald-950/95 border-emerald-700 text-emerald-100'
                  : 'bg-slate-900/95 border-slate-700 text-slate-100'
              }`}
            >
              {toast.type === 'success' ? (
                <CheckCircle className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-5 h-5 text-navy-400 shrink-0 mt-0.5" />
              )}
              <div className="flex-1">
                <h4 className="text-xs font-bold uppercase tracking-wider">{toast.title}</h4>
                <p className="text-xs mt-1 text-slate-300 leading-relaxed">{toast.message}</p>
              </div>
              <button
                onClick={() => setToast(null)}
                className="text-slate-400 hover:text-white p-1 rounded-lg transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        <div className="w-full max-w-md">
          {/* Header */}
          <div className="flex flex-col items-center mb-8 text-center">
            <div className="w-16 h-16 rounded-2xl bg-navy-600 flex items-center justify-center shadow-lg shadow-navy-600/30 mb-4 border border-navy-500/30">
              <GraduationCap className="w-8 h-8 text-white" strokeWidth={2} />
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Liz AI</h1>
            <p className="text-sm text-slate-400 mt-1">Lecturer Command Portal</p>
          </div>

          <div className="bg-slate-900 rounded-2xl shadow-2xl border border-slate-800 p-8">
            {portalMode === 'choose' && (
              <div className="space-y-6">
                <div className="text-center mb-6">
                  <h2 className="text-lg font-bold text-white">Select Action</h2>
                  <p className="text-xs text-slate-400 mt-1">First time lecturers must register once off.</p>
                </div>

                <div className="grid grid-cols-1 gap-4">
                  <button
                    onClick={() => {
                      setAuthError('');
                      setPortalMode('login');
                    }}
                    className="flex items-center gap-4 p-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-left transition group"
                  >
                    <div className="w-12 h-12 rounded-lg bg-navy-600/20 text-navy-400 border border-navy-500/30 flex items-center justify-center group-hover:scale-105 transition">
                      <Play className="w-6 h-6 ml-0.5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-white">Start a Session</h3>
                      <p className="text-xs text-slate-400">Enter Teacher ID to launch dynamic QR codes.</p>
                    </div>
                  </button>

                  <button
                    onClick={() => {
                      setAuthError('');
                      setPortalMode('register');
                    }}
                    className="flex items-center gap-4 p-4 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-left transition group"
                  >
                    <div className="w-12 h-12 rounded-lg bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center group-hover:scale-105 transition">
                      <UserPlus className="w-6 h-6" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-white">Register First Time</h3>
                      <p className="text-xs text-slate-400">One-time registration for new lecturers.</p>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* ONE-TIME REGISTRATION FORM */}
            {portalMode === 'register' && (
              <div>
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-10 h-10 rounded-xl bg-emerald-950 text-emerald-400 flex items-center justify-center border border-emerald-800">
                    <UserPlus className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-white">Lecturer Registration</h2>
                    <p className="text-xs text-slate-400">One-off setup for teaching modules.</p>
                  </div>
                </div>

                <form onSubmit={handleRegisterSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1">
                      First Name
                    </label>
                    <input
                      type="text"
                      required
                      value={regFirstName}
                      onChange={(e) => setRegFirstName(e.target.value)}
                      placeholder="e.g. John"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-800 text-white text-sm focus:outline-none focus:ring-2 focus:ring-navy-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1">
                      Last Name / Surname
                    </label>
                    <input
                      type="text"
                      required
                      value={regLastName}
                      onChange={(e) => setRegLastName(e.target.value)}
                      placeholder="e.g. Smith"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-800 text-white text-sm focus:outline-none focus:ring-2 focus:ring-navy-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1">
                      Teacher ID / Passcode (Max 8 Chars)
                    </label>
                    <div className="relative">
                      <input
                        ref={regPasswordRef}
                        type={showRegPassword ? 'text' : 'password'}
                        required
                        maxLength={8}
                        placeholder="••••••••"
                        className="w-full pl-4 pr-11 py-2.5 rounded-xl border border-slate-700 bg-slate-800 text-white text-sm font-mono tracking-wider focus:outline-none focus:ring-2 focus:ring-navy-500"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPassword(!showRegPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1"
                        tabIndex={-1}
                      >
                        {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1">
                      Modules Taught (Comma Separated)
                    </label>
                    <input
                      type="text"
                      required
                      value={regModulesStr}
                      onChange={(e) => setRegModulesStr(e.target.value)}
                      placeholder="e.g. COS101, WTW114"
                      className="w-full px-4 py-2.5 rounded-xl border border-slate-700 bg-slate-800 text-white text-sm focus:outline-none focus:ring-2 focus:ring-navy-500"
                    />
                  </div>

                  {authError && (
                    <div className="flex items-center gap-2 p-3 rounded-lg bg-red-950/80 border border-red-900 text-red-300 text-xs">
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                      <span>{authError}</span>
                    </div>
                  )}

                  <div className="pt-2 flex gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError('');
                        setPortalMode('choose');
                      }}
                      className="w-1/3 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold hover:bg-slate-700 transition"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-2/3 flex items-center justify-center gap-2 py-2.5 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-500 transition disabled:opacity-50"
                    >
                      {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Complete Setup'}
                    </button>
                  </div>
                </form>
              </div>
            )}

            {/* DAILY START SESSION / AUTHENTICATE FORM */}
            {portalMode === 'login' && (
              <div>
                <div className="flex items-center gap-3 mb-6">
                  <div className="w-10 h-10 rounded-xl bg-slate-800 flex items-center justify-center text-navy-400 border border-slate-700">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-white">Enter Teacher ID</h2>
                    <p className="text-xs text-slate-400">Authenticates assigned modules and session counts.</p>
                  </div>
                </div>

                <form onSubmit={handleTeacherLookup} className="space-y-5">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                      Teacher ID / Passcode (Max 8 Characters)
                    </label>
                    <div className="relative">
                      <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-500" />
                      <input
                        ref={loginPasswordRef}
                        type={showLoginPassword ? 'text' : 'password'}
                        maxLength={8}
                        placeholder="••••••••"
                        autoFocus
                        required
                        className="w-full pl-11 pr-11 py-3 rounded-xl border border-slate-700 bg-slate-800 text-white text-sm font-mono tracking-wider placeholder:text-slate-500 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-navy-500 transition"
                      />
                      <button
                        type="button"
                        onClick={() => setShowLoginPassword(!showLoginPassword)}
                        className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-1"
                        tabIndex={-1}
                      >
                        {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  {authError && (
                    <div className="flex items-center gap-2 p-3 rounded-lg bg-red-950/80 border border-red-900 text-red-300 text-xs">
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-400" />
                      <span>{authError}</span>
                    </div>
                  )}

                  <div className="flex gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setAuthError('');
                        setPortalMode('choose');
                      }}
                      className="w-1/3 py-3 rounded-xl bg-slate-800 text-slate-300 text-xs font-semibold hover:bg-slate-700 transition"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="w-2/3 flex items-center justify-center gap-2 py-3 rounded-xl bg-navy-600 text-white text-xs font-semibold hover:bg-navy-500 transition disabled:opacity-50"
                    >
                      {loading ? <RefreshCw className="w-4 h-4 animate-spin" /> : 'Authenticate ID'}
                    </button>
                  </div>
                </form>
              </div>
            )}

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
  // SCREEN B: PILOT AGREEMENT CHECK
  // --------------------------------------------------------------------
  if (authenticatedTeacher && !hasAgreedToTerms) {
    return (
      <PilotAgreement
        teacherId={authenticatedTeacher.teacher_id}
        onAgreed={() => setHasAgreedToTerms(true)}
      />
    );
  }

  // --------------------------------------------------------------------
  // SCREEN C: AUTHENTICATED DASHBOARD & LIVE QR SESSION CONTROL
  // --------------------------------------------------------------------
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col relative">
      {/* IN-APP END SESSION CONFIRMATION MODAL */}
      {showEndConfirmModal && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-5">
            <div className="flex items-center gap-3 text-red-400">
              <div className="w-10 h-10 rounded-xl bg-red-950 border border-red-800 flex items-center justify-center shrink-0">
                <HelpCircle className="w-6 h-6" />
              </div>
              <h3 className="text-lg font-bold text-white">End Attendance Session?</h3>
            </div>

            <p className="text-xs text-slate-300 leading-relaxed">
              Are you sure you want to end this session for <strong>{currentSession?.session_name}</strong>? All QR code scans will be permanently closed, but you will still be able to review attendance metrics and export reports.
            </p>

            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => setShowEndConfirmModal(false)}
                className="w-1/2 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold border border-slate-700 transition"
              >
                Cancel
              </button>
              <button
                onClick={confirmEndSession}
                className="w-1/2 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold transition shadow-lg shadow-red-600/30"
              >
                Yes, End Session
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Top Bar */}
      <header className="border-b border-slate-800 bg-slate-900/80 backdrop-blur-md sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-navy-600 flex items-center justify-center text-white shadow-md shadow-navy-600/30">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-white leading-tight">Liz AI</h1>
              <p className="text-[11px] text-slate-400">
                Lecturer: {authenticatedTeacher?.first_name} {authenticatedTeacher?.last_name} ({maskId(authenticatedTeacher?.teacher_id || '')})
              </p>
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
              <span className="hidden sm:inline">Logout</span>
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
          <div className="max-w-xl mx-auto space-y-6">
            <div className="bg-slate-900 rounded-2xl p-6 border border-slate-800 shadow-xl flex items-center justify-between">
              <div>
                <p className="text-xs font-semibold text-slate-400 uppercase tracking-wider">Overall Teaching History</p>
                <h3 className="text-2xl font-black text-white mt-0.5">
                  {totalLecturerSessions} {totalLecturerSessions === 1 ? 'Session Logged' : 'Sessions Logged'}
                </h3>
              </div>
              <div className="w-12 h-12 rounded-xl bg-navy-600/20 text-navy-400 border border-navy-500/30 flex items-center justify-center">
                <BookOpen className="w-6 h-6" />
              </div>
            </div>

            <div className="bg-slate-900 rounded-2xl p-8 shadow-2xl border border-slate-800">
              <div className="flex items-center gap-3 mb-6">
                <div className="w-12 h-12 rounded-xl bg-emerald-600/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center">
                  <Play className="w-6 h-6 ml-0.5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-white">Initialize Lecture Session</h2>
                  <p className="text-xs text-slate-400">Select an assigned module to project dynamic QR codes.</p>
                </div>
              </div>

              <form onSubmit={handleStartSession} className="space-y-5">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2">
                    Select Module / Course
                  </label>
                  {assignedModules.length > 0 ? (
                    <select
                      value={selectedModule}
                      onChange={(e) => setSelectedModule(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl border border-slate-700 bg-slate-800 text-white text-sm focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-navy-500 transition"
                    >
                      {assignedModules.map((modCode) => {
                        const count = moduleSessionCounts[modCode] || 0;
                        return (
                          <option key={modCode} value={modCode}>
                            {modCode} ({count} {count === 1 ? 'session logged' : 'sessions logged'})
                          </option>
                        );
                      })}
                    </select>
                  ) : (
                    <input
                      type="text"
                      required
                      value={selectedModule}
                      onChange={(e) => setSelectedModule(e.target.value)}
                      placeholder="Enter Module Code (e.g. COS101)"
                      className="w-full px-4 py-3 rounded-xl border border-slate-700 bg-slate-800 text-white text-sm focus:outline-none focus:ring-2 focus:ring-navy-500"
                    />
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loading || !selectedModule}
                  className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl bg-navy-600 text-white text-sm font-bold hover:bg-navy-500 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:ring-offset-2 focus:ring-offset-slate-900 disabled:opacity-50 transition active:scale-[0.99]"
                >
                  {loading ? (
                    <RefreshCw className="w-5 h-5 animate-spin" />
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-white" /> Start Live QR Session
                    </>
                  )}
                </button>
              </form>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 space-y-6">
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
                    onClick={() => setShowEndConfirmModal(true)}
                    disabled={loading}
                    className="flex items-center gap-2 px-3.5 py-2 rounded-xl bg-red-950/80 hover:bg-red-900 border border-red-800/80 text-red-300 text-xs font-semibold transition shrink-0"
                  >
                    <Square className="w-3.5 h-3.5 fill-red-300" /> End Session
                  </button>
                )}
              </div>

              {/* LECTURER BLUETOOTH BEACON CONTROL */}
              {currentSession.active && (
                <div className="bg-slate-900 rounded-2xl p-5 border border-slate-800 shadow-xl">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`p-3 rounded-xl transition ${isBtBroadcasting ? 'bg-blue-600 text-white animate-pulse' : 'bg-slate-800 text-slate-400'}`}>
                        {isBtBroadcasting ? <Radio className="w-5 h-5" /> : <Bluetooth className="w-5 h-5" />}
                      </div>
                      <div>
                        <h4 className="font-semibold text-sm text-white">Bluetooth Proximity Check-in</h4>
                        <p className="text-xs text-slate-400">
                          {isBtBroadcasting 
                            ? 'Beacon Active — Nearby students can connect directly' 
                            : 'Enable Bluetooth so students nearby can check in via proximity'}
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={toggleBluetoothBeacon}
                      className={`px-3.5 py-2 rounded-xl font-semibold text-xs transition ${
                        isBtBroadcasting 
                          ? 'bg-red-950/80 text-red-300 hover:bg-red-900 border border-red-800' 
                          : 'bg-blue-600 text-white hover:bg-blue-500 shadow-lg shadow-blue-600/30'
                      }`}
                    >
                      {isBtBroadcasting ? 'Stop Beacon' : 'Enable Bluetooth'}
                    </button>
                  </div>

                  {isBtBroadcasting && (
                    <div className="mt-3 pt-3 border-t border-slate-800/80 flex items-center gap-2 text-xs text-amber-300 bg-amber-500/10 p-2.5 rounded-lg">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>Ensure Bluetooth is turned ON in your device settings.</span>
                    </div>
                  )}
                </div>
              )}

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
                    onClick={() => setShowEndConfirmModal(true)}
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

            <div className="lg:col-span-5 space-y-6">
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
                          <div className="flex items-center gap-1.5">
                            <p className="text-sm font-semibold text-white">
                              {record.people?.full_name || 'Registered Student'}
                            </p>
                            {record.checkin_method === 'bluetooth' && (
                              <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded text-[10px] font-medium bg-blue-950 text-blue-400 border border-blue-800/80">
                                <Bluetooth className="w-2.5 h-2.5" /> BLE
                              </span>
                            )}
                          </div>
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