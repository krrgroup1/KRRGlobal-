import { useEffect, useState } from 'react';
import {
  Bell,
  CalendarDays,
  Check,
  Copy,
  Download,
  FileText,
  Globe,
  GraduationCap,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  Plus,
  Printer,
  Receipt,
  Sun,
  Upload,
  Wallet,
  X,
} from 'lucide-react';
import { apiFormData, apiJson, fetchAuthenticatedBlob } from '../api';
import { formatMoney, Lang, t } from '../i18n';
import type {
  AcademicClass,
  Admission,
  AttendanceRecord,
  EducationStream,
  FeeAdjustment,
  InstallmentPolicy,
  LeaveRequestRecord,
  OfficialReceipt,
  PaymentAccount,
  PaymentSubmission,
  PortalMessage,
  ReportCardResponse,
  School,
  SchoolEvent,
  Student,
  StudentFeeSnapshot,
  StudentInvoice,
  StudentSubjectEnrolment,
  TechnicalTrade,
  TimetableSlot,
  User,
} from '../types';
import { ChangePasswordCard } from './ChangePasswordCard';

interface ParentPortalProps {
  user: User;
  school: School;
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onLogout: () => void;
}

type ParentTab = 'overview' | 'admissions' | 'schedule' | 'fees' | 'pay' | 'receipts' | 'messages' | 'settings';

