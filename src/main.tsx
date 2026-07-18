import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Routes, Route } from 'react-router-dom';
import Registration from './pages/Registration';
import Organiser from './pages/Organiser';
import Scan from './pages/Scan';
import Reports from './pages/Reports';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<Registration />} />
        <Route path="/organiser" element={<Organiser />} />
        <Route path="/scan" element={<Scan />} />
        <Route path="/reports" element={<Reports />} />
      </Routes>
    </BrowserRouter>
  </StrictMode>
);