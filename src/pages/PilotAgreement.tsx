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

    const { error } = await supabase
      .from('teachers')
      .update({
        agreed_to_terms: true,
        agreed_at: new Date().toISOString(),
      })
      .eq('teacher_id', teacherId);

    setLoading(false);

    if (error) {
      console.error('Failed to update terms agreement:', error);
      setErrorMsg('Failed to save your agreement. Please try again.');
    } else {
      onAgreed();
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl border border-slate-100 p-6 sm:p-8">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-14 h-14 rounded-full bg-blue-50 flex items-center justify-center mb-4">
            <ShieldCheck className="w-7 h-7 text-blue-600" />
          </div>
          <h2 className="text-xl font-bold text-slate-900 mb-1">Liz AI — Pilot Agreement</h2>
        </div>

        <div className="text-sm text-slate-600 space-y-3 mb-6">
          <p>This is an early pilot version of Liz AI. By continuing, you understand and agree that:</p>
          <ul className="list-disc pl-5 space-y-2">
            <li>This is a test phase, and features are actively being refined with your institution's staff list.</li>
            <li>Attendance data collected (student names, numbers, and timestamps) is stored securely and used solely for class attendance records.</li>
            <li>As a pilot user, you may encounter bugs or incomplete features — your feedback directly shapes the final platform.</li>
            <li>You can request data adjustments or removal at any time by contacting the Liz AI support team. @ mphombele399@gmail.com</li>
          </ul>
        </div>

        {errorMsg && (
          <p className="text-xs text-red-600 text-center mb-4">{errorMsg}</p>
        )}

        <button
          onClick={handleAgree}
          disabled={loading}
          className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-blue-600 text-white font-medium hover:bg-blue-700 transition disabled:opacity-50"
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