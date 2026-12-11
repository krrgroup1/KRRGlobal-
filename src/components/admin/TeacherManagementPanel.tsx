import { FormEvent, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCheck2,
  KeyRound,
  Plus,
  RotateCcw,
  UserPlus,
  Users,
} from 'lucide-react';
import { apiJson, fetchAuthenticatedBlob } from '../../api';
import { Lang } from '../../i18n';
import type {
  AcademicClass,
  AdminMarkEntryRow,
  Department,
  ManagedTeacher,
  MarksSubmissionLog,
  MarksSubmissionProgressItem,
  ReportCardResponse,
} from '../../types';

interface TeacherManagementPanelProps {
  lang: Lang;
  academicYears: Array<{ id: number; name: string; is_current?: number }>;
  classes: AcademicClass[];
  subjects: Array<{ id: number; name: string; code: string; coefficient: number }>;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

type SubView = 'directory' | 'marks_review' | 'report_cards';

export function TeacherManagementPanel({
  lang,
  academicYears,
  classes,
  subjects,
  onNotify,
}: TeacherManagementPanelProps) {
  const [subView, setSubView] = useState<SubView>('directory');
  const [teachers, setTeachers] = useState<ManagedTeacher[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);

  // Provision new teacher form
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [newTeacher, setNewTeacher] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    language: 'en',
    teacherIdNumber: '',
    departmentId: '',
    jobTitle: 'Subject Teacher',
    qualifications: '',
    specialization: '',
    employmentType: 'FULL_TIME',
  });
  const [initialPairs, setInitialPairs] = useState<
    Array<{ classId: string; subjectId: string; academicYearId: string; term: string; marksDeadline: string }>
  >([]);

  // Edit profile / Reset password / Reassign modal states
  const [editingTeacher, setEditingTeacher] = useState<ManagedTeacher | null>(null);
  const [editForm, setEditForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    teacherIdNumber: '',
    departmentId: '',
    jobTitle: '',
    qualifications: '',
    specialization: '',
    status: 'ACTIVE',
  });
  const [resetTarget, setResetTarget] = useState<ManagedTeacher | null>(null);
  const [resetPasswordVal, setResetPasswordVal] = useState('');
  const [assignTarget, setAssignTarget] = useState<ManagedTeacher | null>(null);
  const [assignRows, setAssignRows] = useState<
    Array<{ classId: string; subjectId: string; academicYearId: string; term: string; marksDeadline: string }>
  >([]);

  // Marks Submissions & Review state
  const [progress, setProgress] = useState<MarksSubmissionProgressItem[]>([]);
  const [entries, setEntries] = useState<AdminMarkEntryRow[]>([]);
  const [logs, setLogs] = useState<MarksSubmissionLog[]>([]);
  const [filterTeacherId, setFilterTeacherId] = useState('');
  const [filterClassId, setFilterClassId] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [filterTerm, setFilterTerm] = useState('');
  const [reviewNote, setReviewNote] = useState('');

  // Class Digital Report Cards view
  const [rcClassId, setRcClassId] = useState('');
  const [rcTerm, setRcTerm] = useState('Term 1');
  const [classCards, setClassCards] = useState<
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
  const [previewRc, setPreviewRc] = useState<ReportCardResponse | null>(null);

  const currentYearId = String(academicYears.find((y) => y.is_current)?.id || academicYears[0]?.id || '');

  async function loadAll() {
    setLoading(true);
    try {
      const [tRes, dRes] = await Promise.all([
        apiJson<{ teachers: ManagedTeacher[] }>('/api/school/teachers'),
        apiJson<{ departments: Department[] }>('/api/school/departments'),
      ]);
      setTeachers(tRes.teachers || []);
      setDepartments(dRes.departments || []);
      if (!rcClassId && classes.length > 0) {
        setRcClassId(String(classes[0].id));
      }
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function loadMarksSubmissions() {
    try {
      const qs = new URLSearchParams();
      if (filterTeacherId) qs.set('teacherUserId', filterTeacherId);
      if (filterClassId) qs.set('classId', filterClassId);
      if (filterStatus) qs.set('status', filterStatus);
      if (filterTerm) qs.set('term', filterTerm);
      const res = await apiJson<{
        progress: MarksSubmissionProgressItem[];
        entries: AdminMarkEntryRow[];
        logs: MarksSubmissionLog[];
      }>(`/api/school/marks-submissions?${qs.toString()}`);
      setProgress(res.progress || []);
      setEntries(res.entries || []);
      setLogs(res.logs || []);
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function loadClassReportCards(cid = rcClassId, tm = rcTerm) {
    if (!cid) return;
    try {
      const res = await apiJson<{ reportCards: typeof classCards }>(
        `/api/school/classes/${cid}/report-cards?term=${encodeURIComponent(tm)}`
      );
      setClassCards(res.reportCards || []);
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (subView === 'marks_review') {
      loadMarksSubmissions();
    } else if (subView === 'report_cards' && rcClassId) {
      loadClassReportCards();
    }
  }, [subView, filterTeacherId, filterClassId, filterStatus, filterTerm, rcClassId, rcTerm]);

  async function handleCreateTeacher(e: FormEvent) {
    e.preventDefault();
    try {
      const res = await apiJson<{ id: number; teacherIdNumber: string; assignedCount: number }>('/api/school/teachers', {
        method: 'POST',
        body: JSON.stringify({
          ...newTeacher,
          departmentId: newTeacher.departmentId ? Number(newTeacher.departmentId) : undefined,
          assignments: initialPairs
            .filter((p) => p.classId && p.subjectId && p.academicYearId)
            .map((p) => ({
              classId: Number(p.classId),
              subjectId: Number(p.subjectId),
              academicYearId: Number(p.academicYearId),
              term: p.term || 'ALL',
              marksDeadline: p.marksDeadline || '',
            })),
        }),
      });
      onNotify(
        'success',
        `Teacher provisioned (${res.teacherIdNumber}) with ${res.assignedCount} initial class-subject assignment(s).`
      );
      setShowCreateForm(false);
      setNewTeacher({
        fullName: '',
        email: '',
        phone: '',
        password: '',
        language: 'en',
        teacherIdNumber: '',
        departmentId: '',
        jobTitle: 'Subject Teacher',
        qualifications: '',
        specialization: '',
        employmentType: 'FULL_TIME',
      });
      setInitialPairs([]);
      await loadAll();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function handleSaveTeacherEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingTeacher) return;
    try {
      await apiJson(`/api/school/teachers/${editingTeacher.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          ...editForm,
          departmentId: editForm.departmentId ? Number(editForm.departmentId) : null,
        }),
      });
      onNotify('success', `Teacher profile updated for ${editForm.fullName}.`);
      setEditingTeacher(null);
      await loadAll();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function handleQuickStatus(teacher: ManagedTeacher, status: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE') {
    try {
      await apiJson(`/api/school/teachers/${teacher.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      onNotify('success', `${teacher.full_name} account marked ${status}.`);
      await loadAll();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    if (!resetTarget) return;
    try {
      await apiJson(`/api/school/teachers/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ newPassword: resetPasswordVal }),
      });
      onNotify('success', `Password reset securely for ${resetTarget.full_name}. All previous sessions invalidated.`);
      setResetTarget(null);
      setResetPasswordVal('');
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function handleSaveAssignments(e: FormEvent) {
    e.preventDefault();
    if (!assignTarget) return;
    try {
      const valid = assignRows.filter((r) => r.classId && r.subjectId && r.academicYearId);
      const res = await apiJson<{ saved: number }>(`/api/school/teachers/${assignTarget.id}/assignments`, {
        method: 'PUT',
        body: JSON.stringify({
          replaceAll: true,
          assignments: valid.map((r) => ({
            classId: Number(r.classId),
            subjectId: Number(r.subjectId),
            academicYearId: Number(r.academicYearId),
            term: r.term || 'ALL',
            marksDeadline: r.marksDeadline || '',
          })),
        }),
      });
      onNotify('success', `Updated ${res.saved} class-subject assignment(s) for ${assignTarget.full_name}.`);
      setAssignTarget(null);
      await loadAll();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function handleReviewBatch(
    action: 'APPROVE' | 'RETURN_FOR_CORRECTION' | 'PUBLISH',
    scope: { resultIds?: number[]; classId?: number; subjectId?: number; academicYearId?: number; term?: string }
  ) {
    try {
      const res = await apiJson<{ updated: number; status: string }>('/api/school/marks-submissions/review', {
        method: 'POST',
        body: JSON.stringify({
          action,
          ...scope,
          note: reviewNote,
        }),
      });
      onNotify('success', `Updated ${res.updated} student mark record(s) to ${res.status}.`);
      if (action === 'RETURN_FOR_CORRECTION') setReviewNote('');
      await loadMarksSubmissions();
      await loadAll();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function downloadPdf(url: string) {
    try {
      const { blobUrl } = await fetchAuthenticatedBlob(url);
      window.open(blobUrl, '_blank', 'noopener');
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  return (
    <div className="space-y-6 text-xs">
      {/* Header & Sub-Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl font-bold tracking-tight">
            {lang === 'fr' ? 'Gestion des Enseignants & Notes' : 'Teacher Management, Marks Review & Report Cards'}
          </h2>
          <p className="text-slate-500 mt-0.5">
            Provision school teachers, assign classes/subjects/terms, audit marks submissions, and publish official digital report cards.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSubView('directory')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold border whitespace-nowrap ${
              subView === 'directory'
                ? 'bg-[#0F2942] text-white border-[#0F2942] dark:bg-amber-600 dark:border-amber-600'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
            }`}
          >
            <Users className="w-3.5 h-3.5" />
            Teachers & Allocations
          </button>
          <button
            type="button"
            onClick={() => setSubView('marks_review')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold border whitespace-nowrap ${
              subView === 'marks_review'
                ? 'bg-[#0F2942] text-white border-[#0F2942] dark:bg-amber-600 dark:border-amber-600'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
            }`}
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            Marks Progress & Approval
          </button>
          <button
            type="button"
            onClick={() => setSubView('report_cards')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-semibold border whitespace-nowrap ${
              subView === 'report_cards'
                ? 'bg-[#0F2942] text-white border-[#0F2942] dark:bg-amber-600 dark:border-amber-600'
                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
            }`}
          >
            <Download className="w-3.5 h-3.5" />
            Digital Report Cards
          </button>
        </div>
      </div>

      {/* SUBVIEW 1: TEACHER PROVISIONING & DIRECTORY */}
      {subView === 'directory' && (
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <p className="text-slate-500">
              Teachers belong strictly to this school tenant and cannot self-register. Accounts respect your plan&apos;s staff quota.
            </p>
            <button
              type="button"
              onClick={() => {
                setShowCreateForm(!showCreateForm);
                if (!showCreateForm && initialPairs.length === 0 && classes.length > 0 && subjects.length > 0) {
                  setInitialPairs([
                    {
                      classId: String(classes[0].id),
                      subjectId: String(subjects[0].id),
                      academicYearId: currentYearId,
                      term: 'ALL',
                      marksDeadline: '',
                    },
                  ]);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold whitespace-nowrap"
            >
              <UserPlus className="w-3.5 h-3.5" />
              {showCreateForm ? 'Close Form' : 'Provision New Teacher'}
            </button>
          </div>

          {showCreateForm && (
            <form
              onSubmit={handleCreateTeacher}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-4"
            >
              <h3 className="font-display text-base font-bold">Provision School Teacher Account</h3>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  required
                  placeholder="Full Name *"
                  value={newTeacher.fullName}
                  onChange={(e) => setNewTeacher({ ...newTeacher, fullName: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  required
                  type="email"
                  placeholder="Login Email *"
                  value={newTeacher.email}
                  onChange={(e) => setNewTeacher({ ...newTeacher, email: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Phone Number"
                  value={newTeacher.phone}
                  onChange={(e) => setNewTeacher({ ...newTeacher, phone: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  required
                  type="password"
                  minLength={8}
                  placeholder="Initial Password (min 8 chars) *"
                  value={newTeacher.password}
                  onChange={(e) => setNewTeacher({ ...newTeacher, password: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Teacher ID (auto-generated if blank)"
                  value={newTeacher.teacherIdNumber}
                  onChange={(e) => setNewTeacher({ ...newTeacher, teacherIdNumber: e.target.value })}
                  className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <select
                  value={newTeacher.departmentId}
                  onChange={(e) => setNewTeacher({ ...newTeacher, departmentId: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Department (Optional)</option>
                  {departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name_en}
                    </option>
                  ))}
                </select>
                <input
                  placeholder="Subject Specialization"
                  value={newTeacher.specialization}
                  onChange={(e) => setNewTeacher({ ...newTeacher, specialization: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Qualifications (e.g. DIPET II)"
                  value={newTeacher.qualifications}
                  onChange={(e) => setNewTeacher({ ...newTeacher, qualifications: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              {/* Initial Class & Subject Assignments */}
              <div className="space-y-2 border-t border-slate-200 dark:border-slate-800 pt-3">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Initial Class & Subject Allocations</span>
                  <button
                    type="button"
                    onClick={() =>
                      setInitialPairs((prev) => [
                        ...prev,
                        {
                          classId: String(classes[0]?.id || ''),
                          subjectId: String(subjects[0]?.id || ''),
                          academicYearId: currentYearId,
                          term: 'ALL',
                          marksDeadline: '',
                        },
                      ])
                    }
                    className="inline-flex items-center gap-1 underline font-semibold"
                  >
                    <Plus className="w-3 h-3" /> Add Allocation
                  </button>
                </div>
                {initialPairs.map((pair, idx) => (
                  <div key={idx} className="grid sm:grid-cols-6 gap-2 items-center">
                    <select
                      value={pair.academicYearId}
                      onChange={(e) =>
                        setInitialPairs((prev) => prev.map((p, i) => (i === idx ? { ...p, academicYearId: e.target.value } : p)))
                      }
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {academicYears.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={pair.classId}
                      onChange={(e) =>
                        setInitialPairs((prev) => prev.map((p, i) => (i === idx ? { ...p, classId: e.target.value } : p)))
                      }
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={pair.subjectId}
                      onChange={(e) =>
                        setInitialPairs((prev) => prev.map((p, i) => (i === idx ? { ...p, subjectId: e.target.value } : p)))
                      }
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={pair.term}
                      onChange={(e) =>
                        setInitialPairs((prev) => prev.map((p, i) => (i === idx ? { ...p, term: e.target.value } : p)))
                      }
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="ALL">All Terms</option>
                      <option value="Term 1">Term 1</option>
                      <option value="Term 2">Term 2</option>
                      <option value="Term 3">Term 3</option>
                    </select>
                    <input
                      type="date"
                      value={pair.marksDeadline}
                      onChange={(e) =>
                        setInitialPairs((prev) => prev.map((p, i) => (i === idx ? { ...p, marksDeadline: e.target.value } : p)))
                      }
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setInitialPairs((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-600 underline text-left"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold whitespace-nowrap"
                >
                  Create Teacher Account & Save Allocations
                </button>
              </div>
            </form>
          )}

          {/* Teacher Directory Table */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h3 className="font-display text-base font-bold">School Teacher Directory & Workloads</h3>
            {loading ? (
              <p className="text-slate-500">Loading teachers...</p>
            ) : teachers.length === 0 ? (
              <p className="text-slate-500">No teachers provisioned in this school yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Teacher ID</th>
                      <th className="py-2 pr-3">Teacher</th>
                      <th className="py-2 pr-3">Classes & Subjects</th>
                      <th className="py-2 pr-3 text-right">Workload</th>
                      <th className="py-2 pr-3 text-right">Marks Progress</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Admin Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {teachers.map((tc) => {
                      const statusText = tc.is_active ? tc.employment_status || 'ACTIVE' : tc.employment_status || 'SUSPENDED';
                      return (
                        <tr key={tc.id}>
                          <td className="py-2.5 pr-3 font-mono font-semibold text-slate-600 dark:text-slate-300">
                            {tc.teacher_id_number || `TCH-${tc.id}`}
                          </td>
                          <td className="py-2.5 pr-3">
                            <p className="font-semibold">{tc.full_name}</p>
                            <p className="font-mono text-[11px] text-slate-500">{tc.email}</p>
                            {tc.specialization && <p className="text-[11px] text-slate-500">{tc.specialization}</p>}
                          </td>
                          <td className="py-2.5 pr-3 max-w-xs">
                            {tc.assignments.length === 0 ? (
                              <span className="text-slate-400">No classes assigned</span>
                            ) : (
                              <div className="space-y-0.5">
                                {tc.assignments.slice(0, 3).map((a) => (
                                  <p key={a.id} className="truncate">
                                    <strong>{a.class_name}</strong> · {a.subject_code || a.subject_name} ({a.term || 'ALL'})
                                  </p>
                                ))}
                                {tc.assignments.length > 3 && (
                                  <p className="text-[11px] text-slate-500">+{tc.assignments.length - 3} more allocations</p>
                                )}
                              </div>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                            {tc.workload.assignedClasses} cls · {tc.workload.assignedSubjects} subj
                          </td>
                          <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                            <span className="text-amber-600">{tc.workload.draftCount}D</span>
                            {' / '}
                            <span className="text-indigo-600">{tc.workload.submittedCount}S</span>
                            {' / '}
                            <span className="text-emerald-600">{tc.workload.publishedCount}P</span>
                          </td>
                          <td className="py-2.5 pr-3 font-mono font-semibold">
                            <span className={tc.is_active ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600'}>
                              {statusText}
                            </span>
                          </td>
                          <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingTeacher(tc);
                                setEditForm({
                                  fullName: tc.full_name,
                                  email: tc.email,
                                  phone: tc.phone || '',
                                  teacherIdNumber: tc.teacher_id_number || '',
                                  departmentId: tc.department_id ? String(tc.department_id) : '',
                                  jobTitle: tc.job_title || '',
                                  qualifications: tc.qualifications || '',
                                  specialization: tc.specialization || '',
                                  status: tc.is_active ? tc.employment_status || 'ACTIVE' : 'SUSPENDED',
                                });
                              }}
                              className="underline font-semibold"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAssignTarget(tc);
                                setAssignRows(
                                  tc.assignments.length > 0
                                    ? tc.assignments.map((a) => ({
                                        classId: String(a.class_id),
                                        subjectId: String(a.subject_id),
                                        academicYearId: String(a.academic_year_id),
                                        term: a.term || 'ALL',
                                        marksDeadline: a.marks_deadline || '',
                                      }))
                                    : [
                                        {
                                          classId: String(classes[0]?.id || ''),
                                          subjectId: String(subjects[0]?.id || ''),
                                          academicYearId: currentYearId,
                                          term: 'ALL',
                                          marksDeadline: '',
                                        },
                                      ]
                                );
                              }}
                              className="underline font-semibold text-sky-700 dark:text-sky-400"
                            >
                              Assign
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setResetTarget(tc);
                                setResetPasswordVal('');
                              }}
                              className="underline font-semibold text-amber-700 dark:text-amber-400"
                            >
                              Reset PW
                            </button>
                            {tc.is_active ? (
                              <button
                                type="button"
                                onClick={() => handleQuickStatus(tc, 'SUSPENDED')}
                                className="underline font-semibold text-rose-600"
                              >
                                Suspend
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleQuickStatus(tc, 'ACTIVE')}
                                className="underline font-semibold text-emerald-700"
                              >
                                Activate
                              </button>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Edit Teacher Panel */}
          {editingTeacher && (
            <form
              onSubmit={handleSaveTeacherEdit}
              className="rounded-xl border border-sky-300 dark:border-sky-800 bg-white dark:bg-slate-900 p-5 space-y-3"
            >
              <div className="flex justify-between items-center">
                <h3 className="font-display text-base font-bold">Edit Teacher · {editingTeacher.full_name}</h3>
                <button type="button" onClick={() => setEditingTeacher(null)} className="underline font-semibold">
                  Cancel
                </button>
              </div>
              <div className="grid sm:grid-cols-3 gap-3">
                <input
                  required
                  placeholder="Full Name"
                  value={editForm.fullName}
                  onChange={(e) => setEditForm({ ...editForm, fullName: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  required
                  type="email"
                  placeholder="Email"
                  value={editForm.email}
                  onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  required
                  placeholder="Teacher ID Number"
                  value={editForm.teacherIdNumber}
                  onChange={(e) => setEditForm({ ...editForm, teacherIdNumber: e.target.value })}
                  className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Phone"
                  value={editForm.phone}
                  onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Specialization"
                  value={editForm.specialization}
                  onChange={(e) => setEditForm({ ...editForm, specialization: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <select
                  value={editForm.status}
                  onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="ACTIVE">ACTIVE</option>
                  <option value="SUSPENDED">SUSPENDED</option>
                  <option value="INACTIVE">INACTIVE</option>
                  <option value="ON_LEAVE">ON_LEAVE</option>
                </select>
              </div>
              <div className="flex justify-end">
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold">
                  Save Teacher Changes
                </button>
              </div>
            </form>
          )}

          {/* Secure Password Reset Panel */}
          {resetTarget && (
            <form
              onSubmit={handleResetPassword}
              className="rounded-xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-slate-900 p-5 space-y-3"
            >
              <div className="flex justify-between items-center">
                <div className="flex items-center gap-2 font-display text-base font-bold">
                  <KeyRound className="w-4 h-4" />
                  <span>Reset Password · {resetTarget.full_name}</span>
                </div>
                <button type="button" onClick={() => setResetTarget(null)} className="underline font-semibold">
                  Cancel
                </button>
              </div>
              <p className="text-slate-500">
                Setting a new password immediately revokes any active login sessions for this teacher.
              </p>
              <div className="flex flex-wrap gap-3">
                <input
                  required
                  type="password"
                  minLength={8}
                  placeholder="New Password (min 8 characters)"
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  className="flex-1 min-w-[220px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold">
                  Confirm Password Reset
                </button>
              </div>
            </form>
          )}

          {/* Reassign Classes & Subjects Panel */}
          {assignTarget && (
            <form
              onSubmit={handleSaveAssignments}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3"
            >
              <div className="flex justify-between items-center">
                <h3 className="font-display text-base font-bold">
                  Assign / Reassign Classes & Subjects · {assignTarget.full_name}
                </h3>
                <button type="button" onClick={() => setAssignTarget(null)} className="underline font-semibold">
                  Cancel
                </button>
              </div>
              <div className="space-y-2">
                {assignRows.map((row, idx) => (
                  <div key={idx} className="grid sm:grid-cols-6 gap-2 items-center">
                    <select
                      value={row.academicYearId}
                      onChange={(e) =>
                        setAssignRows((prev) => prev.map((r, i) => (i === idx ? { ...r, academicYearId: e.target.value } : r)))
                      }
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {academicYears.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={row.classId}
                      onChange={(e) =>
                        setAssignRows((prev) => prev.map((r, i) => (i === idx ? { ...r, classId: e.target.value } : r)))
                      }
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={row.subjectId}
                      onChange={(e) =>
                        setAssignRows((prev) => prev.map((r, i) => (i === idx ? { ...r, subjectId: e.target.value } : r)))
                      }
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.code} — {s.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={row.term}
                      onChange={(e) =>
                        setAssignRows((prev) => prev.map((r, i) => (i === idx ? { ...r, term: e.target.value } : r)))
                      }
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="ALL">All Terms</option>
                      <option value="Term 1">Term 1</option>
                      <option value="Term 2">Term 2</option>
                      <option value="Term 3">Term 3</option>
                    </select>
                    <input
                      type="date"
                      value={row.marksDeadline}
                      onChange={(e) =>
                        setAssignRows((prev) => prev.map((r, i) => (i === idx ? { ...r, marksDeadline: e.target.value } : r)))
                      }
                      className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    />
                    <button
                      type="button"
                      onClick={() => setAssignRows((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-600 underline text-left"
                    >
                      Remove
                    </button>
                  </div>
                ))}
              </div>
              <div className="flex justify-between items-center pt-2">
                <button
                  type="button"
                  onClick={() =>
                    setAssignRows((prev) => [
                      ...prev,
                      {
                        classId: String(classes[0]?.id || ''),
                        subjectId: String(subjects[0]?.id || ''),
                        academicYearId: currentYearId,
                        term: 'ALL',
                        marksDeadline: '',
                      },
                    ])
                  }
                  className="inline-flex items-center gap-1 underline font-semibold"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Class/Subject Row
                </button>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold">
                  Save Allocations
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* SUBVIEW 2: MARKS SUBMISSION PROGRESS & APPROVAL */}
      {subView === 'marks_review' && (
        <div className="space-y-6">
          {/* Submission Progress Tracker */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h3 className="font-display text-base font-bold">Teacher Marks Submission Progress by Class & Subject</h3>
            {progress.length === 0 ? (
              <p className="text-slate-500">No teacher assignments configured yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Teacher</th>
                      <th className="py-2 pr-3">Class · Subject</th>
                      <th className="py-2 pr-3">Deadline</th>
                      <th className="py-2 pr-3 text-right">Enrolled</th>
                      <th className="py-2 pr-3 text-right">Submitted</th>
                      <th className="py-2 pr-3 text-right">Approved</th>
                      <th className="py-2 pr-3 text-right">Published</th>
                      <th className="py-2 text-right">Batch Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {progress.map((p, idx) => (
                      <tr key={idx}>
                        <td className="py-2.5 pr-3">
                          <span className="font-semibold">{p.teacher_name}</span>
                          {p.teacher_id_number && <span className="ml-1.5 font-mono text-[11px] text-slate-500">({p.teacher_id_number})</span>}
                        </td>
                        <td className="py-2.5 pr-3">
                          <strong>{p.class_name}</strong> · {p.subject_code} {p.subject_name}
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-slate-500">{p.marks_deadline || 'Open'}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{p.class_students}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-indigo-600">{p.submitted_count}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-sky-600">{p.approved_count}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-emerald-600">{p.published_count}</td>
                        <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() =>
                              handleReviewBatch('APPROVE', {
                                classId: p.class_id,
                                subjectId: p.subject_id,
                                academicYearId: p.academic_year_id,
                                term: filterTerm || 'Term 1',
                              })
                            }
                            className="underline font-semibold text-sky-700 dark:text-sky-400"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleReviewBatch('PUBLISH', {
                                classId: p.class_id,
                                subjectId: p.subject_id,
                                academicYearId: p.academic_year_id,
                                term: filterTerm || 'Term 1',
                              })
                            }
                            className="underline font-semibold text-emerald-700 dark:text-emerald-400"
                          >
                            Publish
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Individual Marks Entries & Correction Note */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-base font-bold">Submitted & Draft Marks Audit Queue</h3>
              <div className="flex flex-wrap gap-2">
                <select
                  value={filterTeacherId}
                  onChange={(e) => setFilterTeacherId(e.target.value)}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">All Teachers</option>
                  {teachers.map((tc) => (
                    <option key={tc.id} value={tc.id}>
                      {tc.full_name}
                    </option>
                  ))}
                </select>
                <select
                  value={filterClassId}
                  onChange={(e) => setFilterClassId(e.target.value)}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">All Classes</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={filterTerm}
                  onChange={(e) => setFilterTerm(e.target.value)}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">All Terms</option>
                  <option value="Term 1">Term 1</option>
                  <option value="Term 2">Term 2</option>
                  <option value="Term 3">Term 3</option>
                </select>
                <select
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">All Statuses</option>
                  <option value="SUBMITTED">SUBMITTED</option>
                  <option value="DRAFT">DRAFT</option>
                  <option value="APPROVED">APPROVED</option>
                  <option value="RETURNED_FOR_CORRECTION">RETURNED FOR CORRECTION</option>
                  <option value="PUBLISHED">PUBLISHED</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                placeholder="Correction note or approval comment (required if returning marks to teacher)..."
                value={reviewNote}
                onChange={(e) => setReviewNote(e.target.value)}
                className="flex-1 min-w-[260px] px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>

            {entries.length === 0 ? (
              <p className="text-slate-500">No marks entries match the selected filters.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Student</th>
                      <th className="py-2 pr-3">Class · Subject · Term</th>
                      <th className="py-2 pr-3 text-right">CA / Test / Asg / Prac / Exam</th>
                      <th className="py-2 pr-3 text-right">Total</th>
                      <th className="py-2 pr-3 text-right">%</th>
                      <th className="py-2 pr-3">Status</th>
                      <th className="py-2 text-right">Review</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {entries.map((row) => (
                      <tr key={row.id}>
                        <td className="py-2 pr-3">
                          <p className="font-semibold">{row.student_name}</p>
                          <p className="font-mono text-[11px] text-slate-500">{row.student_reg_no}</p>
                        </td>
                        <td className="py-2 pr-3">
                          <p className="font-semibold">
                            {row.class_name} · {row.subject_code}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {row.term} · By {row.teacher_name || 'Staff'}
                          </p>
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">
                          {row.ca_score.toFixed(1)} / {row.class_test_score.toFixed(1)} / {row.assignment_score.toFixed(1)} /{' '}
                          {row.practical_score.toFixed(1)} / {row.exam_score.toFixed(1)}
                        </td>
                        <td className="py-2 pr-3 text-right font-mono font-bold tabular-nums">
                          {row.total_score.toFixed(2)}/{row.max_score} ({row.grade_letter})
                        </td>
                        <td className="py-2 pr-3 text-right font-mono tabular-nums">{Number(row.percentage || 0).toFixed(1)}%</td>
                        <td className="py-2 pr-3 font-mono font-semibold">{row.submission_status.replace(/_/g, ' ')}</td>
                        <td className="py-2 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => handleReviewBatch('APPROVE', { resultIds: [row.id] })}
                            className="inline-flex items-center gap-0.5 underline font-semibold text-sky-700 dark:text-sky-400"
                          >
                            <CheckCircle2 className="w-3 h-3" /> Approve
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReviewBatch('RETURN_FOR_CORRECTION', { resultIds: [row.id] })}
                            className="inline-flex items-center gap-0.5 underline font-semibold text-rose-600"
                          >
                            <RotateCcw className="w-3 h-3" /> Return
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReviewBatch('PUBLISH', { resultIds: [row.id] })}
                            className="underline font-semibold text-emerald-700 dark:text-emerald-400"
                          >
                            Publish
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Submission Log */}
          {logs.length > 0 && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
              <h3 className="font-display text-sm font-bold">Recent Marks Submission & Review Activity</h3>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
                {logs.slice(0, 15).map((l) => (
                  <div key={l.id} className="py-2 flex flex-wrap justify-between gap-2">
                    <span>
                      <strong>{l.action.replace(/_/g, ' ')}</strong> · {l.class_name || ''} {l.subject_name || ''} ({l.term}) ·{' '}
                      {l.entries_count} entries {l.note ? `— ${l.note}` : ''}
                    </span>
                    <span className="font-mono text-slate-500">
                      {l.actor_name} · {l.created_at.slice(0, 16)}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* SUBVIEW 3: CLASS DIGITAL REPORT CARDS */}
      {subView === 'report_cards' && (
        <div className="space-y-5">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold">Class Digital Report Cards & Merit Summary</h3>
                <p className="text-slate-500">Generate, preview, and download official QR-verified Digital Report Cards from live confirmed marks.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <select
                  value={rcClassId}
                  onChange={(e) => setRcClassId(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={rcTerm}
                  onChange={(e) => setRcTerm(e.target.value)}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="Term 1">Term 1</option>
                  <option value="Term 2">Term 2</option>
                  <option value="Term 3">Term 3</option>
                </select>
              </div>
            </div>

            {classCards.length === 0 ? (
              <p className="text-slate-500">No enrolled students or marks found for this class and term.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Rank</th>
                      <th className="py-2 pr-3">Reg No</th>
                      <th className="py-2 pr-3">Student</th>
                      <th className="py-2 pr-3 text-right">Subjects Graded</th>
                      <th className="py-2 pr-3 text-right">Published</th>
                      <th className="py-2 pr-3 text-right">Weighted Avg</th>
                      <th className="py-2 pr-3">Verification Code</th>
                      <th className="py-2 text-right">Report Card</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {classCards.map((c) => (
                      <tr key={c.studentId}>
                        <td className="py-2.5 pr-3 font-mono font-bold">{c.rank ?? '—'}</td>
                        <td className="py-2.5 pr-3 font-mono text-slate-500">{c.studentRegNo}</td>
                        <td className="py-2.5 pr-3 font-semibold">{c.studentName}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{c.subjectCount}</td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-emerald-700">{c.publishedCount}</td>
                        <td className="py-2.5 pr-3 text-right font-mono font-bold tabular-nums">
                          {c.weightedAverage.toFixed(2)}/20 ({c.percentage.toFixed(1)}%)
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-slate-500">{c.verificationCode || 'Generated on issue'}</td>
                        <td className="py-2.5 text-right space-x-2 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const rc = await apiJson<ReportCardResponse>(
                                  `/api/students/${c.studentId}/report-card?term=${encodeURIComponent(rcTerm)}`
                                );
                                setPreviewRc(rc);
                                await loadClassReportCards();
                              } catch (err) {
                                onNotify('error', (err as Error).message);
                              }
                            }}
                            className="underline font-semibold"
                          >
                            Generate / View
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              downloadPdf(`/api/students/${c.studentId}/report-card?term=${encodeURIComponent(rcTerm)}&format=pdf`)
                            }
                            className="underline font-semibold text-sky-700 dark:text-sky-400"
                          >
                            PDF
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {previewRc && (
            <section className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="font-display text-base font-bold">
                    Official Digital Report Card · {previewRc.student.full_name} ({previewRc.student.student_reg_no})
                  </h3>
                  <p className="font-mono text-slate-500">
                    {previewRc.term} · {previewRc.student.class_name || 'Unassigned'} · Verification Code:{' '}
                    {previewRc.verificationCode || '—'}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono font-bold text-sm">
                    Average: {previewRc.weightedAverage.toFixed(2)} / 20
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      downloadPdf(
                        `/api/students/${previewRc.student.id}/report-card?term=${encodeURIComponent(previewRc.term)}&format=pdf`
                      )
                    }
                    className="px-3 py-1.5 rounded bg-[#0F2942] text-white font-semibold"
                  >
                    Download Official PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewRc(null)}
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
                    {previewRc.subjects.map((sub) => (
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
    </div>
  );
}
