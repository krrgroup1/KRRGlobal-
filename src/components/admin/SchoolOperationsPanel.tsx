import { FormEvent, useEffect, useState } from 'react';
import {
  Award,
  BookOpen,
  Briefcase,
  Bus,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  MessageSquare,
  ShieldAlert,
  ToggleLeft,
  Trash2,
} from 'lucide-react';
import { apiJson } from '../../api';
import type { Lang } from '../../i18n';
import type {
  AcademicClass,
  AttendanceRecord,
  BoardingAllocation,
  ClassRankingEntry,
  Department,
  DisciplinaryRecord,
  LeaveRequestRecord,
  LibraryBook,
  LibraryLoan,
  PortalMessage,
  SchoolEvent,
  SchoolModuleSettings,
  SchoolResource,
  StaffProfile,
  Student,
  TimetableSlot,
  TransportAllocation,
  TransportRoute,
} from '../../types';

interface SchoolOperationsPanelProps {
  section: 'operations' | 'hr_staff' | 'messaging' | 'modules_resources';
  lang: Lang;
  canAdmin: boolean;
  canAcademics: boolean;
  students: Student[];
  classes: AcademicClass[];
  subjects: Array<{ id: number; name: string; code: string }>;
  staffList: StaffProfile[];
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onRefreshStaff?: () => Promise<void>;
}

const DAYS = [
  { val: 1, label: 'Monday' },
  { val: 2, label: 'Tuesday' },
  { val: 3, label: 'Wednesday' },
  { val: 4, label: 'Thursday' },
  { val: 5, label: 'Friday' },
  { val: 6, label: 'Saturday' },
];

