import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileSpreadsheet,
  Globe,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { apiJson, fetchAuthenticatedBlob } from '../api';
import { Lang, t } from '../i18n';
import type {
  AssessmentType,
  PortalMessage,
  ReportCardResponse,
  School,
  TeacherDashboardData,
  TeacherMarkGridRow,
  User,
} from '../types';
import { ChangePasswordCard } from './ChangePasswordCard';

interface TeacherPortalProps {
  user: User;
  school: School;
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onLogout: () => void;
}

type TeacherTab = 'overview' | 'classes' | 'marks' | 'history' | 'messages' | 'security';

const TERMS = ['Term 1', 'Term 2', 'Term 3'];
const DAY_NAMES_EN = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_NAMES_FR = ['', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

const ASSESSMENT_LABELS: Record<AssessmentType, { en: string; fr: string }> = {
  TERM_COMPOSITE: { en: 'Full Term Composite (CA + Test + Asg + Prac + Exam)', fr: 'Note Trimestrielle Complète' },
  CONTINUOUS_ASSESSMENT: { en: 'Continuous Assessment (CA)', fr: 'Contrôle Continu (CC)' },
  CLASS_TEST: { en: 'Class Test / Sequence', fr: 'Devoir Surveillé / Séquence' },
  ASSIGNMENT: { en: 'Assignment / Homework', fr: 'Devoir de Maison / TP' },
  PRACTICAL: { en: 'Practical / Workshop Evaluation', fr: 'Évaluation Pratique' },
  EXAM: { en: 'End-of-Term Examination', fr: 'Examen de Fin de Trimestre' },
};

function statusLabelColor(status: string): string {
  switch (status) {
    case 'PUBLISHED':
      return 'text-emerald-700 dark:text-emerald-400';
    case 'APPROVED':
      return 'text-sky-700 dark:text-sky-400';
    case 'SUBMITTED':
      return 'text-indigo-700 dark:text-indigo-400';
    case 'RETURNED_FOR_CORRECTION':
      return 'text-rose-700 dark:text-rose-400';
    default:
      return 'text-amber-700 dark:text-amber-400';
  }
}

export function TeacherPortal({
  user,
  school,
  lang,
  onChangeLang,
  theme,
  onToggleTheme,
  onLogout,
}: TeacherPortalProps) {
  const [tab, setTab] = useState<TeacherTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [data, setData] = useState<TeacherDashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');

  // Global Year / Term context
  const [selectedYearId, setSelectedYearId] = useState<string>('');
  const [selectedTerm, setSelectedTerm] = useState<string>('Term 1');

  // Classes & Attendance state
  const [selectedClassRosterId, setSelectedClassRosterId] = useState<string>('');
  const [attendanceDate, setAttendanceDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [attendanceDraft, setAttendanceDraft] = useState<Record<number, 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED'>>({});
  const [classReportCards, setClassReportCards] = useState<
    Array<{
      studentId: number;
      studentRegNo: string;
      studentName: string;
      subjectCount: number;
      publishedCount: number;
      weightedAverage: number;
      percentage: number;
      verificationCode: string | null;
      rank: number | null;
    }>
  >([]);
  const [reportCardView, setReportCardView] = useState<ReportCardResponse | null>(null);

  // Marks Entry state
  const [marksClassId, setMarksClassId] = useState<string>('');
  const [marksSubjectId, setMarksSubjectId] = useState<string>('');
  const [assessmentType, setAssessmentType] = useState<AssessmentType>('TERM_COMPOSITE');
  const [maxObtainable, setMaxObtainable] = useState<string>('20');
  const [assessmentDate, setAssessmentDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [marksRows, setMarksRows] = useState<TeacherMarkGridRow[]>([]);
  const [marksBusy, setMarksBusy] = useState(false);

  // Messaging state
  const [messages, setMessages] = useState<PortalMessage[]>([]);
  const [contacts, setContacts] = useState<Array<{ id: number; full_name: string; role: string }>>([]);
  const [msgForm, setMsgForm] = useState({ recipientUserId: '', subject: '', body: '' });

  async function loadDashboard() {
    setLoading(true);
    try {
      const [dashRes, msgRes, contactRes] = await Promise.all([
        apiJson<TeacherDashboardData>('/api/teacher/dashboard'),
        apiJson<{ messages: PortalMessage[] }>('/api/messages'),
        apiJson<{ contacts: Array<{ id: number; full_name: string; role: string }> }>('/api/messages/contacts'),
      ]);
      setData(dashRes);
      setMessages(msgRes.messages || []);
      setContacts(contactRes.contacts || []);

      const currentYear = dashRes.academicYears.find((y) => y.is_current) || dashRes.academicYears[0];
      if (!selectedYearId && currentYear) {
        setSelectedYearId(String(currentYear.id));
      }
      if (!selectedClassRosterId && dashRes.classes.length > 0) {
        setSelectedClassRosterId(String(dashRes.classes[0].id));
      }
      if (!marksClassId && dashRes.assignments.length > 0) {
        setMarksClassId(String(dashRes.assignments[0].class_id));
        setMarksSubjectId(String(dashRes.assignments[0].subject_id));
      }
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadDashboard();
  }, []);

  const filteredAssignments = useMemo(() => {
    if (!data) return [];
    return data.assignments.filter((a) => !selectedYearId || String(a.academic_year_id) === selectedYearId);
  }, [data, selectedYearId]);

  const assignedClassOptions = useMemo(() => {
    const map = new Map<number, { id: number; name: string }>();
    for (const a of filteredAssignments) {
      map.set(a.class_id, { id: a.class_id, name: a.class_name });
    }
    return Array.from(map.values());
  }, [filteredAssignments]);

  const assignedSubjectOptions = useMemo(() => {
    const cid = Number(marksClassId);
    return filteredAssignments
      .filter((a) => !cid || a.class_id === cid)
      .map((a) => ({ id: a.subject_id, name: a.subject_name, code: a.subject_code || '' }));
  }, [filteredAssignments, marksClassId]);

  async function loadMarksSheet(cidStr = marksClassId, subIdStr = marksSubjectId, termVal = selectedTerm, yearStr = selectedYearId) {
    if (!cidStr || !subIdStr) {
      setMarksRows([]);
      return;
    }
    setMarksBusy(true);
    setBannerError('');
    try {
      const qs = new URLSearchParams({
        classId: cidStr,
        subjectId: subIdStr,
        term: termVal,
      });
      if (yearStr) qs.set('academicYearId', yearStr);
      const res = await apiJson<{
        rows: TeacherMarkGridRow[];
        defaultWeights: { maxScore: number };
      }>(`/api/teacher/marks?${qs.toString()}`);
      setMarksRows(res.rows || []);
      if (res.defaultWeights?.maxScore) {
        setMaxObtainable(String(res.defaultWeights.maxScore));
      }
    } catch (err) {
      setBannerError((err as Error).message);
      setMarksRows([]);
    } finally {
      setMarksBusy(false);
    }
  }

  useEffect(() => {
    if (tab === 'marks' && marksClassId && marksSubjectId) {
      loadMarksSheet();
    }
  }, [tab, marksClassId, marksSubjectId, selectedTerm, selectedYearId]);

  useEffect(() => {
    if (tab === 'classes' && selectedClassRosterId) {
      apiJson<{ reportCards: typeof classReportCards }>(
        `/api/school/classes/${selectedClassRosterId}/report-cards?term=${encodeURIComponent(selectedTerm)}`
      )
        .then((r) => setClassReportCards(r.reportCards || []))
        .catch(() => setClassReportCards([]));
    }
  }, [tab, selectedClassRosterId, selectedTerm]);

  function updateMarkRow(studentId: number, patch: Partial<TeacherMarkGridRow>) {
    const maxVal = Math.max(1, Number(maxObtainable || 20));
    setMarksRows((prev) =>
      prev.map((row) => {
        if (row.studentId !== studentId) return row;
        const next = { ...row, ...patch };
        const ca = Number(next.caScore || 0);
        const ct = Number(next.classTestScore || 0);
        const asg = Number(next.assignmentScore || 0);
        const prac = Number(next.practicalScore || 0);
        const exam = Number(next.examScore || 0);
        const formative: number[] = [];
        if (ca > 0 || (ct === 0 && asg === 0)) formative.push(ca);
        if (ct > 0) formative.push(ct);
        if (asg > 0) formative.push(asg);
        const effCa = formative.length > 0 ? formative.reduce((a, b) => a + b, 0) / formative.length : 0;
        const { caWeight, pracWeight, examWeight } = next.weights;
        const totalW = caWeight + pracWeight + examWeight === 100 ? { caWeight, pracWeight, examWeight } : { caWeight: 30, pracWeight: 0, examWeight: 70 };
        const total = Number(((effCa * totalW.caWeight + prac * totalW.pracWeight + exam * totalW.examWeight) / 100).toFixed(2));
        const pct = Number(((total / maxVal) * 100).toFixed(1));
        const grade = pct >= 80 ? 'A' : pct >= 70 ? 'B' : pct >= 60 ? 'C' : pct >= 50 ? 'D' : 'F';
        return {
          ...next,
          maxScore: maxVal,
          totalScore: total,
          percentage: pct,
          weightedScore: Number((total * next.coefficient).toFixed(2)),
          gradeLetter: grade,
        };
      })
    );
  }

  async function saveMarksBatch(submitNow: boolean) {
    if (!marksClassId || !marksSubjectId || marksRows.length === 0) return;
    setMarksBusy(true);
    setBannerError('');
    setBannerSuccess('');
    try {
      const editableRows = marksRows.filter((r) => !['APPROVED', 'PUBLISHED'].includes(r.submissionStatus));
      if (editableRows.length === 0) {
        setBannerError(
          lang === 'fr'
            ? 'Toutes les notes affichées sont déjà approuvées ou publiées.'
            : 'All marks in this sheet are already approved or published.'
        );
        return;
      }

      const maxVal = Math.max(1, Number(maxObtainable || 20));
      const res = await apiJson<{ savedCount: number; submissionStatus: string }>('/api/teacher/marks', {
        method: 'POST',
        body: JSON.stringify({
          classId: Number(marksClassId),
          subjectId: Number(marksSubjectId),
          academicYearId: selectedYearId ? Number(selectedYearId) : undefined,
          term: selectedTerm,
          submitNow,
          entries: editableRows.map((r) => ({
            studentId: r.studentId,
            assessmentType,
            caScore: Number(r.caScore || 0),
            classTestScore: Number(r.classTestScore || 0),
            assignmentScore: Number(r.assignmentScore || 0),
            practicalScore: Number(r.practicalScore || 0),
            examScore: Number(r.examScore || 0),
            maxScore: maxVal,
            assessmentDate,
            remarks: r.remarks || '',
          })),
        }),
      });
      setBannerSuccess(
        submitNow
          ? `${res.savedCount} student mark entries submitted to School Administration for review.`
          : `${res.savedCount} student mark entries saved as DRAFT.`
      );
      await loadMarksSheet();
      await loadDashboard();
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setMarksBusy(false);
    }
  }

  async function submitPendingDrafts() {
    if (!marksClassId || !marksSubjectId) return;
    setMarksBusy(true);
    setBannerError('');
    setBannerSuccess('');
    try {
      const res = await apiJson<{ submitted: number }>('/api/teacher/marks/submit', {
        method: 'POST',
        body: JSON.stringify({
          classId: Number(marksClassId),
          subjectId: Number(marksSubjectId),
          academicYearId: selectedYearId ? Number(selectedYearId) : undefined,
          term: selectedTerm,
        }),
      });
      setBannerSuccess(`${res.submitted} draft marks submitted for review.`);
      await loadMarksSheet();
      await loadDashboard();
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setMarksBusy(false);
    }
  }

  async function handleSaveClassAttendance(e: FormEvent) {
    e.preventDefault();
    const cls = data?.classes.find((c) => String(c.id) === selectedClassRosterId);
    if (!cls || cls.students.length === 0) return;
    setBannerError('');
    setBannerSuccess('');
    try {
      const records = cls.students.map((st) => ({
        studentId: st.id,
        status: attendanceDraft[st.id] || 'PRESENT',
        note: '',
      }));
      const res = await apiJson<{ saved: number }>('/api/school/attendance/bulk', {
        method: 'POST',
        body: JSON.stringify({
          classId: cls.id,
          attendanceDate,
          records,
        }),
      });
      setBannerSuccess(`Attendance saved for ${res.saved} students in ${cls.name} (${attendanceDate}).`);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function openReportCardPdf(studentId: number) {
    try {
      const { blobUrl } = await fetchAuthenticatedBlob(
        `/api/students/${studentId}/report-card?term=${encodeURIComponent(selectedTerm)}&format=pdf`
      );
      window.open(blobUrl, '_blank', 'noopener');
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function handleSendMessage(e: FormEvent) {
    e.preventDefault();
    setBannerError('');
    setBannerSuccess('');
    try {
      await apiJson('/api/messages', {
        method: 'POST',
        body: JSON.stringify({
          recipientUserId: msgForm.recipientUserId ? Number(msgForm.recipientUserId) : null,
          subject: msgForm.subject,
          body: msgForm.body,
        }),
      });
      setBannerSuccess(lang === 'fr' ? 'Message envoyé.' : 'Message sent successfully.');
      setMsgForm({ recipientUserId: '', subject: '', body: '' });
      await loadDashboard();
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  const workloadStats = useMemo(() => {
    const list = filteredAssignments;
    const distinctClasses = new Set(list.map((a) => a.class_id)).size;
    const distinctSubjects = new Set(list.map((a) => a.subject_id)).size;
    const drafts = list.reduce((s, a) => s + Number(a.draft_count || 0), 0);
    const submitted = list.reduce((s, a) => s + Number(a.submitted_count || 0) + Number(a.approved_count || 0) + Number(a.published_count || 0), 0);
    const returned = list.reduce((s, a) => s + Number(a.returned_count || 0), 0);
    return { distinctClasses, distinctSubjects, drafts, submitted, returned };
  }, [filteredAssignments]);

  const activeRosterClass = data?.classes.find((c) => String(c.id) === selectedClassRosterId) || null;
  const dayNames = lang === 'fr' ? DAY_NAMES_FR : DAY_NAMES_EN;

  const navItems: Array<{ id: TeacherTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: lang === 'fr' ? 'Vue Enseignant' : 'Teacher Overview', icon: LayoutDashboard },
    { id: 'classes', label: lang === 'fr' ? 'Mes Classes & Élèves' : 'Classes & Report Cards', icon: Users },
    { id: 'marks', label: lang === 'fr' ? 'Saisie des Notes' : 'Marks & Assessments', icon: FileSpreadsheet },
    { id: 'history', label: lang === 'fr' ? 'Historique & Statuts' : 'Submission History', icon: History },
    { id: 'messages', label: lang === 'fr' ? 'Emploi du temps & Messages' : 'Timetable & Messages', icon: MessageSquare },
    { id: 'security', label: lang === 'fr' ? 'Sécurité du compte' : 'Account Security', icon: ShieldCheck },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-68 lg:shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <div>
            <span className="font-display font-bold text-base tracking-tight block">{school.short_name || school.name}</span>
            <span className="text-[11px] font-mono text-slate-500">TEACHER WORKSPACE</span>
          </div>
          <button
            type="button"
            onClick={() => setMobileNavOpen(!mobileNavOpen)}
            className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700"
            aria-label="Toggle Menu"
          >
            {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>

        <div className={`${mobileNavOpen ? 'block' : 'hidden'} lg:block p-4 space-y-5`}>
          <div className="pb-4 border-b border-slate-200 dark:border-slate-800">
            <p className="text-[11px] font-mono uppercase tracking-wide text-slate-500 dark:text-slate-400">
              {data?.profile.teacher_id_number || 'FACULTY'}
            </p>
            <p className="font-semibold text-sm mt-0.5 truncate">{user.full_name}</p>
            <p className="text-xs text-slate-500 mt-0.5 truncate">
              {data?.profile.specialization || data?.profile.job_title || 'Subject Teacher'}
            </p>
          </div>

          <nav className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setMobileNavOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#0F2942] text-white dark:bg-amber-600'
                      : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-slate-500">
                <Globe className="w-3.5 h-3.5" /> Language
              </span>
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => onChangeLang('en')}
                  className={`px-2 py-0.5 rounded font-semibold ${lang === 'en' ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : ''}`}
                >
                  EN
                </button>
                <button
                  type="button"
                  onClick={() => onChangeLang('fr')}
                  className={`px-2 py-0.5 rounded font-semibold ${lang === 'fr' ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : ''}`}
                >
                  FR
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="w-full flex items-center justify-between py-1.5 text-slate-600 dark:text-slate-300"
            >
              <span>Theme</span>
              <span className="inline-flex items-center gap-1 font-medium">
                {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
                {theme === 'dark' ? t(lang, 'lightMode') : t(lang, 'darkMode')}
              </span>
            </button>
            <button
              type="button"
              onClick={onLogout}
              className="w-full flex items-center gap-2 py-2 text-rose-600 dark:text-rose-400 font-semibold hover:underline"
            >
              <LogOut className="w-3.5 h-3.5" />
              {t(lang, 'signOut')}
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <main className="flex-1 min-w-0 p-4 sm:p-8 max-w-6xl space-y-6">
        {/* Global Academic Context Header */}
        <header className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">
              {navItems.find((n) => n.id === tab)?.label}
            </h1>
            <p className="text-xs text-slate-500 mt-0.5">
              {school.name} · {data?.profile.department_name || 'Academic Faculty'} · {data?.profile.teacher_id_number || user.email}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={selectedYearId}
              onChange={(e) => setSelectedYearId(e.target.value)}
              aria-label="Academic Year"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-medium"
            >
              {(data?.academicYears || []).map((y) => (
                <option key={y.id} value={y.id}>
                  {y.name} {y.is_current ? '(Current)' : ''}
                </option>
              ))}
            </select>
            <select
              value={selectedTerm}
              onChange={(e) => setSelectedTerm(e.target.value)}
              aria-label="Academic Term"
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-medium"
            >
              {TERMS.map((tm) => (
                <option key={tm} value={tm}>
                  {tm}
                </option>
              ))}
            </select>
          </div>
        </header>

        {bannerError && (
          <div className="p-4 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-800 dark:text-rose-200 flex items-center justify-between gap-4">
            <span>{bannerError}</span>
            <button type="button" onClick={() => setBannerError('')} className="text-xs font-semibold underline">
              Dismiss
            </button>
          </div>
        )}
        {bannerSuccess && (
          <div className="p-4 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-4">
            <span>{bannerSuccess}</span>
            <button type="button" onClick={() => setBannerSuccess('')} className="text-xs font-semibold underline">
              Dismiss
            </button>
          </div>
        )}

        {loading && !data ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-sm text-slate-500">
            Loading teacher workspace...
          </div>
        ) : (
          <>
            {/* Returned Marks Notification Banner */}
            {data && data.returnedAlerts.length > 0 && (
              <div className="rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/30 p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-semibold text-rose-800 dark:text-rose-200">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>
                    {data.returnedAlerts.length} mark {data.returnedAlerts.length === 1 ? 'entry returned' : 'entries returned'} for correction by School Administration
                  </span>
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  {data.returnedAlerts.slice(0, 4).map((al) => (
                    <div key={al.id} className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-300 border-t border-rose-200 dark:border-rose-900/60 pt-1.5">
                      <span>
                        <strong>{al.student_name}</strong> · {al.class_name} ({al.subject_name}, {al.term}): {al.review_note}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setMarksClassId(String(al.class_id));
                          setMarksSubjectId(String(al.subject_id));
                          setSelectedTerm(al.term);
                          setTab('marks');
                        }}
                        className="underline font-semibold whitespace-nowrap text-rose-700 dark:text-rose-300"
                      >
                        Fix Marks
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 1: OVERVIEW */}
            {tab === 'overview' && data && (
              <div className="space-y-6">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                    <p className="text-xs font-medium text-slate-500">Assigned Classes</p>
                    <p className="text-2xl font-display font-bold mt-1 tabular-nums">{workloadStats.distinctClasses}</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                    <p className="text-xs font-medium text-slate-500">Assigned Subjects</p>
                    <p className="text-2xl font-display font-bold mt-1 tabular-nums">{workloadStats.distinctSubjects}</p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                    <p className="text-xs font-medium text-slate-500">Draft Marks Pending</p>
                    <p className="text-2xl font-display font-bold mt-1 tabular-nums text-amber-600 dark:text-amber-400">
                      {workloadStats.drafts}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                    <p className="text-xs font-medium text-slate-500">Submitted / Approved</p>
                    <p className="text-2xl font-display font-bold mt-1 tabular-nums text-emerald-600 dark:text-emerald-400">
                      {workloadStats.submitted}
                    </p>
                  </div>
                </div>

                {/* Profile Card */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1 text-xs">
                      <h2 className="font-display text-base font-bold">Teacher Profile & Allocation</h2>
                      <p className="text-slate-600 dark:text-slate-400">
                        ID: <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{data.profile.teacher_id_number || '—'}</span>
                        {' · '}Email: <span className="font-mono">{data.profile.email}</span>
                        {data.profile.phone ? ` · Tel: ${data.profile.phone}` : ''}
                      </p>
                      {(data.profile.qualifications || data.profile.specialization) && (
                        <p className="text-slate-600 dark:text-slate-400">
                          {data.profile.specialization ? `Specialization: ${data.profile.specialization}` : ''}
                          {data.profile.qualifications ? ` · Qualifications: ${data.profile.qualifications}` : ''}
                        </p>
                      )}
                    </div>
                    <span className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      STATUS: {data.profile.employment_status || 'ACTIVE'}
                    </span>
                  </div>
                </section>

                {/* Assigned Subjects & Classes Table */}
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <div className="flex items-center justify-between gap-3">
                    <h2 className="font-display text-base font-bold">Assigned Classes, Subjects & Submission Deadlines</h2>
                    <button
                      type="button"
                      onClick={() => setTab('marks')}
                      className="text-xs font-semibold underline whitespace-nowrap"
                    >
                      Open Marks Sheet
                    </button>
                  </div>
                  {filteredAssignments.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      No class or subject allocations found for this academic year yet. Contact your School Administrator to assign your classes.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <tr>
                            <th className="py-2 pr-3">Class</th>
                            <th className="py-2 pr-3">Subject</th>
                            <th className="py-2 pr-3 text-right">Coef</th>
                            <th className="py-2 pr-3 text-right">Students</th>
                            <th className="py-2 pr-3 text-right">Draft</th>
                            <th className="py-2 pr-3 text-right">Submitted</th>
                            <th className="py-2 pr-3 text-right">Published</th>
                            <th className="py-2 pr-3">Deadline</th>
                            <th className="py-2 text-right">Action</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {filteredAssignments.map((a) => (
                            <tr key={a.id}>
                              <td className="py-2.5 pr-3 font-semibold">{a.class_name}</td>
                              <td className="py-2.5 pr-3">
                                <span className="font-mono text-slate-500 mr-1.5">{a.subject_code}</span>
                                {a.subject_name}
                              </td>
                              <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{a.coefficient ?? 1}</td>
                              <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{a.student_count ?? 0}</td>
                              <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-amber-600">{a.draft_count ?? 0}</td>
                              <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-indigo-600">{a.submitted_count ?? 0}</td>
                              <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-emerald-600">{a.published_count ?? 0}</td>
                              <td className="py-2.5 pr-3 font-mono text-slate-500">{a.marks_deadline || 'Open'}</td>
                              <td className="py-2.5 text-right whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMarksClassId(String(a.class_id));
                                    setMarksSubjectId(String(a.subject_id));
                                    setTab('marks');
                                  }}
                                  className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                                >
                                  Enter Marks
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* Announcements & Events */}
                <div className="grid md:grid-cols-2 gap-6">
                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs">
                    <div className="flex items-center gap-2 font-display text-sm font-bold">
                      <Bell className="w-4 h-4" />
                      <span>School Announcements</span>
                    </div>
                    {data.announcements.length === 0 ? (
                      <p className="text-slate-500">No school announcements posted.</p>
                    ) : (
                      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.announcements.slice(0, 5).map((ann) => (
                          <li key={ann.id} className="py-2.5 space-y-0.5">
                            <p className="font-semibold">{lang === 'fr' && ann.title_fr ? ann.title_fr : ann.title_en}</p>
                            <p className="text-slate-600 dark:text-slate-400">
                              {lang === 'fr' && ann.body_fr ? ann.body_fr : ann.body_en}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>

                  <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs">
                    <div className="flex items-center gap-2 font-display text-sm font-bold">
                      <CalendarDays className="w-4 h-4" />
                      <span>Academic Calendar & Events</span>
                    </div>
                    {data.events.length === 0 ? (
                      <p className="text-slate-500">No upcoming events scheduled.</p>
                    ) : (
                      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.events.slice(0, 5).map((ev) => (
                          <li key={ev.id} className="py-2.5 flex items-start justify-between gap-3">
                            <div>
                              <p className="font-semibold">{lang === 'fr' && ev.title_fr ? ev.title_fr : ev.title_en}</p>
                              <p className="text-slate-500">{ev.location || ev.event_type}</p>
                            </div>
                            <span className="font-mono text-slate-500 whitespace-nowrap">{ev.start_date}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </section>
                </div>
              </div>
            )}

            {/* TAB 2: ASSIGNED CLASSES, ROSTERS, ATTENDANCE & DIGITAL REPORT CARDS */}
            {tab === 'classes' && data && (
              <div className="space-y-6">
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-bold">Assigned Class Rosters & Daily Attendance</h2>
                      <p className="text-xs text-slate-500">Only classes assigned to your account are accessible.</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <select
                        value={selectedClassRosterId}
                        onChange={(e) => setSelectedClassRosterId(e.target.value)}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-medium"
                      >
                        {data.classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.students.length} students)
                          </option>
                        ))}
                      </select>
                      <input
                        type="date"
                        value={attendanceDate}
                        onChange={(e) => setAttendanceDate(e.target.value)}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                      />
                    </div>
                  </div>

                  {!activeRosterClass || activeRosterClass.students.length === 0 ? (
                    <p className="text-xs text-slate-500">No active students enrolled in this assigned class.</p>
                  ) : (
                    <form onSubmit={handleSaveClassAttendance} className="space-y-4">
                      <div className="overflow-x-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <tr>
                              <th className="py-2 pr-3">Reg No</th>
                              <th className="py-2 pr-3">Student Name</th>
                              <th className="py-2 pr-3">Track</th>
                              <th className="py-2 pr-3">Attendance ({attendanceDate})</th>
                              <th className="py-2 text-right">Digital Report Card ({selectedTerm})</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {activeRosterClass.students.map((st) => {
                              const cardSummary = classReportCards.find((rc) => rc.studentId === st.id);
                              return (
                                <tr key={st.id}>
                                  <td className="py-2.5 pr-3 font-mono text-slate-500">{st.student_reg_no}</td>
                                  <td className="py-2.5 pr-3 font-semibold">{st.full_name}</td>
                                  <td className="py-2.5 pr-3 font-mono text-slate-500">
                                    {[st.trade_code, st.stream_code].filter(Boolean).join(' / ') || 'General'}
                                  </td>
                                  <td className="py-2.5 pr-3">
                                    <select
                                      value={attendanceDraft[st.id] || 'PRESENT'}
                                      onChange={(e) =>
                                        setAttendanceDraft((prev) => ({
                                          ...prev,
                                          [st.id]: e.target.value as 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED',
                                        }))
                                      }
                                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                    >
                                      <option value="PRESENT">PRESENT</option>
                                      <option value="ABSENT">ABSENT</option>
                                      <option value="LATE">LATE</option>
                                      <option value="EXCUSED">EXCUSED</option>
                                    </select>
                                  </td>
                                  <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                                    {cardSummary && cardSummary.subjectCount > 0 && (
                                      <span className="font-mono text-slate-500 mr-2">
                                        Avg {cardSummary.weightedAverage.toFixed(2)}/20 ({cardSummary.percentage}%)
                                      </span>
                                    )}
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          const rc = await apiJson<ReportCardResponse>(
                                            `/api/students/${st.id}/report-card?term=${encodeURIComponent(selectedTerm)}`
                                          );
                                          setReportCardView(rc);
                                        } catch (err) {
                                          setBannerError((err as Error).message);
                                        }
                                      }}
                                      className="underline font-semibold"
                                    >
                                      Preview
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => openReportCardPdf(st.id)}
                                      className="inline-flex items-center gap-1 underline font-semibold text-sky-700 dark:text-sky-400"
                                    >
                                      <Download className="w-3 h-3" /> PDF
                                    </button>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 text-xs font-semibold whitespace-nowrap"
                        >
                          <ClipboardCheck className="w-3.5 h-3.5" />
                          Save Class Attendance
                        </button>
                      </div>
                    </form>
                  )}
                </section>

                {reportCardView && (
                  <section className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                      <div>
                        <h3 className="font-display text-base font-bold">
                          Digital Report Card · {reportCardView.student.full_name} ({reportCardView.student.student_reg_no})
                        </h3>
                        <p className="font-mono text-slate-500">
                          {reportCardView.term} · Class: {reportCardView.student.class_name || 'N/A'}
                          {reportCardView.verificationCode ? ` · Verification Code: ${reportCardView.verificationCode}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-bold text-sm">
                          Weighted Average: {reportCardView.weightedAverage.toFixed(2)} / 20
                        </span>
                        <button
                          type="button"
                          onClick={() => openReportCardPdf(reportCardView.student.id)}
                          className="px-3 py-1.5 rounded bg-[#0F2942] text-white font-semibold whitespace-nowrap"
                        >
                          Download PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => setReportCardView(null)}
                          className="px-3 py-1.5 rounded border border-slate-300 dark:border-slate-700 font-semibold"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-left">
                        <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <tr>
                            <th className="py-2 pr-3">Subject</th>
                            <th className="py-2 pr-3 text-right">Coef</th>
                            <th className="py-2 pr-3 text-right">CA</th>
                            <th className="py-2 pr-3 text-right">Test</th>
                            <th className="py-2 pr-3 text-right">Asg</th>
                            <th className="py-2 pr-3 text-right">Prac</th>
                            <th className="py-2 pr-3 text-right">Exam</th>
                            <th className="py-2 pr-3 text-right">Total</th>
                            <th className="py-2 pr-3 text-right">%</th>
                            <th className="py-2 pr-3">Grade</th>
                            <th className="py-2">Remarks</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {reportCardView.subjects.map((sub) => (
                            <tr key={sub.subjectId}>
                              <td className="py-2 pr-3 font-semibold">{sub.subjectCode} — {sub.subjectName}</td>
                              <td className="py-2 pr-3 text-right font-mono tabular-nums">{sub.coefficient}</td>
                              <td className="py-2 pr-3 text-right font-mono tabular-nums">{sub.caScore.toFixed(1)}</td>
                              <td className="py-2 pr-3 text-right font-mono tabular-nums">{(sub.classTestScore ?? 0).toFixed(1)}</td>
                              <td className="py-2 pr-3 text-right font-mono tabular-nums">{(sub.assignmentScore ?? 0).toFixed(1)}</td>
                              <td className="py-2 pr-3 text-right font-mono tabular-nums">{sub.practicalScore.toFixed(1)}</td>
                              <td className="py-2 pr-3 text-right font-mono tabular-nums">{sub.examScore.toFixed(1)}</td>
                              <td className="py-2 pr-3 text-right font-mono font-bold tabular-nums">{sub.totalScore.toFixed(2)}</td>
                              <td className="py-2 pr-3 text-right font-mono tabular-nums">
                                {(sub.percentage ?? Number(((sub.totalScore / 20) * 100).toFixed(1))).toFixed(1)}%
                              </td>
                              <td className="py-2 pr-3 font-mono font-bold">{sub.gradeLetter}</td>
                              <td className="py-2 text-slate-500">{sub.remarks || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
              </div>
            )}

            {/* TAB 3: MARKS ENTRY & ASSESSMENT WORKSHEET */}
            {tab === 'marks' && (
              <div className="space-y-5">
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="font-display text-base font-bold">Student Marks Entry & Assessment Management</h2>
                      <p className="text-slate-500">
                        Record Continuous Assessment, Class Tests, Assignments, Practicals & Examination marks. Save as draft or submit for administration approval.
                      </p>
                    </div>
                  </div>

                  <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Assigned Class</label>
                      <select
                        value={marksClassId}
                        onChange={(e) => {
                          const nextCid = e.target.value;
                          setMarksClassId(nextCid);
                          const firstMatch = filteredAssignments.find((a) => String(a.class_id) === nextCid);
                          if (firstMatch) setMarksSubjectId(String(firstMatch.subject_id));
                        }}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">Select Assigned Class</option>
                        {assignedClassOptions.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Assigned Subject</label>
                      <select
                        value={marksSubjectId}
                        onChange={(e) => setMarksSubjectId(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">Select Subject</option>
                        {assignedSubjectOptions.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.code} — {s.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Assessment Type</label>
                      <select
                        value={assessmentType}
                        onChange={(e) => setAssessmentType(e.target.value as AssessmentType)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        {(Object.keys(ASSESSMENT_LABELS) as AssessmentType[]).map((k) => (
                          <option key={k} value={k}>
                            {lang === 'fr' ? ASSESSMENT_LABELS[k].fr : ASSESSMENT_LABELS[k].en}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Max Obtainable Marks</label>
                      <input
                        type="number"
                        min={1}
                        step="1"
                        value={maxObtainable}
                        onChange={(e) => setMaxObtainable(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Assessment Date</label>
                      <input
                        type="date"
                        value={assessmentDate}
                        onChange={(e) => setAssessmentDate(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                      />
                    </div>
                  </div>

                  {marksRows.length === 0 ? (
                    <p className="text-slate-500 py-4">
                      {marksBusy ? 'Loading class marks grid...' : 'Select an assigned class and subject with active students to enter marks.'}
                    </p>
                  ) : (
                    <>
                      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                        <table className="w-full text-left text-xs">
                          <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <tr>
                              <th className="py-2.5 px-3">Student</th>
                              <th className="py-2.5 px-2 text-right">CA /{maxObtainable}</th>
                              <th className="py-2.5 px-2 text-right">Class Test</th>
                              <th className="py-2.5 px-2 text-right">Assignment</th>
                              <th className="py-2.5 px-2 text-right">Practical</th>
                              <th className="py-2.5 px-2 text-right">Exam</th>
                              <th className="py-2.5 px-2 text-right">Total</th>
                              <th className="py-2.5 px-2 text-right">%</th>
                              <th className="py-2.5 px-2 text-center">Grade</th>
                              <th className="py-2.5 px-2">Teacher Comment</th>
                              <th className="py-2.5 px-3">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {marksRows.map((row) => {
                              const locked = ['APPROVED', 'PUBLISHED'].includes(row.submissionStatus);
                              return (
                                <tr key={row.studentId} className={locked ? 'bg-slate-50/60 dark:bg-slate-950/40' : ''}>
                                  <td className="py-2 px-3">
                                    <p className="font-semibold">{row.studentName}</p>
                                    <p className="font-mono text-[11px] text-slate-500">{row.studentRegNo}</p>
                                  </td>
                                  <td className="py-2 px-2">
                                    <input
                                      type="number"
                                      min={0}
                                      max={Number(maxObtainable || 20)}
                                      step="0.5"
                                      disabled={locked}
                                      value={row.caScore}
                                      onChange={(e) => updateMarkRow(row.studentId, { caScore: Number(e.target.value) })}
                                      className="w-16 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                                    />
                                  </td>
                                  <td className="py-2 px-2">
                                    <input
                                      type="number"
                                      min={0}
                                      max={Number(maxObtainable || 20)}
                                      step="0.5"
                                      disabled={locked}
                                      value={row.classTestScore}
                                      onChange={(e) => updateMarkRow(row.studentId, { classTestScore: Number(e.target.value) })}
                                      className="w-16 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                                    />
                                  </td>
                                  <td className="py-2 px-2">
                                    <input
                                      type="number"
                                      min={0}
                                      max={Number(maxObtainable || 20)}
                                      step="0.5"
                                      disabled={locked}
                                      value={row.assignmentScore}
                                      onChange={(e) => updateMarkRow(row.studentId, { assignmentScore: Number(e.target.value) })}
                                      className="w-16 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                                    />
                                  </td>
                                  <td className="py-2 px-2">
                                    <input
                                      type="number"
                                      min={0}
                                      max={Number(maxObtainable || 20)}
                                      step="0.5"
                                      disabled={locked}
                                      value={row.practicalScore}
                                      onChange={(e) => updateMarkRow(row.studentId, { practicalScore: Number(e.target.value) })}
                                      className="w-16 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                                    />
                                  </td>
                                  <td className="py-2 px-2">
                                    <input
                                      type="number"
                                      min={0}
                                      max={Number(maxObtainable || 20)}
                                      step="0.5"
                                      disabled={locked}
                                      value={row.examScore}
                                      onChange={(e) => updateMarkRow(row.studentId, { examScore: Number(e.target.value) })}
                                      className="w-16 px-2 py-1 text-right font-mono tabular-nums rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                                    />
                                  </td>
                                  <td className="py-2 px-2 text-right font-mono font-bold tabular-nums">
                                    {row.totalScore.toFixed(2)}/{row.maxScore}
                                  </td>
                                  <td className="py-2 px-2 text-right font-mono tabular-nums">{row.percentage.toFixed(1)}%</td>
                                  <td className="py-2 px-2 text-center font-mono font-bold">{row.gradeLetter || '—'}</td>
                                  <td className="py-2 px-2">
                                    <input
                                      type="text"
                                      disabled={locked}
                                      placeholder="Teacher remark..."
                                      value={row.remarks}
                                      onChange={(e) => updateMarkRow(row.studentId, { remarks: e.target.value })}
                                      className="w-40 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60"
                                    />
                                  </td>
                                  <td className="py-2 px-3">
                                    <span className={`font-mono font-semibold text-[11px] ${statusLabelColor(row.submissionStatus)}`}>
                                      {row.submissionStatus.replace(/_/g, ' ')}
                                    </span>
                                    {row.reviewNote && (
                                      <p className="text-[11px] text-rose-600 dark:text-rose-400 mt-0.5">{row.reviewNote}</p>
                                    )}
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                        <p className="text-slate-500">
                          Weights: CA {marksRows[0]?.weights.caWeight}% · Practical {marksRows[0]?.weights.pracWeight}% · Exam{' '}
                          {marksRows[0]?.weights.examWeight}%
                        </p>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={marksBusy}
                            onClick={() => saveMarksBatch(false)}
                            className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap disabled:opacity-60"
                          >
                            Save Draft Marks
                          </button>
                          <button
                            type="button"
                            disabled={marksBusy}
                            onClick={submitPendingDrafts}
                            className="px-4 py-2 rounded-lg border border-indigo-300 dark:border-indigo-700 text-indigo-700 dark:text-indigo-300 font-semibold hover:bg-indigo-50 dark:hover:bg-indigo-950/40 whitespace-nowrap disabled:opacity-60"
                          >
                            Submit Existing Drafts
                          </button>
                          <button
                            type="button"
                            disabled={marksBusy}
                            onClick={() => saveMarksBatch(true)}
                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold hover:opacity-95 whitespace-nowrap disabled:opacity-60"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Save & Submit to Admin
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </section>
              </div>
            )}

            {/* TAB 4: SUBMISSION HISTORY & AUDIT LOGS */}
            {tab === 'history' && data && (
              <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs">
                <h2 className="font-display text-base font-bold">Marks Submission History & Review Timeline</h2>
                {data.submissionLogs.length === 0 ? (
                  <p className="text-slate-500">No marks drafts or submissions recorded yet.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <tr>
                          <th className="py-2 pr-3">Timestamp</th>
                          <th className="py-2 pr-3">Class · Subject</th>
                          <th className="py-2 pr-3">Term</th>
                          <th className="py-2 pr-3">Action</th>
                          <th className="py-2 pr-3 text-right">Entries</th>
                          <th className="py-2 pr-3">Reviewed / Actor</th>
                          <th className="py-2">Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.submissionLogs.map((log) => (
                          <tr key={log.id}>
                            <td className="py-2 pr-3 font-mono text-slate-500">{log.created_at.slice(0, 16)}</td>
                            <td className="py-2 pr-3 font-semibold">
                              {log.class_name || '—'} · {log.subject_code ? `${log.subject_code} ` : ''}
                              {log.subject_name || '—'}
                            </td>
                            <td className="py-2 pr-3 font-mono">{log.term}</td>
                            <td className={`py-2 pr-3 font-mono font-semibold ${statusLabelColor(log.status_snapshot)}`}>
                              {log.action.replace(/_/g, ' ')}
                            </td>
                            <td className="py-2 pr-3 text-right font-mono tabular-nums">{log.entries_count}</td>
                            <td className="py-2 pr-3">{log.actor_name || 'System'}</td>
                            <td className="py-2 text-slate-600 dark:text-slate-400">{log.note || '—'}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>
            )}

            {/* TAB 5: TIMETABLE & MESSAGES */}
            {tab === 'messages' && data && (
              <div className="grid lg:grid-cols-2 gap-6 text-xs">
                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <div className="flex items-center gap-2 font-display text-base font-bold">
                    <Clock className="w-4 h-4" />
                    <span>My Teaching Timetable</span>
                  </div>
                  {data.timetable.length === 0 ? (
                    <p className="text-slate-500">No timetable periods scheduled for your account yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.timetable.map((slot) => (
                        <div key={slot.id} className="py-2.5 flex items-center justify-between gap-3">
                          <div>
                            <p className="font-semibold">
                              {dayNames[slot.day_of_week] || `Day ${slot.day_of_week}`} · {slot.class_name} — {slot.subject_name}
                            </p>
                            <p className="text-slate-500">{slot.room_label || 'Classroom TBD'}</p>
                          </div>
                          <span className="font-mono font-semibold">
                            {slot.start_time} – {slot.end_time}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <div className="flex items-center gap-2 font-display text-base font-bold">
                    <BookOpen className="w-4 h-4" />
                    <span>School Messages & Notifications</span>
                  </div>
                  <form onSubmit={handleSendMessage} className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                    <select
                      value={msgForm.recipientUserId}
                      onChange={(e) => setMsgForm({ ...msgForm, recipientUserId: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">School Administration (General Desk)</option>
                      {contacts.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.full_name} ({c.role.replace(/_/g, ' ')})
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      placeholder="Message Subject *"
                      value={msgForm.subject}
                      onChange={(e) => setMsgForm({ ...msgForm, subject: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <textarea
                      required
                      rows={3}
                      placeholder="Write your message to School Administration, colleagues, or parents..."
                      value={msgForm.body}
                      onChange={(e) => setMsgForm({ ...msgForm, body: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <button
                      type="submit"
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Send Message
                    </button>
                  </form>
                  <div className="space-y-2.5 max-h-72 overflow-y-auto">
                    {messages.length === 0 ? (
                      <p className="text-slate-500">No messages in inbox.</p>
                    ) : (
                      messages.map((m) => (
                        <div key={m.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
                          <div className="flex justify-between items-center gap-2">
                            <span className="font-semibold">{m.subject}</span>
                            <span className="font-mono text-[11px] text-slate-500">{m.created_at.slice(0, 16)}</span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-400">{m.body}</p>
                          <p className="text-[11px] text-slate-500">
                            From: {m.sender_name} {m.recipient_name ? `→ To: ${m.recipient_name}` : ''}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </section>
              </div>
            )}

            {/* TAB 6: ACCOUNT SECURITY */}
            {tab === 'security' && (
              <ChangePasswordCard
                lang={lang}
                onSuccess={(msg) => {
                  setBannerError('');
                  setBannerSuccess(msg);
                }}
                onError={(msg) => {
                  setBannerSuccess('');
                  setBannerError(msg);
                }}
              />
            )}
          </>
        )}
      </main>
    </div>
  );
}
