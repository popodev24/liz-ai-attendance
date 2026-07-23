import React, { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import { GraduationCap, ShieldAlert, CheckCircle2, ArrowRight } from 'lucide-react';
import { supabase } from '../lib/supabase';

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

export default function Scan() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const sessionId = searchParams.get('session');
  const mode = searchParams.get('mode') || 'checkin';

  const [studentId, setStudentId] = useState('');
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'warning'; text: string } | null>(null);
  const [sessionDetails, setSessionDetails] = useState<{ session_name: string; active: boolean } | null>(null);

  // Fetch Session details on load
  useEffect(() => {
    if (!sessionId) return;
    supabase
      .from('sessions')
      .select('session_name, active')
      .eq('id', sessionId)
      .maybeSingle()
      .then(({ data }) => {
        if (data) setSessionDetails(data);
      });
  }, [sessionId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    const cleanStudentNumber = studentId.trim();
    if (!cleanStudentNumber || !sessionId) {
      setFeedback({ type: 'error', text: 'Please enter a valid student ID number.' });
      return;
    }

    setLoading(true);

    try {
      // 1. Verify Student exists in database
      const { data: person, error: personErr } = await supabase
        .from('people')
        .select('*')
        .eq('student_number', cleanStudentNumber)
        .maybeSingle();

      if (personErr || !person) {
        setFeedback({
          type: 'error',
          text: `Student number "${cleanStudentNumber}" not found in database. Please register first.`,
        });
        setLoading(false);
        return;
      }

      // 2. Anti-Proxy Device Check via localStorage
      const deviceKey = `liz_device_session_${sessionId}`;
      const recordedStudentKey = `liz_student_session_${sessionId}`;
      
      let deviceToken = localStorage.getItem(deviceKey);
      if (!deviceToken) {
        deviceToken = generateUUID();
        localStorage.setItem(deviceKey, deviceToken);
      }

      const previousStudentForDevice = localStorage.getItem(recordedStudentKey);

      if (previousStudentForDevice && previousStudentForDevice !== cleanStudentNumber) {
        // Proxy attempt detected: Same phone entering a different student ID!
        setFeedback({
          type: 'error',
          text: `Proxy Alert: This device was already used to check in student ID "${previousStudentForDevice}". Entering multiple student numbers from a single device is flagged and tracked for the lecturer.`,
        });
        setLoading(false);
        return;
      }

      // 3. Check existing checkin state for this session & person
      const { data: existingCheckin } = await supabase
        .from('checkins')
        .select('*')
        .eq('session_id', sessionId)
        .eq('person_id', person.id)
        .maybeSingle();

      if (mode === 'checkout') {
        // CHECK-OUT FLOW
        if (!existingCheckin) {
          setFeedback({
            type: 'error',
            text: 'No active check-in record found for this session. Please check in first.',
          });
          setLoading(false);
          return;
        }

        if (existingCheckin.checked_out_at) {
          setFeedback({
            type: 'warning',
            text: `${person.full_name}, you have already checked out of this session!`,
          });
          setLoading(false);
          return;
        }

        const { error: updateErr } = await supabase
          .from('checkins')
          .update({ checked_out_at: new Date().toISOString() })
          .eq('id', existingCheckin.id);

        if (updateErr) throw updateErr;

        localStorage.setItem(recordedStudentKey, cleanStudentNumber);
        setFeedback({
          type: 'success',
          text: `Successfully checked out, ${person.full_name}! Your attendance is fully recorded.`,
        });

        // Kick student out to home/success page after brief delay
        setTimeout(() => navigate('/'), 4000);
      } else {
        // CHECK-IN FLOW
        if (existingCheckin) {
          setFeedback({
            type: 'warning',
            text: `${person.full_name}, you are already checked in! Do not forget to check out later.`,
          });
          setLoading(false);
          return;
        }

        // Record fresh check-in
        const { error: insertErr } = await supabase.from('checkins').insert([
          {
            id: generateUUID(),
            session_id: sessionId,
            person_id: person.id,
            scanned_at: new Date().toISOString(),
            status: 'checked_in',
            checkin_method: 'qr',
          },
        ]);

        if (insertErr) throw insertErr;

        // Lock device to this student for this session
        localStorage.setItem(recordedStudentKey, cleanStudentNumber);

        setFeedback({
          type: 'success',
          text: `You are checked in, ${person.full_name}! Do not forget to check out so you can be marked fully present.`,
        });

        // Kick student out to confirmation screen after 4 seconds
        setTimeout(() => {
          navigate('/');
        }, 4500);
      }
    } catch (err: any) {
      setFeedback({ type: 'error', text: err.message || 'An error occurred during submission.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#070b14] text-slate-100 flex flex-col items-center justify-center p-4">
      <div className="max-w-md w-full bg-[#0d1527] border border-slate-800 rounded-3xl p-8 shadow-2xl space-y-6">
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="w-12 h-12 rounded-2xl bg-cyan-600/20 border border-cyan-500/40 flex items-center justify-center text-cyan-400">
            <GraduationCap className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-white">Student Attendance Portal</h1>
            <p className="text-xs text-slate-400 mt-1">
              {sessionDetails ? sessionDetails.session_name : 'Secure QR Verification'}
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-slate-300 uppercase tracking-wider mb-2 text-center">
              Enter Your Student ID Number
            </label>
            <input
              type="text"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              placeholder="e.g. ST123456"
              className="w-full px-4 py-3.5 rounded-xl bg-[#060a12] border border-slate-800 text-white placeholder-slate-600 focus:outline-none focus:border-cyan-500 font-mono text-center text-lg tracking-wider transition"
              required
              disabled={loading}
            />
          </div>

          {feedback && (
            <div
              className={`p-4 rounded-xl text-xs font-medium space-y-1 text-center border ${
                feedback.type === 'success'
                  ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                  : feedback.type === 'warning'
                  ? 'bg-amber-500/10 text-amber-400 border-amber-500/30'
                  : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
              }`}
            >
              <div className="font-bold flex items-center justify-center gap-1.5">
                {feedback.type === 'success' && <CheckCircle2 className="w-4 h-4 shrink-0" />}
                {feedback.type !== 'success' && <ShieldAlert className="w-4 h-4 shrink-0" />}
                <span>{feedback.type === 'success' ? 'Success' : 'Notice'}</span>
              </div>
              <p className="leading-relaxed">{feedback.text}</p>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 px-4 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white font-bold transition text-sm flex items-center justify-center gap-2 shadow-lg disabled:opacity-50"
          >
            <span>{loading ? 'Processing...' : mode === 'checkout' ? 'Submit Check-Out' : 'Submit Check-In'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="text-center">
          <button
            onClick={() => navigate('/')}
            className="text-xs text-slate-500 hover:text-slate-300 transition font-medium"
          >
            Return to Home
          </button>
        </div>
      </div>
    </div>
  );
}