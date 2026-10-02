import React, { useState } from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import { supabase } from './lib/supabase';
import Organiser from './pages/Organiser';
import Scan from './pages/Scan';
import Approve from './pages/Approve';
import './index.css';

function LandingPage() {
  const [fullName, setFullName] = useState('');
  const [personId, setPersonId] = useState('');
  const [role, setRole] = useState<'student' | 'staff'>('student');
  const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);
  const [loading, setLoading] = useState(false);

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);

    if (!fullName.trim() || !personId.trim()) {
      setMessage({ text: 'Please fill in all fields.', type: 'error' });
      return;
    }

    setLoading(true);

    try {
      // 1. Check if ID already exists in the 'people' table
      const { data: existingPerson, error: checkError } = await supabase
        .from('people')
        .select('student_number')
        .eq('student_number', personId.trim())
        .maybeSingle();

      if (checkError) throw checkError;

      if (existingPerson) {
        setMessage({ text: "You're already registered", type: 'error' });
        setLoading(false);
        return;
      }

      // 2. Insert name & surname into 'people' and ID into 'student_number'
      const { error: insertError } = await supabase
        .from('people')
        .insert([
          {
            full_name: fullName.trim(),
            student_number: personId.trim(),
            role: role,
          },
        ]);

      if (insertError) throw insertError;

      // 3. Save profile locally so student can scan QR codes seamlessly
      localStorage.setItem(
        'liz_student',
        JSON.stringify({
          full_name: fullName.trim(),
          student_number: personId.trim(),
          role,
        })
      );

      setMessage({ text: 'Registration successful!', type: 'success' });
      setFullName('');
      setPersonId('');
    } catch (err: any) {
      setMessage({ text: err.message || 'Error registering. Please try again.', type: 'error' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-white flex flex-col items-center justify-center p-6">
      <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 rounded-2xl p-8 space-y-6 shadow-2xl">
        <div className="text-center space-y-2">
          <h1 className="text-3xl font-extrabold tracking-tight text-white">Liz AI Attendance</h1>
          <p className="text-zinc-400 text-xs">Register below or head to the lecturer portal.</p>
        </div>

        {/* Registration Form */}
        <form onSubmit={handleRegister} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider mb-1">
              Name and Surname
            </label>
            <input
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="e.g. John Doe"
              className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800 text-white focus:outline-none focus:border-blue-500 text-sm transition"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider mb-1">
              Student / Staff ID
            </label>
            <input
              type="text"
              value={personId}
              onChange={(e) => setPersonId(e.target.value)}
              placeholder="Enter your ID"
              className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800 text-white focus:outline-none focus:border-blue-500 text-sm transition"
              required
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider mb-1">
              Role
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value as 'student' | 'staff')}
              className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800 text-white focus:outline-none focus:border-blue-500 text-sm transition"
            >
              <option value="student">Student</option>
              <option value="staff">Staff</option>
            </select>
          </div>

          {message && (
            <div
              className={`p-3 rounded-xl text-xs text-center font-medium ${
                message.type === 'success'
                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                  : 'bg-rose-500/10 text-rose-400 border border-rose-500/20'
              }`}
            >
              {message.text}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold transition text-sm disabled:opacity-50 shadow-lg shadow-blue-600/20"
          >
            {loading ? 'Registering...' : 'Register'}
          </button>
        </form>

        <hr className="border-zinc-800 my-4" />

        {/* Organiser / Lecturers Portal Button */}
        <Link
          to="/organiser"
          className="block w-full py-3.5 px-4 rounded-xl bg-zinc-800/80 hover:bg-zinc-800 text-zinc-200 text-center font-semibold border border-zinc-700/60 transition text-sm"
        >
          Organiser / Lecturers Portal
        </Link>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage />} />
        <Route path="/organiser" element={<Organiser />} />
        <Route path="/scan" element={<Scan />} />
        <Route path="/approve" element={<Approve />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);
