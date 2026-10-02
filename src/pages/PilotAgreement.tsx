import { useState } from 'react';
import { ShieldCheck, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';

type Props = {
  teacherId: string;
  onAgreed: () => void;
};

export default function PilotAgreement({ teacherId, onAgreed }: Props) {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  async function handleAgree() {
    setLoading(true);
    setErrorMsg(null);

    const { data, error } = await supabase
      .from('teachers')
      .update({
        agreed_to_terms: true,
        agreed_at: new Date().toISOString(),
      })
      .eq('teacher_id', teacherId)
      .select('teacher_id');

    setLoading(false);

    if (error || !data || data.length === 0) {
      console.error('Failed to update terms agreement:', error);
      setErrorMsg('Failed to save your agreement. Please try again.');
    } else {
      onAgreed();
    }
  }

  return (
    <div className="min-h-screen bg-zinc-950 flex items-center justify-center px-4 py-10 text-white">
      <div className="w-full max-w-lg bg-zinc-900 rounded-2xl border border-zinc-800 p-6 sm:p-8 shadow-2xl">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-14 h-14 rounded-2xl bg-blue-600/10 border border-blue-500/20 flex items-center justify-center mb-4">
            <ShieldCheck className="w-7 h-7 text-blue-500" />
          </div>
          <h2 className="text-2xl font-extrabold tracking-tight text-white mb-1">
            Liz AI — Pilot Agreement
          </h2>
          <p className="text-xs text-zinc-400">Terms & Conditions for Pilot Testers</p>
        </div>

        <div className="text-sm text-zinc-300 space-y-3 mb-6 bg-zinc-950 p-5 rounded-xl border border-zinc-800/80">
          <p className="font-semibold text-zinc-200">
            This is an early pilot version of Liz AI. By continuing, you agree that:
          </p>
          <ul className="list-disc pl-5 space-y-2 text-xs text-zinc-400">
            <li>
              This is a test phase, and features are actively being refined with your institution's staff list.
            </li>
            <li>
              Attendance data collected (student names, numbers, and timestamps) is stored securely and used solely for class attendance records.
            </li>
            <li>
              As a pilot user, you may encounter bugs or incomplete features — your feedback directly shapes the final platform.
            </li>
            <li>
              You can request data adjustments or removal at any time by contacting support at{' '}
              <a href="mailto:mphombele399@gmail.com" className="text-blue-400 underline">
                mphombele399@gmail.com
              </a>.
            </li>
          </ul>
        </div>

        {errorMsg && (
          <div className="p-3 mb-4 rounded-xl text-xs text-center font-medium bg-rose-500/10 text-rose-400 border border-rose-500/20">
            {errorMsg}
          </div>
        )}

        <button
          onClick={handleAgree}
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl bg-blue-600 text-white font-bold hover:bg-blue-500 transition disabled:opacity-50 text-sm shadow-lg shadow-blue-600/20"
        >
          {loading ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              Saving Agreement...
            </>
          ) : (
            'I Agree — Continue'
          )}
        </button>
      </div>
    </div>
  );
}