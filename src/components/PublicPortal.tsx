import { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  FileCheck2,
  Globe,
  HelpCircle,
  Layers,
  Mail,
  MapPin,
  Moon,
  Phone,
  Search,
  ShieldCheck,
  Smartphone,
  Sun,
  Users,
  XCircle,
} from 'lucide-react';
import { apiJson, setAuthToken } from '../api';
import { formatMoney, Lang, t } from '../i18n';
import type {
  AcademicClass,
  EducationPathway,
  EducationStream,
  PublicPage,
  SaasPublicSettings,
  SaasSubscriptionPlan,
  School,
  SchoolEvent,
  TechnicalTrade,
  User,
  WebsiteAdSettings,
} from '../types';
import { DeveloperApiPortal } from './DeveloperApiPortal';
import { ResilientImage } from './ResilientImage';
import { SaasOnboardingWizard } from './SaasOnboardingWizard';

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
  initialView?: string;
  initialResetToken?: string;
  onAuthenticated: (user: User, school: School | null) => void;
}

interface PublicSchoolProfileData {
  school: School;
  announcements: Array<{ id: number; title: string; body: string; created_at: string }>;
  events?: SchoolEvent[];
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

type AuthTab = 'signin' | 'register_parent' | 'setup' | 'forgot_password' | 'reset_password';
type PublicView =
  | 'home'
  | 'about'
  | 'features'
  | 'pricing'
  | 'faq'
  | 'contact'
  | 'privacy'
  | 'terms'
  | 'payment-policy'
  | 'verify'
  | 'developers';

const DEFAULT_SAAS_SETTINGS: SaasPublicSettings = {
  platform_name: 'KRR GLOBAL',
  platform_tagline_en: 'Simplifying Education Administration. Connecting Schools, Parents and Students.',
  platform_tagline_fr: 'Simplifier l’administration scolaire. Connecter écoles, parents et élèves.',
  company_legal_name: 'KRR GLOBAL Education Systems',
  support_email: 'support@krrglobal.com',
  support_phone: '+237 600 000 000',
  company_address: 'Douala, Cameroon',
  registration_enabled: true,
  default_currency: 'XAF',
  default_duration_days: 365,
  default_grace_days: 7,
  trial_policy_note: '',
  upgrade_policy_note: '',
  mtn_momo_enabled: true,
  mtn_momo_number: '+237 670 000 100',
  mtn_momo_account_name: 'KRR GLOBAL SaaS Subscriptions',
  mtn_momo_instructions: '',
  orange_money_enabled: true,
  orange_money_number: '+237 690 000 200',
  orange_money_account_name: 'KRR GLOBAL SaaS Subscriptions',
  orange_money_instructions: '',
  accepted_currencies: ['XAF'],
  require_proof_upload: true,
  require_transaction_ref: true,
  required_fields: [],
  required_docs: [],
  hero_headline_en: 'Complete School Management, Admissions & Verified Fee Administration Platform',
  hero_headline_fr: 'Plateforme Complète de Gestion Scolaire, Admissions et Paiements Vérifiés',
  hero_subheadline_en:
    'Empower your institution with online child registration, Anglophone & Francophone academic management, transparent tuition tracking, MTN MoMo & Orange Money verification, and QR-secured official PDF receipts.',
  hero_subheadline_fr:
    'Dotez votre établissement d’inscriptions en ligne, d’une gestion académique anglophone et francophone, du suivi des frais de scolarité et de reçus PDF officiels vérifiés par QR.',
  overview_title_en: 'Built for Modern Schools',
  overview_title_fr: 'Conçu pour les Écoles Modernes',
  overview_body_en:
    'KRR GLOBAL unifies school administration, parent engagement, bursary accountability, and student records in one secure cloud workspace.',
  overview_body_fr:
    'KRR GLOBAL unifie administration scolaire, portail parents, économat vérifié et dossiers élèves dans un espace sécurisé.',
  features: [],
  benefits: [],
  onboarding_steps: [],
  payment_explanation_en: '',
  payment_explanation_fr: '',
  faqs: [],
  visible_sections: {
    overview: true,
    features: true,
    benefits: true,
    pricing: true,
    onboarding: true,
    payment_guide: true,
    faq: true,
    contact: true,
    verify: true,
    schools_directory: false,
  },
  about_content_en: '',
  about_content_fr: '',
  privacy_policy_en: '',
  privacy_policy_fr: '',
  terms_content_en: '',
  terms_content_fr: '',
  payment_policy_en: '',
  payment_policy_fr: '',
  cookie_notice_en: 'Essential session storage is used for authentication security, language, and theme preferences.',
  cookie_notice_fr: 'Des cookies essentiels sont utilisés pour la sécurité de session, la langue et le thème.',
  cookie_consent_enabled: true,
  seo_title: 'KRR GLOBAL – School Management SaaS Platform & Mobile Money Billing',
  seo_meta_description:
    'Multi-tenant school management SaaS platform for admissions, report cards, tuition tracking, MTN MoMo & Orange Money verification, and official PDF receipts.',
  seo_keywords: 'school management software, school fees payment, MTN MoMo, Orange Money, KRR GLOBAL',
  canonical_base_url: '',
  og_title: 'KRR GLOBAL – School Management SaaS Platform',
  og_description: 'Manage admissions, bilingual academics, school fee installments, and verified PDF receipts.',
  og_image_url: '',
  robots_directive: 'index, follow',
  sitemap_enabled: true,
  adsense_publisher_id: '',
  adsense_enabled: false,
  footer_copyright: 'KRR GLOBAL. All rights reserved.',
};

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.content = content;
}

