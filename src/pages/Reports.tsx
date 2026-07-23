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
      // 1. Fetch sessions for the module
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
            student_id,
            role
          )
        `)
        .in('session_id', sessionIds);

      if (checkinsError) throw new Error(checkinsError.message);

      // 3. Fetch registered students from 'people' table
      const { data: allPeople } = await supabase
        .from('people')
        .select('id, full_name, student_id, role');

      const studentMap = new Map<string, { id: string; full_name: string; student_number: string }>();

      (allPeople ?? []).forEach((p) => {
        const roleLower = (p.role || '').toLowerCase().trim();
        if (roleLower === 'student' || roleLower === '' || !p.role) {
          studentMap.set(p.id, {
            id: p.id,
            full_name: p.full_name || 'Registered Student',
            student_number: p.student_id || 'N/A',
          });
        }
      });

      (checkins ?? []).forEach((c: any) => {
        if (c.people && !studentMap.has(c.person_id)) {
          studentMap.set(c.person_id, {
            id: c.people.id,
            full_name: c.people.full_name || 'Student',
            student_number: c.people.student_id || 'N/A',
          });
        }
      });

      if (studentMap.size === 0) {
        throw new Error('No registered students found for this module.');
      }

      // 4. Calculate attendance counts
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
      { header: 'Student ID', key: 'student_number', width: 20 },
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
    <div className="min-h-screen bg-zinc-950 flex flex-col items-center justify-center px-4 py-10 text-white">
      <div className="w-full max-w-md">
        <div className="flex flex-col items-center mb-8">
          <div className="w-14 h-14 rounded-2xl bg-blue-600 flex items-center justify-center shadow-lg shadow-blue-600/20 mb-4">
            <GraduationCap className="w-7 h-7 text-white" strokeWidth={2} />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight text-white">Liz AI</h1>
          <p className="text-xs text-zinc-400 mt-1">Attendance Reports Portal</p>
        </div>

        <div className="bg-zinc-900 rounded-2xl border border-zinc-800 p-6 sm:p-8 shadow-2xl">
          <h2 className="text-lg font-bold text-white mb-1 flex items-center gap-2">
            <BarChart3 className="w-5 h-5 text-blue-500" />
            Generate Attendance Report
          </h2>
          <p className="text-xs text-zinc-400 mb-6">
            Select a module to download a full Excel attendance report.
          </p>

          <div className="space-y-5">
            <div>
              <label htmlFor="moduleSelect" className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider mb-1.5">
                Module / Session Name
              </label>
              {loadingModules ? (
                <div className="flex items-center gap-2 text-xs text-zinc-400 py-2.5">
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
                  className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-800 text-white text-sm focus:outline-none focus:border-blue-500 transition"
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
              className="w-full flex items-center justify-center gap-2 py-3.5 rounded-xl bg-blue-600 text-white font-bold hover:bg-blue-500 transition disabled:opacity-50 text-sm shadow-lg shadow-blue-600/20"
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
              <div className="flex items-start gap-2 p-3 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-400 text-xs">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{status.message}</span>
              </div>
            )}
          </div>
        </div>

        <div className="mt-6 text-center">
          <Link
            to="/organiser"
            className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-white transition"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Organiser
          </Link>
        </div>
      </div>
    </div>
  );
}