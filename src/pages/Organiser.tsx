import { useState, useEffect, useCallback } from 'react';
import {
  GraduationCap,
  QrCode,
  Play,
  Square,
  Plus,
  LogOut,
  Users,
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  BookOpen,
  FileSpreadsheet,
  Link2,
  Copy,
  Check,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import * as XLSX from 'xlsx';
import { supabase } from '../lib/supabase';

type Module = {
  id: string;
  code: string;
  name: string;
};

type Session = {
  id: string;
  module_id: string;
  session_name: string;
  active: boolean;
  created_at: string;
};

type LiveCheckin = {
  id: string;
  person_id: string;
  scanned_at: string;
  checked_out_at?: string;
  status: 'checked_in' | 'present' | 'absent';
  checkin_method: string;
  people: {
    full_name: string;
    student_number: string;
  } | null;
};

export default function Organiser() {
  // Auth state
  const [lecturerEmail, setLecturerEmail] = useState<string | null>(
    localStorage.getItem('liz_lecturer_email')
  );
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  // App data state
  const [modules, setModules] = useState<Module[]>([]);
  const [selectedModuleId, setSelectedModuleId] = useState<string>('');
  const [newModuleCode, setNewModuleCode] = useState('');
  const [newModuleName, setNewModuleName] = useState('');
  
  const [activeSession, setActiveSession] = useState<Session | null>(null);
  const [sessionNameInput, setSessionNameInput] = useState('');
  const [liveCheckins, setLiveCheckins] = useState<LiveCheckin[]>([]);
  
  const [loading, setLoading] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  // 1. Authenticate Lecturer
  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailInput.trim()) return;
    localStorage.setItem('liz_lecturer_email', emailInput.trim());
    setLecturerEmail(emailInput.trim());
    setAuthError(null);
  };

  const handleLogout = () => {
    localStorage.removeItem('liz_lecturer_email');
    setLecturerEmail(null);
  };

  // 2. Load Modules for current lecturer
  const fetchModules = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('modules')
        .select('*')
        .order('code', { ascending: true });

      if (error) throw error;
      setModules(data || []);
      if (data && data.length > 0 && !selectedModuleId) {
        setSelectedModuleId(data[0].id);
      }
    } catch (err: any) {
      console.error('Error loading modules:', err);
    }
  }, [selectedModuleId]);

  // 3. Load Active Session if available
  const fetchActiveSession = useCallback(async () => {
    try {
      const { data, error } = await supabase
        .from('sessions')
        .select('*')
        .eq('active', true)
        .order('created_at', { ascending: false })
        .maybeSingle();

      if (error) throw error;
      setActiveSession(data);
    } catch (err: any) {
      console.error('Error fetching active session:', err);
    }
  }, []);

  // 4. Load Live Checkins for active session
  const fetchCheckins = useCallback(async (sessionId: string) => {
    try {
      const { data, error } = await supabase
        .from('checkins')
        .select('*, people(full_name, student_number)')
        .eq('session_id', sessionId)
        .order('scanned_at', { ascending: false });

      if (error) throw error;
      setLiveCheckins((data as any) || []);
    } catch (err: any) {
      console.error('Error fetching checkins:', err);
    }
  }, []);

  useEffect(() => {
    if (lecturerEmail) {
      fetchModules();
      fetchActiveSession();
    }
  }, [lecturerEmail, fetchModules, fetchActiveSession]);

  // Realtime subscription for attendance logs
  useEffect(() => {
    if (!activeSession) {
      setLiveCheckins([]);
      return;
    }

    fetchCheckins(activeSession.id);

    const channel = supabase
      .channel(`organiser_checkins_${activeSession.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'checkins',
          filter: `session_id=eq.${activeSession.id}`,
        },
        () => {
          fetchCheckins(activeSession.id);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [activeSession, fetchCheckins]);

  // Module actions
  const handleAddModule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newModuleCode.trim() || !newModuleName.trim()) return;

    try {
      const { data, error } = await supabase
        .from('modules')
        .insert({
          code: newModuleCode.trim().toUpperCase(),
          name: newModuleName.trim(),
        })
        .select()
        .single();

      if (error) throw error;

      setModules((prev) => [...prev, data]);
      setSelectedModuleId(data.id);
      setNewModuleCode('');
      setNewModuleName('');
    } catch (err: any) {
      console.error('Error creating module:', err);
    }
  };

  // Session actions
  const handleStartSession = async () => {
    if (!selectedModuleId) {
      alert('Please select or create a module first.');
      return;
    }

    const title = sessionNameInput.trim() || 'Class Lecture';
    setLoading(true);

    try {
      // Close any existing active sessions
      await supabase.from('sessions').update({ active: false }).eq('active', true);

      // Create new active session
      const { data, error } = await supabase
        .from('sessions')
        .insert({
          module_id: selectedModuleId,
          session_name: title,
          active: true,
        })
        .select()
        .single();

      if (error) throw error;

      setActiveSession(data);
      setSessionNameInput('');
    } catch (err: any) {
      console.error('Error starting session:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleEndSession = async () => {
    if (!activeSession) return;
    if (!confirm('Are you sure you want to end this attendance session?')) return;

    setLoading(true);
    try {
      const { error } = await supabase
        .from('sessions')
        .update({ active: false })
        .eq('id', activeSession.id);

      if (error) throw error;
      setActiveSession(null);
      setLiveCheckins([]);
    } catch (err: any) {
      console.error('Error ending session:', err);
    } finally {
      setLoading(false);
    }
  };

  // Export to Excel
  const handleExportExcel = () => {
    if (!liveCheckins.length) {
      alert('No attendance data available to export.');
      return;
    }

    const data = liveCheckins.map((item, idx) => ({
      '#': idx + 1,
      'Student Name': item.people?.full_name || 'Unknown',
      'Student / ID Number': item.people?.student_number || 'N/A',
      'Check-In Time': item.scanned_at ? new Date(item.scanned_at).toLocaleTimeString() : 'N/A',
      'Check-Out Time': item.checked_out_at ? new Date(item.checked_out_at).toLocaleTimeString() : 'Pending',
      'Attendance Status': item.status === 'present' ? 'PRESENT' : 'CHECKED IN (Pending Checkout)',
    }));

    const worksheet = XLSX.utils.json_to_sheet(data);
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Attendance');
    XLSX.writeFile(workbook, `${activeSession?.session_name || 'Class'}_Attendance.xlsx`);
  };

  const qrScanUrl = activeSession
    ? `${window.location.origin}/scan?session=${activeSession.id}`
    : '';

  const handleCopyLink = () => {
    if (!qrScanUrl) return;
    navigator.clipboard.writeText(qrScanUrl);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2000);
  };

  // -------------------------------------------------------------
  // Render: Lecturer Login Screen
  // -------------------------------------------------------------
  if (!lecturerEmail) {
    return (
      <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center px-4 py-10">
        <div className="w-full max-w-md bg-zinc-900 rounded-2xl border border-zinc-800 p-8 shadow-2xl">
          <div className="flex flex-col items-center mb-8">
            <div className="w-14 h-14 rounded-2xl bg-navy-500 flex items-center justify-center shadow-lg shadow-navy-500/30 mb-4">
              <GraduationCap className="w-7 h-7 text-zinc-950" strokeWidth={2} />
            </div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Lecturer Portal</h1>
            <p className="text-sm text-zinc-400 mt-1">Liz AI Attendance Management</p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">Lecturer Email</label>
              <input
                type="email"
                required
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="lecturer@university.ac.za"
                className="w-full px-4 py-3 bg-zinc-800 border border-zinc-700 rounded-xl text-white placeholder-zinc-500 focus:outline-none focus:border-navy-500 text-sm"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">Password</label>
              <input
                type="password"
                required
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="••••••••"
                className="w-full px-4 py-3 bg-zinc-800 border border-zinc-700 rounded-xl text-white placeholder-zinc-500 focus:outline-none focus:border-navy-500 text-sm"
              />
            </div>

            {authError && (
              <p className="text-xs text-red-400 flex items-center gap-1">
                <AlertCircle className="w-3.5 h-3.5" /> {authError}
              </p>
            )}

            <button
              type="submit"
              className="w-full py-3.5 px-6 rounded-xl bg-navy-500 hover:bg-navy-400 text-zinc-950 font-semibold shadow-lg transition text-sm mt-2"
            >
              Sign In to Dashboard
            </button>
          </form>
        </div>
      </div>
    );
  }

  // -------------------------------------------------------------
  // Render: Main Lecturer Dashboard
  // -------------------------------------------------------------
  return (
    <div className="min-h-screen bg-zinc-950 text-white flex flex-col">
      {/* Top Header */}
      <header className="border-b border-zinc-800 bg-zinc-900/50 backdrop-blur-md sticky top-0 z-50 px-6 py-4">
        <div className="max-w-7xl mx-auto flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-navy-500 flex items-center justify-center">
              <GraduationCap className="w-5 h-5 text-zinc-950" />
            </div>
            <div>
              <h1 className="font-bold text-lg leading-tight">Liz AI Organiser</h1>
              <p className="text-xs text-zinc-400">{lecturerEmail}</p>
            </div>
          </div>

          <button
            onClick={handleLogout}
            className="flex items-center gap-2 px-3.5 py-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 text-xs font-medium transition"
          >
            <LogOut className="w-4 h-4" /> Sign Out
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="max-w-7xl mx-auto w-full p-6 grid grid-cols-1 lg:grid-cols-12 gap-8 flex-1">
        
        {/* Left Column: Controls & Module Setup (5 cols) */}
        <div className="lg:col-span-5 space-y-6">
          
          {/* Module Selection */}
          <div className="bg-zinc-900 rounded-2xl border border-zinc-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-navy-400" /> Class Modules
              </h2>
              <span className="text-xs text-zinc-500">{modules.length} Modules</span>
            </div>

            {modules.length > 0 ? (
              <select
                value={selectedModuleId}
                onChange={(e) => setSelectedModuleId(e.target.value)}
                disabled={!!activeSession}
                className="w-full px-4 py-3 bg-zinc-800 border border-zinc-700 rounded-xl text-white text-sm focus:outline-none focus:border-navy-500 disabled:opacity-50"
              >
                {modules.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.code} - {m.name}
                  </option>
                ))}
              </select>
            ) : (
              <p className="text-xs text-zinc-500">No modules added yet. Add one below.</p>
            )}

            {/* Add Module Form */}
            {!activeSession && (
              <form onSubmit={handleAddModule} className="pt-2 border-t border-zinc-800 space-y-3">
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    placeholder="Code (e.g. CS101)"
                    value={newModuleCode}
                    onChange={(e) => setNewModuleCode(e.target.value)}
                    className="px-3 py-2 bg-zinc-800/80 border border-zinc-700 rounded-lg text-xs text-white placeholder-zinc-500"
                  />
                  <input
                    type="text"
                    placeholder="Module Name"
                    value={newModuleName}
                    onChange={(e) => setNewModuleName(e.target.value)}
                    className="col-span-2 px-3 py-2 bg-zinc-800/80 border border-zinc-700 rounded-lg text-xs text-white placeholder-zinc-500"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 px-4 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium text-xs flex items-center justify-center gap-1.5 transition"
                >
                  <Plus className="w-4 h-4" /> Add New Module
                </button>
              </form>
            )}
          </div>

          {/* Session Controller */}
          <div className="bg-zinc-900 rounded-2xl border border-zinc-800 p-6 space-y-5">
            <h2 className="text-sm font-semibold text-zinc-200 flex items-center gap-2">
              <Clock className="w-4 h-4 text-navy-400" /> Session Controls
            </h2>

            {!activeSession ? (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs text-zinc-400 mb-1.5">Session Topic / Title</label>
                  <input
                    type="text"
                    placeholder="e.g. Week 4: Data Structures"
                    value={sessionNameInput}
                    onChange={(e) => setSessionNameInput(e.target.value)}
                    className="w-full px-4 py-3 bg-zinc-800 border border-zinc-700 rounded-xl text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-navy-500"
                  />
                </div>

                <button
                  onClick={handleStartSession}
                  disabled={loading || !selectedModuleId}
                  className="w-full py-3.5 px-6 rounded-xl bg-green-600 hover:bg-green-500 disabled:opacity-50 text-white font-semibold flex items-center justify-center gap-2 shadow-lg shadow-green-600/20 transition text-sm"
                >
                  {loading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <>
                      <Play className="w-5 h-5 fill-current" /> Start Attendance Session
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-4 bg-green-950/40 border border-green-800/50 rounded-xl">
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-xs font-semibold text-green-400 uppercase tracking-wider">Session Active</span>
                    <span className="w-2.5 h-2.5 rounded-full bg-green-500 animate-pulse" />
                  </div>
                  <p className="text-base font-bold text-white">{activeSession.session_name}</p>
                </div>

                <button
                  onClick={handleEndSession}
                  disabled={loading}
                  className="w-full py-3.5 px-6 rounded-xl bg-red-600/20 border border-red-500/30 hover:bg-red-600/30 text-red-400 font-semibold flex items-center justify-center gap-2 transition text-sm"
                >
                  {loading ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <>
                      <Square className="w-5 h-5 fill-current" /> End Active Session
                    </>
                  )}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right Column: Live QR Display & Real-Time Attendance Logs (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          
          {/* Active QR Code Display */}
          {activeSession ? (
            <div className="bg-zinc-900 rounded-2xl border border-zinc-800 p-8 flex flex-col items-center text-center shadow-xl">
              <div className="flex items-center gap-2 mb-2">
                <QrCode className="w-5 h-5 text-navy-400" />
                <h3 className="font-bold text-lg text-white">Project QR Code for Students</h3>
              </div>
              <p className="text-xs text-zinc-400 mb-6">Students scan this QR code using their phones to check in and out.</p>

              {/* QR Code Graphic */}
              <div className="p-6 bg-white rounded-2xl shadow-2xl mb-6">
                <QRCodeSVG value={qrScanUrl} size={240} includeMargin={true} />
              </div>

              {/* URL Direct Link & Copy */}
              <div className="w-full max-w-md flex items-center gap-2 p-2 bg-zinc-800/80 border border-zinc-700/80 rounded-xl">
                <Link2 className="w-4 h-4 text-zinc-400 ml-2 shrink-0" />
                <input
                  type="text"
                  readOnly
                  value={qrScanUrl}
                  className="bg-transparent text-xs text-zinc-300 w-full focus:outline-none truncate"
                />
                <button
                  onClick={handleCopyLink}
                  className="px-3 py-1.5 rounded-lg bg-zinc-700 hover:bg-zinc-600 text-xs font-medium text-white flex items-center gap-1 shrink-0 transition"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-green-400" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-zinc-900 rounded-2xl border border-zinc-800 p-12 text-center flex flex-col items-center justify-center">
              <div className="w-16 h-16 rounded-full bg-zinc-800 flex items-center justify-center mb-4">
                <QrCode className="w-8 h-8 text-zinc-500" />
              </div>
              <h3 className="text-lg font-semibold text-white mb-1">No Active QR Session</h3>
              <p className="text-sm text-zinc-400 max-w-sm">
                Start a session on the left panel to display the classroom QR code.
              </p>
            </div>
          )}

          {/* Real-time Attendance Monitor Table */}
          <div className="bg-zinc-900 rounded-2xl border border-zinc-800 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-navy-500/10 text-navy-400 flex items-center justify-center">
                  <Users className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-white text-sm">Live Attendance Log</h3>
                  <p className="text-xs text-zinc-400">
                    {liveCheckins.length} {liveCheckins.length === 1 ? 'student' : 'students'} scanned
                  </p>
                </div>
              </div>

              {liveCheckins.length > 0 && (
                <button
                  onClick={handleExportExcel}
                  className="px-3.5 py-2 rounded-xl bg-green-600/20 border border-green-500/30 hover:bg-green-600/30 text-green-400 font-medium text-xs flex items-center gap-2 transition"
                >
                  <FileSpreadsheet className="w-4 h-4" /> Download Excel
                </button>
              )}
            </div>

            {/* Attendance Table */}
            {liveCheckins.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-zinc-800 text-zinc-400 font-medium">
                      <th className="pb-3 pt-2 font-medium">Student</th>
                      <th className="pb-3 pt-2 font-medium">ID Number</th>
                      <th className="pb-3 pt-2 font-medium">Check-In</th>
                      <th className="pb-3 pt-2 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-800/60">
                    {liveCheckins.map((item) => (
                      <tr key={item.id} className="hover:bg-zinc-800/30 transition">
                        <td className="py-3 font-medium text-white">
                          {item.people?.full_name || 'Unknown Student'}
                        </td>
                        <td className="py-3 text-zinc-400">
                          {item.people?.student_number || 'N/A'}
                        </td>
                        <td className="py-3 text-zinc-400">
                          {item.scanned_at ? new Date(item.scanned_at).toLocaleTimeString() : '—'}
                        </td>
                        <td className="py-3">
                          {item.status === 'present' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-green-500/10 text-green-400 text-[11px] font-semibold border border-green-500/20">
                              <CheckCircle2 className="w-3 h-3" /> Present
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-blue-500/10 text-blue-400 text-[11px] font-semibold border border-blue-500/20">
                              <Clock className="w-3 h-3" /> Checked In
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="py-12 text-center text-zinc-500 text-xs">
                {activeSession ? 'Waiting for students to scan...' : 'Start a session to record attendance.'}
              </div>
            )}
          </div>

        </div>
      </main>
    </div>
  );
}