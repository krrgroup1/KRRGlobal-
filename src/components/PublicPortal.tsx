import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  FileCheck2,
  Globe,
  Moon,
  Search,
  ShieldCheck,
  Sun,
  XCircle,
} from 'lucide-react';
import { apiJson, setAuthToken } from '../api';
import { formatMoney, Lang, t } from '../i18n';
import type {
  AcademicClass,
  EducationPathway,
  EducationStream,
  PublicPage,
  School,
  TechnicalTrade,
  User,
  WebsiteAdSettings,
} from '../types';
import { ResilientImage } from './ResilientImage';

interface PublicPortalProps {
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  needsSetup: boolean;
  hasBootstrapPasscodeEnv: boolean;
  initialVerifyCode?: string;
  initialSchoolSlug?: string;
  initialPageSlug?: string;
  onAuthenticated: (user: User, school: School | null) => void;
}

interface PublicSchoolProfileData {
  school: School;
  announcements: Array<{ id: number; title: string; body: string; created_at: string }>;
  classes: AcademicClass[];
  pathways: EducationPathway[];
  trades?: TechnicalTrade[];
  streams?: EducationStream[];
  branding: Record<string, string>;
  pages: PublicPage[];
  publishedFeeSchedule: {
    id: number;
    title: string;
    version: number;
    snapshot_json: string;
    published_at: string;
    academic_year_name: string;
  } | null;
  advertising: WebsiteAdSettings;
}

type AuthTab = 'signin' | 'register_school' | 'register_parent' | 'setup';

