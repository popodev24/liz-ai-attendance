import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Link } from 'react-router-dom';
import { GraduationCap, Loader2, AlertCircle, CalendarPlus, Users, RefreshCw, ArrowLeft, CheckCircle2, ShieldCheck, BarChart3 } from 'lucide-react';
import { supabase } from '../lib/supabase';

type Session = {
  id: string;
  session_name: string;
  organiser_name: string;
  started_at: string;
  active: boolean;
};

type Checkin = {
  id: string;
  person_id: string;
  scanned_at: string;
  people: { full_name: string } | null;
};

type StartStatus =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string };

// The lecturer must enter this code before a session can actually be created.
// Set VITE_ORGANISER_CODE in your .env file.
const ORGANISER_CODE = import.meta.env.VITE_ORGANISER_CODE as string | undefined;

const REFRESH_SECONDS = 15;
const POLL_SECONDS = 4;

export default function Organiser() {
  const [sessionName, setSessionName] = useState('');
  const [organiserName, setOrganiserName] = useState('');
  const [startStatus, setStartStatus] = useState<StartStatus>({ kind: 'idle' });
  const [session, setSession] = useState<Session | null>(null);

  // Security code gate: shown after "Start Session" is clicked, before the
  // session is actually created.
  const [showCodeGate, setShowCodeGate] = useState(false);
  const [accessCode, setAccessCode] = useState('');
  const [codeError, setCodeError] = useState('');

  // QR refresh countdown
  const [refreshKey, setRefreshKey] = useState(0);
  const [countdown, setCountdown] = useState(REFRESH_SECONDS);

  // Check-in list
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [checkinsLoading, setCheckinsLoading] = useState(false);

  const isValid =
    sessionName.trim().length > 0 && organiserName.trim().length > 0;

    const [scanUrl, setScanUrl] = useState<string>('');

  useEffect(() => {
    if (!session) {
      setScanUrl('');
      return;
    }

    const updateQRCodeToken = async () => {
      const newToken = Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15); // Generate a random token
      //Set the localURL immediately sothe QR Cod can render right away!
      setScanUrl(`${window.location.origin}/scan?session=${session.id}&token=${newToken}`);

      //Try updating supabase in the background
      await supabase
        .from('sessions')
        .update({ current_qr_token: newToken })
        .eq('id', session.id);
    };
      
    updateQRCodeToken();
  }, [refreshKey]); // This triggers immediately AND every time refreshKey updates!


  // Step 1: validate the form and open the code gate instead of creating
  // the session immediately.
  function handleRequestStart(e: FormEvent) {
    e.preventDefault();
    if (!isValid || startStatus.kind === 'loading') return;

    setCodeError('');
    setAccessCode('');
    setShowCodeGate(true);
  }

  // Step 2: verify the organiser code, then actually create the session.
  async function handleConfirmCode(e: FormEvent) {
    e.preventDefault();

    if (!ORGANISER_CODE) {
      setCodeError('Organiser code is not configured. Please contact the administrator.');
      return;
    }

    if (accessCode.trim() !== ORGANISER_CODE) {
      setCodeError('Incorrect code. Please try again.');
      return;
    }

    setCodeError('');
    setStartStatus({ kind: 'loading' });

    // Log this successful code entry — name + timestamp only, nothing sensitive
    await supabase.from('organiser_logins').insert({
    organiser_name: organiserName.trim(),
    });

    const { data, error } = await supabase
      .from('sessions')
      .insert({
        session_name: sessionName.trim(),
        organiser_name: organiserName.trim(),
        started_at: new Date().toISOString(),
        active: true,
      })
      .select()
      .single();

    if (error || !data) {
      setStartStatus({ kind: 'error', message: error?.message ?? 'Unknown error' });
      setShowCodeGate(false);
      return;
    }

    setSession(data as Session);
    setStartStatus({ kind: 'idle' });
    setShowCodeGate(false);
    setAccessCode('');
  }

  function handleCancelCode() {
    setShowCodeGate(false);
    setAccessCode('');
    setCodeError('');
  }

  const fetchCheckins = useCallback(async () => {
    if (!session) return;
    setCheckinsLoading(true);
    const { data } = await supabase
      .from('checkins')
      .select('id, person_id, scanned_at, people (full_name, student_number)')
      .eq('session_id', session.id)
      .order('scanned_at', { ascending: false });
    setCheckins(data as any [] ?? []);
    setCheckinsLoading(false);
  }, [session]);

  async function endSession() {
  if (!session) return;
  const { error } = await supabase
    .from('sessions')
    .update({ active: false })
    .eq('id', session.id);

  if (!error) {
    setSession({ ...session, active: false });
  }
}

  // QR refresh countdown
  useEffect(() => {
    if (!session) return;
    const tick = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) {
          setRefreshKey((k) => k + 1);
          return REFRESH_SECONDS;
        }
        return c - 1;
      });
    }, 1000);
    return () => clearInterval(tick);
  }, [session]);

  // Poll check-ins
  useEffect(() => {
    if (!session) return;
    fetchCheckins();
    const poll = setInterval(fetchCheckins, POLL_SECONDS * 1000);
    return () => clearInterval(poll);
  }, [session, fetchCheckins]);

  function formatTime(iso: string) {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center px-4 py-10">
      <div className="w-full max-w-3xl">
        {/* Brand */}
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-navy-700 flex items-center justify-center shadow-lg shadow-navy-900/20 mb-4">
            <GraduationCap className="w-7 h-7 text-white" strokeWidth={2} />
          </div>
          <h1 className="text-2xl font-bold text-navy-900 tracking-tight">Liz AI</h1>
          <p className="text-sm text-slate-500 mt-1">Organiser</p>
        </div>

        {!session && !showCodeGate && (
          <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-6 sm:p-8">
            <h2 className="text-lg font-semibold text-navy-900 mb-1">Start a Session</h2>
            <p className="text-sm text-slate-500 mb-6">Create a session and display a QR code for attendees to scan.</p>

            <form onSubmit={handleRequestStart} className="space-y-5" noValidate>
              <div>
                <label htmlFor="sessionName" className="block text-sm font-medium text-navy-900 mb-1.5">
                  Session Name
                </label>
                <input
                  id="sessionName"
                  type="text"
                  value={sessionName}
                  onChange={(e) => {
                    setSessionName(e.target.value);
                    if (startStatus.kind !== 'idle') setStartStatus({ kind: 'idle' });
                  }}
                  placeholder="Intro to Programming"
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-navy-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-navy-500 transition"
                />
              </div>

              <div>
                <label htmlFor="organiserName" className="block text-sm font-medium text-navy-900 mb-1.5">
                  Organiser Name
                </label>
                <input
                  id="organiserName"
                  type="text"
                  value={organiserName}
                  onChange={(e) => {
                    setOrganiserName(e.target.value);
                    if (startStatus.kind !== 'idle') setStartStatus({ kind: 'idle' });
                  }}
                  placeholder="Jane Doe"
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-navy-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-navy-500 transition"
                />
              </div>

              <button
                type="submit"
                disabled={!isValid || startStatus.kind === 'loading'}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-navy-700 text-white font-medium hover:bg-navy-800 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition active:scale-[0.99]"
              >
                {startStatus.kind === 'loading' ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    Starting...
                  </>
                ) : (
                  <>
                    <CalendarPlus className="w-5 h-5" />
                    Start Session
                  </>
                )}
              </button>

              {startStatus.kind === 'error' && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <span>Failed to start session. {startStatus.message}</span>
                </div>
              )}
            </form>

            <Link
              to="/"
              className="mt-5 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-navy-700 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Registration
            </Link>
          </div>
        )}

        {/* Security code gate - shown after clicking Start Session */}
        {!session && showCodeGate && (
          <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-6 sm:p-8">
            <div className="flex flex-col items-center text-center mb-6">
              <div className="w-14 h-14 rounded-full bg-navy-50 flex items-center justify-center mb-4">
                <ShieldCheck className="w-7 h-7 text-navy-600" />
              </div>
              <h2 className="text-lg font-semibold text-navy-900 mb-1">Enter Organiser Code</h2>
              <p className="text-sm text-slate-500">
                For security, enter the special code to start this session.
              </p>
            </div>

            <form onSubmit={handleConfirmCode} className="space-y-5" noValidate>
              <div>
                <label htmlFor="accessCode" className="block text-sm font-medium text-navy-900 mb-1.5">
                  Organiser Code
                </label>
                <input
                  id="accessCode"
                  type="password"
                  value={accessCode}
                  onChange={(e) => {
                    setAccessCode(e.target.value);
                    if (codeError) setCodeError('');
                  }}
                  placeholder="Enter code"
                  autoComplete="off"
                  autoFocus
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-navy-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-navy-500 transition"
                />
              </div>

              {codeError && (
                <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
                  <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                  <span>{codeError}</span>
                </div>
              )}

              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={handleCancelCode}
                  className="flex-1 py-2.5 rounded-lg border border-slate-200 text-slate-600 font-medium hover:bg-slate-50 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:ring-offset-2 transition active:scale-[0.99]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!accessCode.trim() || startStatus.kind === 'loading'}
                  className="flex-1 flex items-center justify-center gap-2 py-2.5 rounded-lg bg-navy-700 text-white font-medium hover:bg-navy-800 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition active:scale-[0.99]"
                >
                  {startStatus.kind === 'loading' ? (
                    <>
                      <Loader2 className="w-5 h-5 animate-spin" />
                      Verifying...
                    </>
                  ) : (
                    'Confirm'
                  )}
                </button>
              </div>
            </form>
          </div>
        )}

        {session && (
          <div className="space-y-6">
            {/* Session header */}
            <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-6 sm:p-8">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-2xl font-bold text-navy-900">{session.session_name}</h2>
                  <p className="text-base text-slate-500 mt-1">
                    Organised by {session.organiser_name} · Started {formatTime(session.started_at)}
                  </p>
                </div>

                  {session.active ? (
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-green-50 border border-green-200 text-green-700 text-sm font-medium">
                  <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                  Live
                  </span>
                    ) : (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-500 text-sm font-medium">
                    Session Ended
                  </span>
                    )}
              </div>

              {/* QR code */}
              <div className="flex flex-col items-center py-6">
                <div className="relative bg-white p-4 rounded-2xl border-4 border-navy-700 shadow-lg">
                  <QRCodeCanvas
                    key={refreshKey}
                    value={scanUrl}
                    size={256}
                    level="M"
                    includeMargin={false}
                    fgColor="#162746"
                    bgColor="#ffffff"
                  />
                  <p className='text-xs text-gray-500 break-all text-center mt-2'>{scanUrl}</p>

                  {session.active ? (
                  <button
                    onClick={endSession}
                    className="w-full mt-4 py-2.5 rounded-lg bg-red-600 text-white font-medium hover:bg-red-700 transition"
                  >
                    End Session
                  </button>
                  ) : (
                  <div className="mt-4 space-y-3">
                    <p className="text-center text-sm text-slate-500">
                      This session has ended. You can still export the attendance below.
                    </p>
                    <Link
                      to="/reports"
                      className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-navy-700 text-white font-medium hover:bg-navy-800 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:ring-offset-2 transition active:scale-[0.99]"
                    >
                      <BarChart3 className="w-5 h-5" />
                      Go to Attendance Reports
                    </Link>
                  </div>
                  )}
                  <div className="absolute -bottom-2 -right-2 bg-navy-700 text-white text-xs font-medium px-2 py-1 rounded-full shadow">
                    {countdown}s
                  </div>
                </div>
                <p className="mt-4 text-sm text-slate-500 flex items-center gap-1.5">
                  <RefreshCw className="w-4 h-4" />
                  QR refreshes in {countdown}s
                </p>
                <p className="mt-1 text-xs text-slate-400 break-all text-center max-w-md">{scanUrl}</p>
              </div>
            </div>
            
            {/* Check-in list */}
            <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-6 sm:p-8">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-xl font-bold text-navy-900 flex items-center gap-2">
                  <Users className="w-5 h-5" />
                  Checked-in Attendees
                </h3>
                <span className="text-lg font-semibold text-navy-700">{checkins.length}</span>
              </div>

              {checkinsLoading && checkins.length === 0 ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="w-6 h-6 animate-spin text-navy-500" />
                </div>
              ) : checkins.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-10 text-slate-400">
                  <Users className="w-10 h-10 mb-2" />
                  <p className="text-sm">No one has checked in yet.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {checkins.map((c) => (
                    <div key={c.id} className="flex items-center justify-between py-3 animate-[fadeIn_0.3s_ease-out]">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-full bg-navy-100 flex items-center justify-center">
                          <CheckCircle2 className="w-5 h-5 text-navy-600" />
                        </div>
                        <span className="text-lg font-medium text-navy-900">
                          {c.people?.full_name ?? 'Unknown'}
                        </span>
                      </div>
                      <span className="text-sm text-slate-500 tabular-nums">{formatTime(c.scanned_at)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <Link
              to="/"
              className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-navy-700 transition"
            >
              <ArrowLeft className="w-4 h-4" />
              Back to Registration
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}