export function SchoolOperationsPanel({
  section,
  canAdmin,
  canAcademics,
  students = [],
  classes = [],
  subjects = [],
  staffList = [],
  onNotify,
  onRefreshStaff,
}: SchoolOperationsPanelProps) {
  // Attendance & Operations state
  const [attClassId, setAttClassId] = useState(classes[0] ? String(classes[0].id) : '');
  const [attDate, setAttDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [attStatuses, setAttStatuses] = useState<Record<number, 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED'>>({});
  const [attRecords, setAttRecords] = useState<AttendanceRecord[]>([]);
  const [timetable, setTimetable] = useState<TimetableSlot[]>([]);
  const [ttForm, setTtForm] = useState({ classId: '', subjectId: '', teacherUserId: '', dayOfWeek: '1', startTime: '08:00', endTime: '09:00', roomLabel: '' });
  const [events, setEvents] = useState<SchoolEvent[]>([]);
  const [evForm, setEvForm] = useState({ titleEn: '', titleFr: '', eventType: 'ACADEMIC', startDate: '', location: '', description: '' });
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestRecord[]>([]);
  const [discipline, setDiscipline] = useState<DisciplinaryRecord[]>([]);
  const [discForm, setDiscForm] = useState({ studentId: '', incidentDate: new Date().toISOString().slice(0, 10), category: 'CONDUCT', severity: 'LOW', description: '', actionTaken: '' });
  const [rankClassId, setRankClassId] = useState(classes[0] ? String(classes[0].id) : '');
  const [rankTerm, setRankTerm] = useState('Term 1');
  const [rankings, setRankings] = useState<ClassRankingEntry[]>([]);

  // HR & Departments state
  const [departments, setDepartments] = useState<Department[]>([]);
  const [deptForm, setDeptForm] = useState({ code: '', nameEn: '', nameFr: '', headUserId: '' });
  const [staffProfileForm, setStaffProfileForm] = useState({ userId: '', departmentId: '', staffCode: '', jobTitle: '', employmentType: 'FULL_TIME', employmentStatus: 'ACTIVE', hireDate: '' });
  const [staffAtt, setStaffAtt] = useState<Array<Record<string, unknown>>>([]);
  const [staffAttForm, setStaffAttForm] = useState({ userId: '', attendanceDate: new Date().toISOString().slice(0, 10), status: 'PRESENT', note: '' });

  // Messaging & Announcements state
  const [messages, setMessages] = useState<PortalMessage[]>([]);
  const [contacts, setContacts] = useState<Array<{ id: number; full_name: string; role: string }>>([]);
  const [msgForm, setMsgForm] = useState({ recipientUserId: '', studentId: '', subject: '', body: '' });
  const [announcements, setAnnouncements] = useState<Array<{ id: number; title: string; body: string; created_at: string }>>([]);
  const [annForm, setAnnForm] = useState({ title: '', body: '', isPublic: true });

  // Modules, Library, Resources, Transport, Boarding state
  const [modules, setModules] = useState<SchoolModuleSettings | null>(null);
  const [books, setBooks] = useState<LibraryBook[]>([]);
  const [loans, setLoans] = useState<LibraryLoan[]>([]);
  const [bookForm, setBookForm] = useState({ title: '', author: '', isbn: '', category: 'General', copiesTotal: '1', shelfCode: '' });
  const [loanForm, setLoanForm] = useState({ bookId: '', studentId: '', dueDate: '' });
  const [resources, setResources] = useState<SchoolResource[]>([]);
  const [resForm, setResForm] = useState({ classId: '', subjectId: '', title: '', resourceType: 'STUDY_GUIDE', urlOrRef: '', description: '' });
  const [routes, setRoutes] = useState<TransportRoute[]>([]);
  const [transportAlloc, setTransportAlloc] = useState<TransportAllocation[]>([]);
  const [routeForm, setRouteForm] = useState({ routeName: '', driverName: '', driverPhone: '', vehiclePlate: '', annualFee: '0', stopsSummary: '' });
  const [trAllocForm, setTrAllocForm] = useState({ routeId: '', studentId: '', pickupStop: '' });
  const [boarding, setBoarding] = useState<BoardingAllocation[]>([]);
  const [boardForm, setBoardForm] = useState({ studentId: '', dormitoryName: '', roomNumber: '', bedNumber: '' });

  async function loadSectionData() {
    try {
      if (section === 'operations') {
        const [aRes, tRes, eRes, lRes, dRes] = await Promise.all([
          apiJson<{ records: AttendanceRecord[] }>('/api/school/attendance'),
          apiJson<{ slots: TimetableSlot[] }>('/api/school/timetable'),
          apiJson<{ events: SchoolEvent[] }>('/api/school/events'),
          apiJson<{ requests: LeaveRequestRecord[] }>('/api/school/leave-requests'),
          apiJson<{ records: DisciplinaryRecord[] }>('/api/school/disciplinary'),
        ]);
        setAttRecords(Array.isArray(aRes.records) ? aRes.records : []);
        setTimetable(Array.isArray(tRes.slots) ? tRes.slots : []);
        setEvents(Array.isArray(eRes.events) ? eRes.events : []);
        setLeaveRequests(Array.isArray(lRes.requests) ? lRes.requests : []);
        setDiscipline(Array.isArray(dRes.records) ? dRes.records : []);
      } else if (section === 'hr_staff') {
        const [depRes, stAttRes] = await Promise.all([
          apiJson<{ departments: Department[] }>('/api/school/departments'),
          apiJson<{ records: Array<Record<string, unknown>> }>('/api/school/staff-attendance').catch(() => ({ records: [] })),
        ]);
        setDepartments(Array.isArray(depRes.departments) ? depRes.departments : []);
        setStaffAtt(Array.isArray(stAttRes.records) ? stAttRes.records : []);
      } else if (section === 'messaging') {
        const [mRes, cRes, aRes] = await Promise.all([
          apiJson<{ messages: PortalMessage[] }>('/api/messages'),
          apiJson<{ contacts: Array<{ id: number; full_name: string; role: string }> }>('/api/messages/contacts'),
          apiJson<{ announcements: Array<{ id: number; title: string; body: string; created_at: string }> }>('/api/school/announcements').catch(() => ({ announcements: [] })),
        ]);
        setMessages(Array.isArray(mRes.messages) ? mRes.messages : []);
        setContacts(Array.isArray(cRes.contacts) ? cRes.contacts : []);
        setAnnouncements(Array.isArray(aRes.announcements) ? aRes.announcements : []);
      } else if (section === 'modules_resources') {
        const [modRes, bkRes, lnRes, rsRes, trRes, bdRes] = await Promise.all([
          apiJson<{ modules: SchoolModuleSettings }>('/api/school/modules'),
          apiJson<{ books: LibraryBook[] }>('/api/school/library/books'),
          apiJson<{ loans: LibraryLoan[] }>('/api/school/library/loans'),
          apiJson<{ resources: SchoolResource[] }>('/api/school/resources'),
          apiJson<{ routes: TransportRoute[]; allocations: TransportAllocation[] }>('/api/school/transport/routes'),
          apiJson<{ allocations: BoardingAllocation[] }>('/api/school/boarding/allocations'),
        ]);
        setModules(modRes.modules ?? null);
        setBooks(Array.isArray(bkRes.books) ? bkRes.books : []);
        setLoans(Array.isArray(lnRes.loans) ? lnRes.loans : []);
        setResources(Array.isArray(rsRes.resources) ? rsRes.resources : []);
        setRoutes(Array.isArray(trRes.routes) ? trRes.routes : []);
        setTransportAlloc(Array.isArray(trRes.allocations) ? trRes.allocations : []);
        setBoarding(Array.isArray(bdRes.allocations) ? bdRes.allocations : []);
      }
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  useEffect(() => {
    loadSectionData();
  }, [section]);

  useEffect(() => {
    if (!attClassId && classes.length > 0) setAttClassId(String(classes[0].id));
    if (!rankClassId && classes.length > 0) setRankClassId(String(classes[0].id));
  }, [classes]);

  const classStudents = students.filter((s) => !attClassId || String(s.class_id) === attClassId);

  if (section === 'operations') {
    return (
      <div className="space-y-8 text-xs">
        <div>
          <h1 className="font-display text-2xl font-bold">School Operations, Attendance, Timetable &amp; Rankings</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Manage daily class registers, timetables, school calendar events, leave approvals, disciplinary logs, and class merit rankings.
          </p>
        </div>

        {/* Bulk Attendance Register */}
        {canAcademics && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <ClipboardList className="w-4 h-4" /> Daily Student Attendance Register
            </h2>
            <div className="grid sm:grid-cols-3 gap-3">
              <select
                value={attClassId}
                onChange={(e) => setAttClassId(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Select class</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <input
                type="date"
                value={attDate}
                onChange={(e) => setAttDate(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    const payload = classStudents.map((st) => ({
                      studentId: st.id,
                      status: attStatuses[st.id] || 'PRESENT',
                    }));
                    const res = await apiJson<{ saved: number }>('/api/school/attendance/bulk', {
                      method: 'POST',
                      body: JSON.stringify({ classId: Number(attClassId), attendanceDate: attDate, records: payload }),
                    });
                    onNotify('success', `Saved attendance for ${res.saved} student(s).`);
                    await loadSectionData();
                  } catch (err) {
                    onNotify('error', (err as Error).message);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold"
              >
                Save Class Attendance ({classStudents.length})
              </button>
            </div>

            {classStudents.length > 0 && (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {classStudents.map((st) => (
                  <div key={st.id} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <span className="truncate font-medium">{st.full_name}</span>
                    <select
                      value={attStatuses[st.id] || 'PRESENT'}
                      onChange={(e) =>
                        setAttStatuses({ ...attStatuses, [st.id]: e.target.value as 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED' })
                      }
                      className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                    >
                      <option value="PRESENT">PRESENT</option>
                      <option value="ABSENT">ABSENT</option>
                      <option value="LATE">LATE</option>
                      <option value="EXCUSED">EXCUSED</option>
                    </select>
                  </div>
                ))}
              </div>
            )}

            {attRecords.length > 0 && (
              <p className="text-slate-500">Recent attendance entries recorded: {attRecords.length}</p>
            )}
          </div>
        )}

        {/* Class Merit Rankings */}
        {canAcademics && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <Award className="w-4 h-4" /> Class Merit Rankings
            </h2>
            <div className="flex flex-wrap gap-3">
              <select
                value={rankClassId}
                onChange={(e) => setRankClassId(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <select
                value={rankTerm}
                onChange={(e) => setRankTerm(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="Term 1">Term 1</option>
                <option value="Term 2">Term 2</option>
                <option value="Term 3">Term 3</option>
              </select>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await apiJson<{ rankings: ClassRankingEntry[] }>(
                      `/api/school/classes/${rankClassId}/rankings?term=${encodeURIComponent(rankTerm)}`
                    );
                    setRankings(res.rankings);
                  } catch (err) {
                    onNotify('error', (err as Error).message);
                  }
                }}
                className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold"
              >
                Compute Rankings
              </button>
            </div>
            {rankings.length > 0 && (
              <table className="w-full text-left">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Rank</th>
                    <th className="py-2 pr-3">Student</th>
                    <th className="py-2 pr-3">Reg No</th>
                    <th className="py-2 text-right">Weighted Avg /20</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rankings.map((rk) => (
                    <tr key={rk.studentId}>
                      <td className="py-2 pr-3 font-mono font-bold">#{rk.rank}</td>
                      <td className="py-2 pr-3 font-semibold">{rk.fullName}</td>
                      <td className="py-2 pr-3 font-mono">{rk.studentRegNo}</td>
                      <td className="py-2 text-right font-mono font-bold">{rk.weightedAverage.toFixed(2)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        )}

        {/* Timetable & School Events */}
        <div className="grid lg:grid-cols-2 gap-6">
          {canAdmin && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="font-display text-sm font-bold">Timetable Builder ({timetable.length})</h3>
              <form
                onSubmit={async (e: FormEvent) => {
                  e.preventDefault();
                  try {
                    await apiJson('/api/school/timetable', {
                      method: 'POST',
                      body: JSON.stringify({
                        ...ttForm,
                        classId: Number(ttForm.classId),
                        subjectId: Number(ttForm.subjectId),
                        teacherUserId: ttForm.teacherUserId ? Number(ttForm.teacherUserId) : null,
                        dayOfWeek: Number(ttForm.dayOfWeek),
                      }),
                    });
                    onNotify('success', 'Timetable slot added.');
                    await loadSectionData();
                  } catch (err) {
                    onNotify('error', (err as Error).message);
                  }
                }}
                className="grid grid-cols-2 gap-2"
              >
                <select
                  required
                  value={ttForm.classId}
                  onChange={(e) => setTtForm({ ...ttForm, classId: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Class *</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <select
                  required
                  value={ttForm.subjectId}
                  onChange={(e) => setTtForm({ ...ttForm, subjectId: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Subject *</option>
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
                <select
                  value={ttForm.dayOfWeek}
                  onChange={(e) => setTtForm({ ...ttForm, dayOfWeek: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  {DAYS.map((d) => (
                    <option key={d.val} value={d.val}>{d.label}</option>
                  ))}
                </select>
                <select
                  value={ttForm.teacherUserId}
                  onChange={(e) => setTtForm({ ...ttForm, teacherUserId: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Teacher (optional)</option>
                  {staffList.map((st) => (
                    <option key={st.id} value={st.id}>{st.full_name}</option>
                  ))}
                </select>
                <input
                  type="time"
                  value={ttForm.startTime}
                  onChange={(e) => setTtForm({ ...ttForm, startTime: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="time"
                  value={ttForm.endTime}
                  onChange={(e) => setTtForm({ ...ttForm, endTime: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Room (e.g. Lab 2)"
                  value={ttForm.roomLabel}
                  onChange={(e) => setTtForm({ ...ttForm, roomLabel: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button type="submit" className="px-3 py-1.5 rounded bg-[#0F2942] text-white font-semibold">
                  Add Slot
                </button>
              </form>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
                {timetable.map((sl) => (
                  <div key={sl.id} className="py-1.5 flex items-center justify-between gap-2">
                    <span>
                      <strong>{sl.class_name}</strong> · Day {sl.day_of_week} {sl.start_time}–{sl.end_time} · {sl.subject_name}
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiJson(`/api/school/timetable/${sl.id}`, { method: 'DELETE' });
                        await loadSectionData();
                      }}
                      className="text-rose-600"
                      aria-label="Delete slot"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="font-display text-sm font-bold flex items-center gap-2">
              <CalendarDays className="w-4 h-4" /> Academic Events ({events.length})
            </h3>
            {canAdmin && (
              <form
                onSubmit={async (e: FormEvent) => {
                  e.preventDefault();
                  try {
                    await apiJson('/api/school/events', { method: 'POST', body: JSON.stringify(evForm) });
                    setEvForm({ titleEn: '', titleFr: '', eventType: 'ACADEMIC', startDate: '', location: '', description: '' });
                    onNotify('success', 'School event created.');
                    await loadSectionData();
                  } catch (err) {
                    onNotify('error', (err as Error).message);
                  }
                }}
                className="grid grid-cols-2 gap-2"
              >
                <input
                  required
                  placeholder="Event Title (EN) *"
                  value={evForm.titleEn}
                  onChange={(e) => setEvForm({ ...evForm, titleEn: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Titre (FR)"
                  value={evForm.titleFr}
                  onChange={(e) => setEvForm({ ...evForm, titleFr: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="date"
                  required
                  value={evForm.startDate}
                  onChange={(e) => setEvForm({ ...evForm, startDate: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Location"
                  value={evForm.location}
                  onChange={(e) => setEvForm({ ...evForm, location: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button type="submit" className="col-span-2 px-3 py-1.5 rounded bg-[#0F2942] text-white font-semibold">
                  Publish Event
                </button>
              </form>
            )}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-56 overflow-y-auto">
              {events.map((ev) => (
                <div key={ev.id} className="py-1.5 flex items-center justify-between gap-2">
                  <span>
                    <strong>{ev.title_en}</strong> · <span className="font-mono text-slate-500">{ev.start_date}</span>
                  </span>
                  {canAdmin && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiJson(`/api/school/events/${ev.id}`, { method: 'DELETE' });
                        await loadSectionData();
                      }}
                      className="text-rose-600"
                      aria-label="Delete event"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Leave Requests & Disciplinary Logs */}
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="font-display text-sm font-bold flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" /> Leave &amp; Absence Requests ({leaveRequests.length})
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-64 overflow-y-auto">
              {leaveRequests.map((lr) => (
                <div key={lr.id} className="py-2 space-y-1">
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold">
                      {lr.student_name || lr.requester_name} · {lr.leave_type} ({lr.start_date} → {lr.end_date})
                    </span>
                    <span className="font-mono font-bold">{lr.status}</span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">{lr.reason}</p>
                  {canAdmin && lr.status === 'PENDING' && (
                    <div className="flex gap-2 pt-1">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiJson(`/api/school/leave-requests/${lr.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'APPROVED' }),
                          });
                          await loadSectionData();
                        }}
                        className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiJson(`/api/school/leave-requests/${lr.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ status: 'REJECTED' }),
                          });
                          await loadSectionData();
                        }}
                        className="px-2.5 py-1 rounded border border-rose-500 text-rose-700 font-semibold"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="font-display text-sm font-bold flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" /> Disciplinary Register ({discipline.length})
            </h3>
            {canAcademics && (
              <form
                onSubmit={async (e: FormEvent) => {
                  e.preventDefault();
                  try {
                    await apiJson('/api/school/disciplinary', {
                      method: 'POST',
                      body: JSON.stringify({ ...discForm, studentId: Number(discForm.studentId), parentNotified: true }),
                    });
                    setDiscForm({ studentId: '', incidentDate: new Date().toISOString().slice(0, 10), category: 'CONDUCT', severity: 'LOW', description: '', actionTaken: '' });
                    onNotify('success', 'Disciplinary record saved.');
                    await loadSectionData();
                  } catch (err) {
                    onNotify('error', (err as Error).message);
                  }
                }}
                className="grid grid-cols-2 gap-2"
              >
                <select
                  required
                  value={discForm.studentId}
                  onChange={(e) => setDiscForm({ ...discForm, studentId: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Student *</option>
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>{st.full_name}</option>
                  ))}
                </select>
                <select
                  value={discForm.severity}
                  onChange={(e) => setDiscForm({ ...discForm, severity: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="LOW">LOW</option>
                  <option value="MODERATE">MODERATE</option>
                  <option value="HIGH">HIGH</option>
                </select>
                <input
                  required
                  placeholder="Incident description *"
                  value={discForm.description}
                  onChange={(e) => setDiscForm({ ...discForm, description: e.target.value })}
                  className="col-span-2 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button type="submit" className="col-span-2 px-3 py-1.5 rounded bg-[#0F2942] text-white font-semibold">
                  Record Conduct Note
                </button>
              </form>
            )}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-48 overflow-y-auto">
              {discipline.map((dr) => (
                <div key={dr.id} className="py-1.5">
                  <p className="font-semibold">
                    {dr.student_name} · {dr.severity} · <span className="font-mono text-slate-500">{dr.incident_date}</span>
                  </p>
                  <p className="text-slate-600 dark:text-slate-400">{dr.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (section === 'hr_staff') {
    return (
      <div className="space-y-8 text-xs">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <Briefcase className="w-5 h-5" /> HR, Departments &amp; Staff Attendance
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Configure academic departments, assign staff HR profiles, activate/deactivate accounts, and track staff daily attendance.
          </p>
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="font-display text-base font-bold">Departments ({departments.length})</h2>
            <form
              onSubmit={async (e: FormEvent) => {
                e.preventDefault();
                try {
                  await apiJson('/api/school/departments', { method: 'POST', body: JSON.stringify(deptForm) });
                  setDeptForm({ code: '', nameEn: '', nameFr: '', headUserId: '' });
                  onNotify('success', 'Department created.');
                  await loadSectionData();
                } catch (err) {
                  onNotify('error', (err as Error).message);
                }
              }}
              className="grid grid-cols-2 gap-2"
            >
              <input
                required
                placeholder="Code (e.g. SCI) *"
                value={deptForm.code}
                onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                required
                placeholder="Name EN *"
                value={deptForm.nameEn}
                onChange={(e) => setDeptForm({ ...deptForm, nameEn: e.target.value })}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                placeholder="Nom FR"
                value={deptForm.nameFr}
                onChange={(e) => setDeptForm({ ...deptForm, nameFr: e.target.value })}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button type="submit" className="px-3 py-1.5 rounded bg-[#0F2942] text-white font-semibold">
                Add Department
              </button>
            </form>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {departments.map((d) => (
                <div key={d.id} className="py-2 flex justify-between items-center">
                  <span>
                    <strong className="font-mono">{d.code}</strong> · {d.name_en} / {d.name_fr}
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiJson(`/api/school/departments/${d.id}`, { method: 'DELETE' });
                      await loadSectionData();
                    }}
                    className="text-rose-600"
                    aria-label="Delete department"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="font-display text-base font-bold">Assign Staff HR Profile</h2>
            <form
              onSubmit={async (e: FormEvent) => {
                e.preventDefault();
                try {
                  await apiJson(`/api/school/staff/${staffProfileForm.userId}/profile`, {
                    method: 'PUT',
                    body: JSON.stringify(staffProfileForm),
                  });
                  onNotify('success', 'Staff HR profile saved.');
                  if (onRefreshStaff) await onRefreshStaff();
                } catch (err) {
                  onNotify('error', (err as Error).message);
                }
              }}
              className="grid grid-cols-2 gap-2"
            >
              <select
                required
                value={staffProfileForm.userId}
                onChange={(e) => setStaffProfileForm({ ...staffProfileForm, userId: e.target.value })}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Select Staff *</option>
                {staffList.map((s) => (
                  <option key={s.id} value={s.id}>{s.full_name} ({s.role})</option>
                ))}
              </select>
              <select
                value={staffProfileForm.departmentId}
                onChange={(e) => setStaffProfileForm({ ...staffProfileForm, departmentId: e.target.value })}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Department</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>{d.name_en}</option>
                ))}
              </select>
              <input
                placeholder="Staff Code"
                value={staffProfileForm.staffCode}
                onChange={(e) => setStaffProfileForm({ ...staffProfileForm, staffCode: e.target.value })}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                placeholder="Job Title"
                value={staffProfileForm.jobTitle}
                onChange={(e) => setStaffProfileForm({ ...staffProfileForm, jobTitle: e.target.value })}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button type="submit" className="col-span-2 px-3 py-1.5 rounded bg-[#0F2942] text-white font-semibold">
                Save Staff HR Profile
              </button>
            </form>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="font-display text-base font-bold">Staff Daily Attendance ({staffAtt.length})</h2>
          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              try {
                await apiJson('/api/school/staff-attendance', {
                  method: 'POST',
                  body: JSON.stringify({ ...staffAttForm, userId: Number(staffAttForm.userId) }),
                });
                onNotify('success', 'Staff attendance logged.');
                await loadSectionData();
              } catch (err) {
                onNotify('error', (err as Error).message);
              }
            }}
            className="grid sm:grid-cols-4 gap-2"
          >
            <select
              required
              value={staffAttForm.userId}
              onChange={(e) => setStaffAttForm({ ...staffAttForm, userId: e.target.value })}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">Staff Member *</option>
              {staffList.map((s) => (
                <option key={s.id} value={s.id}>{s.full_name}</option>
              ))}
            </select>
            <input
              type="date"
              value={staffAttForm.attendanceDate}
              onChange={(e) => setStaffAttForm({ ...staffAttForm, attendanceDate: e.target.value })}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              value={staffAttForm.status}
              onChange={(e) => setStaffAttForm({ ...staffAttForm, status: e.target.value })}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="PRESENT">PRESENT</option>
              <option value="ABSENT">ABSENT</option>
              <option value="LATE">LATE</option>
              <option value="ON_LEAVE">ON_LEAVE</option>
            </select>
            <button type="submit" className="px-3 py-1.5 rounded bg-[#0F2942] text-white font-semibold">
              Log Attendance
            </button>
          </form>
        </div>
      </div>
    );
  }

  if (section === 'messaging') {
    return (
      <div className="space-y-8 text-xs">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <MessageSquare className="w-5 h-5" /> Direct Portal Messaging &amp; Announcements
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Message parents, students, and staff securely or publish official school notices.
          </p>
        </div>

        <div className="grid lg:grid-cols-2 gap-6">
          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              try {
                await apiJson('/api/messages', {
                  method: 'POST',
                  body: JSON.stringify({
                    recipientUserId: msgForm.recipientUserId ? Number(msgForm.recipientUserId) : null,
                    studentId: msgForm.studentId ? Number(msgForm.studentId) : null,
                    subject: msgForm.subject,
                    body: msgForm.body,
                  }),
                });
                setMsgForm({ recipientUserId: '', studentId: '', subject: '', body: '' });
                onNotify('success', 'Message dispatched.');
                await loadSectionData();
              } catch (err) {
                onNotify('error', (err as Error).message);
              }
            }}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
          >
            <h2 className="font-display text-base font-bold">Send Direct Message</h2>
            <select
              value={msgForm.recipientUserId}
              onChange={(e) => setMsgForm({ ...msgForm, recipientUserId: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">All Administration / Broadcast Desk</option>
              {contacts.map((c) => (
                <option key={c.id} value={c.id}>{c.full_name} ({c.role.replace(/_/g, ' ')})</option>
              ))}
            </select>
            <input
              required
              placeholder="Subject"
              value={msgForm.subject}
              onChange={(e) => setMsgForm({ ...msgForm, subject: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <textarea
              required
              rows={3}
              placeholder="Write message..."
              value={msgForm.body}
              onChange={(e) => setMsgForm({ ...msgForm, body: e.target.value })}
              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold">
              Send Message
            </button>
          </form>

          {canAdmin && (
            <form
              onSubmit={async (e: FormEvent) => {
                e.preventDefault();
                try {
                  await apiJson('/api/school/announcements', { method: 'POST', body: JSON.stringify(annForm) });
                  setAnnForm({ title: '', body: '', isPublic: true });
                  onNotify('success', 'Announcement published.');
                  await loadSectionData();
                } catch (err) {
                  onNotify('error', (err as Error).message);
                }
              }}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
            >
              <h2 className="font-display text-base font-bold">Public &amp; Portal Announcements ({announcements.length})</h2>
              <input
                required
                placeholder="Announcement Title"
                value={annForm.title}
                onChange={(e) => setAnnForm({ ...annForm, title: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <textarea
                required
                rows={3}
                placeholder="Announcement text..."
                value={annForm.body}
                onChange={(e) => setAnnForm({ ...annForm, body: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold">
                Publish Notice
              </button>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-40 overflow-y-auto pt-2">
                {announcements.map((a) => (
                  <div key={a.id} className="py-1.5 flex justify-between items-center gap-2">
                    <span className="font-semibold truncate">{a.title}</span>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiJson(`/api/school/announcements/${a.id}`, { method: 'DELETE' });
                        await loadSectionData();
                      }}
                      className="text-rose-600"
                      aria-label="Delete announcement"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </form>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2">
          <h2 className="font-display text-base font-bold">Recent Messages ({messages.length})</h2>
          {messages.map((m) => (
            <div key={m.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
              <div className="flex justify-between gap-2">
                <span className="font-bold">{m.subject}</span>
                <span className="font-mono text-slate-500">{m.sender_name} → {m.recipient_name || 'School'}</span>
              </div>
              <p className="whitespace-pre-line">{m.body}</p>
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 text-xs">
      <div>
        <h1 className="font-display text-2xl font-bold flex items-center gap-2">
          <ToggleLeft className="w-5 h-5" /> School Modules, Library, Resources, Transport &amp; Boarding
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Enable or disable optional school services per tenant and manage library circulation, study materials, buses, and dormitories.
        </p>
      </div>

      {canAdmin && modules && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="font-display text-base font-bold">Configurable Module Controls</h2>
          <div className="grid sm:grid-cols-4 gap-3">
            {(
              [
                ['libraryEnabled', 'library_enabled', 'Library'],
                ['resourcesEnabled', 'resources_enabled', 'Resources'],
                ['transportEnabled', 'transport_enabled', 'Transport'],
                ['boardingEnabled', 'boarding_enabled', 'Boarding'],
                ['messagingEnabled', 'messaging_enabled', 'Messaging'],
                ['timetableEnabled', 'timetable_enabled', 'Timetable'],
                ['hrAttendanceEnabled', 'hr_attendance_enabled', 'Staff HR Attendance'],
              ] as const
            ).map(([bodyKey, stateKey, label]) => (
              <label key={bodyKey} className="flex items-center justify-between p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 cursor-pointer">
                <span className="font-semibold">{label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(modules[stateKey])}
                  onChange={async (e) => {
                    try {
                      const res = await apiJson<{ modules: SchoolModuleSettings }>('/api/school/modules', {
                        method: 'PUT',
                        body: JSON.stringify({ [bodyKey]: e.target.checked }),
                      });
                      setModules(res.modules);
                      onNotify('success', `${label} module ${e.target.checked ? 'enabled' : 'disabled'}.`);
                    } catch (err) {
                      onNotify('error', (err as Error).message);
                    }
                  }}
                />
              </label>
            ))}
          </div>
        </div>
      )}

      {modules?.library_enabled !== 0 && (
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <BookOpen className="w-4 h-4" /> Library Catalogue ({books.length})
            </h2>
            <form
              onSubmit={async (e: FormEvent) => {
                e.preventDefault();
                try {
                  await apiJson('/api/school/library/books', {
                    method: 'POST',
                    body: JSON.stringify({ ...bookForm, copiesTotal: Number(bookForm.copiesTotal) }),
                  });
                  setBookForm({ title: '', author: '', isbn: '', category: 'General', copiesTotal: '1', shelfCode: '' });
                  await loadSectionData();
                } catch (err) {
                  onNotify('error', (err as Error).message);
                }
              }}
              className="grid grid-cols-2 gap-2"
            >
              <input
                required
                placeholder="Book Title *"
                value={bookForm.title}
                onChange={(e) => setBookForm({ ...bookForm, title: e.target.value })}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                placeholder="Author"
                value={bookForm.author}
                onChange={(e) => setBookForm({ ...bookForm, author: e.target.value })}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                type="number"
                min="1"
                value={bookForm.copiesTotal}
                onChange={(e) => setBookForm({ ...bookForm, copiesTotal: e.target.value })}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button type="submit" className="px-3 py-1.5 rounded bg-[#0F2942] text-white font-semibold">
                Add Book
              </button>
            </form>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-40 overflow-y-auto">
              {books.map((b) => (
                <div key={b.id} className="py-1.5 flex justify-between">
                  <span>{b.title}</span>
                  <span className="font-mono">{b.copies_available}/{b.copies_total}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h2 className="font-display text-base font-bold">Library Loans ({loans.length})</h2>
            <form
              onSubmit={async (e: FormEvent) => {
                e.preventDefault();
                try {
                  await apiJson('/api/school/library/loans', {
                    method: 'POST',
                    body: JSON.stringify({
                      bookId: Number(loanForm.bookId),
                      studentId: Number(loanForm.studentId),
                      dueDate: loanForm.dueDate,
                    }),
                  });
                  await loadSectionData();
                } catch (err) {
                  onNotify('error', (err as Error).message);
                }
              }}
              className="grid grid-cols-2 gap-2"
            >
              <select
                required
                value={loanForm.bookId}
                onChange={(e) => setLoanForm({ ...loanForm, bookId: e.target.value })}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Book *</option>
                {books.filter((b) => b.copies_available > 0).map((b) => (
                  <option key={b.id} value={b.id}>{b.title}</option>
                ))}
              </select>
              <select
                required
                value={loanForm.studentId}
                onChange={(e) => setLoanForm({ ...loanForm, studentId: e.target.value })}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Student *</option>
                {students.map((st) => (
                  <option key={st.id} value={st.id}>{st.full_name}</option>
                ))}
              </select>
              <input
                type="date"
                required
                value={loanForm.dueDate}
                onChange={(e) => setLoanForm({ ...loanForm, dueDate: e.target.value })}
                className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button type="submit" className="px-3 py-1.5 rounded bg-[#0F2942] text-white font-semibold">
                Issue Loan
              </button>
            </form>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-40 overflow-y-auto">
              {loans.map((l) => (
                <div key={l.id} className="py-1.5 flex justify-between items-center gap-2">
                  <span>{l.book_title} → {l.student_name} ({l.status})</span>
                  {l.status !== 'RETURNED' && (
                    <button
                      type="button"
                      onClick={async () => {
                        await apiJson(`/api/school/library/loans/${l.id}/return`, { method: 'POST' });
                        await loadSectionData();
                      }}
                      className="underline font-semibold"
                    >
                      Mark Returned
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {modules?.resources_enabled !== 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <h2 className="font-display text-base font-bold">Learning Resources &amp; Study Guides ({resources.length})</h2>
          <form
            onSubmit={async (e: FormEvent) => {
              e.preventDefault();
              try {
                await apiJson('/api/school/resources', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...resForm,
                    classId: resForm.classId ? Number(resForm.classId) : null,
                    subjectId: resForm.subjectId ? Number(resForm.subjectId) : null,
                  }),
                });
                setResForm({ classId: '', subjectId: '', title: '', resourceType: 'STUDY_GUIDE', urlOrRef: '', description: '' });
                await loadSectionData();
              } catch (err) {
                onNotify('error', (err as Error).message);
              }
            }}
            className="grid sm:grid-cols-4 gap-2"
          >
            <input
              required
              placeholder="Title *"
              value={resForm.title}
              onChange={(e) => setResForm({ ...resForm, title: e.target.value })}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              required
              placeholder="URL or Syllabus Ref *"
              value={resForm.urlOrRef}
              onChange={(e) => setResForm({ ...resForm, urlOrRef: e.target.value })}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              value={resForm.classId}
              onChange={(e) => setResForm({ ...resForm, classId: e.target.value })}
              className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">All Classes</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <button type="submit" className="px-3 py-1.5 rounded bg-[#0F2942] text-white font-semibold">
              Publish Resource
            </button>
          </form>
        </div>
      )}

      {(modules?.transport_enabled !== 0 || modules?.boarding_enabled !== 0) && (
        <div className="grid lg:grid-cols-2 gap-6">
          {modules?.transport_enabled !== 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h2 className="font-display text-base font-bold flex items-center gap-2">
                <Bus className="w-4 h-4" /> Transport Routes ({routes.length}) · Riders ({transportAlloc.length})
              </h2>
              <form
                onSubmit={async (e: FormEvent) => {
                  e.preventDefault();
                  try {
                    await apiJson('/api/school/transport/routes', {
                      method: 'POST',
                      body: JSON.stringify({ ...routeForm, annualFee: Number(routeForm.annualFee) }),
                    });
                    setRouteForm({ routeName: '', driverName: '', driverPhone: '', vehiclePlate: '', annualFee: '0', stopsSummary: '' });
                    await loadSectionData();
                  } catch (err) {
                    onNotify('error', (err as Error).message);
                  }
                }}
                className="grid grid-cols-2 gap-2"
              >
                <input
                  required
                  placeholder="Route Name *"
                  value={routeForm.routeName}
                  onChange={(e) => setRouteForm({ ...routeForm, routeName: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button type="submit" className="px-3 py-1.5 rounded bg-[#0F2942] text-white font-semibold">
                  Add Route
                </button>
              </form>
              <form
                onSubmit={async (e: FormEvent) => {
                  e.preventDefault();
                  await apiJson('/api/school/transport/allocations', {
                    method: 'POST',
                    body: JSON.stringify({
                      routeId: Number(trAllocForm.routeId),
                      studentId: Number(trAllocForm.studentId),
                      pickupStop: trAllocForm.pickupStop,
                    }),
                  });
                  await loadSectionData();
                }}
                className="grid grid-cols-3 gap-2"
              >
                <select
                  required
                  value={trAllocForm.routeId}
                  onChange={(e) => setTrAllocForm({ ...trAllocForm, routeId: e.target.value })}
                  className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Route</option>
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>{r.route_name}</option>
                  ))}
                </select>
                <select
                  required
                  value={trAllocForm.studentId}
                  onChange={(e) => setTrAllocForm({ ...trAllocForm, studentId: e.target.value })}
                  className="px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Student</option>
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>{st.full_name}</option>
                  ))}
                </select>
                <button type="submit" className="px-2 py-1.5 rounded bg-slate-800 text-white font-semibold">Assign</button>
              </form>
            </div>
          )}

          {modules?.boarding_enabled !== 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h2 className="font-display text-base font-bold">Boarding &amp; Hostel Allocations ({boarding.length})</h2>
              <form
                onSubmit={async (e: FormEvent) => {
                  e.preventDefault();
                  try {
                    await apiJson('/api/school/boarding/allocations', {
                      method: 'POST',
                      body: JSON.stringify({ ...boardForm, studentId: Number(boardForm.studentId) }),
                    });
                    setBoardForm({ studentId: '', dormitoryName: '', roomNumber: '', bedNumber: '' });
                    await loadSectionData();
                  } catch (err) {
                    onNotify('error', (err as Error).message);
                  }
                }}
                className="grid grid-cols-2 gap-2"
              >
                <select
                  required
                  value={boardForm.studentId}
                  onChange={(e) => setBoardForm({ ...boardForm, studentId: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Student *</option>
                  {students.map((st) => (
                    <option key={st.id} value={st.id}>{st.full_name}</option>
                  ))}
                </select>
                <input
                  required
                  placeholder="Dormitory *"
                  value={boardForm.dormitoryName}
                  onChange={(e) => setBoardForm({ ...boardForm, dormitoryName: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  required
                  placeholder="Room *"
                  value={boardForm.roomNumber}
                  onChange={(e) => setBoardForm({ ...boardForm, roomNumber: e.target.value })}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button type="submit" className="px-3 py-1.5 rounded bg-[#0F2942] text-white font-semibold">
                  Assign Bed
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
