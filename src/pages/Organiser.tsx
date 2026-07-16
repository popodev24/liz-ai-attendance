import { useState, useEffect, useCallback, type FormEvent } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Link } from 'react-router-dom';
import { GraduationCap, Loader2, AlertCircle, CalendarPlus, Users, RefreshCw, ArrowLeft, CheckCircle2 } from 'lucide-react';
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

const REFRESH_SECONDS = 15;
const POLL_SECONDS = 4;

export default function Organiser() {
  const [sessionName, setSessionName] = useState('');
  const [organiserName, setOrganiserName] = useState('');
  const [startStatus, setStartStatus] = useState<StartStatus>({ kind: 'idle' });
  const [session, setSession] = useState<Session | null>(null);

  // QR refresh countdown
  const [refreshKey, setRefreshKey] = useState(0);
  const [countdown, setCountdown] = useState(REFRESH_SECONDS);

  // Check-in list
  const [checkins, setCheckins] = useState<Checkin[]>([]);
  const [checkinsLoading, setCheckinsLoading] = useState(false);

  const isValid =
    sessionName.trim().length > 0 && organiserName.trim().length > 0;

  const scanUrl = session
    ? `${window.location.origin}/scan?session=${session.id}`
    : '';

  async function handleStart(e: FormEvent) {
    e.preventDefault();
    if (!isValid || startStatus.kind === 'loading') return;

    setStartStatus({ kind: 'loading' });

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
      return;
    }

    setSession(data as Session);
    setStartStatus({ kind: 'idle' });
  }

  const fetchCheckins = useCallback(async () => {
    if (!session) return;
    setCheckinsLoading(true);
    const { data } = await supabase
      .from('checkins')
      .select('id, person_id, scanned_at, people(full_name)')
      .eq('session_id', session.id)
      .order('scanned_at', { ascending: false });
    setCheckins(data as Checkin[] ?? []);
    setCheckinsLoading(false);
  }, [session]);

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

        {!session && (
          <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-6 sm:p-8">
            <h2 className="text-lg font-semibold text-navy-900 mb-1">Start a Session</h2>
            <p className="text-sm text-slate-500 mb-6">Create a session and display a QR code for attendees to scan.</p>

            <form onSubmit={handleStart} className="space-y-5" noValidate>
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
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-green-50 border border-green-200 text-green-700 text-sm font-medium">
                  <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                  Live
                </span>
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
