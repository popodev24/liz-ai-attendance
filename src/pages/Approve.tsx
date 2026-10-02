import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { supabase } from '../lib/supabase';

type Info = { teacherId: string; name: string; status: string; modules: string[] };
type Result = { status: string; loginId?: string; password?: string };

export default function Approve() {
  const [params] = useSearchParams();
  const teacherId = params.get('id') || '';
  const token = params.get('token') || '';
  const action = params.get('action') === 'reject' ? 'reject' : 'approve';

  const [info, setInfo] = useState<Info | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    async function lookup() {
      if (!teacherId || !token) {
        setError('This link is incomplete.');
        setLoading(false);
        return;
      }
      const { data, error: fnError } = await supabase.functions.invoke('approve-teacher', {
        body: { teacherId, token, action: 'lookup' },
      });
      if (fnError || !data || data.error) {
        setError(data?.error || 'Invalid or expired link.');
      } else if (data.status !== 'pending') {
        setError('This registration is already ' + data.status + '.');
      } else {
        setInfo(data as Info);
      }
      setLoading(false);
    }
    lookup();
  }, [teacherId, token]);

  async function confirm() {
    setWorking(true);
    setError(null);
    const { data, error: fnError } = await supabase.functions.invoke('approve-teacher', {
      body: { teacherId, token, action },
    });
    if (fnError || !data || data.error) {
      setError(data?.error || 'Something went wrong. Please try again.');
    } else {
      setResult(data as Result);
    }
    setWorking(false);
  }

  async function copyPassword() {
    if (!result?.password) return;
    try {
      await navigator.clipboard.writeText(result.password);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-white flex items-center justify-center p-6">
      <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 rounded-2xl p-8 space-y-5 shadow-2xl">
        <h1 className="text-2xl font-extrabold tracking-tight">Teacher Registration</h1>

        {loading && <p className="text-zinc-400 text-sm">Checking link...</p>}

        {!loading && error && !result && (
          <div className="p-3 rounded-xl text-sm bg-rose-500/10 text-rose-400 border border-rose-500/20">
            {error}
          </div>
        )}

        {!loading && info && !result && (
          <>
            <ul className="text-sm space-y-1 text-zinc-300">
              <li><strong>Name:</strong> {info.name}</li>
              <li><strong>Teacher ID:</strong> {info.teacherId}</li>
              <li><strong>Modules:</strong> {info.modules.join(', ') || 'None'}</li>
            </ul>
            <button
              onClick={confirm}
              disabled={working}
              className={
                'w-full py-3.5 rounded-xl font-bold text-sm transition disabled:opacity-50 ' +
                (action === 'approve'
                  ? 'bg-emerald-600 hover:bg-emerald-500'
                  : 'bg-rose-600 hover:bg-rose-500')
              }
            >
              {working ? 'Working...' : action === 'approve' ? 'Confirm: Approve this teacher' : 'Confirm: Reject this teacher'}
            </button>
          </>
        )}

        {result && result.status === 'rejected' && (
          <div className="p-3 rounded-xl text-sm bg-zinc-800 text-zinc-200 border border-zinc-700">
            Registration rejected. The teacher cannot log in.
          </div>
        )}

        {result && result.status === 'approved' && (
          <div className="space-y-4">
            <div className="p-3 rounded-xl text-sm bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              Teacher approved. Send these login details to the teacher.
            </div>
            <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-4 space-y-2 text-sm">
              <p><span className="text-zinc-400">Teacher ID:</span> <strong>{result.loginId}</strong></p>
              <p><span className="text-zinc-400">Temporary password:</span> <strong className="font-mono select-all">{result.password}</strong></p>
            </div>
            <button
              onClick={copyPassword}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 font-bold text-sm transition"
            >
              {copied ? 'Copied!' : 'Copy password'}
            </button>
            <p className="text-xs text-amber-400">
              This password is shown only once. Copy it now before you leave this page.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