export function PublicPortal({
  lang,
  onChangeLang,
  theme,
  onToggleTheme,
  needsSetup,
  hasBootstrapPasscodeEnv,
  initialVerifyCode,
  initialSchoolSlug,
  initialPageSlug,
  onAuthenticated,
}: PublicPortalProps) {
  const [schools, setSchools] = useState<School[]>([]);
  const [selectedPublicSchool, setSelectedPublicSchool] = useState<PublicSchoolProfileData | null>(null);
  const [activePublicPageSlug, setActivePublicPageSlug] = useState<string>(initialPageSlug || 'home');
  const [cookieDismissed, setCookieDismissed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('krr_cookie_consent_ack') === '1';
    } catch {
      return false;
    }
  });

  const [verifyCode, setVerifyCode] = useState(initialVerifyCode || '');
  const [verifyResult, setVerifyResult] = useState<{
    checked: boolean;
    verified: boolean;
    kind?: 'receipt' | 'report_card';
    receipt?: Record<string, unknown>;
    reportCard?: Record<string, unknown>;
    error?: string;
  } | null>(null);

  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authTab, setAuthTab] = useState<AuthTab>(needsSetup ? 'setup' : 'signin');
  const [authError, setAuthError] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  // Forms
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  const [setupForm, setSetupForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    bootstrapPasscode: '',
  });

  const [schoolForm, setSchoolForm] = useState({
    schoolName: '',
    country: 'CM',
    currency: 'XAF',
    city: '',
    schoolPhone: '',
    ownerName: '',
    ownerEmail: '',
    ownerPhone: '',
    password: '',
    initializeStructure: true,
  });

  const [parentForm, setParentForm] = useState({
    schoolId: '',
    fullName: '',
    email: '',
    phone: '',
    whatsappNumber: '',
    address: '',
    emergencyContact: '',
    password: '',
  });

  async function loadPublicSchools() {
    try {
      const data = await apiJson<{ schools: School[] }>('/api/public/schools');
      setSchools(data.schools);
      if (data.schools.length > 0 && !parentForm.schoolId) {
        setParentForm((prev) => ({ ...prev, schoolId: String(data.schools[0].id) }));
      }
    } catch {
      // non-fatal
    }
  }

  async function loadSchoolProfile(slug: string, pageSlugOverride?: string) {
    try {
      const data = await apiJson<PublicSchoolProfileData>(`/api/public/schools/${encodeURIComponent(slug)}`);
      setSelectedPublicSchool(data);
      setActivePublicPageSlug(pageSlugOverride || initialPageSlug || 'home');
      if (data.school.seo_title || data.school.name) {
        document.title = data.school.seo_title || `${data.school.name} — KRR GLOBAL`;
      }
      const fav = data.branding?.FAVICON || data.school.favicon_url;
      if (fav) {
        let iconLink = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
        if (!iconLink) {
          iconLink = document.createElement('link');
          iconLink.rel = 'icon';
          document.head.appendChild(iconLink);
        }
        iconLink.href = fav;
      }
    } catch {
      // ignore missing slug
    }
  }

  async function handleVerifyReceipt(codeOverride?: string) {
    const code = (codeOverride ?? verifyCode).trim();
    if (!code) return;
    if (/^KRR-RC-/i.test(code)) {
      try {
        const data = await apiJson<{ verified: boolean; reportCard: Record<string, unknown> }>(
          `/api/public/verify-report-card/${encodeURIComponent(code)}`
        );
        setVerifyResult({ checked: true, verified: data.verified, kind: 'report_card', reportCard: data.reportCard });
      } catch (err) {
        setVerifyResult({ checked: true, verified: false, kind: 'report_card', error: (err as Error).message });
      }
      return;
    }
    try {
      const data = await apiJson<{ verified: boolean; receipt: Record<string, unknown> }>(
        `/api/public/verify-receipt/${encodeURIComponent(code)}`
      );
      setVerifyResult({ checked: true, verified: true, kind: 'receipt', receipt: data.receipt });
    } catch (err) {
      setVerifyResult({ checked: true, verified: false, kind: 'receipt', error: (err as Error).message });
    }
  }

  useEffect(() => {
    loadPublicSchools();
    if (initialVerifyCode) {
      handleVerifyReceipt(initialVerifyCode);
    }
    if (initialSchoolSlug) {
      loadSchoolProfile(initialSchoolSlug);
    }
  }, []);

  useEffect(() => {
    if (needsSetup) setAuthTab('setup');
  }, [needsSetup]);

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const data = await apiJson<{ token: string; user: User; school: School | null }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail, password: loginPassword }),
      });
      setAuthToken(data.token);
      onAuthenticated(data.user, data.school);
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSetupSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const data = await apiJson<{ token: string; user: User }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({ ...setupForm, language: lang }),
      });
      setAuthToken(data.token);
      onAuthenticated(data.user, null);
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleSchoolRegSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const data = await apiJson<{ token: string; user: User; school: School }>('/api/auth/register-school', {
        method: 'POST',
        body: JSON.stringify({ ...schoolForm, language: lang }),
      });
      setAuthToken(data.token);
      onAuthenticated(data.user, data.school);
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleParentRegSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthBusy(true);
    try {
      const data = await apiJson<{ token: string; user: User; school: School }>('/api/auth/register-parent', {
        method: 'POST',
        body: JSON.stringify({ ...parentForm, schoolId: Number(parentForm.schoolId), language: lang }),
      });
      setAuthToken(data.token);
      onAuthenticated(data.user, data.school);
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  }

  function openAuth(tab: AuthTab) {
    setAuthTab(tab);
    setAuthError('');
    setAuthModalOpen(true);
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
          >
            KRR GLOBAL
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#schools" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              {t(lang, 'navSchools')}
            </a>
            <a href="#workflow" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              {t(lang, 'navPayments')}
            </a>
            <a href="#verify" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              {t(lang, 'navVerify')}
            </a>
            <a href="#deployment" className="hover:text-slate-900 dark:hover:text-white transition-colors whitespace-nowrap shrink-0">
              {t(lang, 'navDeploy')}
            </a>
          </nav>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => openAuth(needsSetup ? 'setup' : 'signin')}
              className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#0F2942] text-white hover:bg-[#163A5C] dark:bg-amber-600 dark:hover:bg-amber-500 transition-colors whitespace-nowrap shrink-0"
            >
              {t(lang, 'portalSignIn')}
            </button>
          </div>
        </div>
      </header>

      {/* Utility Strip (Language & Theme placed cleanly below header per Top Bar Contract) */}
      <div className="border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-100/70 dark:bg-slate-900/60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
          <span>{t(lang, 'slogan')}</span>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" />
              <button
                type="button"
                onClick={() => onChangeLang('en')}
                className={`px-1.5 py-0.5 rounded font-medium ${lang === 'en' ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'hover:text-slate-900 dark:hover:text-white'}`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => onChangeLang('fr')}
                className={`px-1.5 py-0.5 rounded font-medium ${lang === 'fr' ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : 'hover:text-slate-900 dark:hover:text-white'}`}
              >
                FR
              </button>
            </div>
            <button
              type="button"
              onClick={onToggleTheme}
              className="inline-flex items-center gap-1.5 hover:text-slate-900 dark:hover:text-white font-medium whitespace-nowrap"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
              {theme === 'dark' ? t(lang, 'lightMode') : t(lang, 'darkMode')}
            </button>
          </div>
        </div>
      </div>

      {/* First-Run Platform Setup Callout if database has no users yet */}
      {needsSetup && (
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-6">
          <div className="rounded-xl border border-amber-300 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/30 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {t(lang, 'firstRunTitle')}
              </h2>
              <p className="text-sm text-slate-700 dark:text-slate-300 mt-1">{t(lang, 'firstRunDesc')}</p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => openAuth('setup')}
                className="px-4 py-2 text-sm font-semibold rounded-lg bg-[#0F2942] text-white hover:bg-[#163A5C] whitespace-nowrap"
              >
                Claim Platform Admin
              </button>
              <button
                type="button"
                onClick={() => openAuth('register_school')}
                className="px-4 py-2 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                {t(lang, 'ctaRegisterSchool')}
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Hero Section */}
      <section id="top" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16">
        <div className="grid lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center">
            <p className="text-xs font-semibold tracking-wide text-amber-700 dark:text-amber-400 mb-3">
              Multi-School Admissions · Academic Verification · MTN MoMo &amp; Orange Money
            </p>
            <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
              {t(lang, 'heroTitle')}
            </h1>
            <p className="mt-5 text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
              {t(lang, 'heroSub')}
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button
                type="button"
                onClick={() => openAuth('register_school')}
                className="px-6 py-3 text-sm font-semibold rounded-lg bg-[#0F2942] text-white hover:bg-[#163A5C] dark:bg-amber-600 dark:hover:bg-amber-500 transition-colors whitespace-nowrap"
              >
                {t(lang, 'ctaRegisterSchool')}
              </button>
              <button
                type="button"
                onClick={() => openAuth(schools.length > 0 ? 'register_parent' : 'signin')}
                className="px-6 py-3 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                {t(lang, 'ctaParentAccess')}
              </button>
            </div>
          </div>

          <div className="lg:col-span-6">
            <div className="h-full min-h-[300px] lg:min-h-[420px] rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-900">
              <ResilientImage
                src="/src/assets/images/hero_campus_courtyard_1796882753566.jpg"
                alt="Sunlit school courtyard with students and modern academic buildings"
                className="w-full h-full object-cover"
                fallbackTitle="KRR GLOBAL Campus Administration"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 4-Step Verified Local Payment & Admissions Strip */}
      <section id="workflow" className="border-y border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 py-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl mb-10">
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              {t(lang, 'howItWorks')}
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Strict manual verification protects school accounting. No automated card gateways, no simulated confirmations, and no paid receipts before bursar approval.
            </p>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              [t(lang, 'step1Title'), t(lang, 'step1Desc')],
              [t(lang, 'step2Title'), t(lang, 'step2Desc')],
              [t(lang, 'step3Title'), t(lang, 'step3Desc')],
              [t(lang, 'step4Title'), t(lang, 'step4Desc')],
            ].map(([title, desc]) => (
              <div
                key={title}
                className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900"
              >
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">{title}</h3>
                <p className="mt-2.5 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Editorial Parent & Administration Showcase */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-14">
        <div className="grid md:grid-cols-2 gap-8">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
            <div className="aspect-[4/3] w-full overflow-hidden">
              <ResilientImage
                src="/src/assets/images/parent_mobile_portal_1796882754351.jpg"
                alt="Parent managing child school registration and tuition on smartphone"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-6 flex-1 flex flex-col justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Parent &amp; Guardian Portal · Mobile-First Access
                </p>
                <h3 className="font-display text-xl font-bold mt-2 text-slate-900 dark:text-white">
                  Eliminate Physical Queues &amp; Paper Delays
                </h3>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Register multiple children, save draft applications, upload report cards with OCR extraction, select installment plans, and receive Email &amp; WhatsApp reminders before deadlines.
                </p>
              </div>
              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => openAuth('register_parent')}
                  className="text-sm font-semibold text-[#0F2942] dark:text-amber-400 hover:underline"
                >
                  Open Parent Registration →
                </button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col">
            <div className="aspect-[4/3] w-full overflow-hidden">
              <ResilientImage
                src="/src/assets/images/admin_bursar_office_1796882754858.jpg"
                alt="School bursar and principal reviewing student payment records"
                className="w-full h-full object-cover"
              />
            </div>
            <div className="p-6 flex-1 flex flex-col justify-between">
              <div>
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  School Administration · Role-Based Ledger Integrity
                </p>
                <h3 className="font-display text-xl font-bold mt-2 text-slate-900 dark:text-white">
                  Bursar-Verified Mobile Money &amp; Instant PDF Receipts
                </h3>
                <p className="mt-2 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Review payment proofs alongside student balances, prevent duplicate transaction IDs, reconcile MTN MoMo and Orange Money collections, and issue QR-verifiable A4 PDF receipts.
                </p>
              </div>
              <div className="mt-5">
                <button
                  type="button"
                  onClick={() => openAuth('register_school')}
                  className="text-sm font-semibold text-[#0F2942] dark:text-amber-400 hover:underline"
                >
                  Onboard Your School →
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Public Official Receipt Verification */}
      <section id="verify" className="border-y border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 py-14">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>QR &amp; Ledger Verification</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            {t(lang, 'verifyHeading')}
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">{t(lang, 'verifySub')}</p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleVerifyReceipt();
            }}
            className="mt-6 flex flex-col sm:flex-row gap-3"
          >
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={verifyCode}
                onChange={(e) => setVerifyCode(e.target.value)}
                placeholder="KRRV-..., RCP-..., or KRR-RC-... (Report Card)"
                aria-label="Receipt or Report Card Verification Code"
                className="w-full pl-10 pr-4 py-2.5 text-sm font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#0F2942]"
              />
            </div>
            <button
              type="submit"
              className="px-5 py-2.5 text-sm font-semibold rounded-lg bg-[#0F2942] text-white hover:bg-[#163A5C] dark:bg-amber-600 dark:hover:bg-amber-500 whitespace-nowrap"
            >
              {t(lang, 'verifyBtn')}
            </button>
          </form>

          {verifyResult && (
            <div className="mt-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 p-5">
              {verifyResult.kind === 'report_card' && verifyResult.reportCard ? (
                <div className="space-y-3">
                  <div
                    className={`flex items-center gap-2 font-semibold text-sm ${
                      verifyResult.verified ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                    }`}
                  >
                    {verifyResult.verified ? <CheckCircle2 className="w-4 h-4" /> : <XCircle className="w-4 h-4" />}
                    <span>
                      {verifyResult.verified
                        ? `Authentic Official Report Card · Status: ${String(verifyResult.reportCard.status)}`
                        : `REVOKED Report Card · ${String(verifyResult.reportCard.revoked_reason || 'Invalidated by school')}`}
                    </span>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3 text-sm pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-xs">School</span>
                      <span className="font-semibold">{String(verifyResult.reportCard.school_name)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-xs">Verification Code</span>
                      <span className="font-mono font-semibold">{String(verifyResult.reportCard.verification_code)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-xs">Student</span>
                      <span className="font-semibold">
                        {String(verifyResult.reportCard.student_name)} ({String(verifyResult.reportCard.student_reg_no)})
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-xs">Class, Year &amp; Term</span>
                      <span className="font-semibold">
                        {String(verifyResult.reportCard.class_name || 'N/A')} · {String(verifyResult.reportCard.academic_year_name || '')} · {String(verifyResult.reportCard.term)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-xs">Official Weighted Average</span>
                      <span className="font-mono font-bold">
                        {Number(verifyResult.reportCard.weighted_average).toFixed(2)} / 20 (Coef {String(verifyResult.reportCard.total_coefficient)})
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-xs">Snapshot Integrity Digest</span>
                      <span className="font-mono text-xs break-all">
                        {String(verifyResult.reportCard.snapshot_hash).slice(0, 28)}…
                      </span>
                    </div>
                  </div>
                </div>
              ) : verifyResult.verified && verifyResult.receipt ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-sm">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>
                      Authentic Official Receipt · Status: {String(verifyResult.receipt.status)}
                    </span>
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3 text-sm pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-xs">School</span>
                      <span className="font-semibold">{String(verifyResult.receipt.school_name)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-xs">Receipt Number</span>
                      <span className="font-mono font-semibold">{String(verifyResult.receipt.receipt_number)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-xs">Student</span>
                      <span className="font-semibold">
                        {String(verifyResult.receipt.student_name)} ({String(verifyResult.receipt.student_reg_no)})
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-xs">Confirmed Amount</span>
                      <span className="font-mono font-semibold tabular-nums">
                        {formatMoney(
                          Number(verifyResult.receipt.amount),
                          String(verifyResult.receipt.currency),
                          lang
                        )}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-xs">Payment Method &amp; Ref</span>
                      <span className="font-mono">
                        {String(verifyResult.receipt.payment_method)} · {String(verifyResult.receipt.transaction_ref)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400 block text-xs">Issued At</span>
                      <span className="font-mono">{String(verifyResult.receipt.issued_at)}</span>
                    </div>
                    {Boolean(verifyResult.receipt.approving_admin_name) && (
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block text-xs">Signed &amp; Approved By</span>
                        <span className="font-semibold">
                          {String(verifyResult.receipt.approving_admin_name)}
                          {verifyResult.receipt.approving_admin_designation
                            ? ` (${String(verifyResult.receipt.approving_admin_designation)})`
                            : ''}
                          {verifyResult.receipt.signature_config_version
                            ? ` · Sig v${String(verifyResult.receipt.signature_config_version)}`
                            : ''}
                        </span>
                      </div>
                    )}
                    {Boolean(verifyResult.receipt.document_sha256) && (
                      <div>
                        <span className="text-slate-500 dark:text-slate-400 block text-xs">PDF SHA-256 Digest</span>
                        <span className="font-mono text-xs break-all">
                          {String(verifyResult.receipt.document_sha256).slice(0, 24)}… ({String(verifyResult.receipt.signature_verification_status || 'SIGNED')})
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 text-sm font-semibold">
                  <XCircle className="w-4 h-4" />
                  <span>{verifyResult.error || 'Receipt not found.'}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Public Participating Schools Directory (SEO-Friendly Profiles) */}
      <section id="schools" className="max-w-7xl mx-auto px-4 sm:px-6 py-14">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-8">
          <div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              {t(lang, 'participatingSchools')}
            </h2>
            <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
              Public school profiles indexed via dynamic XML sitemap and Schema.org metadata. Private student records remain strictly protected.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openAuth('register_school')}
            className="px-4 py-2 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap self-start"
          >
            + {t(lang, 'ctaRegisterSchool')}
          </button>
        </div>

        {schools.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-400">{t(lang, 'noSchoolsYet')}</p>
          </div>
        ) : (
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {schools.map((sc) => (
              <div
                key={sc.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between"
              >
                <div>
                  <div className="flex items-start gap-3">
                    <div className="w-12 h-12 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 shrink-0 bg-white">
                      <ResilientImage
                        src={sc.main_logo_url || '/src/assets/images/school_emblem_crest_1796882755938.jpg'}
                        alt={`${sc.name} emblem`}
                        className="w-full h-full object-contain"
                      />
                    </div>
                    <div>
                      <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white leading-snug">
                        {sc.name}
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {[sc.city, sc.country, sc.currency].filter(Boolean).join(' · ')}
                      </p>
                    </div>
                  </div>
                  <p className="mt-4 text-sm text-slate-600 dark:text-slate-300 line-clamp-3">
                    {sc.public_description || sc.seo_description}
                  </p>
                </div>

                <div className="mt-5 pt-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => loadSchoolProfile(sc.slug, 'home')}
                    className="text-sm font-semibold text-[#0F2942] dark:text-amber-400 hover:underline whitespace-nowrap"
                  >
                    View Public Website
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setParentForm((p) => ({ ...p, schoolId: String(sc.id) }));
                      openAuth('register_parent');
                    }}
                    className="text-xs font-semibold px-3 py-1.5 rounded-md bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap"
                  >
                    Parent Enrollment
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        {selectedPublicSchool && (() => {
          const { school: pSchool, pages, classes, pathways, trades = [], streams = [], publishedFeeSchedule, advertising, branding, announcements } = selectedPublicSchool;
          const activePage = pages.find((p) => p.slug === activePublicPageSlug) ?? null;
          const navPages = pages.filter((p) => p.show_in_nav === 1);
          const footerPages = pages.filter((p) => p.show_in_footer === 1);
          let placements: Record<string, boolean> = {};
          try {
            placements = JSON.parse(advertising?.placements_json || '{}');
          } catch {
            placements = {};
          }
          // Section 31 strict separation: Ads allowed ONLY inside eligible public informational pages and never inside auth, registration, payment, or receipt verification views
          const showPublicAds = Boolean(
            advertising?.ads_enabled &&
              advertising?.adsense_publisher_id &&
              !authModalOpen &&
              !verifyResult &&
              !initialVerifyCode
          );

          let feeScheduleRows: Array<{
            className: string;
            educationSystem?: string;
            pathwayType?: string;
            mandatoryTotal: number;
            fees: Array<{ title: string; category: string; amount: number }>;
            optionalFees?: Array<{ title: string; amount: number }>;
          }> = [];
          if (publishedFeeSchedule?.snapshot_json) {
            try {
              feeScheduleRows = JSON.parse(publishedFeeSchedule.snapshot_json);
            } catch {
              feeScheduleRows = [];
            }
          }

          return (
            <div className="mt-8 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
              {/* Public School Microsite Header */}
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div className="flex items-center gap-3.5">
                  <img
                    src={branding?.MAIN_LOGO || '/src/assets/images/school_emblem_crest_1796882755938.jpg'}
                    alt={`${pSchool.name} logo`}
                    className="w-14 h-14 rounded-lg border border-slate-200 dark:border-slate-700 object-contain bg-white shrink-0"
                  />
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Official School Website · /{pSchool.slug}
                      {pSchool.registration_number ? ` · Reg: ${pSchool.registration_number}` : ''}
                    </p>
                    <h3 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-0.5">
                      {pSchool.name}
                    </h3>
                    {pSchool.slogan && (
                      <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">{pSchool.slogan}</p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedPublicSchool(null)}
                  className="text-xs font-semibold px-3 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Close Website
                </button>
              </div>

              {/* Public School Sub-Page Navigation */}
              <nav className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3 text-xs font-semibold">
                {navPages.map((pg) => (
                  <button
                    key={pg.slug}
                    type="button"
                    onClick={() => setActivePublicPageSlug(pg.slug)}
                    className={`px-3 py-1.5 rounded-lg transition-colors ${
                      activePublicPageSlug === pg.slug
                        ? 'bg-[#0F2942] text-white dark:bg-amber-600'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                    }`}
                  >
                    {lang === 'fr' ? pg.title_fr || pg.title_en : pg.title_en}
                  </button>
                ))}
              </nav>

              {showPublicAds && placements.header && (
                <div
                  data-adsense-slot="public-header"
                  data-ad-client={advertising.adsense_publisher_id}
                  className="p-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-center text-[11px] text-slate-500"
                >
                  Advertisement Slot (Public Header · {advertising.adsense_publisher_id})
                </div>
              )}

              {/* Page Content Body or Custom 404 */}
              <div className="grid md:grid-cols-3 gap-6 text-sm">
                <div className="md:col-span-2 space-y-5">
                  {!activePage ? (
                    <div className="p-6 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/40 dark:bg-amber-950/20 space-y-3">
                      <h4 className="font-display text-lg font-bold">404 — Public Page Not Found</h4>
                      <p className="text-slate-600 dark:text-slate-300">
                        The requested page "/{activePublicPageSlug}" is not published on {pSchool.name}.
                      </p>
                      <button
                        type="button"
                        onClick={() => setActivePublicPageSlug('home')}
                        className="px-4 py-2 rounded-lg bg-[#0F2942] text-white text-xs font-semibold"
                      >
                        Return to School Home
                      </button>
                    </div>
                  ) : (
                    <>
                      <div>
                        <h4 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                          {lang === 'fr' ? activePage.title_fr || activePage.title_en : activePage.title_en}
                        </h4>
                        {(lang === 'fr' ? activePage.summary_fr : activePage.summary_en) && (
                          <p className="mt-1 text-slate-500 dark:text-slate-400 font-medium">
                            {lang === 'fr' ? activePage.summary_fr || activePage.summary_en : activePage.summary_en}
                          </p>
                        )}
                        <p className="mt-3 text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                          {lang === 'fr' ? activePage.body_fr || activePage.body_en : activePage.body_en}
                        </p>
                      </div>

                      {(activePage.slug === 'programmes' || activePage.slug === 'home') && pathways.length > 0 && (
                        <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                          <h5 className="font-semibold text-slate-900 dark:text-white">
                            Academic Systems &amp; Pathways ({pathways.length})
                          </h5>
                          <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                            {pathways.map((pw) => (
                              <div key={pw.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                                <p className="font-bold">{lang === 'fr' ? pw.name_fr || pw.name_en : pw.name_en}</p>
                                <p className="font-mono text-slate-500">{pw.system_code} · {pw.pathway_type}</p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {(activePage.slug === 'programmes' || activePage.slug === 'home') && trades.length > 0 && (
                        <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                          <h5 className="font-semibold text-slate-900 dark:text-white">
                            Technical Education Trades &amp; Specializations ({trades.length})
                          </h5>
                          <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                            {trades.map((tr) => (
                              <div key={tr.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                                <p className="font-bold">
                                  {tr.code} — {lang === 'fr' ? tr.name_fr || tr.name_en : tr.name_en}
                                </p>
                                <p className="font-mono text-slate-500">
                                  {tr.system_code}
                                  {tr.practical_focus ? ` · ${tr.practical_focus}` : ''}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {(activePage.slug === 'programmes' || activePage.slug === 'home') && streams.length > 0 && (
                        <div className="space-y-2.5 pt-2 border-t border-slate-200 dark:border-slate-800">
                          <h5 className="font-semibold text-slate-900 dark:text-white">
                            General Education Streams &amp; Series ({streams.length})
                          </h5>
                          <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                            {streams.map((st) => (
                              <div key={st.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                                <p className="font-bold">
                                  {st.code} — {lang === 'fr' ? st.name_fr || st.name_en : st.name_en}
                                </p>
                                <p className="font-mono text-slate-500">
                                  {st.system_code} · {st.stream_category}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {(activePage.slug === 'programmes' || activePage.slug === 'admissions' || activePage.slug === 'home') && classes.length > 0 && (
                        <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                          <h5 className="font-semibold text-slate-900 dark:text-white">Active Classes &amp; Levels</h5>
                          <div className="flex flex-wrap gap-2 text-xs">
                            {classes.map((c) => (
                              <span key={c.id} className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                                {lang === 'fr' ? c.name_fr || c.name : c.name_en || c.name} ({c.education_system || c.section})
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {activePage.slug === 'fees' && publishedFeeSchedule && feeScheduleRows.length > 0 && (
                        <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                          <h5 className="font-semibold text-slate-900 dark:text-white">
                            {publishedFeeSchedule.title} (v{publishedFeeSchedule.version} · {publishedFeeSchedule.academic_year_name})
                          </h5>
                          <div className="overflow-x-auto">
                            <table className="w-full text-xs text-left">
                              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                                <tr>
                                  <th className="py-2 pr-3">Class</th>
                                  <th className="py-2 pr-3">System / Pathway</th>
                                  <th className="py-2 pr-3">Breakdown</th>
                                  <th className="py-2 text-right">Mandatory Total</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {feeScheduleRows.map((row, idx) => (
                                  <tr key={idx}>
                                    <td className="py-2 pr-3 font-semibold">{row.className}</td>
                                    <td className="py-2 pr-3 font-mono text-slate-500">
                                      {[row.educationSystem, row.pathwayType].filter(Boolean).join(' · ') || 'General'}
                                    </td>
                                    <td className="py-2 pr-3">
                                      {row.fees.map((f) => `${f.title}: ${formatMoney(f.amount, pSchool.currency, lang)}`).join(' · ')}
                                    </td>
                                    <td className="py-2 text-right font-mono font-bold">
                                      {formatMoney(row.mandatoryTotal, pSchool.currency, lang)}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {showPublicAds && placements.in_content && (
                        <div
                          data-adsense-slot="public-in-content"
                          data-ad-client={advertising.adsense_publisher_id}
                          className="p-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-center text-[11px] text-slate-500"
                        >
                          Advertisement Slot (Public Content · {advertising.adsense_publisher_id})
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Right Sidebar: Contact Desk, Notices & Optional Public Sidebar Ad */}
                <div className="space-y-4 border-t md:border-t-0 md:border-l border-slate-200 dark:border-slate-800 pt-4 md:pt-0 md:pl-6 text-xs">
                  <div className="space-y-1.5">
                    <h4 className="font-semibold text-sm text-slate-900 dark:text-white">Official Contact Desk</h4>
                    <p className="text-slate-600 dark:text-slate-300">
                      {[pSchool.address, pSchool.postal_address, pSchool.city, pSchool.division, pSchool.region, pSchool.country]
                        .filter(Boolean)
                        .join(', ')}
                    </p>
                    <p className="font-mono text-slate-600 dark:text-slate-400">
                      Tel: {[pSchool.phone, pSchool.secondary_phone].filter(Boolean).join(' / ')}
                    </p>
                    {pSchool.whatsapp_contact && (
                      <p className="font-mono text-slate-600 dark:text-slate-400">WhatsApp: {pSchool.whatsapp_contact}</p>
                    )}
                    <p className="font-mono text-slate-600 dark:text-slate-400">
                      {[pSchool.email, pSchool.admissions_email, pSchool.finance_email].filter(Boolean).join(' · ')}
                    </p>
                    {pSchool.opening_hours && (
                      <p className="text-slate-500">Hours: {pSchool.opening_hours}</p>
                    )}
                  </div>

                  {announcements.map((a) => (
                    <div key={a.id} className="pt-2.5 border-t border-slate-200 dark:border-slate-800">
                      <p className="font-semibold text-slate-900 dark:text-white">{a.title}</p>
                      <p className="text-slate-600 dark:text-slate-400 mt-0.5">{a.body}</p>
                    </div>
                  ))}

                  {showPublicAds && placements.sidebar && (
                    <div
                      data-adsense-slot="public-sidebar"
                      data-ad-client={advertising.adsense_publisher_id}
                      className="p-4 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-center text-[11px] text-slate-500"
                    >
                      Advertisement Slot (Public Sidebar · {advertising.adsense_publisher_id})
                    </div>
                  )}
                </div>
              </div>

              {/* Microsite Footer & Legal Links */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
                <span>
                  {pSchool.copyright_text || `© ${new Date().getFullYear()} ${pSchool.legal_name || pSchool.name}`}
                </span>
                <div className="flex flex-wrap gap-3">
                  {footerPages.map((pg) => (
                    <button
                      key={pg.slug}
                      type="button"
                      onClick={() => setActivePublicPageSlug(pg.slug)}
                      className="hover:underline"
                    >
                      {lang === 'fr' ? pg.title_fr || pg.title_en : pg.title_en}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          );
        })()}
      </section>

      {/* Multi-Platform PHP & Deployment Section */}
      <section id="deployment" className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 py-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
            <FileCheck2 className="w-4 h-4" />
            <span>Universal PHP 8.2+ &amp; Multi-Platform Architecture</span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
            Portable Hosting Packages Included
          </h2>
          <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 max-w-3xl">
            Includes modular PHP 8.2+ PDO source code (`php-core/`), live Installation Wizard (`install.php`), MySQL &amp; PostgreSQL schemas, WordPress integration plugin, cPanel/InfinityFree/VPS configs, and Netlify/Vercel frontend proxy configurations.
          </p>
          <div className="mt-8 grid sm:grid-cols-2 lg:grid-cols-3 gap-5 text-sm">
            {[
              ['PHP 8.2+ & Installation Wizard', 'php-core/public/install.php tests PHP version, PDO, extensions, storage permissions, SSL, and DB connectivity.'],
              ['WordPress Integration Plugin', 'php-core/wordpress-plugin/ provides [krr_parent_portal], [krr_receipt_verify], and WP REST verification endpoints.'],
              ['cPanel & Linux VPS', 'deploy/cpanel/ and deploy/vps/ block direct access to private_storage/, enforce HTTPS, and schedule cron reminders.'],
              ['InfinityFree Shared Hosting', 'deploy/infinityfree/ supports resource-conscious PHP/MySQL with external secured HTTP cron scheduling.'],
              ['Netlify, Vercel & GitHub Pages', 'Static frontend builds proxy /api/* cleanly to an external PHP backend (ordinary static hosts do not execute PHP).'],
              ['GitHub CI/CD Workflows', '.github/workflows/ci.yml validates TypeScript, Vite build, and PHP 8.2 syntax checks on every push.'],
            ].map(([title, desc]) => (
              <div key={title} className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900">
                <h3 className="font-semibold text-slate-900 dark:text-white">{title}</h3>
                <p className="mt-1.5 text-slate-600 dark:text-slate-400 leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 py-8 text-xs text-slate-500 dark:text-slate-400">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <span>KRR GLOBAL — {t(lang, 'slogan')}</span>
          <div className="flex items-center gap-5">
            <a href="/sitemap.xml" className="hover:text-slate-900 dark:hover:text-white">
              XML Sitemap
            </a>
            <a href="/robots.txt" className="hover:text-slate-900 dark:hover:text-white">
              Robots.txt
            </a>
            <a href="/ads.txt" className="hover:text-slate-900 dark:hover:text-white">
              Ads.txt
            </a>
            <button
              type="button"
              onClick={() => openAuth('signin')}
              className="hover:text-slate-900 dark:hover:text-white"
            >
              {t(lang, 'portalSignIn')}
            </button>
          </div>
        </div>
      </footer>

      {/* Cookie Consent Notice */}
      {!cookieDismissed && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-md z-40 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-lg text-xs flex items-center justify-between gap-3">
          <p className="text-slate-600 dark:text-slate-300">
            This portal uses essential session and preference storage. Advertising cookies apply only on public informational school pages if enabled.
          </p>
          <button
            type="button"
            onClick={() => {
              setCookieDismissed(true);
              try {
                localStorage.setItem('krr_cookie_consent_ack', '1');
              } catch {
                // ignore storage restriction
              }
            }}
            className="px-3 py-1.5 rounded-lg bg-[#0F2942] text-white font-semibold shrink-0"
          >
            Accept
          </button>
        </div>
      )}

      {/* Auth & Onboarding Modal */}
      {authModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-7 my-8">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                KRR GLOBAL Portal Access
              </h2>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="text-sm text-slate-500 hover:text-slate-900 dark:hover:text-white px-2 py-1"
              >
                Close
              </button>
            </div>

            <div className="mt-4 flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs font-semibold">
              {needsSetup && (
                <button
                  type="button"
                  onClick={() => {
                    setAuthTab('setup');
                    setAuthError('');
                  }}
                  className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
                    authTab === 'setup'
                      ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  First-Run Setup
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setAuthTab('signin');
                  setAuthError('');
                }}
                className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
                  authTab === 'signin'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('register_school');
                  setAuthError('');
                }}
                className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
                  authTab === 'register_school'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Register School
              </button>
              <button
                type="button"
                onClick={() => {
                  setAuthTab('register_parent');
                  setAuthError('');
                }}
                className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
                  authTab === 'register_parent'
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                Parent Account
              </button>
            </div>

            {authError && (
              <div className="mt-4 p-3 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs font-medium text-rose-700 dark:text-rose-300">
                {authError}
              </div>
            )}

            {authTab === 'setup' && (
              <form onSubmit={handleSetupSubmit} className="mt-5 space-y-3 text-sm">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Claim the Platform Super Admin account for this KRR GLOBAL instance.
                </p>
                <input
                  required
                  placeholder="Super Admin Full Name"
                  value={setupForm.fullName}
                  onChange={(e) => setSetupForm({ ...setupForm, fullName: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  required
                  type="email"
                  placeholder="Admin Email Address"
                  value={setupForm.email}
                  onChange={(e) => setSetupForm({ ...setupForm, email: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Phone Number (optional)"
                  value={setupForm.phone}
                  onChange={(e) => setSetupForm({ ...setupForm, phone: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  required
                  type="password"
                  minLength={8}
                  placeholder="Password (min 8 characters)"
                  value={setupForm.password}
                  onChange={(e) => setSetupForm({ ...setupForm, password: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                {hasBootstrapPasscodeEnv && (
                  <input
                    required
                    type="password"
                    placeholder="Server Bootstrap Passcode"
                    value={setupForm.bootstrapPasscode}
                    onChange={(e) => setSetupForm({ ...setupForm, bootstrapPasscode: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                )}
                <button
                  disabled={authBusy}
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C] disabled:opacity-50"
                >
                  {authBusy ? 'Initializing...' : 'Claim Platform Super Admin'}
                </button>
              </form>
            )}

            {authTab === 'signin' && (
              <form onSubmit={handleLoginSubmit} className="mt-5 space-y-3 text-sm">
                <input
                  required
                  type="email"
                  placeholder="Email Address"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  required
                  type="password"
                  placeholder="Password"
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  disabled={authBusy}
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C] disabled:opacity-50"
                >
                  {authBusy ? 'Signing In...' : 'Sign In to Portal'}
                </button>
              </form>
            )}

            {authTab === 'register_school' && (
              <form onSubmit={handleSchoolRegSubmit} className="mt-5 space-y-3 text-sm">
                <input
                  required
                  placeholder="Official School Name"
                  value={schoolForm.schoolName}
                  onChange={(e) => setSchoolForm({ ...schoolForm, schoolName: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    required
                    placeholder="Country (e.g. CM)"
                    value={schoolForm.country}
                    onChange={(e) => setSchoolForm({ ...schoolForm, country: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    required
                    placeholder="Currency (XAF)"
                    value={schoolForm.currency}
                    onChange={(e) => setSchoolForm({ ...schoolForm, currency: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    placeholder="City"
                    value={schoolForm.city}
                    onChange={(e) => setSchoolForm({ ...schoolForm, city: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <input
                  required
                  placeholder="School Owner / Principal Full Name"
                  value={schoolForm.ownerName}
                  onChange={(e) => setSchoolForm({ ...schoolForm, ownerName: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    required
                    type="email"
                    placeholder="Administrator Email"
                    value={schoolForm.ownerEmail}
                    onChange={(e) => setSchoolForm({ ...schoolForm, ownerEmail: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    required
                    placeholder="School Phone"
                    value={schoolForm.ownerPhone}
                    onChange={(e) => setSchoolForm({ ...schoolForm, ownerPhone: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <input
                  required
                  type="password"
                  minLength={8}
                  placeholder="Password (min 8 characters)"
                  value={schoolForm.password}
                  onChange={(e) => setSchoolForm({ ...schoolForm, password: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
                  <input
                    type="checkbox"
                    checked={schoolForm.initializeStructure}
                    onChange={(e) => setSchoolForm({ ...schoolForm, initializeStructure: e.target.checked })}
                  />
                  Initialize standard Academic Year, Classes, Subjects &amp; Default Fee Structure
                </label>
                <button
                  disabled={authBusy}
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C] disabled:opacity-50"
                >
                  {authBusy ? 'Creating School Tenant...' : 'Create School Account'}
                </button>
              </form>
            )}

            {authTab === 'register_parent' && (
              <form onSubmit={handleParentRegSubmit} className="mt-5 space-y-3 text-sm">
                {schools.length === 0 ? (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    No active schools exist yet. Register a school first before creating a parent account.
                  </p>
                ) : (
                  <>
                    <select
                      required
                      value={parentForm.schoolId}
                      onChange={(e) => setParentForm({ ...parentForm, schoolId: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {schools.map((sc) => (
                        <option key={sc.id} value={sc.id}>
                          {sc.name} ({sc.city || sc.country})
                        </option>
                      ))}
                    </select>
                    <input
                      required
                      placeholder="Parent / Guardian Full Name"
                      value={parentForm.fullName}
                      onChange={(e) => setParentForm({ ...parentForm, fullName: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        required
                        type="email"
                        placeholder="Email Address"
                        value={parentForm.email}
                        onChange={(e) => setParentForm({ ...parentForm, email: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        required
                        placeholder="Telephone"
                        value={parentForm.phone}
                        onChange={(e) => setParentForm({ ...parentForm, phone: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        placeholder="WhatsApp Number"
                        value={parentForm.whatsappNumber}
                        onChange={(e) => setParentForm({ ...parentForm, whatsappNumber: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                      <input
                        placeholder="Emergency Contact"
                        value={parentForm.emergencyContact}
                        onChange={(e) => setParentForm({ ...parentForm, emergencyContact: e.target.value })}
                        className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                    <input
                      placeholder="Residential Address"
                      value={parentForm.address}
                      onChange={(e) => setParentForm({ ...parentForm, address: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      required
                      type="password"
                      minLength={8}
                      placeholder="Password (min 8 characters)"
                      value={parentForm.password}
                      onChange={(e) => setParentForm({ ...parentForm, password: e.target.value })}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <button
                      disabled={authBusy}
                      type="submit"
                      className="w-full py-2.5 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C] disabled:opacity-50"
                    >
                      {authBusy ? 'Creating Parent Account...' : 'Create Parent Account'}
                    </button>
                  </>
                )}
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
