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
  RefreshCw,
  Copy,
  Check,
  Users,
  Clock,
  CheckCircle,
  ExternalLink,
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

export default function Organiser() {
  const navigate = useNavigate();

  // Auth State
  const [currentTeacher, setCurrentTeacher] = useState<TeacherProfile | null>(null);
  const [loginTeacherId, setLoginTeacherId] = useState('');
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

  // Session & Dynamic QR State
  const [selectedModule, setSelectedModule] = useState('');
  const [availableModules, setAvailableModules] = useState<string[]>([]);
  const [sessionMode, setSessionMode] = useState<SessionMode>('ended');
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [liveCheckins, setLiveCheckins] = useState<LiveCheckin[]>([]);
  const [pastSessions, setPastSessions] = useState<PastSession[]>([]);
  const [copiedLink, setCopiedLink] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(false);
  const [qrNonce, setQrNonce] = useState<number>(Date.now());

  // Dynamic Token Rotation (15s)
  useEffect(() => {
    if (sessionMode === 'ended' || sessionMode === 'paused' || !sessionId) return;
    const interval = setInterval(() => {
      const newNonce = Date.now();
      setQrNonce(newNonce);
      supabase
        .from('sessions')
        .update({ current_qr_token: String(newNonce) })
        .eq('id', sessionId)
        .then();
    }, 15000);

    return () => clearInterval(interval);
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

    if (!cleanId) {
      setAuthError('Please enter your Teacher ID.');
      return;
    }

    setAuthLoading(true);

    try {
      const { data: teacher, error } = await supabase
        .from('teachers')
        .select('*')
        .eq('teacher_id', cleanId)
        .maybeSingle();

      if (error) throw error;

      if (!teacher) {
        setAuthError('Teacher ID not found. Please register first.');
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

  // Handle Lecturer Registration with flexible BR status check & Resend trigger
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
      const nameParts = cleanName.split(' ');
      const firstName = nameParts[0] || '';
      const lastName = nameParts.slice(1).join(' ') || '';

      const isAutoApproved = /^BR[A-Z0-9]{6}$/.test(cleanId);
      const approvalStatus = cleanId.startsWith('BR') && isAutoApproved ? 'approved' : 'pending';

      const { error: teacherError } = await supabase.from('teachers').upsert([
        {
          teacher_id: cleanId,
          first_name: firstName,
          last_name: lastName,
          status: approvalStatus,
        },
      ]);

      if (teacherError) throw teacherError;

      if (modulesList.length > 0) {
        const moduleRows = modulesList.map((mod) => ({
          id: generateUUID(),
          teacher_id: cleanId,
          module_code: mod,
        }));
        await supabase.from('teacher_modules').upsert(moduleRows);
      }

      // Send email notification via Resend API using Vite environment variable
      const resendApiKey = import.meta.env.VITE_RESEND_API_KEY;
      const adminEmail = import.meta.env.VITE_ADMIN_EMAIL || 'delivery@resend.dev';

      if (resendApiKey) {
        try {
          await fetch('https://api.resend.com/emails', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${resendApiKey}`,
            },
            body: JSON.stringify({
              from: 'onboarding@resend.dev',
              to: adminEmail,
              subject: `New Lecturer Registration: ${cleanName} (${cleanId}) - [${approvalStatus.toUpperCase()}]`,
              html: `<p>A new lecturer has registered on Liz AI Attendance:</p>
                     <ul>
                       <li><strong>Name:</strong> ${cleanName}</li>
                       <li><strong>Teacher ID:</strong> ${cleanId}</li>
                       <li><strong>Status:</strong> ${approvalStatus}</li>
                       <li><strong>Modules:</strong> ${modulesList.join(', ')}</li>
                     </ul>`,
            }),
          });
        } catch (emailErr) {
          console.error('Failed to trigger email notification:', emailErr);
        }
      }

      if (approvalStatus === 'approved') {
        setRegStatus({ text: 'Registration successful! You can now log in.', type: 'success' });
        setTimeout(() => setActiveTab('login'), 1500);
      } else {
        setRegStatus({ text: 'Your registration is Pending. Awaiting admin approval.', type: 'warning' });
      }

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
      const initialNonce = String(Date.now());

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
      setQrNonce(Number(initialNonce));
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
    setQrNonce(Date.now());
    await supabase.from('sessions').update({ active: true }).eq('id', sessionId);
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
                  setCurrentTeacher(null);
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
                <strong className="text-cyan-400">⚠️ Pilot Phase Notice:</strong> This application is currently running in its official pilot phase to test functionality and workflow stability.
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
                      placeholder="e.g. BR123456"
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
                      placeholder="e.g. BR123456"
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
                      placeholder="e.g. CS101, MATH201"
                      className="w-full px-4 py-3 rounded-xl bg-[#060a12] border border-slate-800 text-white focus:outline-none focus:border-cyan-500 text-sm"
                      required
                    />
                  </div>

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
                      <Square className="w-4 h-4 fill-current" /> End Session
                    </button>
                  )}
                </div>

                <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Session Controls
                  </h3>

                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                    <button
                      onClick={sessionMode === 'ended' ? handleStartSession : () => setSessionMode('checkin')}
                      disabled={sessionLoading || sessionMode === 'checkin'}
                      className={`py-4 px-3 rounded-xl font-bold text-xs flex flex-col items-center justify-center gap-2 border transition ${
                        sessionMode === 'checkin'
                          ? 'bg-emerald-600/20 border-emerald-500 text-emerald-400 shadow-lg shadow-emerald-950'
                          : 'bg-[#060a12] border-slate-800 text-slate-300 hover:bg-slate-800/50 hover:border-slate-700'
                      }`}
                    >
                      <Play className="w-5 h-5" />
                      <span>1. Check-In</span>
                    </button>

                    <button
                      onClick={handlePauseSession}
                      disabled={sessionMode === 'ended' || sessionMode === 'paused'}
                      className={`py-4 px-3 rounded-xl font-bold text-xs flex flex-col items-center justify-center gap-2 border transition ${
                        sessionMode === 'paused'
                          ? 'bg-amber-600/20 border-amber-500 text-amber-400'
                          : 'bg-[#060a12] border-slate-800 text-slate-300 hover:bg-slate-800/50 hover:border-slate-700 disabled:opacity-30'
                      }`}
                    >
                      <Pause className="w-5 h-5" />
                      <span>2. Pause</span>
                    </button>

                    <button
                      onClick={handleCheckoutSession}
                      disabled={sessionMode === 'ended' || sessionMode === 'checkout'}
                      className={`py-4 px-3 rounded-xl font-bold text-xs flex flex-col items-center justify-center gap-2 border transition ${
                        sessionMode === 'checkout'
                          ? 'bg-emerald-600/20 border-emerald-500 text-emerald-400 shadow-lg shadow-emerald-950'
                          : 'bg-[#060a12] border-slate-800 text-slate-300 hover:bg-slate-800/50 hover:border-slate-700 disabled:opacity-30'
                      }`}
                    >
                      <ExternalLink className="w-5 h-5" />
                      <span>3. Check-Out</span>
                    </button>

                    <button
                      onClick={handleEndSession}
                      disabled={sessionMode === 'ended'}
                      className="py-4 px-3 rounded-xl font-bold text-xs flex flex-col items-center justify-center gap-2 border bg-[#060a12] border-slate-800 text-slate-300 hover:bg-rose-500/10 hover:border-rose-500/30 hover:text-rose-400 transition disabled:opacity-30"
                    >
                      <Square className="w-5 h-5" />
                      <span>4. End Session</span>
                    </button>
                  </div>
                </div>

                {sessionMode !== 'ended' && sessionId ? (
                  <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-8 flex flex-col items-center text-center shadow-xl space-y-4">
                    <div
                      className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold border ${
                        sessionMode === 'checkout'
                          ? 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                          : 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                      }`}
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      {sessionMode === 'checkin' && 'Class Check-In Active'}
                      {sessionMode === 'checkout' && 'Class Check-Out Active'}
                      {sessionMode === 'paused' && 'Session Paused'}
                    </div>

                    {sessionMode !== 'paused' && (
                      <p className="text-xs text-slate-400 flex items-center gap-1.5">
                        <RefreshCw className="w-3.5 h-3.5 text-cyan-400 animate-spin" /> Token auto-rotates every 15 seconds
                      </p>
                    )}

                    {sessionMode !== 'paused' ? (
                      <div className="p-5 bg-white rounded-2xl shadow-2xl border-4 border-slate-800">
                        <QRCodeSVG value={qrScanUrl} size={210} includeMargin={true} />
                      </div>
                    ) : (
                      <div className="p-16 bg-[#060a12] border border-slate-800 rounded-2xl text-slate-500 text-xs font-medium">
                        QR Display Paused
                      </div>
                    )}

                    <div className="w-full max-w-sm flex items-center gap-2 p-2 bg-[#060a12] border border-slate-800 rounded-xl">
                      <input
                        type="text"
                        readOnly
                        value={qrScanUrl}
                        className="bg-transparent text-xs text-slate-400 w-full focus:outline-none truncate px-2"
                      />
                      <button
                        onClick={handleCopyLink}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 flex items-center gap-1 shrink-0 transition"
                      >
                        {copiedLink ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-12 text-center text-slate-500 text-xs shadow-xl">
                    Select a module and click <strong>1. Check-In</strong> to launch attendance screen.
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 space-y-6">
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-5 shadow-xl space-y-1">
                    <div className="flex items-center gap-2 text-amber-400 text-xs font-bold uppercase tracking-wider">
                      <Clock className="w-4 h-4" /> CHECKED IN
                    </div>
                    <div className="text-3xl font-extrabold text-white">{pendingCheckoutCount}</div>
                    <p className="text-[11px] text-slate-400">Pending Check-Out</p>
                  </div>

                  <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-5 shadow-xl space-y-1">
                    <div className="flex items-center gap-2 text-emerald-400 text-xs font-bold uppercase tracking-wider">
                      <CheckCircle className="w-4 h-4" /> FULLY PRESENT
                    </div>
                    <div className="text-3xl font-extrabold text-white">{fullyPresentCount}</div>
                    <p className="text-[11px] text-slate-400">Completed both scans</p>
                  </div>
                </div>

                <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 text-slate-200 text-xs font-bold uppercase tracking-wider">
                      <Users className="w-4 h-4 text-cyan-400" /> Live Attendee Stream
                    </div>
                    <span className="px-2.5 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 text-[11px] font-semibold">
                      Total: {liveCheckins.length}
                    </span>
                  </div>

                  {liveCheckins.length > 0 ? (
                    <div className="space-y-2.5 max-h-[380px] overflow-y-auto pr-1">
                      {liveCheckins.map((item) => {
                        const isCompleted = Boolean(item.checked_out_at);
                        return (
                          <div
                            key={item.id}
                            className="p-4 rounded-xl bg-[#060a12] border border-slate-800/80 flex items-center justify-between gap-3 hover:border-slate-700 transition"
                          >
                            <div>
                              <h4 className="font-bold text-sm text-white">
                                {item.people?.full_name || 'Student'}
                              </h4>
                              <p className="text-xs text-slate-400 font-mono mt-0.5">
                                ID: {item.people?.student_number || 'N/A'}
                              </p>
                            </div>

                            <div className="flex flex-col items-end gap-1">
                              <span
                                className={`px-2.5 py-1 rounded-full text-[10px] font-bold tracking-wider uppercase border ${
                                  isCompleted
                                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                    : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                                }`}
                              >
                                {isCompleted ? 'Fully Present' : 'Checked In'}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="py-12 text-center text-slate-500 text-xs">
                      No attendee activity recorded yet.
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="bg-[#0d1527] border border-cyan-500/30 rounded-2xl p-6 shadow-xl space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-cyan-600/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
                    <FileSpreadsheet className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-white">Comprehensive Module Reports</h3>
                    <p className="text-xs text-slate-400">
                      Download a master spreadsheet containing all sessions created for a chosen module.
                    </p>
                  </div>
                </div>

                {availableModules.length > 0 && (
                  <div className="flex items-center gap-3">
                    <select
                      id="comp-module-select"
                      className="bg-[#060a12] border border-slate-700 text-white text-xs font-bold rounded-xl px-4 py-2.5 focus:outline-none focus:border-cyan-500"
                    >
                      {availableModules.map((m) => (
                        <option key={m} value={m}>
                          Module: {m}
                        </option>
                      ))}
                    </select>
                    <button
                      onClick={() => {
                        const selectEl = document.getElementById('comp-module-select') as HTMLSelectElement;
                        if (selectEl) downloadModuleComprehensiveReport(selectEl.value);
                      }}
                      className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold text-xs flex items-center gap-2 transition shadow-lg shrink-0"
                    >
                      <Download className="w-4 h-4" /> Download Master Spreadsheet
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="bg-[#0d1527] border border-slate-800 rounded-2xl p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <History className="w-5 h-5 text-cyan-400" />
                  <h3 className="text-base font-bold text-white">Individual Session Reports (Daily Logs)</h3>
                </div>
                <p className="text-xs text-slate-400">
                  Select any previous session to download its specific report.
                </p>
              </div>

              {pastSessions.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-800 text-slate-400 uppercase tracking-wider">
                        <th className="py-3 px-4">Module</th>
                        <th className="py-3 px-4">Started At</th>
                        <th className="py-3 px-4">Status</th>
                        <th className="py-3 px-4 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/60">
                      {pastSessions.map((s) => (
                        <tr key={s.id} className="hover:bg-slate-800/30 transition">
                          <td className="py-3.5 px-4 font-bold text-white">{s.module_code}</td>
                          <td className="py-3.5 px-4 text-slate-300">
                            {new Date(s.started_at).toLocaleString()}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                s.active
                                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                                  : 'bg-slate-800 text-slate-400'
                              }`}
                            >
                              {s.active ? 'LIVE' : 'ENDED'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <button
                              onClick={() => downloadSessionExcel(s.id, s.module_code)}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600/20 border border-emerald-500/30 hover:bg-emerald-600/30 text-emerald-400 font-semibold text-xs inline-flex items-center gap-1.5 transition"
                            >
                              <Download className="w-3.5 h-3.5" /> Download Report
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center py-8 text-xs text-slate-500">
                  No previous sessions recorded yet.
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}