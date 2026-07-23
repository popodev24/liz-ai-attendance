import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { GraduationCap, UserCheck, AlertCircle, CheckCircle2, Loader2 } from 'lucide-react';
import { supabase } from '../lib/supabase';

// Ensure the function name matches "Registration"
export default function Registration() {
  const navigate = useNavigate();
  const [fullName, setFullName] = useState('');
  const [studentNumber, setStudentNumber] = useState('');
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setMessage(null);

    const formattedStudentNum = studentNumber.trim().toUpperCase();

    // Auto-approval: Starts with "BR" and has exactly 8 characters
    const isAutoApproved = formattedStudentNum.startsWith('BR') && formattedStudentNum.length === 8;
    const status = isAutoApproved ? 'approved' : 'pending';

    try {
      const { data, error } = await supabase
        .from('people')
        .insert({
          full_name: fullName.trim(),
          student_number: formattedStudentNum,
          email: email.trim().toLowerCase(),
          status: status,
        })
        .select()
        .single();

      if (error) throw error;

      if (!isAutoApproved) {
        await fetch('/api/send-approval-email', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            studentId: data.id,
            fullName: data.full_name,
            studentNumber: data.student_number,
            email: data.email,
          }),
        }).catch((err) => console.error('Resend trigger error:', err));

        setMessage({
          type: 'success',
          text: 'Registration submitted! Pending admin approval.',
        });
      } else {
        setMessage({
          type: 'success',
          text: 'Registration successful! Account automatically approved.',
        });
        setTimeout(() => navigate('/scan'), 2500);
      }

      setFullName('');
      setStudentNumber('');
      setEmail('');
    } catch (err: any) {
      console.error('Registration error:', err);
      setMessage({
        type: 'error',
        text: err.message || 'Registration failed. Check details and try again.',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center px-4 py-10 text-white">
      <div className="w-full max-w-md bg-zinc-900 rounded-2xl border border-zinc-800 p-8 shadow-2xl">
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-navy-500 flex items-center justify-center shadow-lg mb-4">
            <GraduationCap className="w-7 h-7 text-zinc-950" strokeWidth={2} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Student Registration</h1>
          <p className="text-sm text-zinc-400 mt-1">Liz AI Attendance System</p>
        </div>

        {message && (
          <div
            className={`p-4 rounded-xl mb-6 text-xs flex items-start gap-2.5 border ${
              message.type === 'success'
                ? 'bg-green-950/50 border-green-800 text-green-300'
                : 'bg-red-950/50 border-red-800 text-red-300'
            }`}
          >
            {message.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 text-green-400 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 text-red-400 mt-0.5" />
            )}
            <div>{message.text}</div>
          </div>
        )}

        <form onSubmit={handleRegister} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">Full Name</label>
            <input
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. John Doe"
              className="w-full px-4 py-3 bg-zinc-800 border border-zinc-700 rounded-xl text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-navy-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">Student Number</label>
            <input
              type="text"
              required
              value={studentNumber}
              onChange={(e) => setStudentNumber(e.target.value)}
              placeholder="e.g. BR123456"
              className="w-full px-4 py-3 bg-zinc-800 border border-zinc-700 rounded-xl text-white placeholder-zinc-500 text-sm uppercase focus:outline-none focus:border-navy-500"
            />
            <p className="text-[11px] text-zinc-500 mt-1">
              IDs starting with <span className="text-navy-400 font-mono">BR</span> (8 chars) auto-approve instantly.
            </p>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-300 mb-1.5">Email Address</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="student@university.ac.za"
              className="w-full px-4 py-3 bg-zinc-800 border border-zinc-700 rounded-xl text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-navy-500"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 px-6 rounded-xl bg-navy-500 hover:bg-navy-400 disabled:opacity-50 text-zinc-950 font-semibold flex items-center justify-center gap-2 transition text-sm mt-2"
          >
            {loading ? <Loader2 className="w-5 h-5 animate-spin" /> : <UserCheck className="w-5 h-5" />}
            Register Account
          </button>
        </form>
      </div>
    </div>
  );
}