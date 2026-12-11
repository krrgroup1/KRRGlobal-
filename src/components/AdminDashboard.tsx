import { useEffect, useState } from 'react';
import {
  Activity,
  Award,
  Bell,
  BookOpen,
  Briefcase,
  Building2,
  CalendarDays,
  CheckCircle2,
  CreditCard,
  Download,
  FileCheck2,
  Globe,
  KeyRound,
  LayoutGrid,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  PenTool,
  Plus,
  RefreshCw,
  ScanSearch,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sun,
  ToggleLeft,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  Wrench,
  X,
} from 'lucide-react';
import { apiFormData, apiJson, fetchAuthenticatedBlob, setActiveSchoolOverride } from '../api';
import { formatMoney, Lang, t } from '../i18n';
import type {
  AcademicClass,
  Admission,
  EducationStream,
  FeeStructure,
  OcrExtraction,
  OfficialReceipt,
  ParentSummary,
  PaymentAccount,
  PaymentSubmission,
  ReportCardResponse,
  SaasPaymentSubmission,
  SaasSubscriptionPlan,
  School,
  StaffProfile,
  Student,
  StudentSubjectEnrolment,
  TechnicalTrade,
  TenantSubscriptionSummary,
  User,
} from '../types';
import { ChangePasswordCard } from './ChangePasswordCard';
import { AcademicStructurePanel } from './admin/AcademicStructurePanel';
import { BrandingAndSignaturePanel } from './admin/BrandingAndSignaturePanel';
import { FeeManagementPanel } from './admin/FeeManagementPanel';
import { ReportCardScannerPanel } from './admin/ReportCardScannerPanel';
import { SaasPlatformPanel } from './admin/SaasPlatformPanel';
import { SchoolOperationsPanel } from './admin/SchoolOperationsPanel';
import { TeacherManagementPanel } from './admin/TeacherManagementPanel';
import { TradesStreamsSubjectsPanel } from './admin/TradesStreamsSubjectsPanel';
import { WebsiteAndAdsensePanel } from './admin/WebsiteAndAdsensePanel';

interface AdminDashboardProps {
  user: User;
  initialSchool: School | null;
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onLogout: () => void;
}

type AdminTab =
  | 'saas_control'
  | 'overview'
  | 'subscription'
  | 'verify_payments'
  | 'momo_config'
  | 'fees_config'
  | 'admissions_ocr'
  | 'academics'
  | 'teachers_marks'
  | 'operations'
  | 'hr_staff'
  | 'messaging'
  | 'modules_resources'
  | 'academic_structure'
  | 'curriculum_trades'
  | 'report_scanner'
  | 'reminders'
  | 'branding_signatures'
  | 'website_adsense'
  | 'security'
  | 'health_deploy';

