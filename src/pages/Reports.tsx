import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import {
  GraduationCap,
  ArrowLeft,
  AlertCircle,
  Loader2,
  FileSpreadsheet,
  BarChart3,
} from 'lucide-react';
import { supabase } from '../lib/supabase';

type ReportStatus =
  | { kind: 'idle' }
  | { kind: 'loading' }
  | { kind: 'error'; message: string };

type StudentAttendance = {
  full_name: string;
  student_number: string;
  presentCount: number;
  checkinOnlyCount: number;
  totalSessions: number;
  percentage: number;
};

export default function Reports() {
  const [moduleNames, setModuleNames] = useState<string[]>([]);
  const [selectedModule, setSelectedModule] = useState('');
  const [loadingModules, setLoadingModules] = useState(true);
  const [status, setStatus] = useState<ReportStatus>({ kind: 'idle' });

  useEffect(() => {
    async function loadModuleNames() {
      setLoadingModules(true);
      const { data, error } = await supabase
        .from('sessions')
        .select('session_name')
        .order('session_name', { ascending: true });

      if (error || !data) {
        setLoadingModules(false);
        return;
      }

      const uniqueNames = Array.from(
        new Set(data.map((row) => row.session_name).filter(Boolean))
      );
      setModuleNames(uniqueNames);
      setLoadingModules(false);
    }

    loadModuleNames();
  }, []);

  async function handleGenerateReport() {
    if (!selectedModule) return;

    setStatus({ kind: 'loading' });

    try {
      // 1. Fetch sessions for the module (active or completed)
      const { data: sessions, error: sessionsError } = await supabase
        .from('sessions')
        .select('id')
        .eq('session_name', selectedModule);

      if (sessionsError) throw new Error(sessionsError.message);
      if (!sessions || sessions.length === 0) {
        throw new Error('No sessions found for this module.');
      }

      const sessionIds = sessions.map((s) => s.id);
      const totalSessions = sessionIds.length;

      // 2. Fetch all checkins for these sessions joined with 'people'
      const { data: checkins, error: checkinsError } = await supabase
        .from('checkins')
        .select(`
          person_id,
          session_id,
          status,
          people (
            id,
            full_name,
            student_number,
            role
          )
        `)
        .in('session_id', sessionIds);

      if (checkinsError) throw new Error(checkinsError.message);

      // 3. Fallback check: Fetch registered students in 'people' table ignoring casing
      const { data: allPeople } = await supabase
        .from('people')
        .select('id, full_name, student_number, role');

      const studentMap = new Map<string, { id: string; full_name: string; student_number: string }>();

      // Populate from people table first (case-insensitive role check)
      (allPeople ?? []).forEach((p) => {
        const roleLower = (p.role || '').toLowerCase().trim();
        if (roleLower === 'student' || roleLower === '' || !p.role) {
          studentMap.set(p.id, {
            id: p.id,
            full_name: p.full_name || 'Registered Student',
            student_number: p.student_number || 'N/A',
          });
        }
      });

      // Ensure every student who actually scanned in is included
      (checkins ?? []).forEach((c: any) => {
        if (c.people && !studentMap.has(c.person_id)) {
          studentMap.set(c.person_id, {
            id: c.people.id,
            full_name: c.people.full_name || 'Student',
            student_number: c.people.student_number || 'N/A',
          });
        }
      });

      if (studentMap.size === 0) {
        throw new Error('No registered students found for this module.');
      }

      // 4. Calculate counts
      const presentCounts = new Map<string, number>();
      const checkinOnlyCounts = new Map<string, number>();

      (checkins ?? []).forEach((c) => {
        if (c.status === 'present') {
          presentCounts.set(c.person_id, (presentCounts.get(c.person_id) ?? 0) + 1);
        } else if (c.status === 'checked_in') {
          checkinOnlyCounts.set(c.person_id, (checkinOnlyCounts.get(c.person_id) ?? 0) + 1);
        }
      });

      const report: StudentAttendance[] = Array.from(studentMap.values()).map((student) => {
        const presentCount = presentCounts.get(student.id) ?? 0;
        const checkinOnlyCount = checkinOnlyCounts.get(student.id) ?? 0;
        const percentage = Math.round((presentCount / totalSessions) * 100);

        return {
          full_name: student.full_name,
          student_number: student.student_number,
          presentCount,
          checkinOnlyCount,
          totalSessions,
          percentage,
        };
      });

      report.sort((a, b) => b.percentage - a.percentage);

      await downloadExcel(selectedModule, report);

      setStatus({ kind: 'idle' });
    } catch (err) {
      setStatus({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Something went wrong generating the report.',
      });
    }
  }

  async function downloadExcel(moduleName: string, report: StudentAttendance[]) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Attendance Report');

    sheet.columns = [
      { header: 'Rank', key: 'rank', width: 8 },
      { header: 'Full Name', key: 'full_name', width: 28 },
      { header: 'Student Number', key: 'student_number', width: 20 },
      { header: 'Full Attendance (Checked Out)', key: 'presentCount', width: 28 },
      { header: 'Incomplete (Check-In Only)', key: 'checkinOnlyCount', width: 26 },
      { header: 'Total Sessions', key: 'totalSessions', width: 16 },
      { header: 'Attendance %', key: 'percentage', width: 14 },
    ];

    sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
    sheet.getRow(1).fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FF1E3A5F' },
    };
    sheet.getRow(1).alignment = { vertical: 'middle', horizontal: 'center' };

    report.forEach((row, index) => {
      const excelRow = sheet.addRow({
        rank: index + 1,
        full_name: row.full_name,
        student_number: row.student_number,
        presentCount: row.presentCount,
        checkinOnlyCount: row.checkinOnlyCount,
        totalSessions: row.totalSessions,
        percentage: `${row.percentage}%`,
      });

      let fillColor = 'FFC6EFCE';
      if (row.percentage < 50) {
        fillColor = 'FFFFC7CE';
      } else if (row.percentage < 75) {
        fillColor = 'FFFFE699';
      }

      excelRow.eachCell((cell) => {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: fillColor },
        };
        cell.alignment = { vertical: 'middle', horizontal: 'center' };
      });
    });

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([buffer], {
      type: 'application/octet-stream',
    });
    saveAs(blob, `${moduleName.replace(/\s+/g, '_')}_Attendance_Report.xlsx`);
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-navy-700 flex items-center justify-center shadow-lg shadow-navy-900/20 mb-4">
            <GraduationCap className="w-7 h-7 text-white" strokeWidth={2} />
          </div>
          <h1 className="text-2xl font-bold text-navy-900 tracking-tight">Liz AI</h1>
          <p className="text-sm text-slate-500 mt-1">Attendance Reports</p>
        </div>

        <div className="bg-white rounded-2xl shadow-xl shadow-slate-200/60 border border-slate-100 p-6 sm:p-8">
          <h2 className="text-lg font-semibold text-navy-900 mb-1 flex items-center gap-2">
            <BarChart3 className="w-5 h-5" />
            Generate Attendance Report
          </h2>
          <p className="text-sm text-slate-500 mb-6">
            Select a module to download a full Excel attendance percentage report.
          </p>

          <div className="space-y-5">
            <div>
              <label htmlFor="moduleSelect" className="block text-sm font-medium text-navy-900 mb-1.5">
                Module / Session Name
              </label>
              {loadingModules ? (
                <div className="flex items-center gap-2 text-sm text-slate-500 py-2.5">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Loading modules...
                </div>
              ) : (
                <select
                  id="moduleSelect"
                  value={selectedModule}
                  onChange={(e) => {
                    setSelectedModule(e.target.value);
                    if (status.kind !== 'idle') setStatus({ kind: 'idle' });
                  }}
                  className="w-full px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-navy-900 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:border-navy-500 transition"
                >
                  <option value="" disabled>
                    Select a module
                  </option>
                  {moduleNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              )}
            </div>

            <button
              onClick={handleGenerateReport}
              disabled={!selectedModule || status.kind === 'loading'}
              className="w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-navy-700 text-white font-medium hover:bg-navy-800 focus:outline-none focus:ring-2 focus:ring-navy-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition active:scale-[0.99]"
            >
              {status.kind === 'loading' ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <FileSpreadsheet className="w-5 h-5" />
                  Download Excel Report
                </>
              )}
            </button>

            {status.kind === 'error' && (
              <div className="flex items-start gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
                <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
                <span>{status.message}</span>
              </div>
            )}
          </div>
        </div>

        <Link
          to="/organiser"
          className="mt-5 inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-navy-700 transition"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to Organiser
        </Link>
      </div>
    </div>
  );
}