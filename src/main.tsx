import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Link } from 'react-router-dom';
import Organiser from './pages/Organiser';
import Registration from './pages/Registration';
import Scan from './pages/Scan';
import './index.css';

function Home() {
  return (
    <div className="min-h-screen bg-zinc-950 text-white flex flex-col items-center justify-center p-6">
      <div className="max-w-md w-full bg-zinc-900 border border-zinc-800 rounded-2xl p-8 text-center space-y-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-white">Liz AI Attendance</h1>
        <p className="text-zinc-400 text-sm">
          Seamless classroom check-in system for students and organisers.
        </p>

        <div className="space-y-3 pt-2">
          <Link
            to="/scan"
            className="block w-full py-3.5 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold transition text-sm"
          >
            Student QR Scanner
          </Link>
          
          <Link
            to="/register"
            className="block w-full py-3.5 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-semibold border border-zinc-700 transition text-sm"
          >
            New Student Registration
          </Link>

          <Link
            to="/organiser"
            className="block w-full py-3.5 px-4 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 font-medium text-xs transition border border-zinc-800/80"
          >
            Lecturer / Organiser Portal
          </Link>
        </div>
      </div>
    </div>
  );
}

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/scan" element={<Scan />} />
        <Route path="/register" element={<Registration />} />
        <Route path="/organiser" element={<Organiser />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>
);