export function AdminDashboard({
  user,
  initialSchool,
  lang,
  onChangeLang,
  theme,
  onToggleTheme,
  onLogout,
}: AdminDashboardProps) {
  const isSuperAdmin = user.role === 'platform_super_admin';
  const canFinance = ['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'].includes(user.role);
  const canAdmissions = ['platform_super_admin', 'school_owner', 'principal', 'admissions_officer'].includes(user.role);
  const canAcademics = ['platform_super_admin', 'school_owner', 'principal', 'teacher'].includes(user.role);
  const canSettings = ['platform_super_admin', 'school_owner', 'principal'].includes(user.role);
  const canSignature = ['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'].includes(user.role);

  const defaultTab: AdminTab = isSuperAdmin
    ? 'saas_control'
    : canFinance
      ? 'overview'
      : canAdmissions
        ? 'admissions_ocr'
        : canAcademics
          ? 'academics'
          : 'health_deploy';

  const [tab, setTab] = useState<AdminTab>(defaultTab);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [school, setSchool] = useState<School | null>(initialSchool);
  const [allSchools, setAllSchools] = useState<School[]>([]);
  const [selectedSchoolId, setSelectedSchoolId] = useState<number | null>(initialSchool?.id ?? null);

  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');

  // Finance state
  const [financeDash, setFinanceDash] = useState<{
    counts: Record<string, number>;
    revenue: Record<string, number>;
    outstanding: { outstanding_fees: number };
    ledger: Array<Record<string, unknown>>;
    auditLogs: Array<Record<string, unknown>>;
  } | null>(null);
  const [submissions, setSubmissions] = useState<PaymentSubmission[]>([]);
  const [receipts, setReceipts] = useState<OfficialReceipt[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [proofPreviewUrl, setProofPreviewUrl] = useState<{ url: string; mime: string; name: string } | null>(null);
  const [verifyNotes, setVerifyNotes] = useState<Record<number, string>>({});
  const [confirmAmounts, setConfirmAmounts] = useState<Record<number, string>>({});

  // Mobile Money accounts
  const [momoForm, setMomoForm] = useState({
    accountHolderName: '',
    phoneNumber: '',
    instructions: 'Dial *126# (MTN MoMo), transfer exact fee amount, and upload your transaction SMS/screenshot.',
    isActive: true,
  });
  const [omForm, setOmForm] = useState({
    accountHolderName: '',
    phoneNumber: '',
    instructions: 'Dial #150# (Orange Money), transfer exact fee amount, and upload your confirmation screenshot.',
    isActive: true,
  });

  // Admissions & OCR
  const [admissions, setAdmissions] = useState<Admission[]>([]);
  const [extractions, setExtractions] = useState<OcrExtraction[]>([]);
  const [assignClassByAdm, setAssignClassByAdm] = useState<Record<number, string>>({});
  const [admNoteById, setAdmNoteById] = useState<Record<number, string>>({});

  // Academics & Config
  const [students, setStudents] = useState<Student[]>([]);
  const [parents, setParents] = useState<ParentSummary[]>([]);
  const [acadConfig, setAcadConfig] = useState<{
    academicYears: Array<{ id: number; name: string; is_current: number }>;
    classes: AcademicClass[];
    subjects: Array<{ id: number; name: string; code: string; coefficient: number }>;
    trades?: TechnicalTrade[];
    streams?: EducationStream[];
    feeStructures: FeeStructure[];
  }>({ academicYears: [], classes: [], subjects: [], trades: [], streams: [], feeStructures: [] });
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [transcriptView, setTranscriptView] = useState<{
    student: { full_name: string; student_reg_no: string; class_name?: string | null };
    cumulativeAverage: number;
    totalCoefficient: number;
    results: Array<Record<string, unknown>>;
  } | null>(null);
  const [studentAccountTarget, setStudentAccountTarget] = useState<Student | null>(null);
  const [studentAccountForm, setStudentAccountForm] = useState({ email: '', password: '' });

  const [newStaff, setNewStaff] = useState({ fullName: '', email: '', phone: '', role: 'bursar', password: '' });
  const [gradeForm, setGradeForm] = useState({
    studentId: '',
    subjectId: '',
    term: 'Term 1',
    caScore: '',
    practicalScore: '',
    examScore: '',
    isPublished: true,
  });
  const [gradeStudentSubjects, setGradeStudentSubjects] = useState<StudentSubjectEnrolment[]>([]);
  const [reportCardView, setReportCardView] = useState<ReportCardResponse | null>(null);

  // Direct Student Enrollment (Single & Batch)
  const [enrollMode, setEnrollMode] = useState<'single' | 'batch'>('single');
  const [enrollingBusy, setEnrollingBusy] = useState(false);
  const [parentLinkMode, setParentLinkMode] = useState<'new' | 'existing'>('new');
  const [singleEnroll, setSingleEnroll] = useState({
    studentFullName: '',
    classId: '',
    tradeId: '',
    streamId: '',
    studentCategory: 'NEW',
    dateOfBirth: '',
    gender: '',
    nationality: '',
    existingParentId: '',
    parentFullName: '',
    parentEmail: '',
    parentPhone: '',
    whatsappNumber: '',
    parentPassword: '',
  });
  const [batchRows, setBatchRows] = useState<
    Array<{
      studentFullName: string;
      classId: string;
      dateOfBirth: string;
      gender: string;
      parentFullName: string;
      parentEmail: string;
      parentPhone: string;
      parentPassword: string;
    }>
  >([
    {
      studentFullName: '',
      classId: '',
      dateOfBirth: '',
      gender: '',
      parentFullName: '',
      parentEmail: '',
      parentPhone: '',
      parentPassword: '',
    },
  ]);
  const [showCsvImport, setShowCsvImport] = useState(false);
  const [csvText, setCsvText] = useState('');

  // Reminders & Notifications
  const [notifOverview, setNotifOverview] = useState<{
    scheduledReminders: Array<Record<string, unknown>>;
    emailLogs: Array<Record<string, unknown>>;
    whatsappLogs: Array<Record<string, unknown>>;
  }>({ scheduledReminders: [], emailLogs: [], whatsappLogs: [] });

  // Tenant Subscription & Renewal
  const [tenantSub, setTenantSub] = useState<
    | (TenantSubscriptionSummary & {
        availablePlans?: SaasSubscriptionPlan[];
        payments?: SaasPaymentSubmission[];
        history?: Array<Record<string, unknown>>;
        paymentChannels?: {
          mtnMomo?: { enabled: boolean; accountName?: string; phoneNumber?: string; instructions?: string };
          orangeMoney?: { enabled: boolean; accountName?: string; phoneNumber?: string; instructions?: string };
        };
      })
    | null
  >(null);
  const [renewForm, setRenewForm] = useState({
    planId: '',
    purpose: 'RENEWAL' as 'RENEWAL' | 'UPGRADE' | 'DOWNGRADE',
    paymentMethod: 'MTN_MOMO' as 'MTN_MOMO' | 'ORANGE_MONEY',
    amountSubmitted: '',
    transactionRef: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    senderNumber: '',
    notes: '',
  });
  const [renewProofFile, setRenewProofFile] = useState<File | null>(null);
  const [renewBusy, setRenewBusy] = useState(false);

  // Health & Deployment
  const [health, setHealth] = useState<{
    checkedAt: string;
    services: Record<string, { status: string; detail: string }>;
  } | null>(null);
  const [deliverables, setDeliverables] = useState<Array<{ id: string; name: string; path: string; notes: string }>>([]);

  async function loadData(overrideId?: number | null) {
    const activeId = overrideId !== undefined ? overrideId : selectedSchoolId;
    setActiveSchoolOverride(activeId);

    try {
      if (isSuperAdmin) {
        const sList = await apiJson<{ schools: School[] }>('/api/schools');
        setAllSchools(sList.schools);
        if (!activeId && sList.schools.length > 0) {
          setSelectedSchoolId(sList.schools[0].id);
          setActiveSchoolOverride(sList.schools[0].id);
          setSchool(sList.schools[0]);
        } else if (activeId) {
          const found = sList.schools.find((s) => s.id === activeId) ?? null;
          setSchool(found);
        }
      }

      if (activeId || !isSuperAdmin) {
        const cfg = await apiJson<typeof acadConfig>('/api/school/academics-config');
        setAcadConfig(cfg);
        if (cfg.classes.length > 0) {
          const defaultCid = String(cfg.classes[0].id);
          setSingleEnroll((p) => (p.classId ? p : { ...p, classId: defaultCid }));
          setBatchRows((rows) => rows.map((r) => (r.classId ? r : { ...r, classId: defaultCid })));
        }

        const st = await apiJson<{ students: Student[] }>('/api/students');
        setStudents(st.students);

        if (canAdmissions || canFinance) {
          const parRes = await apiJson<{ parents: ParentSummary[] }>('/api/parents');
          setParents(parRes.parents);
        }

        if (canSettings || canSignature) {
          const setRes = await apiJson<{ school: School }>('/api/school/settings');
          setSchool(setRes.school);
        }
        if (canSettings) {
          const [stfRes, subRes] = await Promise.all([
            apiJson<{ staff: typeof staffList }>('/api/school/staff'),
            apiJson<NonNullable<typeof tenantSub>>('/api/school/subscription').catch(() => null),
          ]);
          setStaffList(stfRes.staff);
          if (subRes) {
            setTenantSub(subRes);
            const fallbackPlan = subRes.plan || subRes.availablePlans?.[0];
            if (fallbackPlan) {
              setRenewForm((prev) => ({
                ...prev,
                planId: prev.planId || String(fallbackPlan.id),
                amountSubmitted: prev.amountSubmitted || String(fallbackPlan.price),
              }));
            }
          }
        }

        if (canFinance) {
          const [fd, subs, recs, accs, notifs] = await Promise.all([
            apiJson<NonNullable<typeof financeDash>>('/api/finance/dashboard'),
            apiJson<{ submissions: PaymentSubmission[] }>(
              `/api/payments/submissions${statusFilter || methodFilter ? `?${new URLSearchParams({ ...(statusFilter ? { status: statusFilter } : {}), ...(methodFilter ? { method: methodFilter } : {}) })}` : ''}`
            ),
            apiJson<{ receipts: OfficialReceipt[] }>('/api/receipts'),
            apiJson<{ accounts: PaymentAccount[] }>('/api/school/payment-accounts'),
            apiJson<typeof notifOverview>('/api/notifications/overview'),
          ]);
          setFinanceDash(fd);
          setSubmissions(subs.submissions);
          setReceipts(recs.receipts);
          setNotifOverview(notifs);

          const mtn = accs.accounts.find((a) => a.method === 'MTN_MOMO');
          if (mtn) {
            setMomoForm({
              accountHolderName: mtn.account_holder_name,
              phoneNumber: mtn.phone_number,
              instructions: mtn.instructions,
              isActive: Boolean(mtn.is_active),
            });
          }
          const om = accs.accounts.find((a) => a.method === 'ORANGE_MONEY');
          if (om) {
            setOmForm({
              accountHolderName: om.account_holder_name,
              phoneNumber: om.phone_number,
              instructions: om.instructions,
              isActive: Boolean(om.is_active),
            });
          }
        }

        if (canAdmissions) {
          const [adms, ocrs] = await Promise.all([
            apiJson<{ admissions: Admission[] }>('/api/admissions'),
            apiJson<{ extractions: OcrExtraction[] }>('/api/ocr/extractions'),
          ]);
          setAdmissions(adms.admissions);
          setExtractions(ocrs.extractions);
        }
      }

      const [hlth, deliv] = await Promise.all([
        apiJson<NonNullable<typeof health>>('/api/system/health'),
        apiJson<{ targets: typeof deliverables }>('/api/deployment/deliverables'),
      ]);
      setHealth(hlth);
      setDeliverables(deliv.targets);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  useEffect(() => {
    loadData();
  }, [statusFilter, methodFilter]);

  async function savePaymentAccount(method: 'MTN_MOMO' | 'ORANGE_MONEY', form: typeof momoForm) {
    setBannerError('');
    setBannerSuccess('');
    try {
      await apiJson('/api/school/payment-accounts', {
        method: 'PUT',
        body: JSON.stringify({ method, ...form }),
      });
      setBannerSuccess(`${method === 'MTN_MOMO' ? 'MTN Mobile Money' : 'Orange Money'} account settings saved & audit logged.`);
      await loadData();
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function verifySubmission(subId: number, action: 'CONFIRM' | 'REJECT' | 'REQUEST_EVIDENCE' | 'FLAG') {
    setBannerError('');
    setBannerSuccess('');
    try {
      const res = await apiJson<{ receiptNumber?: string; status: string }>(`/api/payments/submissions/${subId}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          confirmedAmount: confirmAmounts[subId] ? Number(confirmAmounts[subId]) : undefined,
          reasonOrNote: verifyNotes[subId] || '',
        }),
      });
      setBannerSuccess(
        action === 'CONFIRM'
          ? `Payment CONFIRMED. Official receipt ${res.receiptNumber} generated and unlocked immediately for the parent.`
          : `Submission updated to ${res.status}.`
      );
      await loadData();
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function previewProtectedProof(proofId: number, name: string) {
    try {
      const { blobUrl, mimeType } = await fetchAuthenticatedBlob(`/api/payments/proofs/${proofId}/download`);
      setProofPreviewUrl({ url: blobUrl, mime: mimeType, name });
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function downloadProtectedUrl(url: string) {
    try {
      const { blobUrl } = await fetchAuthenticatedBlob(url);
      window.open(blobUrl, '_blank', 'noopener');
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function reviewAdmission(admId: number, action: 'APPROVE' | 'REJECT' | 'REQUEST_CORRECTION') {
    setBannerError('');
    setBannerSuccess('');
    try {
      const res = await apiJson<{ studentRegNo?: string }>(`/api/admissions/${admId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          assignedClassId: assignClassByAdm[admId] ? Number(assignClassByAdm[admId]) : undefined,
          reasonOrNote: admNoteById[admId] || '',
        }),
      });
      setBannerSuccess(
        action === 'APPROVE'
          ? `Application approved and enrolled (${res.studentRegNo}). Student invoices created.`
          : `Application updated (${action}).`
      );
      await loadData();
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function verifyOcr(id: number, verificationStatus: 'VERIFIED' | 'REJECTED' | 'CLARIFICATION_REQUESTED') {
    setBannerError('');
    setBannerSuccess('');
    try {
      await apiJson(`/api/ocr/extractions/${id}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ verificationStatus }),
      });
      setBannerSuccess(`OCR extraction marked ${verificationStatus}.`);
      await loadData();
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function scanAdmissionDocumentForFraud(documentId: number, admissionId?: number, claimedStudentName?: string) {
    setBannerError('');
    setBannerSuccess('');
    try {
      const res = await apiJson<{ verdict: string; trustScore: number; scanId: number }>('/api/school/report-card-scanner/scan', {
        method: 'POST',
        body: JSON.stringify({
          documentId,
          admissionId,
          claimedStudentName,
          scanSource: 'ADMISSION_DOC',
        }),
      });
      setBannerSuccess(`Report card scan #${res.scanId} completed: ${res.verdict} (Trust Score ${res.trustScore}/100).`);
      setTab('report_scanner');
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function runLiveHealthCheck() {
    try {
      const hlth = await apiJson<NonNullable<typeof health>>('/api/system/health?live=true');
      setHealth(hlth);
      setBannerSuccess('Live system diagnostics completed.');
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function runDueRemindersNow() {
    try {
      const res = await apiJson<{ processed: number; sent: number; cancelled: number }>('/api/notifications/run-reminders', {
        method: 'POST',
      });
      setBannerSuccess(`Reminder worker ran: ${res.processed} checked, ${res.sent} sent, ${res.cancelled} cancelled.`);
      await loadData();
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function submitRenewalProof(e: React.FormEvent) {
    e.preventDefault();
    setBannerError('');
    setBannerSuccess('');
    setRenewBusy(true);
    try {
      const fd = new FormData();
      fd.append('planId', renewForm.planId);
      fd.append('purpose', renewForm.purpose);
      fd.append('paymentMethod', renewForm.paymentMethod);
      fd.append('amountSubmitted', renewForm.amountSubmitted);
      fd.append('transactionRef', renewForm.transactionRef);
      fd.append('paymentDate', renewForm.paymentDate);
      fd.append('senderNumber', renewForm.senderNumber);
      fd.append('notes', renewForm.notes);
      if (renewProofFile) {
        fd.append('proof', renewProofFile);
      }
      const res = await apiFormData<{ submissionRef: string }>('/api/school/subscription/renewal-proof', fd);
      setBannerSuccess(
        `Subscription ${renewForm.purpose.toLowerCase()} proof submitted (${res.submissionRef}). Platform Super Admin will verify your Mobile Money transfer before extending your plan.`
      );
      setRenewForm((p) => ({ ...p, transactionRef: '', notes: '' }));
      setRenewProofFile(null);
      await loadData();
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setRenewBusy(false);
    }
  }

  async function handleSingleEnroll(e: React.FormEvent) {
    e.preventDefault();
    setBannerError('');
    setBannerSuccess('');
    setEnrollingBusy(true);
    try {
      const payload =
        parentLinkMode === 'existing'
          ? {
              studentFullName: singleEnroll.studentFullName,
              classId: Number(singleEnroll.classId),
              tradeId: singleEnroll.tradeId ? Number(singleEnroll.tradeId) : undefined,
              streamId: singleEnroll.streamId ? Number(singleEnroll.streamId) : undefined,
              studentCategory: singleEnroll.studentCategory,
              dateOfBirth: singleEnroll.dateOfBirth,
              gender: singleEnroll.gender,
              nationality: singleEnroll.nationality,
              existingParentId: Number(singleEnroll.existingParentId),
            }
          : {
              studentFullName: singleEnroll.studentFullName,
              classId: Number(singleEnroll.classId),
              tradeId: singleEnroll.tradeId ? Number(singleEnroll.tradeId) : undefined,
              streamId: singleEnroll.streamId ? Number(singleEnroll.streamId) : undefined,
              studentCategory: singleEnroll.studentCategory,
              dateOfBirth: singleEnroll.dateOfBirth,
              gender: singleEnroll.gender,
              nationality: singleEnroll.nationality,
              parentFullName: singleEnroll.parentFullName,
              parentEmail: singleEnroll.parentEmail,
              parentPhone: singleEnroll.parentPhone,
              whatsappNumber: singleEnroll.whatsappNumber || singleEnroll.parentPhone,
              parentPassword: singleEnroll.parentPassword,
            };

      const res = await apiJson<{
        studentRegNo: string;
        invoiceCount: number;
        totalBilled: number;
      }>('/api/students/enroll', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      setBannerSuccess(
        `Student enrolled (${res.studentRegNo}). Generated ${res.invoiceCount} mandatory fee invoice(s) totaling ${formatMoney(res.totalBilled, currency, lang)}.`
      );
      setSingleEnroll((prev) => ({
        ...prev,
        studentFullName: '',
        tradeId: '',
        streamId: '',
        dateOfBirth: '',
        gender: '',
        nationality: '',
        parentFullName: '',
        parentEmail: '',
        parentPhone: '',
        whatsappNumber: '',
        parentPassword: '',
      }));
      await loadData();
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setEnrollingBusy(false);
    }
  }

  async function handleBatchEnroll(e: React.FormEvent) {
    e.preventDefault();
    setBannerError('');
    setBannerSuccess('');
    setEnrollingBusy(true);
    try {
      const res = await apiJson<{
        enrolledCount: number;
        students: Array<{ studentRegNo: string; fullName: string }>;
      }>('/api/students/enroll-batch', {
        method: 'POST',
        body: JSON.stringify({
          entries: batchRows.map((r) => ({
            ...r,
            classId: Number(r.classId),
          })),
        }),
      });
      const regs = res.students.map((s) => `${s.fullName} (${s.studentRegNo})`).join(', ');
      setBannerSuccess(`Batch enrolled ${res.enrolledCount} student(s): ${regs}. Invoices and ledger balances updated.`);
      const defaultCid = acadConfig.classes[0] ? String(acadConfig.classes[0].id) : '';
      setBatchRows([
        {
          studentFullName: '',
          classId: defaultCid,
          dateOfBirth: '',
          gender: '',
          parentFullName: '',
          parentEmail: '',
          parentPhone: '',
          parentPassword: '',
        },
      ]);
      setShowCsvImport(false);
      setCsvText('');
      await loadData();
    } catch (err) {
      setBannerError((err as Error).message);
    } finally {
      setEnrollingBusy(false);
    }
  }

  function parseCsvIntoBatch() {
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;

    const defaultCid = acadConfig.classes[0] ? String(acadConfig.classes[0].id) : '';
    const parsed = lines.map((line) => {
      const cols = line.split(',').map((c) => c.trim());
      const [studentFullName = '', classText = '', parentFullName = '', parentEmail = '', parentPhone = '', parentPassword = ''] = cols;
      const matchedClass = acadConfig.classes.find(
        (c) =>
          c.name.toLowerCase() === classText.toLowerCase() ||
          c.name.toLowerCase().includes(classText.toLowerCase())
      );
      return {
        studentFullName,
        classId: matchedClass ? String(matchedClass.id) : defaultCid,
        dateOfBirth: '',
        gender: '',
        parentFullName,
        parentEmail,
        parentPhone,
        parentPassword,
      };
    });
    setBatchRows(parsed);
    setShowCsvImport(false);
  }

  const currency = school?.currency || 'XAF';

  function renderEnrollStudentsPanel() {
    if (!canAdmissions) return null;
    const defaultCid = acadConfig.classes[0] ? String(acadConfig.classes[0].id) : '';

    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <h2 className="font-display text-lg font-bold flex items-center gap-2">
              <UserPlus className="w-5 h-5 text-[#0F2942] dark:text-amber-400" />
              Enroll Students Now
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Directly register a student, assign a class, link or create a parent portal account, and auto-generate mandatory fee invoices.
            </p>
          </div>
          <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-1 bg-slate-50 dark:bg-slate-950 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setEnrollMode('single')}
              className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
                enrollMode === 'single'
                  ? 'bg-[#0F2942] text-white dark:bg-amber-600'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
              }`}
            >
              Single Student
            </button>
            <button
              type="button"
              onClick={() => setEnrollMode('batch')}
              className={`px-3 py-1.5 rounded-md transition-colors whitespace-nowrap ${
                enrollMode === 'batch'
                  ? 'bg-[#0F2942] text-white dark:bg-amber-600'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800'
              }`}
            >
              Batch / Multi-Student
            </button>
          </div>
        </div>

        {acadConfig.classes.length === 0 ? (
          <p className="text-xs text-amber-700 dark:text-amber-400">
            Create at least one class below before enrolling students.
          </p>
        ) : enrollMode === 'single' ? (
          <form onSubmit={handleSingleEnroll} className="space-y-4 text-xs">
            <div className="grid sm:grid-cols-2 lg:grid-cols-6 gap-3">
              <div className="lg:col-span-2">
                <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">Student Full Name *</label>
                <input
                  required
                  placeholder="e.g. Amina Ndiaye"
                  value={singleEnroll.studentFullName}
                  onChange={(e) => setSingleEnroll({ ...singleEnroll, studentFullName: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">Assigned Class *</label>
                <select
                  required
                  value={singleEnroll.classId}
                  onChange={(e) => setSingleEnroll({ ...singleEnroll, classId: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Select Class...</option>
                  {acadConfig.classes
                    .filter((c) => c.is_active !== 0)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.education_system || 'General'} · {c.pathway_type || c.section})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">Technical Trade (if Technical)</label>
                <select
                  value={singleEnroll.tradeId}
                  onChange={(e) =>
                    setSingleEnroll({
                      ...singleEnroll,
                      tradeId: e.target.value,
                      streamId: e.target.value ? '' : singleEnroll.streamId,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">None / Class Default</option>
                  {(acadConfig.trades || [])
                    .filter((tr) => tr.is_active !== 0)
                    .map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.code} — {tr.name_en} ({tr.system_code})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">Stream / Series (if General)</label>
                <select
                  value={singleEnroll.streamId}
                  onChange={(e) =>
                    setSingleEnroll({
                      ...singleEnroll,
                      streamId: e.target.value,
                      tradeId: e.target.value ? '' : singleEnroll.tradeId,
                    })
                  }
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">None / Class Default</option>
                  {(acadConfig.streams || [])
                    .filter((st) => st.is_active !== 0)
                    .map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.code} — {st.name_en} ({st.system_code})
                      </option>
                    ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">Student Category</label>
                <select
                  value={singleEnroll.studentCategory}
                  onChange={(e) => setSingleEnroll({ ...singleEnroll, studentCategory: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="NEW">New Student</option>
                  <option value="RETURNING">Returning</option>
                  <option value="DAY">Day Student</option>
                  <option value="BOARDER">Boarder</option>
                  <option value="SCHOLARSHIP">Scholarship</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">Date of Birth</label>
                <input
                  type="date"
                  value={singleEnroll.dateOfBirth}
                  onChange={(e) => setSingleEnroll({ ...singleEnroll, dateOfBirth: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">Gender</label>
                <select
                  value={singleEnroll.gender}
                  onChange={(e) => setSingleEnroll({ ...singleEnroll, gender: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Select...</option>
                  <option value="Female">Female</option>
                  <option value="Male">Male</option>
                </select>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-700 dark:text-slate-300">Parent / Guardian Account</span>
                {parents.length > 0 && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setParentLinkMode('new')}
                      className={`px-3 py-1 rounded-md border font-semibold whitespace-nowrap ${
                        parentLinkMode === 'new'
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900'
                          : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      New Parent Account
                    </button>
                    <button
                      type="button"
                      onClick={() => setParentLinkMode('existing')}
                      className={`px-3 py-1 rounded-md border font-semibold whitespace-nowrap ${
                        parentLinkMode === 'existing'
                          ? 'bg-slate-900 text-white border-slate-900 dark:bg-slate-100 dark:text-slate-900'
                          : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Existing Parent ({parents.length})
                    </button>
                  </div>
                )}
              </div>

              {parentLinkMode === 'existing' && parents.length > 0 ? (
                <select
                  required
                  value={singleEnroll.existingParentId}
                  onChange={(e) => setSingleEnroll({ ...singleEnroll, existingParentId: e.target.value })}
                  className="w-full md:w-1/2 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="">Choose Registered Parent...</option>
                  {parents.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.full_name} ({p.email} · {p.child_count} child{p.child_count === 1 ? '' : 'ren'})
                    </option>
                  ))}
                </select>
              ) : (
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <input
                    required
                    placeholder="Parent Full Name *"
                    value={singleEnroll.parentFullName}
                    onChange={(e) => setSingleEnroll({ ...singleEnroll, parentFullName: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    required
                    type="email"
                    placeholder="Parent Email *"
                    value={singleEnroll.parentEmail}
                    onChange={(e) => setSingleEnroll({ ...singleEnroll, parentEmail: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    placeholder="Parent Phone / WhatsApp"
                    value={singleEnroll.parentPhone}
                    onChange={(e) => setSingleEnroll({ ...singleEnroll, parentPhone: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    type="password"
                    minLength={8}
                    placeholder="Portal Password (min 8 if new)"
                    value={singleEnroll.parentPassword}
                    onChange={(e) => setSingleEnroll({ ...singleEnroll, parentPassword: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-slate-500">
                Creates an official enrollment record, assigns registration number, and bills active mandatory fees.
              </span>
              <button
                type="submit"
                disabled={enrollingBusy}
                className="px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold hover:opacity-95 disabled:opacity-60 whitespace-nowrap"
              >
                {enrollingBusy ? 'Enrolling...' : 'Enroll Student & Generate Invoices'}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={handleBatchEnroll} className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-slate-600 dark:text-slate-400">
                Add multiple students below. Siblings sharing the same Parent Email automatically link to one parent account.
              </p>
              <button
                type="button"
                onClick={() => setShowCsvImport(!showCsvImport)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {showCsvImport ? 'Hide CSV Paste' : 'Paste CSV Rows'}
              </button>
            </div>

            {showCsvImport && (
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 space-y-2">
                <p className="font-semibold text-slate-700 dark:text-slate-300">
                  Format per line: Student Name, Class Name, Parent Name, Parent Email, Parent Phone, Parent Password
                </p>
                <textarea
                  rows={4}
                  placeholder="Samuel Tchoupo, Form 1, Marie Tchoupo, marie@example.com, +237670000111, SecretPass123"
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                />
                <button
                  type="button"
                  onClick={parseCsvIntoBatch}
                  className="px-3.5 py-1.5 rounded-lg bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900 font-semibold"
                >
                  Load Rows Into Form
                </button>
              </div>
            )}

            <div className="space-y-2.5">
              {batchRows.map((row, idx) => (
                <div
                  key={idx}
                  className="grid sm:grid-cols-2 lg:grid-cols-12 gap-2 p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 items-center"
                >
                  <input
                    required
                    placeholder={`Student ${idx + 1} Full Name *`}
                    value={row.studentFullName}
                    onChange={(e) =>
                      setBatchRows((prev) => prev.map((r, i) => (i === idx ? { ...r, studentFullName: e.target.value } : r)))
                    }
                    className="lg:col-span-3 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <select
                    required
                    value={row.classId}
                    onChange={(e) =>
                      setBatchRows((prev) => prev.map((r, i) => (i === idx ? { ...r, classId: e.target.value } : r)))
                    }
                    className="lg:col-span-2 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  >
                    <option value="">Class...</option>
                    {acadConfig.classes
                      .filter((c) => c.is_active !== 0)
                      .map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.education_system || 'General'} · {c.pathway_type || c.section})
                        </option>
                      ))}
                  </select>
                  <input
                    required
                    placeholder="Parent Name *"
                    value={row.parentFullName}
                    onChange={(e) =>
                      setBatchRows((prev) => prev.map((r, i) => (i === idx ? { ...r, parentFullName: e.target.value } : r)))
                    }
                    className="lg:col-span-2 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <input
                    required
                    type="email"
                    placeholder="Parent Email *"
                    value={row.parentEmail}
                    onChange={(e) =>
                      setBatchRows((prev) => prev.map((r, i) => (i === idx ? { ...r, parentEmail: e.target.value } : r)))
                    }
                    className="lg:col-span-2 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <input
                    placeholder="Phone"
                    value={row.parentPhone}
                    onChange={(e) =>
                      setBatchRows((prev) => prev.map((r, i) => (i === idx ? { ...r, parentPhone: e.target.value } : r)))
                    }
                    className="lg:col-span-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                  />
                  <div className="lg:col-span-2 flex items-center gap-1.5">
                    <input
                      type="password"
                      placeholder="Password (min 8)"
                      value={row.parentPassword}
                      onChange={(e) =>
                        setBatchRows((prev) => prev.map((r, i) => (i === idx ? { ...r, parentPassword: e.target.value } : r)))
                      }
                      className="w-full px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    />
                    {batchRows.length > 1 && (
                      <button
                        type="button"
                        onClick={() => setBatchRows((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950 rounded"
                        aria-label="Remove row"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() =>
                  setBatchRows((prev) => [
                    ...prev,
                    {
                      studentFullName: '',
                      classId: defaultCid,
                      dateOfBirth: '',
                      gender: '',
                      parentFullName: '',
                      parentEmail: '',
                      parentPhone: '',
                      parentPassword: '',
                    },
                  ])
                }
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Another Student
              </button>
              <button
                type="submit"
                disabled={enrollingBusy}
                className="px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold hover:opacity-95 disabled:opacity-60 whitespace-nowrap"
              >
                {enrollingBusy ? 'Enrolling Batch...' : `Enroll ${batchRows.length} Student${batchRows.length > 1 ? 's' : ''} Now`}
              </button>
            </div>
          </form>
        )}
      </div>
    );
  }

  const navItems: Array<{ id: AdminTab; label: string; icon: typeof Activity; show: boolean }> = [
    { id: 'saas_control', label: 'SaaS Platform Control', icon: ShieldCheck, show: isSuperAdmin },
    { id: 'overview', label: 'Overview & Ledger', icon: Activity, show: true },
    { id: 'subscription', label: 'Plan & Renewal', icon: CreditCard, show: canSettings && Boolean(school) },
    { id: 'verify_payments', label: 'Payment Verification', icon: FileCheck2, show: canFinance },
    { id: 'fees_config', label: 'Fees & Installments', icon: Wallet, show: canFinance },
    { id: 'momo_config', label: 'Mobile Money Setup', icon: Smartphone, show: canFinance },
    { id: 'admissions_ocr', label: 'Admissions & OCR', icon: Award, show: canAdmissions },
    { id: 'academics', label: 'Students & Staff', icon: Users, show: canAcademics },
    { id: 'teachers_marks', label: 'Teachers & Marks Review', icon: FileCheck2, show: canSettings },
    { id: 'operations', label: 'Operations & Attendance', icon: CalendarDays, show: canAcademics || canSettings },
    { id: 'hr_staff', label: 'HR & Departments', icon: Briefcase, show: canSettings },
    { id: 'messaging', label: 'Messages & Notices', icon: MessageSquare, show: canAcademics || canAdmissions || canSettings },
    { id: 'modules_resources', label: 'Modules & Campus', icon: ToggleLeft, show: canSettings || canAcademics },
    { id: 'academic_structure', label: 'Academic Systems', icon: BookOpen, show: canSettings || canAdmissions },
    { id: 'curriculum_trades', label: 'Trades, Streams & Subjects', icon: Wrench, show: canSettings || canAdmissions || canAcademics },
    { id: 'report_scanner', label: 'Report Card Scanner', icon: ScanSearch, show: canAdmissions || canAcademics || canSettings },
    { id: 'reminders', label: 'Reminders & Logs', icon: Bell, show: canFinance },
    { id: 'branding_signatures', label: 'Branding & Signatures', icon: PenTool, show: canSettings || canSignature },
    { id: 'website_adsense', label: 'Website & AdSense', icon: LayoutGrid, show: canSettings },
    { id: 'security', label: 'Account Security', icon: KeyRound, show: true },
    { id: 'health_deploy', label: 'Health & PHP Packages', icon: Building2, show: true },
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="lg:w-68 lg:shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <span className="font-display font-bold text-base tracking-tight">KRR GLOBAL</span>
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
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {user.role.replace(/_/g, ' ')}
            </p>
            <p className="font-semibold text-sm mt-0.5 truncate">{user.full_name}</p>
            {isSuperAdmin && allSchools.length > 0 ? (
              <select
                value={selectedSchoolId ?? ''}
                onChange={(e) => {
                  const id = e.target.value ? Number(e.target.value) : null;
                  setSelectedSchoolId(id);
                  loadData(id);
                }}
                className="mt-2 w-full px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950"
              >
                {allSchools.map((sc) => (
                  <option key={sc.id} value={sc.id}>
                    Tenant: {sc.name}
                  </option>
                ))}
              </select>
            ) : (
              school && <p className="text-xs text-slate-500 mt-1 truncate">{school.name}</p>
            )}
          </div>

          <nav className="space-y-1">
            {navItems
              .filter((n) => n.show)
              .map((item) => {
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

        {!school && isSuperAdmin && tab !== 'health_deploy' && tab !== 'saas_control' ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center space-y-3">
            <h2 className="font-display text-lg font-bold">No Active Schools Selected</h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Open the SaaS Platform Control Center to review pending school onboarding applications, verify Mobile Money proofs, and activate schools.
            </p>
            <button
              type="button"
              onClick={() => setTab('saas_control')}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0F2942] text-white dark:bg-amber-600"
            >
              <ShieldCheck className="w-4 h-4" />
              Open SaaS Control Center
            </button>
          </div>
        ) : (
          <>
            {tab === 'saas_control' && isSuperAdmin && (
              <SaasPlatformPanel
                lang={lang}
                onNotify={(type, msg) => {
                  if (type === 'success') {
                    setBannerError('');
                    setBannerSuccess(msg);
                  } else {
                    setBannerSuccess('');
                    setBannerError(msg);
                  }
                }}
                onRefreshSchools={() => loadData()}
              />
            )}

            {tab === 'overview' && (
              <div className="space-y-8">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl font-bold">{school?.name || 'Platform Overview'}</h1>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                      Strict tenant-isolated administration · Currency: {currency}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {canAdmissions && (
                      <button
                        type="button"
                        onClick={() => setTab(canAcademics ? 'academics' : 'admissions_ocr')}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 hover:opacity-95 whitespace-nowrap shrink-0"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        Enroll Students Now
                      </button>
                    )}
                    {canFinance && (
                      <button
                        type="button"
                        onClick={() => downloadProtectedUrl('/api/finance/export-csv')}
                        className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Export Confirmed CSV
                      </button>
                    )}
                  </div>
                </div>

                {tenantSub && (
                  <div
                    className={`rounded-xl border p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 text-xs ${
                      tenantSub.isSuspendedBlocked || tenantSub.isExpiredBlocked
                        ? 'border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30'
                        : tenantSub.effectiveStatus === 'GRACE_PERIOD'
                          ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm">
                          Subscription: {tenantSub.plan?.name_en || tenantSub.subscription?.plan_name || school?.subscription_plan}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            tenantSub.effectiveStatus === 'ACTIVE'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : tenantSub.effectiveStatus === 'GRACE_PERIOD'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300'
                          }`}
                        >
                          {tenantSub.effectiveStatus}
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-400 font-mono">
                        Students: {tenantSub.usage.students} / {tenantSub.limits.maxStudents} · Staff:{' '}
                        {tenantSub.usage.staff} / {tenantSub.limits.maxStaff} · Expires:{' '}
                        {tenantSub.subscription?.ends_at ? tenantSub.subscription.ends_at.slice(0, 10) : 'Unlimited'}
                      </p>
                    </div>
                    {canSettings && (
                      <button
                        type="button"
                        onClick={() => setTab('subscription')}
                        className="px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold whitespace-nowrap self-start md:self-auto"
                      >
                        Manage / Renew Plan
                      </button>
                    )}
                  </div>
                )}

                {financeDash && (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                      <span className="text-xs text-slate-500">Pending Verification</span>
                      <p className="mt-2 font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
                        {financeDash.counts.pending_verification || 0}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 font-mono">
                        Total Submissions: {financeDash.counts.total_submissions || 0}
                      </p>
                    </div>
                    <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                      <span className="text-xs text-slate-500">Confirmed Revenue</span>
                      <p className="mt-2 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {formatMoney(financeDash.revenue.total_confirmed_revenue || 0, currency, lang)}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 font-mono tabular-nums">
                        MTN: {formatMoney(financeDash.revenue.total_mtn_momo || 0, currency, lang)}
                      </p>
                    </div>
                    <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                      <span className="text-xs text-slate-500">Orange Money Confirmed</span>
                      <p className="mt-2 font-mono text-xl font-bold tabular-nums">
                        {formatMoney(financeDash.revenue.total_orange_money || 0, currency, lang)}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 font-mono">
                        Confirmed Count: {financeDash.counts.confirmed_count || 0}
                      </p>
                    </div>
                    <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                      <span className="text-xs text-slate-500">Outstanding School Fees</span>
                      <p className="mt-2 font-mono text-xl font-bold tabular-nums">
                        {formatMoney(financeDash.outstanding.outstanding_fees || 0, currency, lang)}
                      </p>
                      <p className="text-xs text-slate-500 mt-1 font-mono">
                        Enrolled Students: {students.length}
                      </p>
                    </div>
                  </div>
                )}

                {financeDash && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                    <h2 className="font-display text-base font-bold mb-4">Immutable Financial Ledger</h2>
                    {financeDash.ledger.length === 0 ? (
                      <p className="text-sm text-slate-500">No ledger entries yet.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left">
                          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <tr>
                              <th className="py-2 pr-4">Date</th>
                              <th className="py-2 pr-4">Student</th>
                              <th className="py-2 pr-4">Entry Type</th>
                              <th className="py-2 pr-4">Reference</th>
                              <th className="py-2 pr-4 text-right">Amount</th>
                              <th className="py-2 text-right">New Balance</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {financeDash.ledger.map((row) => (
                              <tr key={String(row.id)}>
                                <td className="py-2.5 pr-4 font-mono">{String(row.created_at)}</td>
                                <td className="py-2.5 pr-4">
                                  {String(row.student_name)} ({String(row.student_reg_no)})
                                </td>
                                <td className="py-2.5 pr-4 font-semibold">{String(row.entry_type)}</td>
                                <td className="py-2.5 pr-4 font-mono">{String(row.reference)}</td>
                                <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                                  {formatMoney(Number(row.amount), currency, lang)}
                                </td>
                                <td className="py-2.5 text-right font-mono tabular-nums font-bold">
                                  {formatMoney(Number(row.new_balance), currency, lang)}
                                </td>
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

            {tab === 'subscription' && canSettings && school && (
              <div className="space-y-6">
                <div>
                  <h1 className="font-display text-2xl font-bold">School SaaS Subscription &amp; Plan Quotas</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Monitor active student and staff capacity, expiry timelines, and submit Mobile Money renewal or upgrade proofs for verification.
                  </p>
                </div>

                {tenantSub && (
                  <>
                    <div className="grid md:grid-cols-4 gap-4">
                      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        <span className="text-xs text-slate-500">Current Plan</span>
                        <p className="mt-1 font-display text-lg font-bold">
                          {tenantSub.plan?.name_en || tenantSub.subscription?.plan_name || school.subscription_plan}
                        </p>
                        <span className="text-xs font-mono text-slate-500">
                          Status: <strong>{tenantSub.effectiveStatus}</strong>
                        </span>
                      </div>
                      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        <span className="text-xs text-slate-500">Active Students Quota</span>
                        <p className="mt-1 font-mono text-xl font-bold tabular-nums">
                          {tenantSub.usage.students} / {tenantSub.limits.maxStudents}
                        </p>
                        <div className="mt-2 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-[#0F2942] dark:bg-amber-500"
                            style={{
                              width: `${Math.min(100, Math.round((tenantSub.usage.students / Math.max(1, tenantSub.limits.maxStudents)) * 100))}%`,
                            }}
                          />
                        </div>
                      </div>
                      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        <span className="text-xs text-slate-500">Active Staff Quota</span>
                        <p className="mt-1 font-mono text-xl font-bold tabular-nums">
                          {tenantSub.usage.staff} / {tenantSub.limits.maxStaff}
                        </p>
                        <div className="mt-2 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-emerald-600"
                            style={{
                              width: `${Math.min(100, Math.round((tenantSub.usage.staff / Math.max(1, tenantSub.limits.maxStaff)) * 100))}%`,
                            }}
                          />
                        </div>
                      </div>
                      <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                        <span className="text-xs text-slate-500">Cycle Expiration</span>
                        <p className="mt-1 font-mono text-lg font-bold">
                          {tenantSub.subscription?.ends_at ? tenantSub.subscription.ends_at.slice(0, 10) : 'Unlimited'}
                        </p>
                        {tenantSub.subscription?.grace_ends_at && (
                          <span className="text-xs text-slate-500 font-mono">
                            Grace ends: {tenantSub.subscription.grace_ends_at.slice(0, 10)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="grid lg:grid-cols-5 gap-6">
                      <form
                        onSubmit={submitRenewalProof}
                        className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs"
                      >
                        <h2 className="font-display text-base font-bold">
                          Renew or Upgrade Subscription via Mobile Money
                        </h2>
                        <div className="grid sm:grid-cols-2 gap-3">
                          <div>
                            <label className="block font-semibold mb-1">Target Plan *</label>
                            <select
                              required
                              value={renewForm.planId}
                              onChange={(e) => {
                                const p = tenantSub.availablePlans?.find((pl) => String(pl.id) === e.target.value);
                                setRenewForm({
                                  ...renewForm,
                                  planId: e.target.value,
                                  amountSubmitted: p ? String(p.price) : renewForm.amountSubmitted,
                                });
                              }}
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            >
                              {(tenantSub.availablePlans || []).map((pl) => (
                                <option key={pl.id} value={pl.id}>
                                  {pl.name_en} — {formatMoney(pl.price, pl.currency, lang)} ({pl.billing_period})
                                </option>
                              ))}
                            </select>
                          </div>
                          <div>
                            <label className="block font-semibold mb-1">Request Type</label>
                            <select
                              value={renewForm.purpose}
                              onChange={(e) =>
                                setRenewForm({
                                  ...renewForm,
                                  purpose: e.target.value as 'RENEWAL' | 'UPGRADE' | 'DOWNGRADE',
                                })
                              }
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            >
                              <option value="RENEWAL">Renew Current Cycle</option>
                              <option value="UPGRADE">Upgrade Plan</option>
                              <option value="DOWNGRADE">Downgrade Plan</option>
                            </select>
                          </div>
                          <div>
                            <label className="block font-semibold mb-1">Payment Channel</label>
                            <select
                              value={renewForm.paymentMethod}
                              onChange={(e) =>
                                setRenewForm({
                                  ...renewForm,
                                  paymentMethod: e.target.value as 'MTN_MOMO' | 'ORANGE_MONEY',
                                })
                              }
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            >
                              <option value="MTN_MOMO">MTN Mobile Money</option>
                              <option value="ORANGE_MONEY">Orange Money</option>
                            </select>
                          </div>
                          <div>
                            <label className="block font-semibold mb-1">Amount Paid *</label>
                            <input
                              type="number"
                              required
                              min={1}
                              value={renewForm.amountSubmitted}
                              onChange={(e) => setRenewForm({ ...renewForm, amountSubmitted: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold mb-1">Mobile Money Transaction Ref *</label>
                            <input
                              required
                              placeholder="e.g. MP260412.1120.A91"
                              value={renewForm.transactionRef}
                              onChange={(e) => setRenewForm({ ...renewForm, transactionRef: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold mb-1">Sender Mobile Number</label>
                            <input
                              placeholder="+2376..."
                              value={renewForm.senderNumber}
                              onChange={(e) => setRenewForm({ ...renewForm, senderNumber: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold mb-1">Payment Date</label>
                            <input
                              type="date"
                              value={renewForm.paymentDate}
                              onChange={(e) => setRenewForm({ ...renewForm, paymentDate: e.target.value })}
                              className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                          </div>
                          <div>
                            <label className="block font-semibold mb-1">Proof Screenshot / PDF *</label>
                            <input
                              type="file"
                              accept=".jpg,.jpeg,.png,.pdf"
                              onChange={(e) => setRenewProofFile(e.target.files?.[0] || null)}
                              className="w-full text-xs"
                            />
                          </div>
                        </div>
                        <input
                          placeholder="Notes for platform billing team (optional)"
                          value={renewForm.notes}
                          onChange={(e) => setRenewForm({ ...renewForm, notes: e.target.value })}
                          className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <button
                          type="submit"
                          disabled={renewBusy}
                          className="px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold disabled:opacity-50"
                        >
                          {renewBusy ? 'Submitting Proof...' : 'Submit Renewal / Upgrade Payment Proof'}
                        </button>
                      </form>

                      <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs">
                        <h2 className="font-display text-base font-bold">Platform Mobile Money Channels</h2>
                        {tenantSub.paymentChannels?.mtnMomo?.enabled && (
                          <div className="p-3.5 rounded-lg border border-amber-300/60 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 space-y-1">
                            <p className="font-bold text-amber-800 dark:text-amber-300">MTN Mobile Money</p>
                            <p className="font-mono font-bold text-sm">{tenantSub.paymentChannels.mtnMomo.phoneNumber}</p>
                            <p>Account: {tenantSub.paymentChannels.mtnMomo.accountName}</p>
                            <p className="text-slate-600 dark:text-slate-400">
                              {tenantSub.paymentChannels.mtnMomo.instructions}
                            </p>
                          </div>
                        )}
                        {tenantSub.paymentChannels?.orangeMoney?.enabled && (
                          <div className="p-3.5 rounded-lg border border-orange-300/60 dark:border-orange-800 bg-orange-50/50 dark:bg-orange-950/20 space-y-1">
                            <p className="font-bold text-orange-800 dark:text-orange-300">Orange Money</p>
                            <p className="font-mono font-bold text-sm">
                              {tenantSub.paymentChannels.orangeMoney.phoneNumber}
                            </p>
                            <p>Account: {tenantSub.paymentChannels.orangeMoney.accountName}</p>
                            <p className="text-slate-600 dark:text-slate-400">
                              {tenantSub.paymentChannels.orangeMoney.instructions}
                            </p>
                          </div>
                        )}
                      </div>
                    </div>

                    {tenantSub.payments && tenantSub.payments.length > 0 && (
                      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3 text-xs">
                        <h2 className="font-display text-base font-bold">Submitted Subscription Proofs</h2>
                        <div className="divide-y divide-slate-200 dark:divide-slate-800">
                          {tenantSub.payments.map((p) => (
                            <div key={p.id} className="py-2.5 flex flex-wrap justify-between gap-2">
                              <div>
                                <p className="font-mono font-semibold">
                                  {p.submission_ref} · {p.purpose} · {p.payment_method} ({p.transaction_ref})
                                </p>
                                <p className="text-slate-500">
                                  {p.plan_name_en} · {formatMoney(p.amount_submitted, p.currency, lang)}
                                  {p.reviewer_notes ? ` · Note: ${p.reviewer_notes}` : ''}
                                </p>
                              </div>
                              <span className="font-mono font-bold">{p.status}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}

            {tab === 'verify_payments' && canFinance && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl font-bold">Manual Mobile Money Payment Verification</h1>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                      Verify submitted transaction references against your actual MTN MoMo / Orange Money records before confirming.
                    </p>
                  </div>
                  <div className="flex gap-2 text-xs">
                    <select
                      value={statusFilter}
                      onChange={(e) => setStatusFilter(e.target.value)}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="">All Statuses</option>
                      <option value="PENDING_ADMINISTRATOR_VERIFICATION">Pending Verification</option>
                      <option value="CONFIRMED">Confirmed</option>
                      <option value="REJECTED">Rejected</option>
                      <option value="ADDITIONAL_EVIDENCE_REQUIRED">Additional Evidence</option>
                      <option value="FLAGGED_INVESTIGATION">Flagged</option>
                    </select>
                    <select
                      value={methodFilter}
                      onChange={(e) => setMethodFilter(e.target.value)}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
                    >
                      <option value="">All Methods</option>
                      <option value="MTN_MOMO">MTN Mobile Money</option>
                      <option value="ORANGE_MONEY">Orange Money</option>
                    </select>
                  </div>
                </div>

                {proofPreviewUrl && (
                  <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold">Private Payment Evidence Preview · {proofPreviewUrl.name}</span>
                      <button
                        type="button"
                        onClick={() => setProofPreviewUrl(null)}
                        className="text-xs font-semibold px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700"
                      >
                        Close Preview
                      </button>
                    </div>
                    {proofPreviewUrl.mime.includes('pdf') ? (
                      <iframe src={proofPreviewUrl.url} title="Payment Proof PDF" className="w-full h-96 rounded border" />
                    ) : (
                      <img src={proofPreviewUrl.url} alt="Payment evidence" className="max-h-96 rounded border object-contain" />
                    )}
                  </div>
                )}

                {submissions.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
                    No Mobile Money payment submissions match the selected filters.
                  </div>
                ) : (
                  <div className="space-y-4">
                    {submissions.map((sub) => (
                      <div
                        key={sub.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
                      >
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                          <div>
                            <p className="font-mono text-xs text-slate-500">
                              {sub.submission_ref} · {sub.status.replace(/_/g, ' ')}
                            </p>
                            <h3 className="font-display text-base font-bold mt-0.5">
                              {sub.student_name} ({sub.student_reg_no}) — {formatMoney(sub.amount_submitted, currency, lang)}
                            </h3>
                          </div>
                          {sub.proof_id && (
                            <button
                              type="button"
                              onClick={() => previewProtectedProof(sub.proof_id!, sub.proof_filename || 'Evidence')}
                              className="px-3.5 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 self-start"
                            >
                              Inspect Uploaded Evidence
                            </button>
                          )}
                        </div>

                        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                          <div>
                            <span className="text-slate-500 block">Method &amp; Tx ID</span>
                            <span className="font-mono font-semibold">
                              {sub.payment_method} · {sub.transaction_ref}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Sender → School Account</span>
                            <span className="font-mono">
                              {sub.sender_number} → {sub.receiving_account_number}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Payment Date</span>
                            <span className="font-mono">
                              {sub.transaction_date} {sub.transaction_time}
                            </span>
                          </div>
                          <div>
                            <span className="text-slate-500 block">Invoice Balance</span>
                            <span className="font-mono tabular-nums">
                              Paid {formatMoney(sub.invoice_paid, currency, lang)} / {formatMoney(sub.invoice_total, currency, lang)}
                            </span>
                          </div>
                        </div>

                        {sub.status !== 'CONFIRMED' ? (
                          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row gap-3">
                            <input
                              type="number"
                              placeholder={`Confirmed amount (${sub.amount_submitted})`}
                              value={confirmAmounts[sub.id] ?? ''}
                              onChange={(e) => setConfirmAmounts({ ...confirmAmounts, [sub.id]: e.target.value })}
                              className="lg:w-48 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                            <input
                              placeholder="Verification note or rejection reason (required to reject)"
                              value={verifyNotes[sub.id] ?? ''}
                              onChange={(e) => setVerifyNotes({ ...verifyNotes, [sub.id]: e.target.value })}
                              className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                            />
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => verifySubmission(sub.id, 'CONFIRM')}
                                className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white hover:bg-emerald-600 whitespace-nowrap"
                              >
                                {t(lang, 'confirmPayment')}
                              </button>
                              <button
                                type="button"
                                onClick={() => verifySubmission(sub.id, 'REQUEST_EVIDENCE')}
                                className="px-3 py-2 text-xs font-semibold rounded-lg border border-amber-400 text-amber-700 dark:text-amber-300 whitespace-nowrap"
                              >
                                {t(lang, 'requestEvidence')}
                              </button>
                              <button
                                type="button"
                                onClick={() => verifySubmission(sub.id, 'REJECT')}
                                className="px-3 py-2 text-xs font-semibold rounded-lg border border-rose-400 text-rose-700 dark:text-rose-300 whitespace-nowrap"
                              >
                                {t(lang, 'rejectPayment')}
                              </button>
                            </div>
                          </div>
                        ) : (
                          sub.receipt_id && (
                            <div className="pt-2 flex items-center justify-between text-xs">
                              <span className="font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
                                Receipt Issued: {sub.receipt_number} ({sub.verification_code})
                              </span>
                              <button
                                type="button"
                                onClick={() => downloadProtectedUrl(`/api/receipts/${sub.receipt_id}/pdf`)}
                                className="font-semibold text-[#0F2942] dark:text-amber-400 underline"
                              >
                                Download Official PDF Receipt
                              </button>
                            </div>
                          )
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {receipts.length > 0 && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                    <h2 className="font-display text-base font-bold mb-3">Issued Official Receipts</h2>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <tr>
                            <th className="py-2 pr-4">Receipt No</th>
                            <th className="py-2 pr-4">Student</th>
                            <th className="py-2 pr-4">Method &amp; Ref</th>
                            <th className="py-2 pr-4 text-right">Amount</th>
                            <th className="py-2 pr-4">Status</th>
                            <th className="py-2 text-right">PDF</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {receipts.map((rc) => (
                            <tr key={rc.id}>
                              <td className="py-2.5 pr-4 font-mono font-semibold">{rc.receipt_number}</td>
                              <td className="py-2.5 pr-4">{rc.student_name}</td>
                              <td className="py-2.5 pr-4 font-mono">
                                {rc.payment_method} · {rc.transaction_ref}
                              </td>
                              <td className="py-2.5 pr-4 text-right font-mono tabular-nums">
                                {formatMoney(rc.amount, rc.currency, lang)}
                              </td>
                              <td className="py-2.5 pr-4 font-semibold">{rc.status}</td>
                              <td className="py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => downloadProtectedUrl(`/api/receipts/${rc.id}/pdf`)}
                                  className="underline font-semibold text-[#0F2942] dark:text-amber-400"
                                >
                                  Open PDF
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {tab === 'momo_config' && canFinance && (
              <div className="space-y-6">
                <div>
                  <h1 className="font-display text-2xl font-bold">School Mobile Money Receiving Accounts</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Only Active payment methods are displayed to parents. All changes are recorded in the audit log.
                  </p>
                </div>

                <div className="grid md:grid-cols-2 gap-6">
                  {/* MTN MoMo */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-sm">
                    <h2 className="font-display text-lg font-bold">MTN Mobile Money (MTN MoMo)</h2>
                    <input
                      placeholder="Registered Account Holder Name"
                      value={momoForm.accountHolderName}
                      onChange={(e) => setMomoForm({ ...momoForm, accountHolderName: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      placeholder="Official MTN MoMo Telephone Number"
                      value={momoForm.phoneNumber}
                      onChange={(e) => setMomoForm({ ...momoForm, phoneNumber: e.target.value })}
                      className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <textarea
                      rows={3}
                      placeholder="Parent Payment Instructions"
                      value={momoForm.instructions}
                      onChange={(e) => setMomoForm({ ...momoForm, instructions: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <label className="flex items-center gap-2 text-xs font-semibold">
                      <input
                        type="checkbox"
                        checked={momoForm.isActive}
                        onChange={(e) => setMomoForm({ ...momoForm, isActive: e.target.checked })}
                      />
                      Active (display to parents on payment instruction page)
                    </label>
                    <button
                      type="button"
                      onClick={() => savePaymentAccount('MTN_MOMO', momoForm)}
                      className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C]"
                    >
                      Save MTN MoMo Configuration
                    </button>
                  </div>

                  {/* Orange Money */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-sm">
                    <h2 className="font-display text-lg font-bold">Orange Money (OM)</h2>
                    <input
                      placeholder="Registered Account Holder Name"
                      value={omForm.accountHolderName}
                      onChange={(e) => setOmForm({ ...omForm, accountHolderName: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      placeholder="Official Orange Money Telephone Number"
                      value={omForm.phoneNumber}
                      onChange={(e) => setOmForm({ ...omForm, phoneNumber: e.target.value })}
                      className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <textarea
                      rows={3}
                      placeholder="Parent Payment Instructions"
                      value={omForm.instructions}
                      onChange={(e) => setOmForm({ ...omForm, instructions: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <label className="flex items-center gap-2 text-xs font-semibold">
                      <input
                        type="checkbox"
                        checked={omForm.isActive}
                        onChange={(e) => setOmForm({ ...omForm, isActive: e.target.checked })}
                      />
                      Active (display to parents on payment instruction page)
                    </label>
                    <button
                      type="button"
                      onClick={() => savePaymentAccount('ORANGE_MONEY', omForm)}
                      className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C]"
                    >
                      Save Orange Money Configuration
                    </button>
                  </div>
                </div>
              </div>
            )}

            {tab === 'admissions_ocr' && canAdmissions && (
              <div className="space-y-8">
                <div>
                  <h1 className="font-display text-2xl font-bold">Admissions &amp; Report Card OCR Verification</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Review student applications, inspect OCR extractions flagged for human verification, or directly enroll students now.
                  </p>
                </div>

                {!canAcademics && renderEnrollStudentsPanel()}

                {/* OCR Verification Queue */}
                {extractions.length > 0 && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                    <h2 className="font-display text-base font-bold">OCR Academic Extraction Review Queue</h2>
                    <div className="space-y-4">
                      {extractions.map((ex) => {
                        const flags = JSON.parse(ex.uncertain_flags_json || '[]') as string[];
                        const subjects = JSON.parse(ex.extracted_subjects_json || '[]') as Array<{
                          subject: string;
                          gradeOrScore: string;
                          confidence: string;
                        }>;
                        return (
                          <div key={ex.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div>
                                <p className="font-bold text-sm">
                                  {ex.extracted_student_name || ex.app_student_name || 'Unknown Student'} · {ex.verification_status}
                                </p>
                                <p className="font-mono text-slate-500">
                                  {ex.application_number} · Year: {ex.extracted_academic_year || '—'} · Class: {ex.extracted_class || '—'} · Avg:{' '}
                                  {ex.extracted_average ?? 'Uncertain'}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-3">
                                <button
                                  type="button"
                                  onClick={() => downloadProtectedUrl(`/api/documents/${ex.document_id}/download`)}
                                  className="underline font-semibold text-[#0F2942] dark:text-amber-400"
                                >
                                  Open Source Document ({ex.original_filename})
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    scanAdmissionDocumentForFraud(
                                      ex.document_id,
                                      ex.admission_id ?? undefined,
                                      ex.extracted_student_name || ex.app_student_name || undefined
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C]"
                                >
                                  <ScanSearch className="w-3.5 h-3.5" />
                                  Scan for Fraud
                                </button>
                              </div>
                            </div>
                            {flags.length > 0 && (
                              <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300">
                                <strong>Flagged for Human Review:</strong> {flags.join(' | ')}
                              </div>
                            )}
                            {subjects.length > 0 && (
                              <div className="grid sm:grid-cols-3 gap-2">
                                {subjects.map((s, idx) => (
                                  <div key={idx} className="p-2 rounded border border-slate-200 dark:border-slate-800">
                                    <span className="font-semibold">{s.subject}</span>: {s.gradeOrScore} ({s.confidence})
                                  </div>
                                ))}
                              </div>
                            )}
                            <div className="flex flex-wrap gap-2">
                              <button
                                type="button"
                                onClick={() => verifyOcr(ex.id, 'VERIFIED')}
                                className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold"
                              >
                                Approve Verified Data
                              </button>
                              <button
                                type="button"
                                onClick={() => verifyOcr(ex.id, 'CLARIFICATION_REQUESTED')}
                                className="px-3 py-1.5 rounded-lg border border-amber-400 text-amber-700 dark:text-amber-300 font-semibold"
                              >
                                Request Clearer Scan
                              </button>
                              <button
                                type="button"
                                onClick={() => verifyOcr(ex.id, 'REJECTED')}
                                className="px-3 py-1.5 rounded-lg border border-rose-400 text-rose-700 dark:text-rose-300 font-semibold"
                              >
                                Reject Extraction
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Applications Table */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                  <h2 className="font-display text-base font-bold">Student Admission Applications</h2>
                  {admissions.length === 0 ? (
                    <p className="text-sm text-slate-500">No applications submitted yet.</p>
                  ) : (
                    <div className="space-y-4">
                      {admissions.map((adm) => (
                        <div key={adm.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="font-bold text-sm">{adm.student_full_name}</p>
                              <p className="font-mono text-slate-500">
                                {adm.application_number} · Status: {adm.status} · Parent: {adm.parent_full_name} ({adm.telephone})
                                {adm.trade_name ? ` · Trade: ${adm.trade_name}` : ''}
                                {adm.stream_name ? ` · Stream: ${adm.stream_name}` : ''}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {adm.documents.map((d) => (
                                <div key={d.id} className="inline-flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => downloadProtectedUrl(`/api/documents/${d.id}/download`)}
                                    className="underline text-[#0F2942] dark:text-amber-400"
                                  >
                                    {d.doc_type}
                                  </button>
                                  {d.doc_type === 'REPORT_CARD' && (
                                    <button
                                      type="button"
                                      onClick={() => scanAdmissionDocumentForFraud(d.id, adm.id, adm.student_full_name)}
                                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-200 dark:hover:bg-slate-700"
                                    >
                                      <ScanSearch className="w-3 h-3" />
                                      Scan
                                    </button>
                                  )}
                                </div>
                              ))}
                            </div>
                          </div>

                          {!['ENROLLED', 'REJECTED'].includes(adm.status) && (
                            <div className="flex flex-col md:flex-row gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                              <select
                                value={assignClassByAdm[adm.id] ?? (adm.requested_class_id ? String(adm.requested_class_id) : '')}
                                onChange={(e) => setAssignClassByAdm({ ...assignClassByAdm, [adm.id]: e.target.value })}
                                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                              >
                                <option value="">Assign Class...</option>
                                {acadConfig.classes
                                  .filter((c) => c.is_active !== 0)
                                  .map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name} ({c.education_system || 'General'} · {c.pathway_type || c.section})
                                    </option>
                                  ))}
                              </select>
                              <input
                                placeholder="Note or rejection/correction reason"
                                value={admNoteById[adm.id] ?? ''}
                                onChange={(e) => setAdmNoteById({ ...admNoteById, [adm.id]: e.target.value })}
                                className="flex-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                              />
                              <button
                                type="button"
                                onClick={() => reviewAdmission(adm.id, 'APPROVE')}
                                className="px-3.5 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold whitespace-nowrap"
                              >
                                Approve &amp; Enroll
                              </button>
                              <button
                                type="button"
                                onClick={() => reviewAdmission(adm.id, 'REQUEST_CORRECTION')}
                                className="px-3 py-1.5 rounded-lg border border-amber-400 text-amber-700 dark:text-amber-300 font-semibold whitespace-nowrap"
                              >
                                Request Correction
                              </button>
                              <button
                                type="button"
                                onClick={() => reviewAdmission(adm.id, 'REJECT')}
                                className="px-3 py-1.5 rounded-lg border border-rose-400 text-rose-700 dark:text-rose-300 font-semibold whitespace-nowrap"
                              >
                                Reject
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'academics' && canAcademics && (
              <div className="space-y-8">
                <div>
                  <h1 className="font-display text-2xl font-bold">Academics, Enrollment, Fees &amp; Staff</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    Enroll students directly, manage classes, fee structures, staff accounts, and student grades with strict role-based separation.
                  </p>
                </div>

                {renderEnrollStudentsPanel()}

                {/* Enrolled Students */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                  <h2 className="font-display text-base font-bold mb-3">Enrolled Students ({students.length})</h2>
                  {students.length === 0 ? (
                    <p className="text-sm text-slate-500">No students enrolled yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <tr>
                            <th className="py-2 pr-4">Reg No</th>
                            <th className="py-2 pr-4">Student Name</th>
                            <th className="py-2 pr-4">Class · Track</th>
                            <th className="py-2 pr-4">Parent</th>
                            <th className="py-2 pr-4">Status</th>
                            <th className="py-2 text-right">Report Card</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {students.map((s) => (
                            <tr key={s.id}>
                              <td className="py-2.5 pr-4 font-mono font-semibold">{s.student_reg_no}</td>
                              <td className="py-2.5 pr-4">{s.full_name}</td>
                              <td className="py-2.5 pr-4">
                                {s.class_name || '—'}
                                {s.trade_code ? ` · Trade: ${s.trade_code}` : ''}
                                {s.stream_code ? ` · Stream: ${s.stream_code}` : ''}
                              </td>
                              <td className="py-2.5 pr-4">{s.parent_name}</td>
                              <td className="py-2.5 pr-4 font-semibold">{s.status}</td>
                              <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      const rc = await apiJson<ReportCardResponse>(
                                        `/api/students/${s.id}/report-card?term=${encodeURIComponent(gradeForm.term || 'Term 1')}`
                                      );
                                      setReportCardView(rc);
                                    } catch (err) {
                                      setBannerError((err as Error).message);
                                    }
                                  }}
                                  className="underline font-semibold text-[#0F2942] dark:text-amber-400"
                                >
                                  View Card
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    downloadProtectedUrl(
                                      `/api/students/${s.id}/report-card?term=${encodeURIComponent(gradeForm.term || 'Term 1')}&format=pdf`
                                    )
                                  }
                                  className="underline font-semibold"
                                >
                                  PDF
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    try {
                                      const tr = await apiJson<{
                                        student: { full_name: string; student_reg_no: string; class_name?: string | null };
                                        cumulativeAverage: number;
                                        totalCoefficient: number;
                                        results: Array<Record<string, unknown>>;
                                      }>(`/api/students/${s.id}/transcript`);
                                      setTranscriptView(tr);
                                    } catch (err) {
                                      setBannerError((err as Error).message);
                                    }
                                  }}
                                  className="underline font-semibold"
                                >
                                  Transcript
                                </button>
                                {canAdmissions && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setStudentAccountTarget(s);
                                      setStudentAccountForm({
                                        email: `${s.student_reg_no.toLowerCase().replace(/[^a-z0-9]/g, '')}@student.krrglobal.local`,
                                        password: '',
                                      });
                                    }}
                                    className="underline font-semibold text-emerald-700 dark:text-emerald-400"
                                  >
                                    Portal Login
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

                {studentAccountTarget && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        const res = await apiJson<{ email: string }>(`/api/school/students/${studentAccountTarget.id}/account`, {
                          method: 'POST',
                          body: JSON.stringify(studentAccountForm),
                        });
                        setBannerSuccess(`Student portal login provisioned for ${studentAccountTarget.full_name} (${res.email}).`);
                        setStudentAccountTarget(null);
                      } catch (err) {
                        setBannerError((err as Error).message);
                      }
                    }}
                    className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs"
                  >
                    <div className="flex justify-between items-center">
                      <h3 className="font-display text-base font-bold">
                        Provision Student Portal Account · {studentAccountTarget.full_name}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setStudentAccountTarget(null)}
                        className="underline font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                    <div className="grid sm:grid-cols-3 gap-3">
                      <input
                        type="email"
                        required
                        placeholder="Student Login Email *"
                        value={studentAccountForm.email}
                        onChange={(e) => setStudentAccountForm({ ...studentAccountForm, email: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        type="password"
                        required
                        minLength={8}
                        placeholder="Initial Password (min 8 chars) *"
                        value={studentAccountForm.password}
                        onChange={(e) => setStudentAccountForm({ ...studentAccountForm, password: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold"
                      >
                        Save Student Portal Login
                      </button>
                    </div>
                  </form>
                )}

                {transcriptView && (
                  <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-3 text-xs">
                    <div className="flex flex-wrap justify-between items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
                      <div>
                        <h3 className="font-display text-base font-bold">
                          Cumulative Academic Transcript · {transcriptView.student.full_name} ({transcriptView.student.student_reg_no})
                        </h3>
                        <p className="font-mono text-slate-500">
                          Cumulative Average: {transcriptView.cumulativeAverage.toFixed(2)} / 20 · Total Coefficient: {transcriptView.totalCoefficient}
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
                      <p className="text-slate-500">No academic results recorded for this student yet.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left">
                          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <tr>
                              <th className="py-2 pr-3">Year · Term</th>
                              <th className="py-2 pr-3">Subject</th>
                              <th className="py-2 pr-3 text-right">Coef</th>
                              <th className="py-2 pr-3 text-right">Score /20</th>
                              <th className="py-2">Grade</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {transcriptView.results.map((r, i) => (
                              <tr key={i}>
                                <td className="py-1.5 pr-3 font-mono">{String(r.academic_year_name || '')} · {String(r.term)}</td>
                                <td className="py-1.5 pr-3 font-semibold">{String(r.subject_code)} — {String(r.subject_name)}</td>
                                <td className="py-1.5 pr-3 text-right font-mono">{String(r.coefficient)}</td>
                                <td className="py-1.5 pr-3 text-right font-mono font-bold">{Number(r.total_score || 0).toFixed(2)}</td>
                                <td className="py-1.5 font-mono">{String(r.grade_letter || '')}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {reportCardView && (
                  <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                      <div>
                        <h3 className="font-display text-base font-bold">
                          Official Report Card · {reportCardView.student.full_name} ({reportCardView.student.student_reg_no})
                        </h3>
                        <p className="font-mono text-slate-500">
                          {reportCardView.term} · Class: {reportCardView.student.class_name || 'N/A'}
                          {reportCardView.tradeOrStreamLabel ? ` · ${reportCardView.tradeOrStreamLabel}` : ''}
                          {reportCardView.verificationCode ? ` · Code: ${reportCardView.verificationCode}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono font-bold text-sm">
                          Weighted Average: {reportCardView.weightedAverage.toFixed(2)} / 20
                        </span>
                        <button
                          type="button"
                          onClick={() => setReportCardView(null)}
                          className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold"
                        >
                          Close
                        </button>
                      </div>
                    </div>
                    {reportCardView.subjects.length === 0 ? (
                      <p className="text-slate-500">No enrolled curriculum subjects or grades found for this term.</p>
                    ) : (
                      <div className="overflow-x-auto">
                        <table className="w-full text-left">
                          <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                            <tr>
                              <th className="py-2 pr-3">Subject</th>
                              <th className="py-2 pr-3">Type</th>
                              <th className="py-2 pr-3 text-right">Coef</th>
                              <th className="py-2 pr-3 text-right">CA</th>
                              <th className="py-2 pr-3 text-right">Practical</th>
                              <th className="py-2 pr-3 text-right">Exam</th>
                              <th className="py-2 pr-3 text-right">Final /20</th>
                              <th className="py-2 pr-3 text-right">Weighted</th>
                              <th className="py-2">Grade</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {reportCardView.subjects.map((sub) => (
                              <tr key={sub.subjectId}>
                                <td className="py-2 pr-3 font-semibold">
                                  {sub.subjectCode} — {sub.subjectName}
                                </td>
                                <td className="py-2 pr-3 font-mono">{sub.enrolmentType}</td>
                                <td className="py-2 pr-3 text-right font-mono tabular-nums">{sub.coefficient}</td>
                                <td className="py-2 pr-3 text-right font-mono tabular-nums">{sub.caScore.toFixed(1)}</td>
                                <td className="py-2 pr-3 text-right font-mono tabular-nums">{sub.practicalScore.toFixed(1)}</td>
                                <td className="py-2 pr-3 text-right font-mono tabular-nums">{sub.examScore.toFixed(1)}</td>
                                <td className="py-2 pr-3 text-right font-mono font-bold tabular-nums">{sub.totalScore.toFixed(2)}</td>
                                <td className="py-2 pr-3 text-right font-mono tabular-nums">{sub.weightedScore.toFixed(2)}</td>
                                <td className="py-2 font-mono font-bold">{sub.gradeLetter}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                )}

                {/* Record Grades */}
                {students.length > 0 && acadConfig.subjects.length > 0 && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await apiJson('/api/academic-results', {
                          method: 'POST',
                          body: JSON.stringify(gradeForm),
                        });
                        setBannerSuccess('Academic grade saved using active curriculum weights.');
                      } catch (err) {
                        setBannerError((err as Error).message);
                      }
                    }}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs"
                  >
                    <h2 className="font-display text-base font-bold">Record Subject Grade (CA · Practical · Written Exam)</h2>
                    <div className="grid sm:grid-cols-3 lg:grid-cols-6 gap-3">
                      <select
                        required
                        value={gradeForm.studentId}
                        onChange={async (e) => {
                          const sid = e.target.value;
                          setGradeForm({ ...gradeForm, studentId: sid, subjectId: '' });
                          if (sid) {
                            try {
                              const subRes = await apiJson<{ enrolled: StudentSubjectEnrolment[] }>(
                                `/api/students/${sid}/subjects`
                              );
                              setGradeStudentSubjects(subRes.enrolled || []);
                            } catch {
                              setGradeStudentSubjects([]);
                            }
                          } else {
                            setGradeStudentSubjects([]);
                          }
                        }}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">Select Student</option>
                        {students.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.full_name}
                          </option>
                        ))}
                      </select>
                      <select
                        required
                        value={gradeForm.subjectId}
                        onChange={(e) => setGradeForm({ ...gradeForm, subjectId: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="">Select Subject</option>
                        {gradeStudentSubjects.length > 0
                          ? gradeStudentSubjects.map((sb) => (
                              <option key={sb.subject_id} value={sb.subject_id}>
                                {sb.subject_code_snapshot} — {sb.subject_name_snapshot} ({sb.enrolment_type})
                              </option>
                            ))
                          : acadConfig.subjects.map((sb) => (
                              <option key={sb.id} value={sb.id}>
                                {sb.name}
                              </option>
                            ))}
                      </select>
                      <input
                        placeholder="Term"
                        value={gradeForm.term}
                        onChange={(e) => setGradeForm({ ...gradeForm, term: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        required
                        type="number"
                        step="0.5"
                        placeholder="CA /20"
                        value={gradeForm.caScore}
                        onChange={(e) => setGradeForm({ ...gradeForm, caScore: e.target.value })}
                        className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        type="number"
                        step="0.5"
                        placeholder="Practical /20 (if any)"
                        value={gradeForm.practicalScore}
                        onChange={(e) => setGradeForm({ ...gradeForm, practicalScore: e.target.value })}
                        className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        required
                        type="number"
                        step="0.5"
                        placeholder="Written Exam /20"
                        value={gradeForm.examScore}
                        onChange={(e) => setGradeForm({ ...gradeForm, examScore: e.target.value })}
                        className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <label className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={gradeForm.isPublished}
                          onChange={(e) => setGradeForm({ ...gradeForm, isPublished: e.target.checked })}
                        />
                        Publish immediately to Parent Portal
                      </label>
                      <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold">
                        Save Grade
                      </button>
                    </div>
                  </form>
                )}

                {/* Staff Creation (Owners & Principals) */}
                {canSettings && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await apiJson('/api/school/staff', { method: 'POST', body: JSON.stringify(newStaff) });
                        setBannerSuccess('Staff account created.');
                        setNewStaff({ fullName: '', email: '', phone: '', role: 'bursar', password: '' });
                        await loadData();
                      } catch (err) {
                        setBannerError((err as Error).message);
                      }
                    }}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 text-xs"
                  >
                    <h3 className="font-display text-sm font-bold">Create School Staff Account (RBAC)</h3>
                    <div className="grid sm:grid-cols-5 gap-2">
                      <input
                        required
                        placeholder="Full Name"
                        value={newStaff.fullName}
                        onChange={(e) => setNewStaff({ ...newStaff, fullName: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        required
                        type="email"
                        placeholder="Email"
                        value={newStaff.email}
                        onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <select
                        value={newStaff.role}
                        onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      >
                        <option value="bursar">Bursar</option>
                        <option value="accountant">Accountant</option>
                        <option value="admissions_officer">Admissions Officer</option>
                        <option value="principal">Principal</option>
                        <option value="teacher">Teacher</option>
                      </select>
                      <input
                        required
                        type="password"
                        minLength={8}
                        placeholder="Password (min 8)"
                        value={newStaff.password}
                        onChange={(e) => setNewStaff({ ...newStaff, password: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold">
                        Add Staff
                      </button>
                    </div>
                    {staffList.length > 0 && (
                      <p className="text-slate-500 pt-1">
                        Active Staff: {staffList.map((s) => `${s.full_name} (${s.role})`).join(' · ')}
                      </p>
                    )}
                  </form>
                )}
              </div>
            )}

            {tab === 'teachers_marks' && canSettings && (
              <TeacherManagementPanel
                lang={lang}
                academicYears={acadConfig.academicYears}
                classes={acadConfig.classes}
                subjects={acadConfig.subjects}
                onNotify={(type, msg) => {
                  if (type === 'success') {
                    setBannerError('');
                    setBannerSuccess(msg);
                  } else {
                    setBannerSuccess('');
                    setBannerError(msg);
                  }
                }}
              />
            )}

            {tab === 'academic_structure' && (canSettings || canAdmissions) && (
              <AcademicStructurePanel
                canEdit={canSettings}
                staffList={staffList}
                onNotify={(type, msg) => {
                  if (type === 'success') {
                    setBannerError('');
                    setBannerSuccess(msg);
                  } else {
                    setBannerSuccess('');
                    setBannerError(msg);
                  }
                }}
                onStructureChanged={loadData}
              />
            )}

            {tab === 'curriculum_trades' && (canSettings || canAdmissions || canAcademics) && (
              <TradesStreamsSubjectsPanel
                canEdit={canSettings}
                classes={acadConfig.classes}
                staffList={staffList}
                onNotify={(type, msg) => {
                  if (type === 'success') {
                    setBannerError('');
                    setBannerSuccess(msg);
                  } else {
                    setBannerSuccess('');
                    setBannerError(msg);
                  }
                }}
                onUpdated={loadData}
              />
            )}

            {tab === 'report_scanner' && (canAdmissions || canAcademics || canSettings) && (
              <ReportCardScannerPanel
                canConfigure={canSettings}
                canReview={canAdmissions || canSettings}
                students={students}
                admissions={admissions}
                onNotify={(type, msg) => {
                  if (type === 'success') {
                    setBannerError('');
                    setBannerSuccess(msg);
                  } else {
                    setBannerSuccess('');
                    setBannerError(msg);
                  }
                }}
              />
            )}

            {tab === 'fees_config' && canFinance && (
              <FeeManagementPanel
                currency={currency}
                lang={lang}
                academicYears={acadConfig.academicYears}
                classes={acadConfig.classes}
                trades={acadConfig.trades || []}
                streams={acadConfig.streams || []}
                feeStructures={acadConfig.feeStructures}
                students={students}
                onNotify={(type, msg) => {
                  if (type === 'success') {
                    setBannerError('');
                    setBannerSuccess(msg);
                  } else {
                    setBannerSuccess('');
                    setBannerError(msg);
                  }
                }}
                onRefresh={loadData}
              />
            )}

            {tab === 'reminders' && canFinance && (
              <div className="space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl font-bold">Automated Email &amp; WhatsApp Reminder Engine</h1>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                      Scheduled reminders automatically cancel when installments are settled and report exact SMTP / WhatsApp provider status.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={runDueRemindersNow}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0F2942] text-white hover:bg-[#163A5C]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Process Due Reminders Now
                  </button>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                  <h2 className="font-display text-base font-bold mb-3">Scheduled Reminder Queue</h2>
                  {notifOverview.scheduledReminders.length === 0 ? (
                    <p className="text-sm text-slate-500">No installment reminders scheduled yet.</p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <tr>
                            <th className="py-2 pr-4">Student</th>
                            <th className="py-2 pr-4">Channel</th>
                            <th className="py-2 pr-4">Trigger</th>
                            <th className="py-2 pr-4">Scheduled For</th>
                            <th className="py-2">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {notifOverview.scheduledReminders.map((rem) => (
                            <tr key={String(rem.id)}>
                              <td className="py-2.5 pr-4">{String(rem.student_name)}</td>
                              <td className="py-2.5 pr-4 font-semibold">{String(rem.channel)}</td>
                              <td className="py-2.5 pr-4 font-mono">{String(rem.trigger_type)}</td>
                              <td className="py-2.5 pr-4 font-mono">{String(rem.scheduled_for).slice(0, 16)}</td>
                              <td className="py-2.5 font-semibold">{String(rem.status)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div className="grid md:grid-cols-2 gap-6">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                    <h3 className="font-display text-sm font-bold mb-2">Email Delivery Logs</h3>
                    {notifOverview.emailLogs.length === 0 ? (
                      <p className="text-xs text-slate-500">No email logs yet.</p>
                    ) : (
                      <div className="space-y-2 text-xs">
                        {notifOverview.emailLogs.map((l) => (
                          <div key={String(l.id)} className="border-b border-slate-100 dark:border-slate-800 pb-2">
                            <p className="font-semibold">
                              {String(l.recipient_email)} · {String(l.status)}
                            </p>
                            <p className="text-slate-500">{String(l.subject)}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
                    <h3 className="font-display text-sm font-bold mb-2">WhatsApp Delivery Logs</h3>
                    {notifOverview.whatsappLogs.length === 0 ? (
                      <p className="text-xs text-slate-500">No WhatsApp logs yet.</p>
                    ) : (
                      <div className="space-y-2 text-xs">
                        {notifOverview.whatsappLogs.map((l) => (
                          <div key={String(l.id)} className="border-b border-slate-100 dark:border-slate-800 pb-2">
                            <p className="font-semibold">
                              {String(l.recipient_phone)} · {String(l.status)}
                            </p>
                            <p className="text-slate-500">{String(l.provider_response)}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {tab === 'branding_signatures' && (canSettings || canSignature) && (
              <BrandingAndSignaturePanel
                school={school}
                canSettings={canSettings}
                canSignature={canSignature}
                onNotify={(type, msg) => {
                  if (type === 'success') {
                    setBannerError('');
                    setBannerSuccess(msg);
                  } else {
                    setBannerSuccess('');
                    setBannerError(msg);
                  }
                }}
                onSchoolUpdated={(updated) => setSchool(updated)}
              />
            )}

            {tab === 'website_adsense' && canSettings && (
              <WebsiteAndAdsensePanel
                school={school}
                onNotify={(type, msg) => {
                  if (type === 'success') {
                    setBannerError('');
                    setBannerSuccess(msg);
                  } else {
                    setBannerSuccess('');
                    setBannerError(msg);
                  }
                }}
              />
            )}

            {(tab === 'operations' || tab === 'hr_staff' || tab === 'messaging' || tab === 'modules_resources') && (
              <SchoolOperationsPanel
                section={tab}
                lang={lang}
                canAdmin={canSettings}
                canAcademics={canAcademics}
                students={students}
                classes={acadConfig.classes}
                subjects={acadConfig.subjects}
                staffList={staffList}
                onNotify={(type, msg) => {
                  if (type === 'success') {
                    setBannerError('');
                    setBannerSuccess(msg);
                  } else {
                    setBannerSuccess('');
                    setBannerError(msg);
                  }
                }}
                onRefreshStaff={async () => {
                  if (canSettings) {
                    const stfRes = await apiJson<{ staff: StaffProfile[] }>('/api/school/staff');
                    setStaffList(stfRes.staff);
                  }
                }}
              />
            )}

            {tab === 'security' && (
              <ChangePasswordCard
                lang={lang}
                onSuccess={(msg) => {
                  setBannerError('');
                  setBannerSuccess(msg);
                }}
                onError={(err) => {
                  setBannerSuccess('');
                  setBannerError(err);
                }}
              />
            )}

            {tab === 'health_deploy' && (
              <div className="space-y-8">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h1 className="font-display text-2xl font-bold">System Health &amp; Multi-Platform PHP Packages</h1>
                    <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                      Live connectivity diagnostics never display green unless the underlying service is actually configured and verified.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={runLiveHealthCheck}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0F2942] text-white hover:bg-[#163A5C]"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    Run Live Diagnostics
                  </button>
                </div>

                {health && (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {Object.entries(health.services).map(([svc, info]) => {
                      const ok = info.status === 'OPERATIONAL';
                      const failed = info.status === 'CONNECTION_FAILED';
                      return (
                        <div
                          key={svc}
                          className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-sm font-bold capitalize">{svc.replace(/([A-Z])/g, ' $1')}</span>
                            <span
                              className={`inline-flex items-center gap-1 text-xs font-mono font-bold ${
                                ok
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : failed
                                    ? 'text-rose-700 dark:text-rose-400'
                                    : 'text-amber-700 dark:text-amber-400'
                              }`}
                            >
                              {ok ? <CheckCircle2 className="w-3.5 h-3.5" /> : <ShieldAlert className="w-3.5 h-3.5" />}
                              {info.status}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400">{info.detail}</p>
                        </div>
                      );
                    })}
                  </div>
                )}

                {isSuperAdmin && allSchools.length > 0 && (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                    <h2 className="font-display text-base font-bold mb-3">Multi-School SaaS Tenants ({allSchools.length})</h2>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <tr>
                            <th className="py-2 pr-4">School</th>
                            <th className="py-2 pr-4">Slug</th>
                            <th className="py-2 pr-4">Plan</th>
                            <th className="py-2 pr-4 text-right">Students</th>
                            <th className="py-2 text-right">Confirmed Revenue</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {allSchools.map((sc) => (
                            <tr key={sc.id}>
                              <td className="py-2.5 pr-4 font-semibold">{sc.name}</td>
                              <td className="py-2.5 pr-4 font-mono">{sc.slug}</td>
                              <td className="py-2.5 pr-4">{sc.subscription_plan}</td>
                              <td className="py-2.5 pr-4 text-right font-mono tabular-nums">{sc.student_count ?? 0}</td>
                              <td className="py-2.5 text-right font-mono tabular-nums">
                                {formatMoney(sc.confirmed_revenue ?? 0, sc.currency, lang)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
                  <h2 className="font-display text-base font-bold mb-3">PHP 8.2+ &amp; Multi-Platform Deployment Deliverables</h2>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                    {deliverables.map((d) => (
                      <div key={d.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <p className="font-bold text-sm">{d.name}</p>
                          <p className="text-slate-600 dark:text-slate-400 mt-0.5">{d.notes}</p>
                        </div>
                        <span className="font-mono text-slate-500 shrink-0">{d.path}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