export function ParentPortal({
  user,
  school,
  lang,
  onChangeLang,
  theme,
  onToggleTheme,
  onLogout,
}: ParentPortalProps) {
  const [tab, setTab] = useState<ParentTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');

  const [students, setStudents] = useState<Student[]>([]);
  const [admissions, setAdmissions] = useState<Admission[]>([]);
  const [invoices, setInvoices] = useState<StudentInvoice[]>([]);
  const [summary, setSummary] = useState({ totalFees: 0, confirmedPaid: 0, pendingSubmissions: 0, outstanding: 0 });
  const [paymentAccounts, setPaymentAccounts] = useState<PaymentAccount[]>([]);
  const [submissions, setSubmissions] = useState<PaymentSubmission[]>([]);
  const [receipts, setReceipts] = useState<OfficialReceipt[]>([]);
  const [classes, setClasses] = useState<AcademicClass[]>([]);
  const [trades, setTrades] = useState<TechnicalTrade[]>([]);
  const [streams, setStreams] = useState<EducationStream[]>([]);
  const [policies, setPolicies] = useState<InstallmentPolicy[]>([]);
  const [feeSnapshotView, setFeeSnapshotView] = useState<{
    studentName: string;
    snapshots: StudentFeeSnapshot[];
    adjustments: FeeAdjustment[];
  } | null>(null);
  const [logoFailed, setLogoFailed] = useState(false);

  // Academic, curriculum & report card viewer panel
  const [reportTerm, setReportTerm] = useState('Term 1');
  const [selectedStudentAcademics, setSelectedStudentAcademics] = useState<{
    student: Student;
    results: Array<Record<string, unknown>>;
    attendance: Array<Record<string, unknown>>;
    practicalAssessments?: Array<Record<string, unknown>>;
  } | null>(null);
  const [studentSubjectsData, setStudentSubjectsData] = useState<{
    enrolled: StudentSubjectEnrolment[];
    availableCurriculum: Array<{
      subject_id: number;
      subject_code: string;
      subject_name: string;
      is_compulsory: number;
      coefficient: number;
    }>;
    selectedElectiveIds: number[];
  } | null>(null);
  const [reportCard, setReportCard] = useState<ReportCardResponse | null>(null);
  const [savingElectives, setSavingElectives] = useState(false);

  // Admission form state (supports saving & resuming drafts + cascading system/pathway/trade/stream/electives)
  const [editingAdmissionId, setEditingAdmissionId] = useState<number | null>(null);
  const [admForm, setAdmForm] = useState({
    studentFullName: '',
    dateOfBirth: '',
    gender: 'Female',
    nationality: '',
    previousSchool: '',
    previousAcademicYear: '',
    previousClass: '',
    educationSystem: '',
    pathwayType: '',
    tradeId: '',
    streamId: '',
    requestedClassId: '',
    studentCategory: 'NEW',
    selectedElectiveIds: [] as number[],
    parentFullName: user.full_name,
    telephone: user.phone,
    email: user.email,
    residentialAddress: '',
    emergencyContact: '',
  });
  const [admCurriculumPreview, setAdmCurriculumPreview] = useState<
    Array<{
      subject_id: number;
      subject_code: string;
      subject_name: string;
      is_compulsory: number;
      coefficient: number;
    }>
  >([]);
  const [docUploadTargetId, setDocUploadTargetId] = useState<number | null>(null);
  const [docType, setDocType] = useState('REPORT_CARD');
  const [docFile, setDocFile] = useState<File | null>(null);
  const [uploadingDoc, setUploadingDoc] = useState(false);

  // Payment instruction & proof state
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<number | null>(null);
  const [selectedInstallmentId, setSelectedInstallmentId] = useState<number | null>(null);
  const [selectedMethod, setSelectedMethod] = useState<'MTN_MOMO' | 'ORANGE_MONEY'>('MTN_MOMO');
  const [copiedPhone, setCopiedPhone] = useState(false);
  const [proofForm, setProofForm] = useState({
    amountSubmitted: '',
    senderNumber: user.phone || '',
    transactionRef: '',
    transactionDate: new Date().toISOString().slice(0, 10),
    transactionTime: '',
    notes: '',
  });
  const [proofFile, setProofFile] = useState<File | null>(null);
  const [submittingProof, setSubmittingProof] = useState(false);

  // Notification preferences & Operations (Attendance, Timetable, Events, Leave, Messages, Transcript)
  const [prefs, setPrefs] = useState({
    emailReminders: true,
    whatsappReminders: true,
    paymentAlerts: true,
    academicAlerts: true,
  });
  const [attendanceRecords, setAttendanceRecords] = useState<AttendanceRecord[]>([]);
  const [timetableSlots, setTimetableSlots] = useState<TimetableSlot[]>([]);
  const [schoolEvents, setSchoolEvents] = useState<SchoolEvent[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestRecord[]>([]);
  const [leaveForm, setLeaveForm] = useState({
    studentId: '',
    leaveType: 'MEDICAL',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: new Date().toISOString().slice(0, 10),
    reason: '',
  });
  const [messages, setMessages] = useState<PortalMessage[]>([]);
  const [contacts, setContacts] = useState<Array<{ id: number; full_name: string; role: string }>>([]);
  const [msgForm, setMsgForm] = useState({ recipientUserId: '', studentId: '', subject: '', body: '' });
  const [transcriptView, setTranscriptView] = useState<{
    student: Student;
    cumulativeAverage: number;
    totalCoefficient: number;
    results: Array<Record<string, unknown>>;
  } | null>(null);

  async function loadAll() {
    setLoading(true);
    try {
      const [stRes, admRes, invRes, accRes, subRes, recRes, cfgRes, polRes, meRes, attRes, ttRes, evRes, lrRes, msgRes, cntRes] =
        await Promise.all([
          apiJson<{ students: Student[] }>('/api/students'),
          apiJson<{ admissions: Admission[] }>('/api/admissions'),
          apiJson<{ invoices: StudentInvoice[]; summary: typeof summary }>('/api/invoices'),
          apiJson<{ accounts: PaymentAccount[] }>('/api/parent/payment-accounts'),
          apiJson<{ submissions: PaymentSubmission[] }>('/api/payments/submissions'),
          apiJson<{ receipts: OfficialReceipt[] }>('/api/receipts'),
          apiJson<{ classes: AcademicClass[]; trades?: TechnicalTrade[]; streams?: EducationStream[] }>('/api/school/academics-config'),
          apiJson<{ policies: InstallmentPolicy[] }>('/api/installments/policies'),
          apiJson<{ preferences: Record<string, number> | null }>('/api/auth/me'),
          apiJson<{ records: AttendanceRecord[] }>('/api/school/attendance'),
          apiJson<{ slots: TimetableSlot[] }>('/api/school/timetable'),
          apiJson<{ events: SchoolEvent[] }>('/api/school/events'),
          apiJson<{ requests: LeaveRequestRecord[] }>('/api/school/leave-requests'),
          apiJson<{ messages: PortalMessage[] }>('/api/messages'),
          apiJson<{ contacts: Array<{ id: number; full_name: string; role: string }> }>('/api/messages/contacts'),
        ]);

      setStudents(stRes.students);
      setAdmissions(admRes.admissions);
      setInvoices(invRes.invoices);
      setSummary(invRes.summary);
      setPaymentAccounts(accRes.accounts);
      if (accRes.accounts.length > 0 && !accRes.accounts.some((a) => a.method === selectedMethod)) {
        setSelectedMethod(accRes.accounts[0].method);
      }
      setSubmissions(subRes.submissions);
      setReceipts(recRes.receipts);
      setClasses(cfgRes.classes);
      setTrades(cfgRes.trades || []);
      setStreams(cfgRes.streams || []);
      setPolicies(polRes.policies);
      setAttendanceRecords(attRes.records);
      setTimetableSlots(ttRes.slots);
      setSchoolEvents(evRes.events);
      setLeaveRequests(lrRes.requests);
      setMessages(msgRes.messages);
      setContacts(cntRes.contacts);
      if (stRes.students.length > 0 && !leaveForm.studentId) {
        setLeaveForm((p) => ({ ...p, studentId: String(stRes.students[0].id) }));
      }
      if (cntRes.contacts.length > 0 && !msgForm.recipientUserId) {
        setMsgForm((p) => ({ ...p, recipientUserId: String(cntRes.contacts[0].id) }));
      }

      if (invRes.invoices.length > 0 && !selectedInvoiceId) {
        const unpaid = invRes.invoices.find((i) => i.status !== 'PAID') ?? invRes.invoices[0];
        setSelectedInvoiceId(unpaid.id);
        setProofForm((p) => ({ ...p, amountSubmitted: String(Math.max(0, unpaid.total_amount - unpaid.confirmed_paid)) }));
      }

      if (meRes.preferences) {
        setPrefs({
          emailReminders: Boolean(meRes.preferences.email_reminders),
          whatsappReminders: Boolean(meRes.preferences.whatsapp_reminders),
          paymentAlerts: Boolean(meRes.preferences.payment_alerts),
          academicAlerts: Boolean(meRes.preferences.academic_alerts),
        });
      }
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  useEffect(() => {
    if (!admForm.requestedClassId && !admForm.tradeId && !admForm.streamId) {
      setAdmCurriculumPreview([]);
      return;
    }
    const params = new URLSearchParams();
    if (admForm.requestedClassId) params.set('classId', admForm.requestedClassId);
    if (admForm.tradeId) params.set('tradeId', admForm.tradeId);
    if (admForm.streamId) params.set('streamId', admForm.streamId);
    if (admForm.educationSystem) params.set('educationSystem', admForm.educationSystem);
    if (admForm.pathwayType) params.set('pathwayType', admForm.pathwayType);
    apiJson<{
      subjects: Array<{
        subject_id: number;
        subject_code: string;
        subject_name: string;
        is_compulsory: number;
        coefficient: number;
      }>;
    }>(`/api/school/curriculum/preview?${params.toString()}`)
      .then((res) => setAdmCurriculumPreview(res.subjects || []))
      .catch(() => setAdmCurriculumPreview([]));
  }, [admForm.requestedClassId, admForm.tradeId, admForm.streamId, admForm.educationSystem, admForm.pathwayType]);

  async function saveAdmission(submitNow: boolean) {
    setBannerError('');
    setBannerSuccess('');
    try {
      const payload = {
        ...admForm,
        requestedClassId: admForm.requestedClassId ? Number(admForm.requestedClassId) : null,
        tradeId: admForm.tradeId ? Number(admForm.tradeId) : null,
        streamId: admForm.streamId ? Number(admForm.streamId) : null,
        submitNow,
      };
      if (editingAdmissionId) {
        await apiJson(`/api/admissions/${editingAdmissionId}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        setBannerSuccess(submitNow ? 'Application submitted to school admissions.' : 'Draft updated.');
      } else {
        const created = await apiJson<{ id: number; applicationNumber: string }>('/api/admissions', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setDocUploadTargetId(created.id);
        setBannerSuccess(
          submitNow
            ? `Application ${created.applicationNumber} submitted. Upload student documents below.`
            : `Draft ${created.applicationNumber} saved. You can upload documents or resume anytime.`
        );
      }
      setEditingAdmissionId(null);
      setAdmForm({
        studentFullName: '',
        dateOfBirth: '',
        gender: 'Female',
        nationality: '',
        previousSchool: '',
        previousAcademicYear: '',
        previousClass: '',
        educationSystem: '',
        pathwayType: '',
        tradeId: '',
        streamId: '',
        requestedClassId: '',
        studentCategory: 'NEW',
        selectedElectiveIds: [],
        parentFullName: user.full_name,
        telephone: user.phone,
        email: user.email,
        residentialAddress: '',
        emergencyContact: '',
      });
      await loadAll();
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function handleDocumentUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!docUploadTargetId || !docFile) return;
    setUploadingDoc(true);
    setBannerError('');
    setBannerSuccess('');
    try {
      const fd = new FormData();
      fd.append('docType', docType);
      fd.append('file', docFile);
      const res = await apiFormData<{ documentId: number; ocrResult?: { ok: boolean; status: string; error?: string } }>(
        `/api/admissions/${docUploadTargetId}/documents`,
        fd
      );
      let msg = 'Document uploaded securely to private storage.';
      if (res.ocrResult) {
        if (res.ocrResult.ok) {
          msg += ' Report card OCR extraction completed and queued for administrator verification.';
        } else if (res.ocrResult.error) {
          msg += ` (OCR status: ${res.ocrResult.error})`;
        }
      }
      setBannerSuccess(msg);
      setDocFile(null);
      await loadAll();
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setUploadingDoc(false);
    }
  }

  async function handleSelectInstallmentPlan(invoiceId: number, policyId: number) {
    setBannerError('');
    setBannerSuccess('');
    try {
      await apiJson('/api/installments/plans', {
        method: 'POST',
        body: JSON.stringify({ invoiceId, policyId }),
      });
      setBannerSuccess('Installment schedule activated and automatic payment reminders scheduled.');
      await loadAll();
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function handleProofSubmit(e: React.FormEvent) {
    e.preventDefault();
    const inv = invoices.find((i) => i.id === selectedInvoiceId);
    if (!inv || !proofFile) {
      setBannerError('Please select an invoice and attach your payment proof screenshot or PDF.');
      return;
    }
    setSubmittingProof(true);
    setBannerError('');
    setBannerSuccess('');
    try {
      const fd = new FormData();
      fd.append('studentId', String(inv.student_id));
      fd.append('invoiceId', String(inv.id));
      if (selectedInstallmentId) fd.append('installmentScheduleId', String(selectedInstallmentId));
      fd.append('paymentMethod', selectedMethod);
      fd.append('amountSubmitted', proofForm.amountSubmitted);
      fd.append('senderNumber', proofForm.senderNumber);
      fd.append('transactionRef', proofForm.transactionRef);
      fd.append('transactionDate', proofForm.transactionDate);
      fd.append('transactionTime', proofForm.transactionTime);
      fd.append('notes', proofForm.notes);
      fd.append('proof', proofFile);

      const res = await apiFormData<{ submissionRef: string }>('/api/payments/submissions', fd);
      setBannerSuccess(
        `Submission ${res.submissionRef} received (PENDING ADMINISTRATOR VERIFICATION). Your balance will update as soon as the school confirms receipt.`
      );
      setProofFile(null);
      setProofForm((p) => ({ ...p, transactionRef: '', notes: '' }));
      await loadAll();
      setTab('receipts');
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setSubmittingProof(false);
    }
  }

  async function openProtectedFile(url: string, printMode = false) {
    try {
      const { blobUrl } = await fetchAuthenticatedBlob(url);
      const win = window.open(blobUrl, '_blank', 'noopener');
      if (win && printMode) {
        win.addEventListener('load', () => win.print());
      }
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function viewStudentAcademics(studentId: number, termOverride?: string) {
    const activeTerm = termOverride ?? reportTerm;
    try {
      const [data, subjRes, rcRes] = await Promise.all([
        apiJson<{
          student: Student;
          results: Array<Record<string, unknown>>;
          attendance: Array<Record<string, unknown>>;
          practicalAssessments?: Array<Record<string, unknown>>;
        }>(`/api/students/${studentId}/academics`),
        apiJson<{
          enrolled: StudentSubjectEnrolment[];
          availableCurriculum: Array<{
            subject_id: number;
            subject_code: string;
            subject_name: string;
            is_compulsory: number;
            coefficient: number;
          }>;
        }>(`/api/students/${studentId}/subjects`),
        apiJson<ReportCardResponse>(`/api/students/${studentId}/report-card?term=${encodeURIComponent(activeTerm)}&format=json`),
      ]);
      setSelectedStudentAcademics(data);
      setStudentSubjectsData({
        enrolled: subjRes.enrolled,
        availableCurriculum: subjRes.availableCurriculum,
        selectedElectiveIds: subjRes.enrolled
          .filter((e) => e.enrolment_type === 'ELECTIVE')
          .map((e) => e.subject_id),
      });
      setReportCard(rcRes);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function saveStudentElectives(studentId: number) {
    if (!studentSubjectsData) return;
    setSavingElectives(true);
    setBannerError('');
    setBannerSuccess('');
    try {
      await apiJson(`/api/students/${studentId}/subjects`, {
        method: 'PUT',
        body: JSON.stringify({ selectedElectiveIds: studentSubjectsData.selectedElectiveIds }),
      });
      setBannerSuccess('Registered student elective subjects updated.');
      await viewStudentAcademics(studentId, reportTerm);
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setSavingElectives(false);
    }
  }

  async function viewStudentFeeSnapshot(studentId: number, studentName: string) {
    try {
      const res = await apiJson<{ snapshots: StudentFeeSnapshot[]; adjustments: FeeAdjustment[] }>(
        `/api/students/${studentId}/fee-snapshot`
      );
      setFeeSnapshotView({ studentName, snapshots: res.snapshots, adjustments: res.adjustments });
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function savePreferences(e: React.FormEvent) {
    e.preventDefault();
    setBannerError('');
    setBannerSuccess('');
    try {
      await apiJson('/api/auth/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ language: lang, ...prefs }),
      });
      setBannerSuccess('Notification preferences saved.');
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  const activeInvoice = invoices.find((i) => i.id === selectedInvoiceId) ?? null;
  const activeAccount = paymentAccounts.find((a) => a.method === selectedMethod) ?? null;

  const navItems: Array<{ id: ParentTab; label: string; icon: typeof GraduationCap }> = [
    { id: 'overview', label: lang === 'fr' ? 'Mes enfants' : 'My Children', icon: GraduationCap },
    { id: 'admissions', label: lang === 'fr' ? 'Inscriptions' : 'Register Child', icon: Plus },
    { id: 'schedule', label: lang === 'fr' ? 'Assiduité & Horaires' : 'Attendance & Schedule', icon: CalendarDays },
    { id: 'fees', label: lang === 'fr' ? 'Frais & Tranches' : 'Fees & Installments', icon: FileText },
    { id: 'pay', label: lang === 'fr' ? 'Payer (MoMo / OM)' : 'Make Payment', icon: Wallet },
    { id: 'receipts', label: lang === 'fr' ? 'Statuts & Reçus' : 'Status & Receipts', icon: Receipt },
    { id: 'messages', label: lang === 'fr' ? 'Messagerie' : 'School Messages', icon: MessageSquare },
    { id: 'settings', label: lang === 'fr' ? 'Préférences & Sécurité' : 'Preferences & Security', icon: Bell },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-64 lg:shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <span className="font-display font-bold text-base tracking-tight whitespace-nowrap">KRR GLOBAL</span>
          <button
            type="button"
            onClick={() => setMobileNavOpen(!mobileNavOpen)}
            className="lg:hidden p-2 rounded-lg border border-slate-200 dark:border-slate-700"
            aria-label="Toggle Menu"
          >
            {mobileNavOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>

        <div className={`${mobileNavOpen ? 'block' : 'hidden'} lg:block p-4 space-y-6`}>
          <div className="pb-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
            {!logoFailed && (
              <img
                src={`/api/public/schools/${encodeURIComponent(school.slug)}/branding/MAIN_LOGO`}
                alt={school.name}
                onError={() => setLogoFailed(true)}
                className="w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 object-contain bg-white shrink-0"
              />
            )}
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Parent Portal</p>
              <p className="font-semibold text-sm mt-0.5 truncate">{school.name}</p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">{user.full_name}</p>
            </div>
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
              className="w-full flex items-center justify-between py-1.5 text-slate-600 dark:text-slate-300 hover:text-slate-900"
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
      <main className="flex-1 min-w-0 p-4 sm:p-8 max-w-6xl">
        {bannerError && (
          <div className="mb-5 p-4 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-800 dark:text-rose-200 flex items-center justify-between gap-4">
            <span>{bannerError}</span>
            <button type="button" onClick={() => setBannerError('')} className="text-xs font-semibold underline">
              Dismiss
            </button>
          </div>
        )}
        {bannerSuccess && (
          <div className="mb-5 p-4 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-800 dark:text-emerald-200 flex items-center justify-between gap-4">
            <span>{bannerSuccess}</span>
            <button type="button" onClick={() => setBannerSuccess('')} className="text-xs font-semibold underline">
              Dismiss
            </button>
          </div>
        )}

        {loading ? (
          <div className="space-y-4">
            <div className="h-24 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
            <div className="h-48 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
          </div>
        ) : (
          <>
            {tab === 'overview' && (
              <div className="space-y-8">
                <div>
                  <h1 className="font-display text-2xl font-bold">{lang === 'fr' ? 'Tableau de bord parent' : 'Parent Financial & Academic Overview'}</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Confirmed balances update strictly after administrator verification of Mobile Money transactions.
                  </p>
                </div>

                {/* KPI Grid */}
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <span className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'totalFees')}</span>
                    <p className="mt-2 font-mono text-xl font-bold tabular-nums">
                      {formatMoney(summary.totalFees, school.currency, lang)}
                    </p>
                  </div>
                  <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <span className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'confirmedPaid')}</span>
                    <p className="mt-2 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatMoney(summary.confirmedPaid, school.currency, lang)}
                    </p>
                  </div>
                  <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <span className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'pendingVerification')}</span>
                    <p className="mt-2 font-mono text-xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                      {formatMoney(summary.pendingSubmissions, school.currency, lang)}
                    </p>
                  </div>
                  <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <span className="text-xs text-slate-500 dark:text-slate-400">{t(lang, 'outstandingBalance')}</span>
                    <p className="mt-2 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatMoney(summary.outstanding, school.currency, lang)}
                    </p>
                  </div>
                </div>

                {/* Enrolled Children */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                  <div className="flex items-center justify-between gap-4 mb-4">
                    <h2 className="font-display text-lg font-bold">Enrolled Children</h2>
                    <button
                      type="button"
                      onClick={() => setTab('admissions')}
                      className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-[#0F2942] text-white hover:bg-[#163A5C] whitespace-nowrap"
                    >
                      + Register Another Child
                    </button>
                  </div>

                  {students.length === 0 ? (
                    <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">
                      No enrolled children yet. Submit an admission application to begin.
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {students.map((st) => (
                        <div key={st.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div>
                            <p className="font-semibold text-base">{st.full_name}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                              {st.student_reg_no} · {st.class_name || 'Unassigned'} ({st.class_section || 'General'})
                              {st.trade_code ? ` · Trade: ${st.trade_code}` : ''}
                              {st.stream_code ? ` · Stream: ${st.stream_code}` : ''} · {st.academic_year_name} · {st.status}
                            </p>
                          </div>
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => viewStudentAcademics(st.id)}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              Subjects &amp; Report Card
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  const tr = await apiJson<NonNullable<typeof transcriptView>>(`/api/students/${st.id}/transcript`);
                                  setTranscriptView(tr);
                                } catch (err) {
                                  setBannerError((err as Error).message);
                                }
                              }}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              Transcript
                            </button>
                            <button
                              type="button"
                              onClick={() => setTab('fees')}
                              className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 whitespace-nowrap"
                            >
                              View Fees
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {transcriptView && (
                  <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-3 text-xs">
                    <div className="flex justify-between items-center border-b border-slate-200 dark:border-slate-800 pb-3">
                      <div>
                        <h3 className="font-display text-base font-bold">
                          Cumulative Transcript · {transcriptView.student.full_name} ({transcriptView.student.student_reg_no})
                        </h3>
                        <p className="font-mono text-slate-500">
                          Overall Weighted Avg: {transcriptView.cumulativeAverage.toFixed(2)} / 20 · Coef: {transcriptView.totalCoefficient}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTranscriptView(null)}
                        className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold"
                      >
                        Close
                      </button>
                    </div>
                    {transcriptView.results.length === 0 ? (
                      <p className="text-slate-500">No published historical results yet.</p>
                    ) : (
                      <table className="w-full text-left">
                        <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <tr>
                            <th className="py-1.5 pr-3">Year</th>
                            <th className="py-1.5 pr-3">Term</th>
                            <th className="py-1.5 pr-3">Subject</th>
                            <th className="py-1.5 pr-3 text-right">Score /20</th>
                            <th className="py-1.5">Grade</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {transcriptView.results.map((r, i) => (
                            <tr key={i}>
                              <td className="py-1.5 pr-3">{String(r.academic_year_name || '—')}</td>
                              <td className="py-1.5 pr-3">{String(r.term)}</td>
                              <td className="py-1.5 pr-3 font-semibold">{String(r.subject_code)} — {String(r.subject_name)}</td>
                              <td className="py-1.5 pr-3 text-right font-mono font-bold">{String(r.total_score)}</td>
                              <td className="py-1.5 font-mono">{String(r.grade_letter)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                )}

                {selectedStudentAcademics && (
                  <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-6">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                      <div>
                        <h3 className="font-display text-lg font-bold">{selectedStudentAcademics.student.full_name}</h3>
                        <p className="text-xs text-slate-500 font-mono">
                          {selectedStudentAcademics.student.student_reg_no} · {selectedStudentAcademics.student.class_name || 'Unassigned'}
                          {reportCard?.tradeOrStreamLabel ? ` · ${reportCard.tradeOrStreamLabel}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={reportTerm}
                          onChange={(e) => {
                            const nextTerm = e.target.value;
                            setReportTerm(nextTerm);
                            viewStudentAcademics(selectedStudentAcademics.student.id, nextTerm);
                          }}
                          className="px-2.5 py-1 text-xs rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          <option value="Term 1">Term 1</option>
                          <option value="Term 2">Term 2</option>
                          <option value="Term 3">Term 3</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            openProtectedFile(
                              `/api/students/${selectedStudentAcademics.student.id}/report-card?term=${encodeURIComponent(reportTerm)}&format=pdf`
                            )
                          }
                          className="inline-flex items-center gap-1.5 text-xs font-semibold px-3 py-1 rounded-md bg-[#0F2942] text-white"
                        >
                          <Download className="w-3.5 h-3.5" /> Report Card PDF
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedStudentAcademics(null);
                            setStudentSubjectsData(null);
                            setReportCard(null);
                          }}
                          className="text-xs font-semibold px-3 py-1 border border-slate-300 dark:border-slate-700 rounded-md"
                        >
                          Close
                        </button>
                      </div>
                    </div>

                    {studentSubjectsData && (
                      <div className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 p-4 bg-slate-50 dark:bg-slate-950 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-slate-800 dark:text-slate-200">
                            Registered Curriculum Subjects ({studentSubjectsData.enrolled.length})
                          </span>
                          {studentSubjectsData.availableCurriculum.some((c) => c.is_compulsory === 0) && (
                            <button
                              type="button"
                              disabled={savingElectives}
                              onClick={() => saveStudentElectives(selectedStudentAcademics.student.id)}
                              className="px-3 py-1 rounded-md bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-semibold disabled:opacity-50"
                            >
                              {savingElectives ? 'Saving...' : 'Save Elective Selection'}
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {studentSubjectsData.enrolled.map((enr) => (
                            <span
                              key={enr.id}
                              className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                            >
                              {enr.subject_code_snapshot} — {enr.subject_name_snapshot} ({enr.enrolment_type} · Coef {enr.coefficient_snapshot})
                            </span>
                          ))}
                        </div>
                        {studentSubjectsData.availableCurriculum.some((c) => c.is_compulsory === 0) && (
                          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                            <p className="text-slate-500">Available Optional Electives for Trade/Stream:</p>
                            <div className="flex flex-wrap gap-3">
                              {studentSubjectsData.availableCurriculum
                                .filter((c) => c.is_compulsory === 0)
                                .map((opt) => {
                                  const checked = studentSubjectsData.selectedElectiveIds.includes(opt.subject_id);
                                  return (
                                    <label key={opt.subject_id} className="inline-flex items-center gap-1.5 cursor-pointer">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={(e) => {
                                          const nextIds = e.target.checked
                                            ? [...studentSubjectsData.selectedElectiveIds, opt.subject_id]
                                            : studentSubjectsData.selectedElectiveIds.filter((x) => x !== opt.subject_id);
                                          setStudentSubjectsData({ ...studentSubjectsData, selectedElectiveIds: nextIds });
                                        }}
                                      />
                                      <span>
                                        {opt.subject_code} — {opt.subject_name} (Coef {opt.coefficient})
                                      </span>
                                    </label>
                                  );
                                })}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {reportCard && (
                      <div className="space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold">
                            Official Term Report Card ({reportCard.term})
                            {reportCard.verificationCode ? ` · Code: ${reportCard.verificationCode}` : ''}
                          </span>
                          <span className="font-mono font-bold">
                            Total Coef: {reportCard.totalCoefficient} · Term Weighted Average: {reportCard.weightedAverage.toFixed(2)} / 20
                          </span>
                        </div>
                        {reportCard.subjects.length === 0 ? (
                          <p className="text-sm text-slate-500">No published subject results for {reportCard.term} yet.</p>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-sm text-left">
                              <thead className="border-b border-slate-200 dark:border-slate-800 text-xs text-slate-500">
                                <tr>
                                  <th className="py-2 pr-4">Subject</th>
                                  <th className="py-2 pr-3 text-right">Coef</th>
                                  <th className="py-2 pr-3 text-right">CA</th>
                                  <th className="py-2 pr-3 text-right">Prac</th>
                                  <th className="py-2 pr-3 text-right">Exam</th>
                                  <th className="py-2 pr-3 text-right">Total / 20</th>
                                  <th className="py-2 pr-3 text-right">Weighted</th>
                                  <th className="py-2">Grade</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {reportCard.subjects.map((r) => (
                                  <tr key={r.subjectId}>
                                    <td className="py-2 pr-4 font-medium">
                                      {r.subjectCode} — {r.subjectName}
                                    </td>
                                    <td className="py-2 pr-3 text-right font-mono tabular-nums">{r.coefficient}</td>
                                    <td className="py-2 pr-3 text-right font-mono tabular-nums">{r.hasResult ? r.caScore : '—'}</td>
                                    <td className="py-2 pr-3 text-right font-mono tabular-nums">{r.hasResult && r.hasPractical ? r.practicalScore : '—'}</td>
                                    <td className="py-2 pr-3 text-right font-mono tabular-nums">{r.hasResult ? r.examScore : '—'}</td>
                                    <td className="py-2 pr-3 text-right font-mono font-bold tabular-nums">{r.hasResult ? r.totalScore : '—'}</td>
                                    <td className="py-2 pr-3 text-right font-mono tabular-nums">{r.hasResult ? r.weightedScore : '—'}</td>
                                    <td className="py-2 font-mono">{r.gradeLetter}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {tab === 'admissions' && (
              <div className="space-y-8">
                <div>
                  <h1 className="font-display text-2xl font-bold">Online Child Registration &amp; Admissions</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Save incomplete applications as drafts, upload previous report cards for OCR verification, and track approval decisions.
                  </p>
                </div>

                {/* Registration Form */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <h2 className="font-display text-base font-bold">
                    {editingAdmissionId ? 'Resume / Edit Admission Application' : 'New Student Admission Application'}
                  </h2>
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
                    <input
                      placeholder="Student Full Name *"
                      value={admForm.studentFullName}
                      onChange={(e) => setAdmForm({ ...admForm, studentFullName: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      type="date"
                      placeholder="Date of Birth"
                      value={admForm.dateOfBirth}
                      onChange={(e) => setAdmForm({ ...admForm, dateOfBirth: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <select
                      value={admForm.gender}
                      onChange={(e) => setAdmForm({ ...admForm, gender: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="Female">Female</option>
                      <option value="Male">Male</option>
                    </select>
                    <input
                      placeholder="Nationality"
                      value={admForm.nationality}
                      onChange={(e) => setAdmForm({ ...admForm, nationality: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      placeholder="Previous School"
                      value={admForm.previousSchool}
                      onChange={(e) => setAdmForm({ ...admForm, previousSchool: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      placeholder="Previous Academic Year (e.g. 2025-2026)"
                      value={admForm.previousAcademicYear}
                      onChange={(e) => setAdmForm({ ...admForm, previousAcademicYear: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      placeholder="Previous Class"
                      value={admForm.previousClass}
                      onChange={(e) => setAdmForm({ ...admForm, previousClass: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <select
                      value={admForm.educationSystem}
                      onChange={(e) =>
                        setAdmForm({
                          ...admForm,
                          educationSystem: e.target.value,
                          tradeId: '',
                          streamId: '',
                          requestedClassId: '',
                          selectedElectiveIds: [],
                        })
                      }
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">Education System (All)</option>
                      <option value="ANGLOPHONE">Anglophone System</option>
                      <option value="FRANCOPHONE">Francophone System</option>
                    </select>
                    <select
                      value={admForm.pathwayType}
                      onChange={(e) =>
                        setAdmForm({
                          ...admForm,
                          pathwayType: e.target.value,
                          tradeId: '',
                          streamId: '',
                          requestedClassId: '',
                          selectedElectiveIds: [],
                        })
                      }
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">Academic Pathway (All)</option>
                      <option value="GENERAL">General Education</option>
                      <option value="TECHNICAL">Technical Education</option>
                    </select>
                    {admForm.pathwayType === 'TECHNICAL' && (
                      <select
                        value={admForm.tradeId}
                        onChange={(e) =>
                          setAdmForm({ ...admForm, tradeId: e.target.value, requestedClassId: '', selectedElectiveIds: [] })
                        }
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">Technical Trade / Specialization</option>
                        {trades
                          .filter((tr) => (!admForm.educationSystem || tr.system_code === admForm.educationSystem) && tr.is_active === 1)
                          .map((tr) => (
                            <option key={tr.id} value={tr.id}>
                              {tr.code} — {lang === 'fr' ? tr.name_fr || tr.name_en : tr.name_en} ({tr.system_code})
                            </option>
                          ))}
                      </select>
                    )}
                    {admForm.pathwayType !== 'TECHNICAL' && (
                      <select
                        value={admForm.streamId}
                        onChange={(e) =>
                          setAdmForm({ ...admForm, streamId: e.target.value, requestedClassId: '', selectedElectiveIds: [] })
                        }
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">Stream / Series (Optional)</option>
                        {streams
                          .filter((st) => (!admForm.educationSystem || st.system_code === admForm.educationSystem) && st.is_active === 1)
                          .map((st) => (
                            <option key={st.id} value={st.id}>
                              {st.code} — {lang === 'fr' ? st.name_fr || st.name_en : st.name_en} ({st.system_code})
                            </option>
                          ))}
                      </select>
                    )}
                    <select
                      value={admForm.requestedClassId}
                      onChange={(e) => setAdmForm({ ...admForm, requestedClassId: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">Requested Class (select)</option>
                      {classes
                        .filter((c) => {
                          if (c.is_active === 0) return false;
                          if (admForm.educationSystem && c.education_system && c.education_system !== admForm.educationSystem) return false;
                          if (admForm.pathwayType && c.pathway_type && c.pathway_type !== admForm.pathwayType) return false;
                          if (admForm.tradeId && c.trade_id && String(c.trade_id) !== admForm.tradeId) return false;
                          if (admForm.streamId && c.stream_id && String(c.stream_id) !== admForm.streamId) return false;
                          return true;
                        })
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {lang === 'fr' ? c.name_fr || c.name : c.name_en || c.name} ({c.education_system || 'General'} · {c.pathway_type || c.section})
                          </option>
                        ))}
                    </select>
                    <select
                      value={admForm.studentCategory}
                      onChange={(e) => setAdmForm({ ...admForm, studentCategory: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="NEW">New Student</option>
                      <option value="RETURNING">Returning Student</option>
                      <option value="DAY">Day Student</option>
                      <option value="BOARDER">Boarding Student</option>
                    </select>
                    <input
                      placeholder="Emergency Contact"
                      value={admForm.emergencyContact}
                      onChange={(e) => setAdmForm({ ...admForm, emergencyContact: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  {admCurriculumPreview.length > 0 && (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2 text-xs">
                      <p className="font-semibold text-slate-800 dark:text-slate-200">
                        Curriculum Subjects Preview ({admCurriculumPreview.length})
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {admCurriculumPreview
                          .filter((s) => s.is_compulsory === 1)
                          .map((s) => (
                            <span
                              key={s.subject_id}
                              className="px-2 py-0.5 rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono"
                            >
                              {s.subject_code} — {s.subject_name} (Compulsory · Coef {s.coefficient})
                            </span>
                          ))}
                      </div>
                      {admCurriculumPreview.some((s) => s.is_compulsory === 0) && (
                        <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                          <p className="text-slate-600 dark:text-slate-400">Select Optional Elective Subjects:</p>
                          <div className="flex flex-wrap gap-3">
                            {admCurriculumPreview
                              .filter((s) => s.is_compulsory === 0)
                              .map((opt) => {
                                const checked = admForm.selectedElectiveIds.includes(opt.subject_id);
                                return (
                                  <label key={opt.subject_id} className="inline-flex items-center gap-1.5 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        const next = e.target.checked
                                          ? [...admForm.selectedElectiveIds, opt.subject_id]
                                          : admForm.selectedElectiveIds.filter((id) => id !== opt.subject_id);
                                        setAdmForm({ ...admForm, selectedElectiveIds: next });
                                      }}
                                    />
                                    <span>
                                      {opt.subject_code} — {opt.subject_name} (Coef {opt.coefficient})
                                    </span>
                                  </label>
                                );
                              })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => saveAdmission(false)}
                      className="px-4 py-2 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Save Incomplete Draft
                    </button>
                    <button
                      type="button"
                      onClick={() => saveAdmission(true)}
                      className="px-5 py-2 text-sm font-semibold rounded-lg bg-[#0F2942] text-white hover:bg-[#163A5C]"
                    >
                      Submit Application
                    </button>
                  </div>
                </div>

                {/* Upload Documents / Report Card OCR */}
                {admissions.length > 0 && (
                  <form
                    onSubmit={handleDocumentUpload}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
                  >
                    <h2 className="font-display text-base font-bold">
                      Upload Supporting Documents &amp; Previous Report Card (OCR Assisted)
                    </h2>
                    <div className="grid sm:grid-cols-3 gap-3 text-sm">
                      <select
                        required
                        value={docUploadTargetId ?? admissions[0]?.id ?? ''}
                        onChange={(e) => setDocUploadTargetId(Number(e.target.value))}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        {admissions.map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.application_number} — {a.student_full_name}
                          </option>
                        ))}
                      </select>
                      <select
                        value={docType}
                        onChange={(e) => setDocType(e.target.value)}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="REPORT_CARD">Previous Report Card (runs OCR)</option>
                        <option value="STUDENT_PHOTO">Student Photograph</option>
                        <option value="BIRTH_CERTIFICATE">Birth Certificate</option>
                        <option value="ADMISSION_EXTRA">Other Admission Document</option>
                      </select>
                      <input
                        required
                        type="file"
                        accept=".jpg,.jpeg,.png,.pdf"
                        onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                        className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
                      />
                    </div>
                    <button
                      disabled={uploadingDoc}
                      type="submit"
                      className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-[#0F2942] text-white hover:bg-[#163A5C] disabled:opacity-50"
                    >
                      <Upload className="w-4 h-4" />
                      {uploadingDoc ? 'Uploading & Processing...' : 'Upload Document Securely'}
                    </button>
                  </form>
                )}

                {/* Applications List */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                  <h2 className="font-display text-base font-bold mb-4">My Admission Applications</h2>
                  {admissions.length === 0 ? (
                    <p className="text-sm text-slate-500">No applications created yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {admissions.map((adm) => (
                        <div key={adm.id} className="py-4 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="font-semibold text-base">{adm.student_full_name}</p>
                              <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                                {adm.application_number} · Status: {adm.status} · Requested: {adm.requested_class_name || 'N/A'}
                                {adm.trade_code ? ` · Trade: ${adm.trade_code}` : ''}
                                {adm.stream_code ? ` · Stream: ${adm.stream_code}` : ''}
                              </p>
                            </div>
                            {['DRAFT', 'CORRECTION_REQUESTED'].includes(adm.status) && (
                              <button
                                type="button"
                                onClick={() => {
                                  let parsedElectives: number[] = [];
                                  try {
                                    parsedElectives = JSON.parse(adm.selected_elective_ids_json || '[]');
                                  } catch {
                                    parsedElectives = [];
                                  }
                                  setEditingAdmissionId(adm.id);
                                  setAdmForm({
                                    studentFullName: adm.student_full_name,
                                    dateOfBirth: adm.date_of_birth,
                                    gender: adm.gender || 'Female',
                                    nationality: adm.nationality,
                                    previousSchool: adm.previous_school,
                                    previousAcademicYear: adm.previous_academic_year,
                                    previousClass: adm.previous_class,
                                    educationSystem: adm.education_system || '',
                                    pathwayType: adm.pathway_type || '',
                                    tradeId: adm.trade_id ? String(adm.trade_id) : '',
                                    streamId: adm.stream_id ? String(adm.stream_id) : '',
                                    requestedClassId: adm.requested_class_id ? String(adm.requested_class_id) : '',
                                    studentCategory: adm.student_category || 'NEW',
                                    selectedElectiveIds: Array.isArray(parsedElectives) ? parsedElectives.map(Number) : [],
                                    parentFullName: adm.parent_full_name,
                                    telephone: adm.telephone,
                                    email: adm.email,
                                    residentialAddress: adm.residential_address,
                                    emergencyContact: adm.emergency_contact,
                                  });
                                }}
                                className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700"
                              >
                                Resume / Edit
                              </button>
                            )}
                          </div>
                          {adm.correction_note && (
                            <p className="text-xs text-amber-700 dark:text-amber-400">
                              Correction Requested: {adm.correction_note}
                            </p>
                          )}
                          {adm.rejection_reason && (
                            <p className="text-xs text-rose-700 dark:text-rose-400">
                              Rejection Reason: {adm.rejection_reason}
                            </p>
                          )}
                          {adm.documents.length > 0 && (
                            <div className="flex flex-wrap gap-3 pt-1 text-xs">
                              {adm.documents.map((d) => (
                                <button
                                  key={d.id}
                                  type="button"
                                  onClick={() => openProtectedFile(`/api/documents/${d.id}/download`)}
                                  className="text-[#0F2942] dark:text-amber-400 underline font-medium"
                                >
                                  {d.doc_type}: {d.original_filename}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'fees' && (
              <div className="space-y-6">
                <div>
                  <h1 className="font-display text-2xl font-bold">School Fees &amp; Installment Schedules</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Track confirmed payments, pending verifications, installment progress, and exact deadlines.
                  </p>
                </div>

                {invoices.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
                    No student fee invoices yet. Invoices are created automatically when a student application is approved.
                  </div>
                ) : (
                  <div className="space-y-6">
                    {invoices.map((inv) => {
                      const remaining = Math.max(0, inv.total_amount - inv.confirmed_paid);
                      const pct = inv.total_amount > 0 ? Math.min(100, Math.round((inv.confirmed_paid / inv.total_amount) * 100)) : 0;

                      return (
                        <div
                          key={inv.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5"
                        >
                          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                            <div>
                              <p className="text-xs font-mono text-slate-500 dark:text-slate-400">
                                {inv.invoice_number} · {inv.student_name} ({inv.student_reg_no}) · Due {inv.due_date}
                              </p>
                              <h2 className="font-display text-lg font-bold mt-1">{inv.title}</h2>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => viewStudentFeeSnapshot(inv.student_id, inv.student_name)}
                                className="px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                              >
                                Enrollment Fee Snapshot
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setSelectedInvoiceId(inv.id);
                                  setSelectedInstallmentId(null);
                                  setProofForm((p) => ({ ...p, amountSubmitted: String(remaining) }));
                                  setTab('pay');
                                }}
                                disabled={remaining <= 0}
                                className="px-4 py-2 text-xs font-semibold rounded-lg bg-[#0F2942] text-white hover:bg-[#163A5C] disabled:opacity-40 whitespace-nowrap"
                              >
                                Pay via Mobile Money
                              </button>
                            </div>
                          </div>

                          {/* Progress Tracker */}
                          <div>
                            <div className="flex justify-between text-xs font-mono mb-1.5 tabular-nums">
                              <span>
                                Confirmed: {formatMoney(inv.confirmed_paid, school.currency, lang)} / {formatMoney(inv.total_amount, school.currency, lang)} ({pct}%)
                              </span>
                              <span>Outstanding: {formatMoney(remaining, school.currency, lang)}</span>
                            </div>
                            <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div className="h-full bg-emerald-600 transition-all" style={{ width: `${pct}%` }} />
                            </div>
                            {inv.pending_submitted > 0 && (
                              <p className="mt-1.5 text-xs text-amber-700 dark:text-amber-400 font-mono">
                                Pending Administrator Verification: {formatMoney(inv.pending_submitted, school.currency, lang)} (does not reduce balance until confirmed)
                              </p>
                            )}
                          </div>

                          {/* Installment Plan Selection or Active Schedule */}
                          {!inv.installmentPlan && remaining > 0 && policies.length > 0 && (() => {
                            const matching = policies.filter((pol) => !pol.class_id || pol.class_id === inv.class_id);
                            if (matching.length === 0) return null;
                            return (
                              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                                <span className="text-xs text-slate-600 dark:text-slate-400">
                                  Select an approved installment schedule to split this balance and enable automatic reminders:
                                </span>
                                <div className="flex flex-wrap gap-2">
                                  {matching.map((pol) => (
                                    <button
                                      key={pol.id}
                                      type="button"
                                      onClick={() => handleSelectInstallmentPlan(inv.id, pol.id)}
                                      className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                                    >
                                      Activate: {pol.name} ({pol.num_installments} tranches{pol.class_name ? ` · ${pol.class_name}` : ''})
                                    </button>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}

                          {inv.installmentSchedules.length > 0 && (
                            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
                              <table className="w-full text-xs text-left">
                                <thead className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                                  <tr>
                                    <th className="py-2 pr-4">Tranche</th>
                                    <th className="py-2 pr-4">Deadline</th>
                                    <th className="py-2 pr-4 text-right">Amount Due</th>
                                    <th className="py-2 pr-4 text-right">Confirmed Paid</th>
                                    <th className="py-2 pr-4">Status</th>
                                    <th className="py-2 text-right">Action</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                  {inv.installmentSchedules.map((sch) => {
                                    const schRem = Math.max(0, sch.amount_due - sch.amount_paid);
                                    const daysDiff = Math.ceil((new Date(sch.due_date).getTime() - Date.now()) / 86400_000);
                                    return (
                                      <tr key={sch.id}>
                                        <td className="py-2.5 pr-4 font-semibold">Installment #{sch.installment_number}</td>
                                        <td className="py-2.5 pr-4 font-mono">
                                          {sch.due_date} ·{' '}
                                          {sch.status === 'PAID'
                                            ? 'Settled'
                                            : daysDiff >= 0
                                              ? `${daysDiff}d remaining`
                                              : `${Math.abs(daysDiff)}d overdue`}
                                        </td>
                                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                                          {formatMoney(sch.amount_due, school.currency, lang)}
                                        </td>
                                        <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                                          {formatMoney(sch.amount_paid, school.currency, lang)}
                                        </td>
                                        <td className="py-2.5 pr-4 font-semibold">{sch.status}</td>
                                        <td className="py-2.5 text-right">
                                          {schRem > 0 && (
                                            <button
                                              type="button"
                                              onClick={() => {
                                                setSelectedInvoiceId(inv.id);
                                                setSelectedInstallmentId(sch.id);
                                                setProofForm((p) => ({ ...p, amountSubmitted: String(schRem) }));
                                                setTab('pay');
                                              }}
                                              className="font-semibold text-[#0F2942] dark:text-amber-400 hover:underline"
                                            >
                                              Pay Tranche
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
                        </div>
                      );
                    })}
                  </div>
                )}

                {feeSnapshotView && (
                  <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs">
                    <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                      <div>
                        <h2 className="font-display text-base font-bold">
                          Enrollment Fee Snapshot &amp; Adjustments — {feeSnapshotView.studentName}
                        </h2>
                        <p className="text-slate-500">
                          Locked fee configuration captured at student enrollment (protected from future fee edits).
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setFeeSnapshotView(null)}
                        className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold"
                      >
                        Close
                      </button>
                    </div>
                    {feeSnapshotView.snapshots.length === 0 ? (
                      <p className="text-slate-500">No historical snapshot recorded for this student yet.</p>
                    ) : (
                      feeSnapshotView.snapshots.map((snap) => {
                        let items: Array<{ title: string; category: string; amount: number; dueDate: string }> = [];
                        try {
                          items = JSON.parse(snap.fee_items_json || '[]');
                        } catch {
                          items = [];
                        }
                        return (
                          <div key={snap.id} className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                            <p className="font-mono font-semibold">
                              Captured {snap.created_at.slice(0, 10)} · {snap.education_system || 'System'} / {snap.pathway_type || 'General'} · Category: {snap.student_category} · Total Billed: {formatMoney(snap.total_billed, school.currency, lang)}
                            </p>
                            <div className="grid sm:grid-cols-2 gap-1.5">
                              {items.map((it, idx) => (
                                <div key={idx} className="flex justify-between p-2 rounded border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                                  <span>{it.title} ({it.category})</span>
                                  <span className="font-mono font-semibold">{formatMoney(it.amount, school.currency, lang)}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        );
                      })
                    )}
                    {feeSnapshotView.adjustments.length > 0 && (
                      <div className="space-y-1.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                        <h3 className="font-bold text-slate-700 dark:text-slate-300">Approved Discounts &amp; Adjustments</h3>
                        {feeSnapshotView.adjustments.map((adj) => (
                          <div key={adj.id} className="p-2.5 rounded border border-slate-200 dark:border-slate-800 flex justify-between gap-3">
                            <span>
                              <strong>{adj.adjustment_type}</strong> on {adj.invoice_number} — {adj.reason}
                            </span>
                            <span className="font-mono font-semibold">
                              {adj.amount_delta >= 0 ? '+' : ''}
                              {formatMoney(adj.amount_delta, school.currency, lang)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {tab === 'pay' && (
              <div className="space-y-6">
                <div>
                  <h1 className="font-display text-2xl font-bold">Mobile Money Payment Instructions &amp; Proof Submission</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Transfer directly to the school’s official active MTN Mobile Money or Orange Money account, then submit your proof below for administrator verification.
                  </p>
                </div>

                {paymentAccounts.length === 0 ? (
                  <div className="rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/30 p-6 text-sm text-amber-900 dark:text-amber-200">
                    The school has not activated an MTN Mobile Money or Orange Money receiving account yet. Contact the school bursar.
                  </div>
                ) : invoices.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-sm text-slate-500">
                    No payable invoices found.
                  </div>
                ) : (
                  <div className="grid lg:grid-cols-12 gap-6">
                    {/* Payment Instruction Card */}
                    <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-500 mb-1.5">Select Fee Invoice</label>
                        <select
                          value={selectedInvoiceId ?? ''}
                          onChange={(e) => {
                            const id = Number(e.target.value);
                            setSelectedInvoiceId(id);
                            const found = invoices.find((i) => i.id === id);
                            if (found) {
                              setProofForm((p) => ({
                                ...p,
                                amountSubmitted: String(Math.max(0, found.total_amount - found.confirmed_paid)),
                              }));
                            }
                          }}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        >
                          {invoices.map((inv) => (
                            <option key={inv.id} value={inv.id}>
                              {inv.student_name} — {inv.title} ({formatMoney(Math.max(0, inv.total_amount - inv.confirmed_paid), school.currency, lang)} due)
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <span className="block text-xs font-semibold text-slate-500 mb-1.5">Active Mobile Money Method</span>
                        <div className="flex gap-2 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                          {paymentAccounts.map((acc) => (
                            <button
                              key={acc.method}
                              type="button"
                              onClick={() => setSelectedMethod(acc.method)}
                              className={`flex-1 py-2 px-3 rounded-md text-xs font-semibold transition-colors ${
                                selectedMethod === acc.method
                                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                                  : 'text-slate-600 dark:text-slate-400'
                              }`}
                            >
                              {acc.method === 'MTN_MOMO' ? t(lang, 'mtnMomo') : t(lang, 'orangeMoney')}
                            </button>
                          ))}
                        </div>
                      </div>

                      {activeAccount && activeInvoice && (
                        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3 text-sm">
                          <div>
                            <span className="text-xs text-slate-500 block">School</span>
                            <span className="font-bold">{school.name}</span>
                          </div>
                          <div>
                            <span className="text-xs text-slate-500 block">Registered Account Holder</span>
                            <span className="font-semibold">{activeAccount.account_holder_name}</span>
                          </div>
                          <div>
                            <span className="text-xs text-slate-500 block">Official Receiving Number</span>
                            <div className="mt-1 flex items-center justify-between gap-2">
                              <span className="font-mono text-lg font-bold tracking-wide">{activeAccount.phone_number}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(activeAccount.phone_number);
                                  setCopiedPhone(true);
                                  setTimeout(() => setCopiedPhone(false), 2000);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                              >
                                {copiedPhone ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                {copiedPhone ? t(lang, 'copied') : t(lang, 'copyNumber')}
                              </button>
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                            <div>
                              <span className="text-slate-500 block">Student &amp; Reg No</span>
                              <span className="font-semibold">{activeInvoice.student_name} ({activeInvoice.student_reg_no})</span>
                            </div>
                            <div>
                              <span className="text-slate-500 block">Deadline</span>
                              <span className="font-mono font-semibold">{activeInvoice.due_date}</span>
                            </div>
                          </div>
                          {activeAccount.instructions && (
                            <p className="text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-slate-800">
                              {activeAccount.instructions}
                            </p>
                          )}
                        </div>
                      )}
                    </div>

                    {/* Payment Proof Upload Form */}
                    <form
                      onSubmit={handleProofSubmit}
                      className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-sm"
                    >
                      <h2 className="font-display text-lg font-bold">{t(lang, 'submitProof')}</h2>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        Only submit after completing your Mobile Money transfer. Initial status is always <strong>PENDING ADMINISTRATOR VERIFICATION</strong>.
                      </p>

                      <div className="grid sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-xs font-semibold text-slate-500 mb-1">
                            Amount Transferred ({school.currency}) *
                          </label>
                          <input
                            required
                            type="number"
                            min="1"
                            step="any"
                            value={proofForm.amountSubmitted}
                            onChange={(e) => setProofForm({ ...proofForm, amountSubmitted: e.target.value })}
                            className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-500 mb-1">
                            Sender Mobile Money Number *
                          </label>
                          <input
                            required
                            placeholder="e.g. +237 670 00 00 00"
                            value={proofForm.senderNumber}
                            onChange={(e) => setProofForm({ ...proofForm, senderNumber: e.target.value })}
                            className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-semibold text-slate-500 mb-1">
                            Mobile Money Transaction ID / Ref *
                          </label>
                          <input
                            required
                            placeholder="e.g. MP261209.1422.A98211"
                            value={proofForm.transactionRef}
                            onChange={(e) => setProofForm({ ...proofForm, transactionRef: e.target.value })}
                            className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-xs font-semibold text-slate-500 mb-1">Date *</label>
                            <input
                              required
                              type="date"
                              value={proofForm.transactionDate}
                              onChange={(e) => setProofForm({ ...proofForm, transactionDate: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </div>
                          <div>
                            <label className="block text-xs font-semibold text-slate-500 mb-1">Time</label>
                            <input
                              type="time"
                              value={proofForm.transactionTime}
                              onChange={(e) => setProofForm({ ...proofForm, transactionTime: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </div>
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-500 mb-1">
                          Payment Proof Screenshot or Receipt (JPG, PNG, PDF — Max 10 MB) *
                        </label>
                        <input
                          required
                          type="file"
                          accept=".jpg,.jpeg,.png,.pdf"
                          onChange={(e) => setProofFile(e.target.files?.[0] ?? null)}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-500 mb-1">Optional Note to Bursar</label>
                        <input
                          placeholder="Any additional transaction details"
                          value={proofForm.notes}
                          onChange={(e) => setProofForm({ ...proofForm, notes: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                      </div>

                      <button
                        disabled={submittingProof}
                        type="submit"
                        className="w-full py-2.5 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C] disabled:opacity-50"
                      >
                        {submittingProof ? 'Uploading Proof...' : t(lang, 'submitProof')}
                      </button>
                    </form>
                  </div>
                )}
              </div>
            )}

            {tab === 'receipts' && (
              <div className="space-y-8">
                <div>
                  <h1 className="font-display text-2xl font-bold">Payment Verification Status &amp; Official PDF Receipts</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Official A4 PDF receipts become available for immediate download and printing as soon as the school administrator confirms your submission.
                  </p>
                </div>

                {/* Official Confirmed Receipts */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                  <h2 className="font-display text-base font-bold mb-4">Official Confirmed Receipts</h2>
                  {receipts.length === 0 ? (
                    <p className="text-sm text-slate-500">
                      No official receipts issued yet. Receipts appear immediately once a payment submission is confirmed.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-slate-800">
                      {receipts.map((rc) => (
                        <div key={rc.id} className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div>
                            <p className="font-mono font-bold text-sm">
                              {rc.receipt_number} · {rc.status}
                            </p>
                            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                              {rc.student_name} ({rc.student_reg_no}) · {formatMoney(rc.amount, rc.currency, lang)} · {rc.payment_method} · Ref: {rc.transaction_ref}
                            </p>
                            <p className="text-xs font-mono text-slate-500 mt-0.5">
                              Verification Code: {rc.verification_code}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            <button
                              type="button"
                              onClick={() => openProtectedFile(`/api/receipts/${rc.id}/pdf`, false)}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white hover:bg-emerald-600 whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5" />
                              {t(lang, 'downloadReceipt')}
                            </button>
                            <button
                              type="button"
                              onClick={() => openProtectedFile(`/api/receipts/${rc.id}/pdf`, true)}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Print
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* All Payment Submissions */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                  <h2 className="font-display text-base font-bold mb-4">Payment Proof Submissions History</h2>
                  {submissions.length === 0 ? (
                    <p className="text-sm text-slate-500">No payment proofs submitted yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <tr>
                            <th className="py-2 pr-4">Submission Ref</th>
                            <th className="py-2 pr-4">Student</th>
                            <th className="py-2 pr-4">Method &amp; Tx ID</th>
                            <th className="py-2 pr-4 text-right">Amount</th>
                            <th className="py-2 pr-4">Status</th>
                            <th className="py-2 text-right">Evidence</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {submissions.map((sub) => (
                            <tr key={sub.id}>
                              <td className="py-3 pr-4 font-mono font-semibold">{sub.submission_ref}</td>
                              <td className="py-3 pr-4">{sub.student_name}</td>
                              <td className="py-3 pr-4 font-mono">
                                {sub.payment_method} · {sub.transaction_ref}
                              </td>
                              <td className="py-3 pr-4 text-right font-mono tabular-nums">
                                {formatMoney(sub.amount_submitted, school.currency, lang)}
                              </td>
                              <td className="py-3 pr-4 font-semibold">{sub.status.replace(/_/g, ' ')}</td>
                              <td className="py-3 text-right">
                                {sub.proof_id && (
                                  <button
                                    type="button"
                                    onClick={() => openProtectedFile(`/api/payments/proofs/${sub.proof_id}/download`)}
                                    className="text-[#0F2942] dark:text-amber-400 underline font-medium"
                                  >
                                    View Proof
                                  </button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'schedule' && (
              <div className="space-y-6 text-xs">
                <div>
                  <h1 className="font-display text-2xl font-bold">
                    {lang === 'fr' ? 'Assiduité, Emploi du temps & Événements' : 'Child Attendance, Timetable & School Calendar'}
                  </h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Track attendance registers, weekly class schedules, upcoming events, and submit student absence requests.
                  </p>
                </div>

                <div className="grid lg:grid-cols-2 gap-6">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
                    <h2 className="font-display text-base font-bold">Recent Attendance Records ({attendanceRecords.length})</h2>
                    {attendanceRecords.length === 0 ? (
                      <p className="text-slate-500">No attendance entries recorded yet.</p>
                    ) : (
                      <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                        {attendanceRecords.map((a) => (
                          <div key={a.id} className="py-2 flex justify-between items-center">
                            <span>
                              <strong className="font-mono">{a.attendance_date}</strong> · {a.student_name} ({a.class_name || 'Class'})
                            </span>
                            <span className="font-mono font-bold">{a.status}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await apiJson('/api/school/leave-requests', {
                          method: 'POST',
                          body: JSON.stringify({ ...leaveForm, studentId: leaveForm.studentId ? Number(leaveForm.studentId) : null }),
                        });
                        setBannerSuccess('Student leave / excuse request submitted.');
                        setLeaveForm((p) => ({ ...p, reason: '' }));
                        await loadAll();
                      } catch (err) {
                        setBannerError((err as Error).message);
                      }
                    }}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3"
                  >
                    <h2 className="font-display text-base font-bold">Submit Student Absence / Excuse Request</h2>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        required
                        value={leaveForm.studentId}
                        onChange={(e) => setLeaveForm({ ...leaveForm, studentId: e.target.value })}
                        className="px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">Select Child...</option>
                        {students.map((st) => (
                          <option key={st.id} value={st.id}>
                            {st.full_name}
                          </option>
                        ))}
                      </select>
                      <select
                        value={leaveForm.leaveType}
                        onChange={(e) => setLeaveForm({ ...leaveForm, leaveType: e.target.value })}
                        className="px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="MEDICAL">Medical Excuse</option>
                        <option value="FAMILY">Family Matter</option>
                        <option value="OFFICIAL">Official / Travel</option>
                      </select>
                      <input
                        required
                        type="date"
                        value={leaveForm.startDate}
                        onChange={(e) => setLeaveForm({ ...leaveForm, startDate: e.target.value })}
                        className="px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        required
                        type="date"
                        value={leaveForm.endDate}
                        onChange={(e) => setLeaveForm({ ...leaveForm, endDate: e.target.value })}
                        className="px-2.5 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <textarea
                      required
                      rows={2}
                      placeholder="Explain reason..."
                      value={leaveForm.reason}
                      onChange={(e) => setLeaveForm({ ...leaveForm, reason: e.target.value })}
                      className="w-full px-3 py-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <button type="submit" className="px-4 py-2 rounded bg-[#0F2942] text-white font-semibold">
                      Submit Request
                    </button>
                    {leaveRequests.length > 0 && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1">
                        {leaveRequests.map((lr) => (
                          <div key={lr.id} className="flex justify-between">
                            <span>
                              {lr.student_name || 'Student'} · {lr.leave_type} ({lr.start_date})
                            </span>
                            <span className="font-mono font-bold">{lr.status}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </form>
                </div>

                <div className="grid lg:grid-cols-2 gap-6">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
                    <h2 className="font-display text-base font-bold">Class Timetable ({timetableSlots.length})</h2>
                    {timetableSlots.length === 0 ? (
                      <p className="text-slate-500">No timetable periods assigned yet.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {timetableSlots.map((sl) => (
                          <div key={sl.id} className="py-2 flex justify-between gap-2">
                            <span>
                              <strong>{sl.class_name}</strong> · Day {sl.day_of_week} · {sl.start_time}–{sl.end_time}
                            </span>
                            <span>
                              {sl.subject_name} {sl.room_label ? `(${sl.room_label})` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
                    <h2 className="font-display text-base font-bold">School Events Calendar ({schoolEvents.length})</h2>
                    {schoolEvents.length === 0 ? (
                      <p className="text-slate-500">No upcoming events scheduled.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {schoolEvents.map((ev) => (
                          <div key={ev.id} className="py-2">
                            <p className="font-bold">
                              {lang === 'fr' ? ev.title_fr || ev.title_en : ev.title_en} ·{' '}
                              <span className="font-mono text-slate-500">{ev.start_date}</span>
                            </p>
                            {ev.location && <p className="text-slate-500">{ev.location}</p>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {tab === 'messages' && (
              <div className="space-y-6 text-xs">
                <div>
                  <h1 className="font-display text-2xl font-bold">Direct School Messaging</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Communicate directly with school teachers, principals, admissions officers, and bursars.
                  </p>
                </div>

                <form
                  onSubmit={async (e) => {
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
                      setBannerSuccess('Message sent to school staff.');
                      setMsgForm((p) => ({ ...p, subject: '', body: '' }));
                      await loadAll();
                    } catch (err) {
                      setBannerError((err as Error).message);
                    }
                  }}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3"
                >
                  <div className="grid sm:grid-cols-3 gap-2">
                    <select
                      value={msgForm.recipientUserId}
                      onChange={(e) => setMsgForm({ ...msgForm, recipientUserId: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">School Administration Office</option>
                      {contacts.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.full_name} ({c.role.replace(/_/g, ' ')})
                        </option>
                      ))}
                    </select>
                    <select
                      value={msgForm.studentId}
                      onChange={(e) => setMsgForm({ ...msgForm, studentId: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">Regarding Child (optional)</option>
                      {students.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.full_name}
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      placeholder="Subject"
                      value={msgForm.subject}
                      onChange={(e) => setMsgForm({ ...msgForm, subject: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <textarea
                    required
                    rows={3}
                    placeholder="Write your inquiry or note..."
                    value={msgForm.body}
                    onChange={(e) => setMsgForm({ ...msgForm, body: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold">
                    Send Message
                  </button>
                </form>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
                  <h2 className="font-display text-base font-bold">Messages ({messages.length})</h2>
                  {messages.length === 0 ? (
                    <p className="text-slate-500">No messages yet.</p>
                  ) : (
                    messages.map((m) => (
                      <div key={m.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
                        <div className="flex flex-wrap justify-between gap-2">
                          <span className="font-bold text-sm">{m.subject}</span>
                          <span className="font-mono text-slate-500">
                            {m.sender_name} → {m.recipient_name || 'School'} · {m.created_at.slice(0, 16)}
                          </span>
                        </div>
                        <p className="text-slate-700 dark:text-slate-300 whitespace-pre-line">{m.body}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}

            {tab === 'settings' && (
              <div className="space-y-6">
                <form
                  onSubmit={savePreferences}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 max-w-xl space-y-4 text-sm"
                >
                  <h1 className="font-display text-xl font-bold">Communication &amp; Reminder Preferences</h1>
                  <p className="text-xs text-slate-500">
                    Manage automated Email and WhatsApp installment reminder preferences. Contractual financial notifications remain active.
                  </p>
                  <label className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={prefs.emailReminders}
                      onChange={(e) => setPrefs({ ...prefs, emailReminders: e.target.checked })}
                    />
                    <span>Receive scheduled installment reminders via Email</span>
                  </label>
                  <label className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={prefs.whatsappReminders}
                      onChange={(e) => setPrefs({ ...prefs, whatsappReminders: e.target.checked })}
                    />
                    <span>Receive scheduled installment reminders via WhatsApp</span>
                  </label>
                  <label className="flex items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={prefs.academicAlerts}
                      onChange={(e) => setPrefs({ ...prefs, academicAlerts: e.target.checked })}
                    />
                    <span>Receive academic report card &amp; admission notifications</span>
                  </label>
                  <button
                    type="submit"
                    className="px-5 py-2 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C]"
                  >
                    Save Preferences
                  </button>
                </form>

                <ChangePasswordCard
                  lang={lang}
                  onSuccess={(msg) => setBannerSuccess(msg)}
                  onError={(err) => setBannerError(err)}
                />
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