function upsertLink(rel: string, href: string, hreflang?: string) {
  const selector = hreflang ? `link[rel="${rel}"][hreflang="${hreflang}"]` : `link[rel="${rel}"]:not([hreflang])`;
  let el = document.querySelector<HTMLLinkElement>(selector);
  if (!el) {
    el = document.createElement('link');
    el.rel = rel;
    if (hreflang) el.hreflang = hreflang;
    document.head.appendChild(el);
  }
  el.href = href;
}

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
  initialView,
  initialResetToken,
  onAuthenticated,
}: PublicPortalProps) {
  const [saasSettings, setSaasSettings] = useState<SaasPublicSettings>(DEFAULT_SAAS_SETTINGS);
  const [plans, setPlans] = useState<SaasSubscriptionPlan[]>([]);
  const [schools, setSchools] = useState<School[]>([]);
  const [selectedPublicSchool, setSelectedPublicSchool] = useState<PublicSchoolProfileData | null>(null);
  const [activePublicPageSlug, setActivePublicPageSlug] = useState<string>(initialPageSlug || 'home');

  const resolvedInitialView: PublicView = (
    [
      'about',
      'features',
      'pricing',
      'faq',
      'contact',
      'privacy',
      'terms',
      'payment-policy',
      'verify',
      'developers',
    ].includes(initialView || '')
      ? initialView
      : initialVerifyCode
        ? 'verify'
        : 'home'
  ) as PublicView;

  const [publicView, setPublicView] = useState<PublicView>(resolvedInitialView);
  const [openFaqIndex, setOpenFaqIndex] = useState<number | null>(0);

  const [wizardState, setWizardState] = useState<{
    open: boolean;
    mode: 'onboard' | 'track';
    planId: number | null;
  }>({
    open: initialView === 'onboard' || initialView === 'track',
    mode: initialView === 'track' ? 'track' : 'onboard',
    planId: null,
  });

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

  const [authModalOpen, setAuthModalOpen] = useState(Boolean(initialResetToken));
  const [authTab, setAuthTab] = useState<AuthTab>(
    initialResetToken ? 'reset_password' : needsSetup ? 'setup' : 'signin'
  );
  const [authError, setAuthError] = useState('');
  const [authNotice, setAuthNotice] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [forgotEmail, setForgotEmail] = useState('');
  const [resetToken, setResetToken] = useState(initialResetToken || '');
  const [resetNewPassword, setResetNewPassword] = useState('');

  const [setupForm, setSetupForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
    bootstrapPasscode: '',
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

  async function loadSaasPortal() {
    try {
      const data = await apiJson<{ settings: SaasPublicSettings; plans: SaasSubscriptionPlan[] }>('/api/public/saas-portal');
      setSaasSettings(data.settings);
      setPlans(data.plans);
    } catch {
      // non-fatal fallback to defaults
    }
  }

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
        document.title = data.school.seo_title || `${data.school.name} — ${saasSettings.platform_name}`;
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
    loadSaasPortal();
    loadPublicSchools();
    if (initialVerifyCode) {
      handleVerifyReceipt(initialVerifyCode);
    }
    if (initialSchoolSlug) {
      loadSchoolProfile(initialSchoolSlug);
    }
  }, []);

  useEffect(() => {
    if (needsSetup && !initialResetToken) setAuthTab('setup');
  }, [needsSetup, initialResetToken]);

  // Dynamic SEO metadata, canonical, OG tags, robots & JSON-LD driven by Super Admin settings or active school
  useEffect(() => {
    const origin = saasSettings.canonical_base_url?.replace(/\/$/, '') || window.location.origin;
    const isPrivateOrModalView = Boolean(
      authModalOpen || wizardState.open || initialVerifyCode || verifyResult || initialResetToken
    );
    upsertMeta('name', 'robots', isPrivateOrModalView ? 'noindex, nofollow' : saasSettings.robots_directive || 'index, follow');

    if (selectedPublicSchool) {
      const sc = selectedPublicSchool.school;
      const page = selectedPublicSchool.pages.find((p) => p.slug === activePublicPageSlug);
      const pageTitle = page ? (lang === 'fr' ? page.title_fr || page.title_en : page.title_en) : '';
      const fullTitle =
        page?.seo_title ||
        (pageTitle && activePublicPageSlug !== 'home'
          ? `${pageTitle} — ${sc.name}`
          : sc.seo_title || `${sc.name} — ${saasSettings.platform_name}`);
      const desc =
        page?.seo_description ||
        (page ? (lang === 'fr' ? page.summary_fr || page.summary_en : page.summary_en) : '') ||
        sc.seo_description ||
        sc.public_description ||
        `${sc.name} school admissions, programmes, fees & verification portal.`;

      const canonicalUrl = `${origin}/?school=${encodeURIComponent(sc.slug)}&page=${encodeURIComponent(activePublicPageSlug)}`;
      document.title = fullTitle;
      upsertMeta('name', 'description', desc.slice(0, 160));
      upsertMeta('property', 'og:title', fullTitle);
      upsertMeta('property', 'og:description', desc.slice(0, 200));
      upsertMeta('property', 'og:url', canonicalUrl);
      upsertLink('canonical', canonicalUrl);
      upsertLink('alternate', canonicalUrl, 'en');
      upsertLink('alternate', canonicalUrl, 'fr');
      upsertLink('alternate', canonicalUrl, 'x-default');

      const ld: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'EducationalOrganization',
        name: sc.name,
        url: canonicalUrl,
      };
      if (desc) ld.description = desc;
      if (sc.email) ld.email = sc.email;
      if (sc.phone) ld.telephone = sc.phone;

      let ldScript = document.getElementById('krr-dynamic-jsonld') as HTMLScriptElement | null;
      if (!ldScript) {
        ldScript = document.createElement('script');
        ldScript.id = 'krr-dynamic-jsonld';
        ldScript.type = 'application/ld+json';
        document.head.appendChild(ldScript);
      }
      ldScript.textContent = JSON.stringify(ld);
    } else {
      const viewLabelMap: Record<PublicView, string> = {
        home: saasSettings.seo_title || `${saasSettings.platform_name} – School Management SaaS Platform`,
        about: `About Us — ${saasSettings.platform_name}`,
        features: `Platform Features — ${saasSettings.platform_name}`,
        pricing: `Subscription Plans & Pricing — ${saasSettings.platform_name}`,
        faq: `Frequently Asked Questions — ${saasSettings.platform_name}`,
        contact: `Contact & Support — ${saasSettings.platform_name}`,
        privacy: `Privacy Policy — ${saasSettings.platform_name}`,
        terms: `Terms & Conditions — ${saasSettings.platform_name}`,
        'payment-policy': `Subscription & Payment Policy — ${saasSettings.platform_name}`,
        verify: `Verify Official Receipt or Report Card — ${saasSettings.platform_name}`,
        developers: `Developer API Marketplace & Docs — ${saasSettings.platform_name}`,
      };
      const title = viewLabelMap[publicView] || saasSettings.seo_title;
      const desc = saasSettings.seo_meta_description || DEFAULT_SAAS_SETTINGS.seo_meta_description;
      const canonicalUrl = publicView === 'home' ? `${origin}/` : `${origin}/?view=${publicView}`;

      document.title = title;
      upsertMeta('name', 'description', desc.slice(0, 160));
      if (saasSettings.seo_keywords) upsertMeta('name', 'keywords', saasSettings.seo_keywords);
      upsertMeta('property', 'og:title', saasSettings.og_title || title);
      upsertMeta('property', 'og:description', (saasSettings.og_description || desc).slice(0, 200));
      upsertMeta('property', 'og:url', canonicalUrl);
      if (saasSettings.og_image_url) upsertMeta('property', 'og:image', saasSettings.og_image_url);
      upsertLink('canonical', canonicalUrl);
      upsertLink('alternate', canonicalUrl, 'en');
      upsertLink('alternate', canonicalUrl, 'fr');
      upsertLink('alternate', canonicalUrl, 'x-default');

      const ld: Record<string, unknown> = {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: saasSettings.platform_name,
        applicationCategory: 'EducationalApplication',
        operatingSystem: 'Web',
        description: desc,
        url: origin,
        provider: {
          '@type': 'Organization',
          name: saasSettings.company_legal_name || saasSettings.platform_name,
          email: saasSettings.support_email,
          telephone: saasSettings.support_phone,
        },
      };
      if (plans.length > 0) {
        ld.offers = plans.map((p) => ({
          '@type': 'Offer',
          name: p.name_en,
          price: p.price,
          priceCurrency: p.currency,
        }));
      }

      let ldScript = document.getElementById('krr-dynamic-jsonld') as HTMLScriptElement | null;
      if (!ldScript) {
        ldScript = document.createElement('script');
        ldScript.id = 'krr-dynamic-jsonld';
        ldScript.type = 'application/ld+json';
        document.head.appendChild(ldScript);
      }
      ldScript.textContent = JSON.stringify(ld);
    }
  }, [
    saasSettings,
    plans,
    selectedPublicSchool,
    activePublicPageSlug,
    publicView,
    lang,
    authModalOpen,
    wizardState.open,
    initialVerifyCode,
    verifyResult,
    initialResetToken,
  ]);

  async function handleLoginSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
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

  async function handleForgotSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
    setAuthBusy(true);
    try {
      const res = await apiJson<{ ok: boolean; message: string }>('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: forgotEmail }),
      });
      setAuthNotice(res.message);
    } catch (err) {
      setAuthError((err as Error).message);
    } finally {
      setAuthBusy(false);
    }
  }

  async function handleResetSubmit(e: React.FormEvent) {
    e.preventDefault();
    setAuthError('');
    setAuthNotice('');
    setAuthBusy(true);
    try {
      await apiJson('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({ token: resetToken, newPassword: resetNewPassword }),
      });
      setAuthNotice('Password reset successfully. Sign in below with your new password.');
      setResetNewPassword('');
      setAuthTab('signin');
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
    setAuthNotice('');
    setAuthModalOpen(true);
  }

  function openOnboarding(planId: number | null = null, mode: 'onboard' | 'track' = 'onboard') {
    setWizardState({ open: true, mode, planId });
  }

  function navigateSection(view: PublicView, hashId?: string) {
    setSelectedPublicSchool(null);
    if (view === 'home' && hashId) {
      setPublicView('home');
      setTimeout(() => {
        document.getElementById(hashId)?.scrollIntoView({ behavior: 'smooth' });
      }, 40);
    } else {
      setPublicView(view);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  const vis = saasSettings.visible_sections || {};
  const showCommercialAds = Boolean(
    saasSettings.adsense_enabled &&
      saasSettings.adsense_publisher_id &&
      !authModalOpen &&
      !wizardState.open &&
      !verifyResult &&
      !initialVerifyCode &&
      publicView !== 'verify' &&
      publicView !== 'developers'
  );

  // Reusable Verification Box (used on #verify section and ?view=verify)
  function renderVerificationBlock() {
    return (
      <section id="verify" className="border-y border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 py-14">
        <div className="max-w-3xl mx-auto px-4 sm:px-6">
          <div className="flex items-center gap-2.5 text-sm font-semibold text-slate-700 dark:text-slate-300 mb-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
            <span>QR &amp; Ledger Authenticity Lookup</span>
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
                      <span className="text-slate-500 dark:text-slate-400 block text-xs">Official Weighted Average</span>
                      <span className="font-mono font-bold">
                        {Number(verifyResult.reportCard.weighted_average).toFixed(2)} / 20
                      </span>
                    </div>
                  </div>
                </div>
              ) : verifyResult.verified && verifyResult.receipt ? (
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-sm">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Authentic Official Receipt · Status: {String(verifyResult.receipt.status)}</span>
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
                        {formatMoney(Number(verifyResult.receipt.amount), String(verifyResult.receipt.currency), lang)}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 text-sm font-semibold">
                  <XCircle className="w-4 h-4" />
                  <span>{verifyResult.error || 'Record not found.'}</span>
                </div>
              )}
            </div>
          )}
        </div>
      </section>
    );
  }

  // Dedicated Public Informational Page Renderer (?view=about | features | pricing | faq | contact | privacy | terms | payment-policy | verify | developers)
  function renderStandalonePublicView() {
    if (publicView === 'verify') {
      return renderVerificationBlock();
    }
    if (publicView === 'developers') {
      return (
        <DeveloperApiPortal
          lang={lang}
          platformName={saasSettings.platform_name}
          onBackHome={() => navigateSection('home')}
        />
      );
    }

    const simpleDocMap: Partial<Record<PublicView, { title: string; subtitle: string; body: string }>> = {
      about: {
        title: lang === 'fr' ? `À propos de ${saasSettings.platform_name}` : `About ${saasSettings.platform_name}`,
        subtitle: saasSettings.company_legal_name,
        body: lang === 'fr' ? saasSettings.about_content_fr : saasSettings.about_content_en,
      },
      privacy: {
        title: lang === 'fr' ? 'Politique de Confidentialité' : 'Privacy Policy',
        subtitle: saasSettings.company_legal_name,
        body: lang === 'fr' ? saasSettings.privacy_policy_fr : saasSettings.privacy_policy_en,
      },
      terms: {
        title: lang === 'fr' ? 'Conditions Générales d’Utilisation' : 'Terms & Conditions',
        subtitle: saasSettings.company_legal_name,
        body: lang === 'fr' ? saasSettings.terms_content_fr : saasSettings.terms_content_en,
      },
      'payment-policy': {
        title: lang === 'fr' ? 'Politique d’Abonnement & Paiement' : 'Subscription & Payment Policy',
        subtitle: 'Manual MTN Mobile Money & Orange Money Verification Standard',
        body: lang === 'fr' ? saasSettings.payment_policy_fr : saasSettings.payment_policy_en,
      },
    };

    const doc = simpleDocMap[publicView];
    if (doc) {
      return (
        <section className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-6">
          <button
            type="button"
            onClick={() => setPublicView('home')}
            className="text-xs font-semibold text-[#0F2942] dark:text-amber-400 hover:underline"
          >
            ← Back to {saasSettings.platform_name} Home
          </button>
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 space-y-4">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{doc.subtitle}</p>
            <h1 className="font-display text-3xl font-bold text-slate-900 dark:text-white">{doc.title}</h1>
            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-line">{doc.body}</p>
          </div>
          {showCommercialAds && (
            <div
              data-adsense-slot="saas-public-content"
              data-ad-client={saasSettings.adsense_publisher_id}
              className="p-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-center text-[11px] text-slate-500"
            >
              Sponsored Informational Placement ({saasSettings.adsense_publisher_id})
            </div>
          )}
        </section>
      );
    }

    if (publicView === 'pricing') {
      return (
        <div className="py-6">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
            <button
              type="button"
              onClick={() => setPublicView('home')}
              className="text-xs font-semibold text-[#0F2942] dark:text-amber-400 hover:underline"
            >
              ← Back to Home
            </button>
          </div>
          {renderPricingSection()}
        </div>
      );
    }

    if (publicView === 'features') {
      return (
        <div className="py-6">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
            <button
              type="button"
              onClick={() => setPublicView('home')}
              className="text-xs font-semibold text-[#0F2942] dark:text-amber-400 hover:underline"
            >
              ← Back to Home
            </button>
          </div>
          {renderFeaturesSection()}
          {renderBenefitsSection()}
        </div>
      );
    }

    if (publicView === 'faq') {
      return (
        <div className="py-6">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
            <button
              type="button"
              onClick={() => setPublicView('home')}
              className="text-xs font-semibold text-[#0F2942] dark:text-amber-400 hover:underline"
            >
              ← Back to Home
            </button>
          </div>
          {renderFaqSection()}
        </div>
      );
    }

    if (publicView === 'contact') {
      return (
        <div className="py-6">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
            <button
              type="button"
              onClick={() => setPublicView('home')}
              className="text-xs font-semibold text-[#0F2942] dark:text-amber-400 hover:underline"
            >
              ← Back to Home
            </button>
          </div>
          {renderContactSection()}
        </div>
      );
    }

    return null;
  }

  function renderFeaturesSection() {
    return (
      <section id="features" className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
        <div className="max-w-2xl mb-10">
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
            Unified School Capabilities
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Everything Your Institution Needs in One Platform
          </h2>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {saasSettings.features.map((f, idx) => (
            <div
              key={idx}
              className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2.5"
            >
              <div className="w-9 h-9 rounded-lg bg-[#0F2942]/10 dark:bg-amber-500/15 flex items-center justify-center text-[#0F2942] dark:text-amber-400">
                <Layers className="w-4 h-4" />
              </div>
              <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                {lang === 'fr' ? f.title_fr || f.title_en : f.title_en}
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {lang === 'fr' ? f.desc_fr || f.desc_en : f.desc_en}
              </p>
            </div>
          ))}
        </div>
      </section>
    );
  }

  function renderBenefitsSection() {
    return (
      <section className="border-y border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 py-16">
        <div className="max-w-7xl mx-auto px-4 sm:px-6">
          <div className="max-w-2xl mb-10">
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Built For Every Stakeholder
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
              Designed for Administrators, Bursars, Teachers &amp; Families
            </h2>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {saasSettings.benefits.map((b, idx) => (
              <div
                key={idx}
                className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 space-y-3"
              >
                <div className="flex items-center gap-2 font-display font-bold text-base text-slate-900 dark:text-white">
                  <Users className="w-4 h-4 text-[#0F2942] dark:text-amber-400 shrink-0" />
                  <span>{lang === 'fr' ? b.role_fr || b.role_en : b.role_en}</span>
                </div>
                <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-300">
                  {(lang === 'fr' ? b.points_fr : b.points_en).map((pt, pIdx) => (
                    <li key={pIdx} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                      <span>{pt}</span>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </section>
    );
  }

  function renderPricingSection() {
    return (
      <section id="pricing" className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Transparent SaaS Subscriptions
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
              Flexible Plans for Schools of Every Size
            </h2>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400">
              Every plan includes strict tenant isolation, role-based access, and verified Mobile Money fee workflows.
            </p>
          </div>
          <button
            type="button"
            onClick={() => openOnboarding(null, 'track')}
            className="text-xs font-semibold px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap self-start"
          >
            Already Applied? Track Status
          </button>
        </div>

        <div className="grid md:grid-cols-3 gap-6">
          {plans.map((p) => {
            const feats = p.features && p.features.length > 0 ? p.features : [];
            return (
              <div
                key={p.id}
                className={`rounded-2xl border p-6 flex flex-col justify-between transition-shadow ${
                  p.is_featured === 1
                    ? 'border-[#0F2942] dark:border-amber-500 bg-white dark:bg-slate-900 shadow-lg'
                    : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                      {lang === 'fr' ? p.name_fr || p.name_en : p.name_en}
                    </h3>
                    {p.is_featured === 1 && (
                      <span className="text-[11px] font-bold px-2.5 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                        Recommended
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {lang === 'fr' ? p.description_fr || p.description_en : p.description_en}
                  </p>
                  <div className="mt-5 pb-5 border-b border-slate-200 dark:border-slate-800">
                    <span className="font-mono text-3xl font-bold text-[#0F2942] dark:text-amber-400">
                      {formatMoney(p.price, p.currency, lang)}
                    </span>
                    <span className="text-xs text-slate-500 ml-1.5">
                      / {p.billing_period.toLowerCase()} ({p.duration_days} days)
                    </span>
                    <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-medium text-slate-600 dark:text-slate-400">
                      <span>Up to {p.max_students} students</span>
                      <span>·</span>
                      <span>{p.max_staff} staff</span>
                      <span>·</span>
                      <span>{Math.round(p.storage_limit_mb / 1024)} GB vault</span>
                    </div>
                  </div>
                  <ul className="mt-5 space-y-2.5 text-xs text-slate-700 dark:text-slate-300">
                    {feats.map((item, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled={!saasSettings.registration_enabled}
                  onClick={() => openOnboarding(p.id, 'onboard')}
                  className={`mt-6 w-full py-2.5 px-4 rounded-lg text-sm font-semibold transition-colors disabled:opacity-50 ${
                    p.is_featured === 1
                      ? 'bg-[#0F2942] text-white hover:bg-[#163A5C] dark:bg-amber-600 dark:hover:bg-amber-500'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white hover:bg-slate-200 dark:hover:bg-slate-700'
                  }`}
                >
                  {saasSettings.registration_enabled ? 'Choose Plan & Register School' : 'Registration Paused'}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  function renderFaqSection() {
    return (
      <section id="faq" className="max-w-4xl mx-auto px-4 sm:px-6 py-16">
        <div className="text-center mb-10">
          <p className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
            Frequently Asked Questions
          </p>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
            Answers for School Leaders &amp; Parents
          </h2>
        </div>
        <div className="space-y-3">
          {saasSettings.faqs.map((faq, idx) => {
            const isOpen = openFaqIndex === idx;
            return (
              <div
                key={idx}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
              >
                <button
                  type="button"
                  onClick={() => setOpenFaqIndex(isOpen ? null : idx)}
                  className="w-full px-5 py-4 text-left flex items-center justify-between gap-4 font-semibold text-sm text-slate-900 dark:text-white"
                >
                  <span className="flex items-center gap-2.5">
                    <HelpCircle className="w-4 h-4 text-[#0F2942] dark:text-amber-400 shrink-0" />
                    {lang === 'fr' ? faq.q_fr || faq.q_en : faq.q_en}
                  </span>
                  <ChevronDown className={`w-4 h-4 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                </button>
                {isOpen && (
                  <div className="px-5 pb-4 pt-1 text-sm text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-100 dark:border-slate-800">
                    {lang === 'fr' ? faq.a_fr || faq.a_en : faq.a_en}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    );
  }

  function renderContactSection() {
    return (
      <section id="contact" className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 sm:p-10 grid md:grid-cols-2 gap-8 items-center">
          <div className="space-y-3">
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Platform Support &amp; School Onboarding Desk
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
              Ready to Modernize Your School?
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Launch your school on {saasSettings.platform_name} with structured academic levels, verified MTN MoMo &amp; Orange Money billing, and official PDF receipts.
            </p>
            <div className="pt-3 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => openOnboarding(null, 'onboard')}
                className="px-5 py-2.5 rounded-lg bg-[#0F2942] text-white text-sm font-semibold hover:bg-[#163A5C] dark:bg-amber-600"
              >
                Start School Onboarding
              </button>
              <button
                type="button"
                onClick={() => openOnboarding(null, 'track')}
                className="px-5 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Track Application
              </button>
            </div>
          </div>

          <div className="space-y-3 text-sm bg-slate-50 dark:bg-slate-950 p-6 rounded-xl border border-slate-200 dark:border-slate-800">
            <p className="font-display font-bold text-base text-slate-900 dark:text-white">
              {saasSettings.company_legal_name || saasSettings.platform_name}
            </p>
            <div className="flex items-center gap-2.5 text-slate-600 dark:text-slate-300">
              <Mail className="w-4 h-4 text-[#0F2942] dark:text-amber-400 shrink-0" />
              <span className="font-mono">{saasSettings.support_email}</span>
            </div>
            <div className="flex items-center gap-2.5 text-slate-600 dark:text-slate-300">
              <Phone className="w-4 h-4 text-[#0F2942] dark:text-amber-400 shrink-0" />
              <span className="font-mono">{saasSettings.support_phone}</span>
            </div>
            <div className="flex items-center gap-2.5 text-slate-600 dark:text-slate-300">
              <MapPin className="w-4 h-4 text-[#0F2942] dark:text-amber-400 shrink-0" />
              <span>{saasSettings.company_address}</span>
            </div>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Commercial Top Header */}
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-950/95 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => navigateSection('home', 'top')}
            className="font-display text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 flex items-center gap-2"
          >
            <Building2 className="w-5 h-5 text-[#0F2942] dark:text-amber-400" />
            <span>{saasSettings.platform_name}</span>
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <button type="button" onClick={() => navigateSection('home', 'features')} className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap">
              Features
            </button>
            <button type="button" onClick={() => navigateSection('home', 'pricing')} className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap">
              Pricing
            </button>
            <button type="button" onClick={() => navigateSection('home', 'onboarding-steps')} className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap">
              How It Works
            </button>
            <button type="button" onClick={() => navigateSection('home', 'verify')} className="hover:text-slate-900 dark:hover:text-white whitespace-nowrap">
              {t(lang, 'navVerify')}
            </button>
            <button
              type="button"
              onClick={() => navigateSection('developers')}
              className={`hover:text-slate-900 dark:hover:text-white whitespace-nowrap ${
                publicView === 'developers' ? 'text-[#0F2942] dark:text-amber-400 font-semibold' : ''
              }`}
            >
              Developer API
            </button>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => openOnboarding(null, 'onboard')}
              className="hidden sm:inline-flex px-3.5 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              Register School
            </button>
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

      {/* Utility Strip */}
      <div className="border-b border-slate-200/80 dark:border-slate-800/80 bg-slate-100/70 dark:bg-slate-900/60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
          <span>{lang === 'fr' ? saasSettings.platform_tagline_fr : saasSettings.platform_tagline_en}</span>
          <div className="flex items-center gap-4">
            {needsSetup && (
              <button
                type="button"
                onClick={() => openAuth('setup')}
                className="font-semibold text-amber-700 dark:text-amber-400 hover:underline whitespace-nowrap"
              >
                Platform Initial Setup
              </button>
            )}
            <button
              type="button"
              onClick={() => navigateSection('developers')}
              className="font-semibold text-[#0F2942] dark:text-amber-400 hover:underline whitespace-nowrap"
            >
              API Marketplace
            </button>
            <button
              type="button"
              onClick={() => openOnboarding(null, 'track')}
              className="font-semibold text-[#0F2942] dark:text-amber-400 hover:underline whitespace-nowrap"
            >
              Track Application
            </button>
            <div className="flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5" />
              <button
                type="button"
                onClick={() => onChangeLang('en')}
                className={`px-1.5 py-0.5 rounded font-medium ${lang === 'en' ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : ''}`}
              >
                EN
              </button>
              <button
                type="button"
                onClick={() => onChangeLang('fr')}
                className={`px-1.5 py-0.5 rounded font-medium ${lang === 'fr' ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900' : ''}`}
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

      {/* Participating School Microsite View (when ?school=<slug> is opened) */}
      {selectedPublicSchool ? (
        (() => {
          const {
            school: pSchool,
            pages,
            classes,
            pathways,
            trades = [],
            streams = [],
            publishedFeeSchedule,
            advertising,
            branding,
            announcements,
            events = [],
          } = selectedPublicSchool;
          const activePage = pages.find((p) => p.slug === activePublicPageSlug) ?? null;
          const navPages = pages.filter((p) => p.show_in_nav === 1);
          const footerPages = pages.filter((p) => p.show_in_footer === 1);
          let placements: Record<string, boolean> = {};
          try {
            placements = JSON.parse(advertising?.placements_json || '{}');
          } catch {
            placements = {};
          }
          const showPublicAds = Boolean(
            advertising?.ads_enabled && advertising?.adsense_publisher_id && !authModalOpen && !wizardState.open && !verifyResult
          );

          let feeScheduleRows: Array<{
            className: string;
            educationSystem?: string;
            pathwayType?: string;
            mandatoryTotal: number;
            fees: Array<{ title: string; category: string; amount: number }>;
          }> = [];
          if (publishedFeeSchedule?.snapshot_json) {
            try {
              feeScheduleRows = JSON.parse(publishedFeeSchedule.snapshot_json);
            } catch {
              feeScheduleRows = [];
            }
          }

          return (
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-10">
              <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
                <nav aria-label="Breadcrumb" className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
                  <button type="button" onClick={() => setSelectedPublicSchool(null)} className="hover:underline">
                    {saasSettings.platform_name}
                  </button>
                  <span>/</span>
                  <button type="button" onClick={() => setActivePublicPageSlug('home')} className="hover:underline">
                    {pSchool.name}
                  </button>
                  {activePage && (
                    <>
                      <span>/</span>
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        {lang === 'fr' ? activePage.title_fr || activePage.title_en : activePage.title_en}
                      </span>
                    </>
                  )}
                </nav>

                <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
                  <div className="flex items-center gap-3.5">
                    <img
                      src={branding?.MAIN_LOGO || '/src/assets/images/school_emblem_crest_1796882755938.jpg'}
                      alt={`${pSchool.name} logo`}
                      className="w-14 h-14 rounded-lg border border-slate-200 dark:border-slate-700 object-contain bg-white shrink-0"
                    />
                    <div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Official School Portal · /{pSchool.slug}
                      </p>
                      <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white mt-0.5">
                        {pSchool.name}
                      </h1>
                      {pSchool.slogan && <p className="text-sm text-slate-600 dark:text-slate-300 mt-0.5">{pSchool.slogan}</p>}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setParentForm((p) => ({ ...p, schoolId: String(pSchool.id) }));
                        openAuth('register_parent');
                      }}
                      className="text-xs font-semibold px-3.5 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600"
                    >
                      Parent Registration
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedPublicSchool(null)}
                      className="text-xs font-semibold px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700"
                    >
                      Platform Home
                    </button>
                  </div>
                </div>

                <nav className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3 text-xs font-semibold">
                  {navPages.map((pg) => (
                    <button
                      key={pg.slug}
                      type="button"
                      onClick={() => setActivePublicPageSlug(pg.slug)}
                      className={`px-3 py-1.5 rounded-lg transition-colors ${
                        activePublicPageSlug === pg.slug
                          ? 'bg-[#0F2942] text-white dark:bg-amber-600'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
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
                    className="p-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-center text-[11px] text-slate-500"
                  >
                    Advertisement Slot (Public Header · {advertising.adsense_publisher_id})
                  </div>
                )}

                <div className="grid md:grid-cols-3 gap-6 text-sm">
                  <div className="md:col-span-2 space-y-5">
                    {activePage ? (
                      <>
                        <div>
                          <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                            {lang === 'fr' ? activePage.title_fr || activePage.title_en : activePage.title_en}
                          </h2>
                          <p className="mt-3 text-slate-700 dark:text-slate-300 whitespace-pre-line leading-relaxed">
                            {lang === 'fr' ? activePage.body_fr || activePage.body_en : activePage.body_en}
                          </p>
                        </div>
                        {(activePage.slug === 'programmes' || activePage.slug === 'home') && pathways.length > 0 && (
                          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                            <h3 className="font-semibold">Academic Pathways ({pathways.length})</h3>
                            <div className="grid sm:grid-cols-2 gap-2 text-xs">
                              {pathways.map((pw) => (
                                <div key={pw.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800">
                                  <p className="font-bold">{lang === 'fr' ? pw.name_fr || pw.name_en : pw.name_en}</p>
                                  <p className="font-mono text-slate-500">{pw.system_code} · {pw.pathway_type}</p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                        {(activePage.slug === 'programmes' || activePage.slug === 'home') && trades.length > 0 && (
                          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                            <h3 className="font-semibold">Technical Trades ({trades.length})</h3>
                            <div className="flex flex-wrap gap-2 text-xs">
                              {trades.map((tr) => (
                                <span key={tr.id} className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700">
                                  {tr.code} — {lang === 'fr' ? tr.name_fr || tr.name_en : tr.name_en}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {(activePage.slug === 'programmes' || activePage.slug === 'home') && streams.length > 0 && (
                          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                            <h3 className="font-semibold">Streams &amp; Series ({streams.length})</h3>
                            <div className="flex flex-wrap gap-2 text-xs">
                              {streams.map((st) => (
                                <span key={st.id} className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700">
                                  {st.code} — {lang === 'fr' ? st.name_fr || st.name_en : st.name_en}
                                </span>
                              ))}
                            </div>
                          </div>
                        )}
                        {(activePage.slug === 'programmes' || activePage.slug === 'admissions' || activePage.slug === 'home') &&
                          classes.length > 0 && (
                            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                              <h3 className="font-semibold">Active Classes &amp; Levels</h3>
                              <div className="flex flex-wrap gap-2 text-xs">
                                {classes.map((c) => (
                                  <span key={c.id} className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700">
                                    {lang === 'fr' ? c.name_fr || c.name : c.name_en || c.name}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}
                        {activePage.slug === 'fees' && publishedFeeSchedule && feeScheduleRows.length > 0 && (
                          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800 overflow-x-auto">
                            <h3 className="font-semibold">{publishedFeeSchedule.title}</h3>
                            <table className="w-full text-xs text-left">
                              <thead>
                                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                                  <th className="py-2 pr-3">Class</th>
                                  <th className="py-2 pr-3">Breakdown</th>
                                  <th className="py-2 text-right">Mandatory Total</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                                {feeScheduleRows.map((row, idx) => (
                                  <tr key={idx}>
                                    <td className="py-2 pr-3 font-semibold">{row.className}</td>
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
                        )}
                      </>
                    ) : (
                      <p className="text-slate-500">Page not found.</p>
                    )}
                  </div>

                  <div className="space-y-4 border-t md:border-t-0 md:border-l border-slate-200 dark:border-slate-800 pt-4 md:pt-0 md:pl-6 text-xs">
                    <h3 className="font-semibold text-sm">Contact &amp; Announcements</h3>
                    <p className="text-slate-600 dark:text-slate-300">
                      {[pSchool.address, pSchool.city, pSchool.country].filter(Boolean).join(', ')}
                    </p>
                    <p className="font-mono text-slate-500">{[pSchool.phone, pSchool.email].filter(Boolean).join(' · ')}</p>
                    {announcements.map((a) => (
                      <div key={a.id} className="pt-2 border-t border-slate-200 dark:border-slate-800">
                        <p className="font-semibold">{a.title}</p>
                        <p className="text-slate-600 dark:text-slate-400">{a.body}</p>
                      </div>
                    ))}
                    {events.slice(0, 4).map((ev) => (
                      <div key={ev.id} className="pt-2 border-t border-slate-200 dark:border-slate-800">
                        <p className="font-medium">{lang === 'fr' ? ev.title_fr || ev.title_en : ev.title_en}</p>
                        <p className="font-mono text-slate-500">{ev.start_date}</p>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap justify-between gap-3 text-xs text-slate-500">
                  <span>{pSchool.copyright_text || `© ${new Date().getFullYear()} ${pSchool.name}`}</span>
                  <div className="flex flex-wrap gap-3">
                    {footerPages.map((pg) => (
                      <button key={pg.slug} type="button" onClick={() => setActivePublicPageSlug(pg.slug)} className="hover:underline">
                        {lang === 'fr' ? pg.title_fr || pg.title_en : pg.title_en}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          );
        })()
      ) : publicView !== 'home' ? (
        renderStandalonePublicView()
      ) : (
        <>
          {/* 1. COMMERCIAL SAAS HERO SECTION */}
          <section id="top" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16">
            <div className="grid lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
              <div className="lg:col-span-6 flex flex-col justify-center">
                <p className="text-xs font-semibold tracking-wide text-amber-700 dark:text-amber-400 mb-3">
                  Multi-Tenant School SaaS · Bilingual Academics · MTN MoMo &amp; Orange Money
                </p>
                <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-tight [text-wrap:balance]">
                  {lang === 'fr' ? saasSettings.hero_headline_fr : saasSettings.hero_headline_en}
                </h1>
                <p className="mt-5 text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                  {lang === 'fr' ? saasSettings.hero_subheadline_fr : saasSettings.hero_subheadline_en}
                </p>
                <div className="mt-8 flex flex-wrap items-center gap-3.5">
                  <button
                    type="button"
                    onClick={() => openOnboarding(null, 'onboard')}
                    className="inline-flex items-center gap-2 px-6 py-3 text-sm font-semibold rounded-lg bg-[#0F2942] text-white hover:bg-[#163A5C] dark:bg-amber-600 dark:hover:bg-amber-500 transition-colors whitespace-nowrap"
                  >
                    <span>Register Your School</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => openOnboarding(null, 'track')}
                    className="px-5 py-3 text-sm font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                  >
                    Track Application
                  </button>
                  <button
                    type="button"
                    onClick={() => openAuth(schools.length > 0 ? 'register_parent' : 'signin')}
                    className="px-4 py-3 text-sm font-semibold text-[#0F2942] dark:text-amber-400 hover:underline whitespace-nowrap"
                  >
                    {t(lang, 'ctaParentAccess')}
                  </button>
                </div>
              </div>

              <div className="lg:col-span-6">
                <div className="h-full min-h-[300px] lg:min-h-[420px] rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-200 dark:bg-slate-900 shadow-sm">
                  <ResilientImage
                    src="/src/assets/images/hero_campus_courtyard_1796882753566.jpg"
                    alt="Modern school campus supported by KRR GLOBAL platform"
                    className="w-full h-full object-cover"
                    fallbackTitle={saasSettings.platform_name}
                    loading="eager"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* 2. PLATFORM OVERVIEW */}
          {vis.overview !== false && (
            <section className="border-y border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 py-14">
              <div className="max-w-5xl mx-auto px-4 sm:px-6 text-center space-y-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                  Platform Overview
                </p>
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                  {lang === 'fr' ? saasSettings.overview_title_fr : saasSettings.overview_title_en}
                </h2>
                <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl mx-auto">
                  {lang === 'fr' ? saasSettings.overview_body_fr : saasSettings.overview_body_en}
                </p>
              </div>
            </section>
          )}

          {/* 3. CORE SCHOOL MANAGEMENT FEATURES */}
          {vis.features !== false && saasSettings.features.length > 0 && renderFeaturesSection()}

          {/* 4. BENEFITS BY ROLE */}
          {vis.benefits !== false && saasSettings.benefits.length > 0 && renderBenefitsSection()}

          {/* 5. DYNAMIC SUBSCRIPTION PLANS & PRICING */}
          {vis.pricing !== false && renderPricingSection()}

          {/* 6. 7-STEP SCHOOL REGISTRATION & APPROVAL PROCESS */}
          {vis.onboarding !== false && saasSettings.onboarding_steps.length > 0 && (
            <section id="onboarding-steps" className="border-y border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 py-16">
              <div className="max-w-7xl mx-auto px-4 sm:px-6">
                <div className="max-w-2xl mb-10">
                  <p className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                    Controlled School Onboarding
                  </p>
                  <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
                    7-Step Registration &amp; Payment Approval Process
                  </h2>
                </div>
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  {saasSettings.onboarding_steps.map((st) => (
                    <div
                      key={st.step}
                      className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900 space-y-2"
                    >
                      <span className="inline-block font-mono text-xs font-bold px-2 py-0.5 rounded bg-[#0F2942] text-white dark:bg-amber-600">
                        Step {st.step}
                      </span>
                      <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                        {lang === 'fr' ? st.title_fr || st.title_en : st.title_en}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {lang === 'fr' ? st.desc_fr || st.desc_en : st.desc_en}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* 7. MANUAL MOBILE MONEY PAYMENT EXPLANATION */}
          {vis.payment_guide !== false && (
            <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
              <div className="grid md:grid-cols-12 gap-8 items-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8">
                <div className="md:col-span-7 space-y-3">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
                    <Smartphone className="w-4 h-4" />
                    <span>Manual Mobile Money Verification</span>
                  </div>
                  <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                    Pay via MTN Mobile Money &amp; Orange Money with Zero Hidden Fees
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {lang === 'fr' ? saasSettings.payment_explanation_fr : saasSettings.payment_explanation_en}
                  </p>
                </div>
                <div className="md:col-span-5 grid gap-3 text-xs">
                  {saasSettings.mtn_momo_enabled && (
                    <div className="p-4 rounded-xl border border-yellow-300 dark:border-yellow-700 bg-yellow-50/70 dark:bg-yellow-950/20">
                      <p className="font-bold text-slate-900 dark:text-white">MTN Mobile Money Supported</p>
                      <p className="text-slate-600 dark:text-slate-300 mt-1">
                        Official account details are displayed directly inside Step 3 of your school onboarding application.
                      </p>
                    </div>
                  )}
                  {saasSettings.orange_money_enabled && (
                    <div className="p-4 rounded-xl border border-orange-300 dark:border-orange-700 bg-orange-50/70 dark:bg-orange-950/20">
                      <p className="font-bold text-slate-900 dark:text-white">Orange Money Supported</p>
                      <p className="text-slate-600 dark:text-slate-300 mt-1">
                        Upload confirmation screenshots and transaction reference IDs for verified manual approval.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )}

          {/* OPTIONAL PARTICIPATING SCHOOLS DIRECTORY (only shown when enabled in Super Admin visibility settings) */}
          {vis.schools_directory === true && schools.length > 0 && (
            <section id="schools" className="max-w-7xl mx-auto px-4 sm:px-6 py-14">
              <div className="mb-8">
                <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white">
                  {t(lang, 'participatingSchools')}
                </h2>
              </div>
              <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                {schools.map((sc) => (
                  <div
                    key={sc.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 flex flex-col justify-between"
                  >
                    <div>
                      <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">{sc.name}</h3>
                      <p className="text-xs text-slate-500 mt-0.5">{[sc.city, sc.country].filter(Boolean).join(' · ')}</p>
                      <p className="mt-3 text-sm text-slate-600 dark:text-slate-300 line-clamp-3">{sc.public_description}</p>
                    </div>
                    <div className="mt-4 pt-3 border-t border-slate-200 dark:border-slate-800 flex justify-between text-xs font-semibold">
                      <button type="button" onClick={() => loadSchoolProfile(sc.slug, 'home')} className="text-[#0F2942] dark:text-amber-400 hover:underline">
                        View School Site
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setParentForm((p) => ({ ...p, schoolId: String(sc.id) }));
                          openAuth('register_parent');
                        }}
                        className="hover:underline"
                      >
                        Parent Portal
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 8. FAQ SECTION */}
          {vis.faq !== false && saasSettings.faqs.length > 0 && renderFaqSection()}

          {/* 9. VERIFICATION & CONTACT SUPPORT */}
          {vis.verify !== false && renderVerificationBlock()}
          {vis.contact !== false && renderContactSection()}
        </>
      )}

      {/* 10. COMMERCIAL SAAS FOOTER */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 py-10 text-xs text-slate-600 dark:text-slate-400">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid sm:grid-cols-2 lg:grid-cols-4 gap-8 pb-8 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-2">
            <p className="font-display text-sm font-bold text-slate-900 dark:text-white">{saasSettings.platform_name}</p>
            <p className="leading-relaxed">
              {lang === 'fr' ? saasSettings.platform_tagline_fr : saasSettings.platform_tagline_en}
            </p>
          </div>
          <div className="space-y-2">
            <p className="font-semibold text-slate-900 dark:text-white">Platform</p>
            <div className="flex flex-col items-start gap-1.5">
              <button type="button" onClick={() => navigateSection('about')} className="hover:underline">About Us</button>
              <button type="button" onClick={() => navigateSection('features')} className="hover:underline">Features</button>
              <button type="button" onClick={() => navigateSection('pricing')} className="hover:underline">Pricing Plans</button>
              <button type="button" onClick={() => navigateSection('developers')} className="hover:underline font-semibold">Developer API</button>
              <button type="button" onClick={() => navigateSection('faq')} className="hover:underline">FAQ</button>
            </div>
          </div>
          <div className="space-y-2">
            <p className="font-semibold text-slate-900 dark:text-white">Legal &amp; Verification</p>
            <div className="flex flex-col items-start gap-1.5">
              <button type="button" onClick={() => navigateSection('privacy')} className="hover:underline">Privacy Policy</button>
              <button type="button" onClick={() => navigateSection('terms')} className="hover:underline">Terms &amp; Conditions</button>
              <button type="button" onClick={() => navigateSection('payment-policy')} className="hover:underline">Subscription &amp; Payment Policy</button>
              <button type="button" onClick={() => navigateSection('verify')} className="hover:underline">Verify Receipt / Report Card</button>
            </div>
          </div>
          <div className="space-y-2">
            <p className="font-semibold text-slate-900 dark:text-white">Get Started</p>
            <div className="flex flex-col items-start gap-1.5">
              <button type="button" onClick={() => openOnboarding(null, 'onboard')} className="hover:underline">Register a School</button>
              <button type="button" onClick={() => openOnboarding(null, 'track')} className="hover:underline">Track Application Status</button>
              <button type="button" onClick={() => navigateSection('contact')} className="hover:underline">Contact Support</button>
              <button type="button" onClick={() => openAuth('signin')} className="hover:underline font-semibold text-[#0F2942] dark:text-amber-400">
                {t(lang, 'portalSignIn')}
              </button>
            </div>
          </div>
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 flex flex-wrap items-center justify-between gap-4">
          <span>© {new Date().getFullYear()} {saasSettings.footer_copyright}</span>
          <span>{saasSettings.company_legal_name} · {saasSettings.support_email}</span>
        </div>
      </footer>

      {/* Cookie Consent Notice */}
      {saasSettings.cookie_consent_enabled && !cookieDismissed && (
        <div className="fixed bottom-4 right-4 left-4 sm:left-auto sm:max-w-md z-40 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 shadow-lg text-xs flex items-center justify-between gap-3">
          <p className="text-slate-600 dark:text-slate-300">
            {lang === 'fr' ? saasSettings.cookie_notice_fr : saasSettings.cookie_notice_en}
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

      {/* Controlled 7-Step SaaS School Onboarding & Tracker Modal */}
      {wizardState.open && (
        <SaasOnboardingWizard
          lang={lang}
          settings={saasSettings}
          plans={plans}
          initialPlanId={wizardState.planId}
          initialMode={wizardState.mode}
          onClose={() => setWizardState((w) => ({ ...w, open: false }))}
          onOpenSignIn={(prefillEmail) => {
            setWizardState((w) => ({ ...w, open: false }));
            if (prefillEmail) setLoginEmail(prefillEmail);
            openAuth('signin');
          }}
        />
      )}

      {/* Auth Modal (Sign In, Parent Account, Setup, Forgot/Reset Password — NO unapproved school registration) */}
      {authModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="w-full max-w-lg rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-7 my-8">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-4">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {saasSettings.platform_name} Portal Access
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
                  Initial Setup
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
              <button
                type="button"
                onClick={() => {
                  setAuthModalOpen(false);
                  openOnboarding(null, 'onboard');
                }}
                className="px-3 py-1.5 rounded-md whitespace-nowrap text-[#0F2942] dark:text-amber-400 hover:underline"
              >
                Onboard a School →
              </button>
            </div>

            {authError && (
              <div className="mt-4 p-3 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs font-medium text-rose-700 dark:text-rose-300">
                {authError}
              </div>
            )}
            {authNotice && (
              <div className="mt-4 p-3 rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-medium text-emerald-700 dark:text-emerald-300">
                {authNotice}
              </div>
            )}

            {authTab === 'setup' && (
              <form onSubmit={handleSetupSubmit} className="mt-5 space-y-3 text-sm">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Claim the initial Platform Super Admin account for {saasSettings.platform_name}. Access is strictly restricted to pre-authorized platform administrator email addresses.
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
                <div className="flex justify-between items-center text-xs pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError('');
                      setAuthNotice('');
                      setAuthTab('forgot_password');
                    }}
                    className="text-[#0F2942] dark:text-amber-400 hover:underline font-medium"
                  >
                    Forgot password?
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAuthError('');
                      setAuthNotice('');
                      setAuthTab('reset_password');
                    }}
                    className="text-slate-500 hover:underline"
                  >
                    Have a reset token?
                  </button>
                </div>
              </form>
            )}

            {authTab === 'forgot_password' && (
              <form onSubmit={handleForgotSubmit} className="mt-5 space-y-3 text-sm">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Enter your registered account email to request single-use password reset instructions.
                </p>
                <input
                  required
                  type="email"
                  placeholder="Registered Account Email"
                  value={forgotEmail}
                  onChange={(e) => setForgotEmail(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  disabled={authBusy}
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C] disabled:opacity-50"
                >
                  {authBusy ? 'Requesting Reset...' : 'Send Password Reset Instructions'}
                </button>
                <div className="flex justify-between text-xs pt-1">
                  <button type="button" onClick={() => setAuthTab('signin')} className="hover:underline text-slate-500">
                    ← Back to Sign In
                  </button>
                  <button type="button" onClick={() => setAuthTab('reset_password')} className="hover:underline text-[#0F2942] dark:text-amber-400">
                    Enter Reset Token →
                  </button>
                </div>
              </form>
            )}

            {authTab === 'reset_password' && (
              <form onSubmit={handleResetSubmit} className="mt-5 space-y-3 text-sm">
                <input
                  required
                  placeholder="Password Reset Token"
                  value={resetToken}
                  onChange={(e) => setResetToken(e.target.value)}
                  className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  required
                  type="password"
                  minLength={8}
                  placeholder="New Password (min 8 characters)"
                  value={resetNewPassword}
                  onChange={(e) => setResetNewPassword(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <button
                  disabled={authBusy}
                  type="submit"
                  className="w-full py-2.5 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C] disabled:opacity-50"
                >
                  {authBusy ? 'Resetting...' : 'Confirm Password Reset'}
                </button>
                <button type="button" onClick={() => setAuthTab('signin')} className="text-xs hover:underline text-slate-500">
                  ← Back to Sign In
                </button>
              </form>
            )}

            {authTab === 'register_parent' && (
              <form onSubmit={handleParentRegSubmit} className="mt-5 space-y-3 text-sm">
                {schools.length === 0 ? (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    No active approved schools exist yet. Register a school via the subscription onboarding wizard first.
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
