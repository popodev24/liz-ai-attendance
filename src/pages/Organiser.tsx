import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  GraduationCap,
  Play,
  Square,
  Pause,
  LogOut,
  LogIn,
  UserPlus,
  Home as HomeIcon,
  Copy,
  Check,
  Users,
  Clock,
  ShieldCheck,
  Download,
  History,
  FileSpreadsheet,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import * as XLSX from 'xlsx';
import { supabase } from '../lib/supabase';

type SessionMode = 'checkin' | 'paused' | 'checkout' | 'ended';

type LiveCheckin = {
  id: string;
  person_id: string;
  scanned_at: string;
  checked_out_at?: string;
  status: string;
  checkin_method?: string;
  people: {
    full_name: string;
    student_number: string;
  } | null;
};

type PastSession = {
  id: string;
  session_name: string;
  module_code: string;
  started_at: string;
  ended_at?: string;
  active: boolean;
};

type TeacherProfile = {
  teacher_id: string;
  first_name: string;
  last_name: string;
  status: string;
};

const generateUUID = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

// TEMPORARY: lets testers register without admin approval. Set to false for the final version.
const DEMO_MODE = true;

export default function Organiser() {
  const navigate = useNavigate();

  // Auth State
  const [currentTeacher, setCurrentTeacher] = useState<TeacherProfile | null>(null);
  const [loginTeacherId, setLoginTeacherId] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<'login' | 'register'>('login');

  // Policy Modal
  const [showPolicyModal, setShowPolicyModal] = useState(false);
  const [pendingTeacher, setPendingTeacher] = useState<TeacherProfile | null>(null);

  // Registration Form State
  const [fullName, setFullName] = useState('');
  const [schoolId, setSchoolId] = useState('');
  const [modulesInput, setModulesInput] = useState('');
  const [regStatus, setRegStatus] = useState<{ text: string; type: 'success' | 'warning' | 'error' } | null>(null);
  const [regLoading, setRegLoading] = useState(false);
  const [regPassword, setRegPassword] = useState('');

  // Session & Dynamic QR State
  const [selectedModule, setSelectedModule] = useState('');
  const [availableModules, setAvailableModules] = useState<string[]>([]);
  const [sessionMode, setSessionMode] = useState<SessionMode>('ended');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [liveCheckins, setLiveCheckins] = useState<LiveCheckin[]>([]);
  const [pastSessions, setPastSessions] = useState<PastSession[]>([]);
  const [copiedLink, setCopiedLink] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [qrNonce, setQrNonce] = useState<string>(generateUUID());

  // Dynamic Token Rotation (15s)
  useEffect(() => {
    if (sessionMode === 'ended' || sessionMode === 'paused' || !sessionId) return;
    const interval = setInterval(() => {
      const newNonce = generateUUID();
      setQrNonce(newNonce);
      supabase
        .from('sessions')
        .update({ current_qr_token: String(newNonce) })
        .eq('id', sessionId)
        .then();
    }, 15000);

    return () => clearInterval(interval);
  }, [sessionMode, sessionId]);

  // Tell the database whether this is check-in or check-out
  useEffect(() => {
    if (sessionId && (sessionMode === 'checkin' || sessionMode === 'checkout')) {
      supabase.from('sessions').update({ mode: sessionMode }).eq('id', sessionId).then();
    }
  }, [sessionMode, sessionId]);

  // Fetch Past Sessions for the Lecturer
  const loadPastSessions = useCallback(async (teacherId: string) => {
    try {
      const { data, error } = await supabase
        .from('sessions')
        .select('*')
        .eq('teacher_id', teacherId)
        .order('started_at', { ascending: false });

      if (error) throw error;
      setPastSessions(data || []);
    } catch (err) {
      console.error('Error loading past sessions:', err);
    }
  }, []);

  // Handle Login Step 1: Verification
  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const cleanId = loginTeacherId.trim().toUpperCase();

    if (!cleanId || !loginPassword) {
      setAuthError('Please enter your Teacher ID and password.');
      return;
    }

    setAuthLoading(true);

    try {
      const syntheticEmail = `${cleanId.toLowerCase()}@lizai.internal`;

      const { data: authData, error: authErr } = await supabase.auth.signInWithPassword({
        email: syntheticEmail,
        password: loginPassword,
      });

      if (authErr || !authData.user) {
        setAuthError('Invalid Teacher ID or password.');
        setAuthLoading(false);
        return;
      }

      const { data: teacher, error } = await supabase
        .from('teachers')
        .select('*')
        .eq('user_id', authData.user.id)
        .maybeSingle();

      if (error) throw error;

      if (!teacher) {
        setAuthError('No teacher profile linked to this account.');
        setAuthLoading(false);
        return;
      }

      if (teacher.status !== 'approved') {
        setAuthError('Your account is pending admin approval.');
        setAuthLoading(false);
        return;
      }

      const { data: modData } = await supabase
        .from('teacher_modules')
        .select('module_code')
        .eq('teacher_id', cleanId);

      const mods = modData ? modData.map((m: any) => m.module_code) : [];
      setAvailableModules(mods);
      if (mods.length > 0) setSelectedModule(mods[0]);

      setPendingTeacher(teacher);
      setShowPolicyModal(true);
    } catch (err: any) {
      setAuthError(err.message || 'Error logging in.');
    } finally {
      setAuthLoading(false);
    }
  };

  // Handle Login Step 2: Accept Policy Agreement
  const acceptPolicyAndLogin = async () => {
    if (!pendingTeacher) return;

    setCurrentTeacher(pendingTeacher);
    setShowPolicyModal(false);
    setLoginTeacherId('');

    await supabase.from('organiser_logins').insert([
      {
        id: generateUUID(),
        organiser_name: `${pendingTeacher.first_name} ${pendingTeacher.last_name}`,
        logged_in_at: new Date().toISOString(),
      },
    ]);

    loadPastSessions(pendingTeacher.teacher_id);
  };

  // Handle Lecturer Registration with Supabase Edge Function notification trigger
  const handleRegisterLecturer = async (e: React.FormEvent) => {
    e.preventDefault();
    setRegStatus(null);

    const cleanName = fullName.trim();
    const cleanId = schoolId.trim().toUpperCase();

    const modulesList = modulesInput
      .split(',')
      .map((m) => m.trim().toUpperCase())
      .filter((m) => m.length > 0);

    if (!cleanName || !cleanId || modulesList.length === 0) {
      setRegStatus({ text: 'Please fill out all fields.', type: 'error' });
      return;
    }

    setRegLoading(true);

    try {
      if (DEMO_MODE) {
        const { data, error } = await supabase.functions.invoke('demo-register', {
          body: { fullName: cleanName, schoolId: cleanId, modulesList, password: regPassword },
        });
        if (error || data?.error) throw new Error(data?.error || 'Error registering.');

        setRegStatus({ text: `Registered! You can now log in with Teacher ID ${cleanId} and your password.`, type: 'success' });
        setFullName('');
        setSchoolId('');
        setModulesInput('');
        setRegPassword('');
        return;
      }

      const nameParts = cleanName.split(' ');
      const firstName = nameParts[0] || '';
      const lastName = nameParts.slice(1).join(' ') || '';

      const approvalStatus = 'pending';

      const { error: teacherError } = await supabase.from('teachers').insert([
        {
          teacher_id: cleanId,
          first_name: firstName,
          last_name: lastName,
          status: approvalStatus,
        },
      ]);

      if (teacherError) {
        if (teacherError.code === '23505') {
          setRegStatus({ text: 'This Teacher ID is already registered. Contact admin.', type: 'error' });
          return;
        }
        throw teacherError;
      }

      if (modulesList.length > 0) {
        const moduleRows = modulesList.map((mod) => ({
          id: generateUUID(),
          teacher_id: cleanId,
          module_code: mod,
        }));
        await supabase.from('teacher_modules').insert(moduleRows);
      }

      try {
        const { error: fnError } = await supabase.functions.invoke('hyper-handler', {
          body: {
            fullName: cleanName,
            schoolId: cleanId,
            approvalStatus: approvalStatus,
            modulesList: modulesList,
          },
        });

        if (fnError) {
          console.error('Edge function notification error:', fnError);
        }
      } catch (emailErr) {
        console.error('Failed to trigger email notification function:', emailErr);
      }

      setRegStatus({ text: 'Your registration is pending. Awaiting admin approval.', type: 'warning' });

      setFullName('');
      setSchoolId('');
      setModulesInput('');
    } catch (err: any) {
      setRegStatus({ text: err.message || 'Error registering.', type: 'error' });
    } finally {
      setRegLoading(false);
    }
  };

  // Fetch Checkins Stream
  const fetchCheckins = useCallback(async (sId: string) => {
    try {
      const { data, error } = await supabase
        .from('checkins')
        .select('*, people(full_name, student_number)')
        .eq('session_id', sId)
        .order('scanned_at', { ascending: false });

      if (error) throw error;
      setLiveCheckins((data as any) || []);
    } catch (err) {
      console.error('Error fetching checkins:', err);
    }
  }, []);

  useEffect(() => {
    if (!sessionId || sessionMode === 'ended') {
      setLiveCheckins([]);
      return;
    }

    fetchCheckins(sessionId);

    const channel = supabase
      .channel(`live_checkins_${sessionId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'checkins',
          filter: `session_id=eq.${sessionId}`,
        },
        () => fetchCheckins(sessionId)
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [sessionId, sessionMode, fetchCheckins]);

  // Session Management Actions
  const handleStartSession = async () => {
    if (!currentTeacher || !selectedModule) {
      alert('Please select a module first.');
      return;
    }

    setSessionLoading(true);

    try {
      const newUuid = generateUUID();
      const teacherFullName = `${currentTeacher.first_name} ${currentTeacher.last_name}`.trim();
      const initialNonce = generateUUID();

      const { error } = await supabase.from('sessions').insert([
        {
          id: newUuid,
          session_name: selectedModule,
          organiser_name: teacherFullName,
          module_code: selectedModule,
          teacher_id: currentTeacher.teacher_id,
          started_at: new Date().toISOString(),
          active: true,
          current_qr_token: initialNonce,
        },
      ]);

      if (error) throw error;

      setSessionId(newUuid);
      setSessionMode('checkin');
      setQrNonce(initialNonce);
    } catch (err: any) {
      alert(`Error starting session: ${err.message || err}`);
    } finally {
      setSessionLoading(false);
    }
  };

  const handlePauseSession = async () => {
    if (!sessionId) return;
    setSessionMode('paused');
    await supabase.from('sessions').update({ active: false }).eq('id', sessionId);
  };

  const handleCheckoutSession = async () => {
    if (!sessionId) return;
    setSessionMode('checkout');
    const token = generateUUID();
    await supabase.from('sessions').update({ active: true, current_qr_token: token }).eq('id', sessionId);
    setQrNonce(token);
  };

  const handleEndSession = async () => {
    if (!sessionId) return;
    if (confirm('Are you sure you want to end this live session?')) {
      await supabase
        .from('sessions')
        .update({ active: false, ended_at: new Date().toISOString() })
        .eq('id', sessionId);

      setSessionMode('ended');
      setSessionId(null);
      setLiveCheckins([]);
      if (currentTeacher) loadPastSessions(currentTeacher.teacher_id);
    }
  };

  const applyNeatSheetFormatting = (worksheet: XLSX.WorkSheet, dataRows: any[]) => {
    if (!dataRows || dataRows.length === 0) return;
    const keys = Object.keys(dataRows[0]);
    const colWidths = keys.map((key) => {
      const maxValLen = Math.max(...dataRows.map((row) => String(row[key] || '').length));
      return { wch: Math.max(key.length, maxValLen) + 4 };
    });
    worksheet['!cols'] = colWidths;
  };

  const downloadSessionExcel = async (targetSessionId: string, moduleName: string) => {
    try {
      const { data: sessionData } = await supabase
        .from('sessions')
        .select('*')
        .eq('id', targetSessionId)
        .single();

      const { data: checkinData, error } = await supabase
        .from('checkins')
        .select('*, people(full_name, student_number)')
        .eq('session_id', targetSessionId);

      if (error || !checkinData || checkinData.length === 0) {
        alert('No attendance data recorded for this session.');
        return;
      }

      const startMs = new Date(sessionData?.started_at || Date.now()).getTime();
      const endMs = sessionData?.ended_at ? new Date(sessionData.ended_at).getTime() : Date.now();
      const totalSessionMinutes = Math.max(1, Math.round((endMs - startMs) / 60000));

      const rawReportRows = checkinData.map((item: any) => {
        let attendedMinutes = 0;
        if (item.scanned_at) {
          const checkinMs = new Date(item.scanned_at).getTime();
          const checkoutMs = item.checked_out_at ? new Date(item.checked_out_at).getTime() : endMs;
          attendedMinutes = Math.max(0, Math.round((checkoutMs - checkinMs) / 60000));
        }

        const attendancePct = Math.min(100, Math.round((attendedMinutes / totalSessionMinutes) * 100));

        let statusText = 'Absent / Critical';
        if (attendancePct >= 50) statusText = 'Excellent';
        else if (attendancePct >= 30) statusText = 'Moderate';

        return {
          rawPct: attendancePct,
          'Student Name': item.people?.full_name || 'Unknown',
          'Student Number': item.people?.student_number || 'N/A',
          'Module': moduleName,
          'Check-In Time': item.scanned_at ? new Date(item.scanned_at).toLocaleTimeString() : 'N/A',
          'Check-Out Time': item.checked_out_at ? new Date(item.checked_out_at).toLocaleTimeString() : 'N/A',
          'Overall Attendance Percentage': `${attendancePct}%`,
          'Status': statusText,
        };
      });

      rawReportRows.sort((a, b) => b.rawPct - a.rawPct);

      const reportRows = rawReportRows.map((row, idx) => ({
        '#': idx + 1,
        'Student Name': row['Student Name'],
        'Student Number': row['Student Number'],
        'Module': row['Module'],
        'Check-In Time': row['Check-In Time'],
        'Check-Out Time': row['Check-Out Time'],
        'Overall Attendance Percentage': row['Overall Attendance Percentage'],
        'Status': row['Status'],
      }));

      const worksheet = XLSX.utils.json_to_sheet(reportRows);
      applyNeatSheetFormatting(worksheet, reportRows);

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, 'Attendance');
      XLSX.writeFile(workbook, `${moduleName}_Session_Report.xlsx`, { cellStyles: true });
    } catch (err: any) {
      alert(`Failed to export report: ${err.message || err}`);
    }
  };

  const downloadModuleComprehensiveReport = async (moduleCode: string) => {
    try {
      const moduleSessions = pastSessions.filter((s) => s.module_code === moduleCode);

      if (moduleSessions.length === 0) {
        alert(`No sessions found for module ${moduleCode}.`);
        return;
      }

      const sessionIds = moduleSessions.map((s) => s.id);
      const totalSessionsCount = moduleSessions.length;

      const { data: allCheckins, error: checkinErr } = await supabase
        .from('checkins')
        .select('*')
        .in('session_id', sessionIds);

      if (checkinErr) throw checkinErr;

      const { data: allStudents, error: studentErr } = await supabase
        .from('people')
        .select('*');

      if (studentErr) throw studentErr;

      if (!allStudents || allStudents.length === 0) {
        alert('No students found in the database.');
        return;
      }

      const rawAggregatedRows = allStudents.map((student) => {
        const studentCheckins = (allCheckins || []).filter(
          (c) => c.person_id === student.id
        );

        const uniqueSessionsAttended = new Set(studentCheckins.map((c) => c.session_id)).size;
        const attendancePercentage = Math.round((uniqueSessionsAttended / totalSessionsCount) * 100);

        let performanceStatus = 'Absent / Critical';
        if (attendancePercentage >= 50) {
          performanceStatus = 'Excellent';
        } else if (attendancePercentage >= 30) {
          performanceStatus = 'Moderate';
        }

        return {
          rawPct: attendancePercentage,
          'Student Name': student.full_name,
          'Student Number': student.student_number,
          'Total Sessions Created': totalSessionsCount,
          'Sessions Attended': uniqueSessionsAttended,
          'Overall Attendance Percentage': `${attendancePercentage}%`,
          'Status': performanceStatus,
        };
      });

      rawAggregatedRows.sort((a, b) => b.rawPct - a.rawPct);

      const aggregatedRows = rawAggregatedRows.map((row, idx) => ({
        '#': idx + 1,
        'Student Name': row['Student Name'],
        'Student Number': row['Student Number'],
        'Total Sessions Created': row['Total Sessions Created'],
        'Sessions Attended': row['Sessions Attended'],
        'Overall Attendance Percentage': row['Overall Attendance Percentage'],
        'Status': row['Status'],
      }));

      const worksheet = XLSX.utils.json_to_sheet(aggregatedRows);
      applyNeatSheetFormatting(worksheet, aggregatedRows);

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, worksheet, `${moduleCode}_Overview`);
      XLSX.writeFile(workbook, `${moduleCode}_Comprehensive_Module_Report.xlsx`, { cellStyles: true });
    } catch (err: any) {
      alert(`Failed to generate module report: ${err.message || err}`);
    }
  };

  const qrScanUrl = sessionId
    ? `${window.location.origin}/scan?session=${sessionId}&mode=${sessionMode}&t=${qrNonce}`
    : '';

  const handleCopyLink = () => {
    if (!qrScanUrl) return;
    navigator.clipboard.writeText(qrScanUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  const pendingCheckoutCount = liveCheckins.filter((c) => !c.checked_out_at).length;
  const fullyPresentCount = liveCheckins.filter((c) => c.checked_out_at).length;

  return (
    <div className="min-h-screen bg-[#070b14] text-slate-100 font-sans flex flex-col">
      <header className="border-b border-slate-800/80 bg-[#0a101d] px-6 py-4 sticky top-0 z-40">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-cyan-600/30 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
              <GraduationCap className="w-5 h-5" />
            </div>
            <div>
              <h1 className="font-bold text-base text-white leading-tight">Liz AI</h1>
              <p className="text-xs text-slate-400">Lecturer Suite</p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {currentTeacher && (
              <button
                onClick={() => {
                  supabase.auth.signOut(); setCurrentTeacher(null);
                  setSessionMode('ended');
                  setSessionId(null);
                }}
                className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 text-xs font-semibold border border-rose-500/30 transition"
              >
                <LogOut className="w-4 h-4" /> Log Out
              </button>
            )}

            <button
              onClick={() => navigate('/')}
              className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 text-xs font-semibold border border-slate-700/60 transition"
            >
              <HomeIcon className="w-4 h-4" /> Home
            </button>
          </div>
        </div>
      </header>

      {showPolicyModal && pendingTeacher && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-[#0d1527] border border-slate-800 rounded-3xl max-w-lg w-full p-8 shadow-2xl space-y-6">
            <div className="flex items-center gap-3 text-cyan-400">
              <ShieldCheck className="w-8 h-8 shrink-0" />
              <h3 className="text-xl font-black text-white">Lecturer Pilot Policy & Guidelines</h3>
            </div>

            <div className="text-xs text-slate-300 space-y-3 leading-relaxed bg-[#060a12] p-4 rounded-xl border border-slate-800/80 max-h-60 overflow-y-auto">
              <p>
                <strong className="text-cyan-400">âš ï¸ Pilot Phase Notice:</strong> This application is currently running in its official pilot phase to test functionality and workflow stability.
              </p>
              <p>
                <strong>Support & Bug Reporting:</strong> Should you experience any issues or bugs, please reach out to the development support team.
              </p>
              <p>
                <strong>1. Data Protection:</strong> You agree to handle student attendance records with strict confidentiality.
              </p>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                onClick={() => setShowPolicyModal(false)}
                className="px-4 py-2.5 rounded-xl text-xs font-bold text-slate-400 hover:text-white transition"
              >
                Decline
              </button>
              <button
                onClick={acceptPolicyAndLogin}
                className="px-6 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs transition shadow-lg"
              >
                I Accept & Continue
              </button>
            </div>
          </div>
        </div>
      )}

      <main className="max-w-7xl mx-auto w-full p-6 flex-1">
        {!currentTeacher ? (
          <div className="max-w-md mx-auto space-y-6 pt-8">
            <div className="flex bg-[#0d1527] p-1 rounded-xl border border-slate-800">
              <button
                onClick={() => setActiveTab('login')}
                className={`flex-1 py-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
                  activeTab === 'login' ? 'bg-cyan-600 text-white shadow-lg' : 'text-slate-400 hover:text-white'
                }`}
              >
                <LogIn className="w-4 h-4" /> Lecturer Login
              </button>
              <button
                onClick={() => setActiveTab('register')}
                className={`flex-1 py-2.5 rounded-lg text-xs font-bold transition flex items-center justify-center gap-2 ${
                  activeTab === 'register' ? 'bg-cyan-600 text-white shadow-lg' : 'text-slate-400 hover:text-white'
                }`}
              >
                <UserPlus className="w-4 h-4" /> Register Profile
              </button>
            </div>

            {activeTab === 'login' ? (
              <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-8 space-y-5 shadow-2xl">
                <div className="text-center space-y-1">
                  <h2 className="text-xl font-bold text-white">Welcome Back</h2>
                  <p className="text-slate-400 text-xs">Enter your Teacher ID to manage sessions.</p>
                </div>

                <form onSubmit={handleLogin} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1">
                      Teacher ID
                    </label>
                    <input
                      type="text"
                      value={loginTeacherId}
                      onChange={(e) => setLoginTeacherId(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-[#060a12] border border-slate-800 text-white focus:outline-none focus:border-cyan-500 text-sm"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1">
                      Password
                    </label>
                    <input
                      type="password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-[#060a12] border border-slate-800 text-white focus:outline-none focus:border-cyan-500 text-sm"
                      required
                    />
                  </div>

                  {authError && (
                    <div className="p-3 rounded-xl text-xs text-center font-medium bg-rose-500/10 text-rose-400 border border-rose-500/20">
                      {authError}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={authLoading}
                    className="w-full py-3 px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold transition text-sm disabled:opacity-50"
                  >
                    {authLoading ? 'Verifying...' : 'Log In to Suite'}
                  </button>
                </form>
              </div>
            ) : (
              <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-8 space-y-5 shadow-2xl">
                <div className="text-center space-y-1">
                  <h2 className="text-xl font-bold text-white">Lecturer Registration</h2>
                  <p className="text-slate-400 text-xs">Register your details and assigned modules.</p>
                </div>

                <form onSubmit={handleRegisterLecturer} className="space-y-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1">
                      Full Name
                    </label>
                    <input
                      type="text"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-[#060a12] border border-slate-800 text-white focus:outline-none focus:border-cyan-500 text-sm"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1">
                      Teacher ID
                    </label>
                    <input
                      type="text"
                      value={schoolId}
                      onChange={(e) => setSchoolId(e.target.value)}
                      className="w-full px-4 py-3 rounded-xl bg-[#060a12] border border-slate-800 text-white focus:outline-none focus:border-cyan-500 text-sm"
                      required
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1">
                      Modules (Comma Separated)
                    </label>
                    <input
                      type="text"
                      value={modulesInput}
                      onChange={(e) => setModulesInput(e.target.value)}
                      placeholder="e.g. LAW101, MATH201"
                      className="w-full px-4 py-3 rounded-xl bg-[#060a12] border border-slate-800 text-white focus:outline-none focus:border-cyan-500 text-sm"
                      required
                    />
                  </div>

                  {DEMO_MODE && (
                    <>
                      <div>
                        <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-1">
                          Create Password
                        </label>
                        <input
                          type="password"
                          value={regPassword}
                          onChange={(e) => setRegPassword(e.target.value)}
                          minLength={6}
                          className="w-full px-4 py-3 rounded-xl bg-[#060a12] border border-slate-800 text-white focus:outline-none focus:border-cyan-500 text-sm"
                          required
                        />
                      </div>
                      <div className="p-3 rounded-xl text-xs text-center font-medium bg-amber-500/10 text-amber-400 border border-amber-500/20">
                        For test purposes only: the final version requires initial approval from an admin.
                      </div>
                    </>
                  )}

                  {regStatus && (
                    <div
                      className={`p-3 rounded-xl text-xs text-center font-medium ${
                        regStatus.type === 'success'
                          ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                          : regStatus.type === 'warning'
                          ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20'
                          : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
                      }`}
                    >
                      {regStatus.text}
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={regLoading}
                    className="w-full py-3 px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold transition text-sm disabled:opacity-50"
                  >
                    {regLoading ? 'Registering...' : 'Submit Profile'}
                  </button>
                </form>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-8">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 space-y-6">
                <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-xl">
                  <div>
                    <div className="flex items-center gap-2 mb-2">
                      <span
                        className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold border ${
                          sessionMode !== 'ended'
                            ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                            : 'bg-slate-800 text-slate-400 border-slate-700'
                        }`}
                      >
                        <span
                          className={`w-2 h-2 rounded-full ${
                            sessionMode !== 'ended' ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                          }`}
                        />
                        {sessionMode !== 'ended' ? 'Live Attendance Active' : 'Session Inactive'}
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      {availableModules.length > 0 && sessionMode === 'ended' ? (
                        <select
                          value={selectedModule}
                          onChange={(e) => setSelectedModule(e.target.value)}
                          className="bg-[#060a12] border border-slate-700 text-white font-bold text-lg rounded-xl px-3 py-1 focus:outline-none focus:border-cyan-500"
                        >
                          {availableModules.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <h2 className="text-2xl font-extrabold text-white tracking-tight">
                          {selectedModule || 'No Module Selected'}
                        </h2>
                      )}
                    </div>

                    <p className="text-xs text-slate-400 mt-1">
                      Lecturer:{' '}
                      <span className="text-slate-200">
                        {currentTeacher.first_name} {currentTeacher.last_name}
                      </span>
                    </p>
                  </div>

                  {sessionMode !== 'ended' && (
                    <button
                      onClick={handleEndSession}
                      className="px-4 py-2.5 rounded-xl bg-rose-600/20 border border-rose-500/30 hover:bg-rose-600/30 text-rose-400 font-bold text-xs flex items-center justify-center gap-2 transition shrink-0"
                    >
                      <Square className="w-4 h-4" /> End Session
                    </button>
                  )}
                </div>

                {sessionMode === 'ended' ? (
                  <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-8 text-center space-y-4 shadow-xl">
                    <div className="w-16 h-16 rounded-2xl bg-cyan-600/20 border border-cyan-500/30 flex items-center justify-center text-cyan-400 mx-auto">
                      <Play className="w-8 h-8 ml-1" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-lg font-bold text-white">Start a New Attendance Session</h3>
                      <p className="text-slate-400 text-xs max-w-sm mx-auto">
                        Select your module above and start a live session to generate rotating QR codes for your students.
                      </p>
                    </div>
                    <button
                      onClick={handleStartSession}
                      disabled={sessionLoading || !selectedModule}
                      className="px-6 py-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-sm transition shadow-lg disabled:opacity-50"
                    >
                      {sessionLoading ? 'Starting...' : 'Start Live Session'}
                    </button>
                  </div>
                ) : (
                  <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-8 text-center space-y-6 shadow-xl">
                    <div className="bg-white p-4 rounded-2xl inline-block shadow-2xl border-4 border-slate-800">
                      <QRCodeSVG value={qrScanUrl} size={220} level="H" />
                    </div>

                    <div className="flex flex-wrap items-center justify-center gap-3">
                      <button
                        onClick={handleCopyLink}
                        className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold text-xs flex items-center gap-2 border border-slate-700 transition"
                      >
                        {copiedLink ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                        {copiedLink ? 'Copied Link!' : 'Copy Check-in Link'}
                      </button>

                      {sessionMode === 'checkin' && (
                        <button
                          onClick={handlePauseSession}
                          className="px-4 py-2.5 rounded-xl bg-amber-600/20 hover:bg-amber-600/30 text-amber-400 font-semibold text-xs flex items-center gap-2 border border-amber-500/30 transition"
                        >
                          <Pause className="w-4 h-4" /> Pause Session
                        </button>
                      )}

                      {sessionMode === 'paused' && (
                        <button
                          onClick={async () => {
                            const token = generateUUID();
                            await supabase.from('sessions').update({ active: true, current_qr_token: token }).eq('id', sessionId);
                            setQrNonce(token);
                            setSessionMode('checkin');
                          }}
                          className="px-4 py-2.5 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 text-emerald-400 font-semibold text-xs flex items-center gap-2 border border-emerald-500/30 transition"
                        >
                          <Play className="w-4 h-4" /> Resume Check-in
                        </button>
                      )}

                      {sessionMode !== 'checkout' && (
                        <button
                          onClick={handleCheckoutSession}
                          className="px-4 py-2.5 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-400 font-semibold text-xs flex items-center gap-2 border border-cyan-500/30 transition"
                        >
                          <Clock className="w-4 h-4" /> Enable Check-Out Mode
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 space-y-6">
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-5 shadow-xl">
                    <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider">Checked In</p>
                    <p className="text-3xl font-black text-white mt-1">{pendingCheckoutCount}</p>
                  </div>
                  <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-5 shadow-xl">
                    <p className="text-slate-400 text-xs font-semibold uppercase tracking-wider">Fully Marked Present</p>
                    <p className="text-3xl font-black text-emerald-400 mt-1">{fullyPresentCount}</p>
                  </div>
                </div>

                <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
                  <div className="flex items-center justify-between">
                    <h3 className="font-bold text-sm text-white flex items-center gap-2">
                      <Users className="w-4 h-4 text-cyan-400" /> Live Attendees ({liveCheckins.length})
                    </h3>
                  </div>

                  <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                    {liveCheckins.length === 0 ? (
                      <p className="text-xs text-slate-500 text-center py-8">No students checked in yet.</p>
                    ) : (
                      liveCheckins.map((item) => (
                        <div
                          key={item.id}
                          className="flex items-center justify-between p-3 rounded-xl bg-[#060a12] border border-slate-800 text-xs"
                        >
                          <div>
                            <p className="font-bold text-slate-200">{item.people?.full_name || 'Unknown Student'}</p>
                            <p className="text-slate-400 text-[10px]">{item.people?.student_number || 'N/A'}</p>
                          </div>
                          <span
                            className={`px-2.5 py-1 rounded-lg text-[10px] font-semibold border ${
                              item.checked_out_at
                                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                : 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20'
                            }`}
                          >
                            {item.checked_out_at ? 'Fully Marked Present' : 'Active'}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-white flex items-center gap-2">
                  <History className="w-4 h-4 text-cyan-400" /> Past Sessions & Reports
                </h3>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#060a12] text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="p-3 font-semibold">Module</th>
                      <th className="p-3 font-semibold">Started At</th>
                      <th className="p-3 font-semibold">Status</th>
                      <th className="p-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {pastSessions.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="text-center text-slate-500 py-6">
                          No past sessions found.
                        </td>
                      </tr>
                    ) : (
                      pastSessions.map((session) => (
                        <tr key={session.id} className="hover:bg-slate-800/30 transition">
                          <td className="p-3 font-bold text-slate-200">{session.module_code}</td>
                          <td className="p-3 text-slate-400">
                            {new Date(session.started_at).toLocaleString()}
                          </td>
                          <td className="p-3">
                            <span
                              className={`px-2 py-0.5 rounded text-[10px] font-semibold border ${
                                session.active
                                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                  : 'bg-slate-800 text-slate-400 border-slate-700'
                              }`}
                            >
                              {session.active ? 'Active' : 'Ended'}
                            </span>
                          </td>
                          <td className="p-3 text-right space-x-2">
                            <button
                              onClick={() => downloadSessionExcel(session.id, session.module_code)}
                              className="px-3 py-1.5 rounded-lg bg-cyan-600/20 hover:bg-cyan-600/30 text-cyan-400 font-semibold border border-cyan-500/30 transition inline-flex items-center gap-1.5"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" /> Session Report
                            </button>
                            <button
                              onClick={() => downloadModuleComprehensiveReport(session.module_code)}
                              className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 font-semibold border border-slate-700 transition inline-flex items-center gap-1.5"
                            >
                              <Download className="w-3.5 h-3.5" /> Module Overview
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
