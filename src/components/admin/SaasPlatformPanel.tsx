import { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Clock,
  Code2,
  CreditCard,
  Eye,
  FileText,
  Globe,
  Layers,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Smartphone,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiJson, fetchAuthenticatedBlob } from '../../api';
import { formatMoney, Lang } from '../../i18n';
import type {
  SaasPaymentSubmission,
  SaasSchoolApplication,
  SaasSubscriptionPlan,
  School,
} from '../../types';
import { DeveloperApiAdminPanel } from './DeveloperApiAdminPanel';

interface SaasPlatformPanelProps {
  lang: Lang;
  onNotify: (type: 'success' | 'error', message: string) => void;
  onRefreshSchools: () => Promise<void> | void;
}

type ControlSubTab = 'applications' | 'schools' | 'plans' | 'settings' | 'website_seo' | 'developer_api';

const ALL_MODULE_KEYS: Array<{ key: string; label: string }> = [
  { key: 'admissions', label: 'Online Admissions & OCR' },
  { key: 'fees', label: 'School Fees & Mobile Money' },
  { key: 'academics', label: 'Academics, Grades & Transcripts' },
  { key: 'report_cards', label: 'Report Cards & Fraud Scanner' },
  { key: 'attendance', label: 'Attendance Tracking' },
  { key: 'timetable', label: 'Timetable & Events' },
  { key: 'hr', label: 'HR, Staff & Leave' },
  { key: 'messaging', label: 'Parent-School Messaging' },
  { key: 'library', label: 'Library & Loans' },
  { key: 'resources', label: 'Digital Resources' },
  { key: 'transport', label: 'Transport Routes' },
  { key: 'boarding', label: 'Boarding & Dormitories' },
  { key: 'public_website', label: 'School Public Microsite' },
];

const SECTION_KEYS: Array<{ key: string; label: string }> = [
  { key: 'overview', label: 'Platform Overview' },
  { key: 'features', label: 'Core Modules & Features' },
  { key: 'benefits', label: 'Who It Serves (Benefits)' },
  { key: 'pricing', label: 'Subscription Plans & Pricing' },
  { key: 'onboarding', label: '7-Step Onboarding Flow' },
  { key: 'payment_guide', label: 'Mobile Money Payment Guide' },
  { key: 'faq', label: 'Frequently Asked Questions' },
  { key: 'contact', label: 'Contact & Support Section' },
  { key: 'verify', label: 'Receipt / Report Card Verification' },
  { key: 'schools_directory', label: 'Active Partner Schools Directory' },
];

const REGISTRATION_FIELD_OPTIONS: Array<{ key: string; label: string }> = [
  { key: 'schoolName', label: 'School Name' },
  { key: 'schoolType', label: 'School Type / System' },
  { key: 'country', label: 'Country' },
  { key: 'city', label: 'City / Town' },
  { key: 'schoolPhone', label: 'School Phone' },
  { key: 'adminFullName', label: 'Admin Full Name' },
  { key: 'adminEmail', label: 'Admin Email' },
  { key: 'adminPhone', label: 'Admin Phone' },
];

const REGISTRATION_DOC_OPTIONS: Array<{ key: string; label: string }> = [
  { key: 'AUTHORIZATION_LETTER', label: 'Ministry Authorization Letter' },
  { key: 'TAX_CERTIFICATE', label: 'Tax / Registration Certificate' },
  { key: 'ID_CARD', label: 'Administrator ID Card' },
];

interface SaasSettingsForm {
  platform_name: string;
  platform_tagline_en: string;
  platform_tagline_fr: string;
  company_legal_name: string;
  support_email: string;
  support_phone: string;
  company_address: string;
  registration_enabled: boolean;
  default_currency: string;
  default_duration_days: number;
  auto_expire_enabled: boolean;
  default_grace_days: number;
  trial_policy_note: string;
  upgrade_policy_note: string;
  mtn_momo_enabled: boolean;
  mtn_momo_number: string;
  mtn_momo_account_name: string;
  mtn_momo_instructions: string;
  orange_money_enabled: boolean;
  orange_money_number: string;
  orange_money_account_name: string;
  orange_money_instructions: string;
  accepted_currencies: string[];
  require_proof_upload: boolean;
  require_transaction_ref: boolean;
  payment_alert_email: string;
  required_fields: string[];
  required_docs: string[];
  require_admin_approval: boolean;
  email_app_submitted_tpl: string;
  email_more_info_tpl: string;
  email_rejected_tpl: string;
  email_activated_tpl: string;
  hero_headline_en: string;
  hero_headline_fr: string;
  hero_subheadline_en: string;
  hero_subheadline_fr: string;
  overview_title_en: string;
  overview_title_fr: string;
  overview_body_en: string;
  overview_body_fr: string;
  features: Array<{ title_en: string; title_fr: string; desc_en: string; desc_fr: string }>;
  benefits: Array<{ role_en: string; role_fr: string; points_en: string[]; points_fr: string[] }>;
  onboarding_steps: Array<{ step: string; title_en: string; title_fr: string; desc_en: string; desc_fr: string }>;
  payment_explanation_en: string;
  payment_explanation_fr: string;
  faqs: Array<{ q_en: string; q_fr: string; a_en: string; a_fr: string }>;
  visible_sections: Record<string, boolean>;
  about_content_en: string;
  about_content_fr: string;
  privacy_policy_en: string;
  privacy_policy_fr: string;
  terms_content_en: string;
  terms_content_fr: string;
  payment_policy_en: string;
  payment_policy_fr: string;
  cookie_notice_en: string;
  cookie_notice_fr: string;
  cookie_consent_enabled: boolean;
  seo_title: string;
  seo_meta_description: string;
  seo_keywords: string;
  canonical_base_url: string;
  og_title: string;
  og_description: string;
  og_image_url: string;
  robots_directive: string;
  sitemap_enabled: boolean;
  adsense_publisher_id: string;
  adsense_enabled: boolean;
  footer_copyright: string;
}

interface PlanFormState {
  id: number | null;
  code: string;
  name_en: string;
  name_fr: string;
  description_en: string;
  description_fr: string;
  billing_period: 'MONTHLY' | 'TERMLY' | 'ANNUAL' | 'CUSTOM';
  duration_days: number;
  price: number;
  currency: string;
  max_students: number;
  max_staff: number;
  storage_limit_mb: number;
  allowed_modules: Record<string, boolean>;
  featuresText: string;
  trial_enabled: boolean;
  trial_days: number;
  grace_period_days: number;
  expired_mode: 'READ_ONLY' | 'SUSPENDED';
  allow_upgrade: boolean;
  allow_downgrade: boolean;
  is_featured: boolean;
  is_active: boolean;
  sort_order: number;
}

const emptyPlanForm = (): PlanFormState => ({
  id: null,
  code: '',
  name_en: '',
  name_fr: '',
  description_en: '',
  description_fr: '',
  billing_period: 'ANNUAL',
  duration_days: 365,
  price: 150000,
  currency: 'XAF',
  max_students: 500,
  max_staff: 40,
  storage_limit_mb: 2048,
  allowed_modules: Object.fromEntries(ALL_MODULE_KEYS.map((m) => [m.key, true])),
  featuresText: 'Online Admissions & OCR\nSchool Fees & Mobile Money Verification\nOfficial PDF Receipts & Report Cards',
  trial_enabled: false,
  trial_days: 14,
  grace_period_days: 7,
  expired_mode: 'READ_ONLY',
  allow_upgrade: true,
  allow_downgrade: true,
  is_featured: false,
  is_active: true,
  sort_order: 20,
});

export function SaasPlatformPanel({ lang, onNotify, onRefreshSchools }: SaasPlatformPanelProps) {
  const [subTab, setSubTab] = useState<ControlSubTab>('applications');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [overview, setOverview] = useState<{
    schoolsTotal: number;
    activeSchools: number;
    expiredSchools: number;
    suspendedSchools: number;
    pendingApps: number;
    pendingProofs: number;
    totalSaasRevenue: number;
  } | null>(null);

  const [applications, setApplications] = useState<SaasSchoolApplication[]>([]);
  const [renewalPayments, setRenewalPayments] = useState<SaasPaymentSubmission[]>([]);
  const [appStatusFilter, setAppStatusFilter] = useState('');
  const [confirmedAmounts, setConfirmedAmounts] = useState<Record<number, string>>({});
  const [reviewNotes, setReviewNotes] = useState<Record<number, string>>({});
  const [renewalAmounts, setRenewalAmounts] = useState<Record<number, string>>({});
  const [renewalNotes, setRenewalNotes] = useState<Record<number, string>>({});

  const [proofViewer, setProofViewer] = useState<{ url: string; mime: string; title: string } | null>(null);

  const [schools, setSchools] = useState<School[]>([]);
  const [schoolSearch, setSchoolSearch] = useState('');
  const [selectedPlanBySchool, setSelectedPlanBySchool] = useState<Record<number, string>>({});
  const [extendDaysBySchool, setExtendDaysBySchool] = useState<Record<number, string>>({});
  const [historyDrawer, setHistoryDrawer] = useState<{
    schoolName: string;
    effectiveStatus: string;
    history: Array<Record<string, unknown>>;
  } | null>(null);

  const [plans, setPlans] = useState<SaasSubscriptionPlan[]>([]);
  const [planForm, setPlanForm] = useState<PlanFormState | null>(null);

  const [settingsForm, setSettingsForm] = useState<SaasSettingsForm | null>(null);
  const [currenciesInput, setCurrenciesInput] = useState('XAF');
  const [allowedSuperAdminEmails, setAllowedSuperAdminEmails] = useState<string[]>([]);
  const [superAdmins, setSuperAdmins] = useState<
    Array<{ id: number; full_name: string; email: string; phone: string; is_active: number; created_at: string }>
  >([]);
  const [superAdminForm, setSuperAdminForm] = useState({
    fullName: '',
    email: '',
    phone: '',
    password: '',
  });

  async function loadAll(filterStatus = appStatusFilter) {
    setLoading(true);
    try {
      const [ov, appRes, plansRes, schoolsRes, setRes, saRes] = await Promise.all([
        apiJson<NonNullable<typeof overview>>('/api/saas/overview'),
        apiJson<{ applications: SaasSchoolApplication[]; renewalPayments: SaasPaymentSubmission[] }>(
          `/api/saas/applications${filterStatus ? `?status=${encodeURIComponent(filterStatus)}` : ''}`
        ),
        apiJson<{ plans: SaasSubscriptionPlan[] }>('/api/saas/plans'),
        apiJson<{ schools: School[] }>('/api/schools'),
        apiJson<{ settings: Record<string, unknown> }>('/api/saas/settings'),
        apiJson<{
          allowedEmails: string[];
          superAdmins: Array<{
            id: number;
            full_name: string;
            email: string;
            phone: string;
            is_active: number;
            created_at: string;
          }>;
        }>('/api/saas/super-admins'),
      ]);

      setOverview(ov);
      setApplications(appRes.applications);
      setRenewalPayments(appRes.renewalPayments);
      setPlans(plansRes.plans);
      setSchools(schoolsRes.schools);
      setAllowedSuperAdminEmails(saRes.allowedEmails || []);
      setSuperAdmins(saRes.superAdmins || []);
      setSuperAdminForm((prev) => {
        if (prev.email) return prev;
        const claimed = new Set((saRes.superAdmins || []).map((u) => u.email.toLowerCase()));
        const nextAllowed = (saRes.allowedEmails || []).find((e) => !claimed.has(e.toLowerCase())) || (saRes.allowedEmails || [])[0] || '';
        return { ...prev, email: nextAllowed };
      });

      const raw = setRes.settings;
      const acceptedCurrencies = Array.isArray(raw.accepted_currencies)
        ? (raw.accepted_currencies as string[])
        : ['XAF'];
      setCurrenciesInput(acceptedCurrencies.join(', '));

      setSettingsForm({
        platform_name: String(raw.platform_name ?? 'KRR GLOBAL'),
        platform_tagline_en: String(raw.platform_tagline_en ?? ''),
        platform_tagline_fr: String(raw.platform_tagline_fr ?? ''),
        company_legal_name: String(raw.company_legal_name ?? ''),
        support_email: String(raw.support_email ?? ''),
        support_phone: String(raw.support_phone ?? ''),
        company_address: String(raw.company_address ?? ''),
        registration_enabled: Boolean(raw.registration_enabled),
        default_currency: String(raw.default_currency ?? 'XAF'),
        default_duration_days: Number(raw.default_duration_days ?? 365),
        auto_expire_enabled: Boolean(raw.auto_expire_enabled),
        default_grace_days: Number(raw.default_grace_days ?? 7),
        trial_policy_note: String(raw.trial_policy_note ?? ''),
        upgrade_policy_note: String(raw.upgrade_policy_note ?? ''),
        mtn_momo_enabled: Boolean(raw.mtn_momo_enabled),
        mtn_momo_number: String(raw.mtn_momo_number ?? ''),
        mtn_momo_account_name: String(raw.mtn_momo_account_name ?? ''),
        mtn_momo_instructions: String(raw.mtn_momo_instructions ?? ''),
        orange_money_enabled: Boolean(raw.orange_money_enabled),
        orange_money_number: String(raw.orange_money_number ?? ''),
        orange_money_account_name: String(raw.orange_money_account_name ?? ''),
        orange_money_instructions: String(raw.orange_money_instructions ?? ''),
        accepted_currencies: acceptedCurrencies,
        require_proof_upload: Boolean(raw.require_proof_upload),
        require_transaction_ref: Boolean(raw.require_transaction_ref),
        payment_alert_email: String(raw.payment_alert_email ?? ''),
        required_fields: Array.isArray(raw.required_fields) ? (raw.required_fields as string[]) : [],
        required_docs: Array.isArray(raw.required_docs) ? (raw.required_docs as string[]) : [],
        require_admin_approval: Boolean(raw.require_admin_approval),
        email_app_submitted_tpl: String(raw.email_app_submitted_tpl ?? ''),
        email_more_info_tpl: String(raw.email_more_info_tpl ?? ''),
        email_rejected_tpl: String(raw.email_rejected_tpl ?? ''),
        email_activated_tpl: String(raw.email_activated_tpl ?? ''),
        hero_headline_en: String(raw.hero_headline_en ?? ''),
        hero_headline_fr: String(raw.hero_headline_fr ?? ''),
        hero_subheadline_en: String(raw.hero_subheadline_en ?? ''),
        hero_subheadline_fr: String(raw.hero_subheadline_fr ?? ''),
        overview_title_en: String(raw.overview_title_en ?? ''),
        overview_title_fr: String(raw.overview_title_fr ?? ''),
        overview_body_en: String(raw.overview_body_en ?? ''),
        overview_body_fr: String(raw.overview_body_fr ?? ''),
        features: Array.isArray(raw.features)
          ? (raw.features as SaasSettingsForm['features'])
          : [],
        benefits: Array.isArray(raw.benefits)
          ? (raw.benefits as SaasSettingsForm['benefits'])
          : [],
        onboarding_steps: Array.isArray(raw.onboarding_steps)
          ? (raw.onboarding_steps as SaasSettingsForm['onboarding_steps'])
          : [],
        payment_explanation_en: String(raw.payment_explanation_en ?? ''),
        payment_explanation_fr: String(raw.payment_explanation_fr ?? ''),
        faqs: Array.isArray(raw.faqs) ? (raw.faqs as SaasSettingsForm['faqs']) : [],
        visible_sections:
          raw.visible_sections && typeof raw.visible_sections === 'object'
            ? (raw.visible_sections as Record<string, boolean>)
            : {},
        about_content_en: String(raw.about_content_en ?? ''),
        about_content_fr: String(raw.about_content_fr ?? ''),
        privacy_policy_en: String(raw.privacy_policy_en ?? ''),
        privacy_policy_fr: String(raw.privacy_policy_fr ?? ''),
        terms_content_en: String(raw.terms_content_en ?? ''),
        terms_content_fr: String(raw.terms_content_fr ?? ''),
        payment_policy_en: String(raw.payment_policy_en ?? ''),
        payment_policy_fr: String(raw.payment_policy_fr ?? ''),
        cookie_notice_en: String(raw.cookie_notice_en ?? ''),
        cookie_notice_fr: String(raw.cookie_notice_fr ?? ''),
        cookie_consent_enabled: Boolean(raw.cookie_consent_enabled),
        seo_title: String(raw.seo_title ?? ''),
        seo_meta_description: String(raw.seo_meta_description ?? ''),
        seo_keywords: String(raw.seo_keywords ?? ''),
        canonical_base_url: String(raw.canonical_base_url ?? ''),
        og_title: String(raw.og_title ?? ''),
        og_description: String(raw.og_description ?? ''),
        og_image_url: String(raw.og_image_url ?? ''),
        robots_directive: String(raw.robots_directive ?? 'index, follow'),
        sitemap_enabled: Boolean(raw.sitemap_enabled),
        adsense_publisher_id: String(raw.adsense_publisher_id ?? ''),
        adsense_enabled: Boolean(raw.adsense_enabled),
        footer_copyright: String(raw.footer_copyright ?? ''),
      });
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, [appStatusFilter]);

  async function inspectProof(submissionId: number, title: string) {
    try {
      const { blobUrl, mimeType } = await fetchAuthenticatedBlob(`/api/saas/payments/${submissionId}/proof`);
      setProofViewer({ url: blobUrl, mime: mimeType, title });
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function inspectAppDoc(appId: number, docId: number, title: string) {
    try {
      const { blobUrl, mimeType } = await fetchAuthenticatedBlob(
        `/api/saas/applications/${appId}/documents/${docId}/download`
      );
      setProofViewer({ url: blobUrl, mime: mimeType, title });
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function handleVerifyApplication(
    app: SaasSchoolApplication,
    action: 'CONFIRM_ACTIVATE' | 'REJECT' | 'REQUEST_INFO'
  ) {
    setSaving(true);
    try {
      const latestSub = app.paymentSubmissions?.[0];
      const confirmedVal = confirmedAmounts[app.id];
      const res = await apiJson<{ ok: boolean; status: string; slug?: string }>(`/api/saas/applications/${app.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          paymentSubmissionId: latestSub?.id,
          confirmedAmount: confirmedVal ? Number(confirmedVal) : latestSub?.amount_submitted,
          reasonOrNote: reviewNotes[app.id] || '',
        }),
      });
      onNotify(
        'success',
        action === 'CONFIRM_ACTIVATE'
          ? `${app.school_name} verified and activated! Tenant slug: ${res.slug}.`
          : `Application ${app.application_number} updated to ${res.status}.`
      );
      await loadAll();
      await onRefreshSchools();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleRenewalAction(sub: SaasPaymentSubmission, approve: boolean) {
    if (!sub.school_id) return;
    setSaving(true);
    try {
      const action = !approve
        ? 'REJECT_RENEWAL'
        : sub.purpose === 'UPGRADE' || sub.purpose === 'DOWNGRADE'
          ? 'CHANGE_PLAN'
          : 'RENEW';
      await apiJson(`/api/saas/schools/${sub.school_id}/subscription-action`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          planId: sub.plan_id,
          paymentSubmissionId: sub.id,
          confirmedAmount: renewalAmounts[sub.id] ? Number(renewalAmounts[sub.id]) : sub.amount_submitted,
          notes: renewalNotes[sub.id] || (approve ? 'Mobile Money renewal proof confirmed.' : 'Proof could not be verified.'),
        }),
      });
      onNotify(
        'success',
        approve
          ? `Renewal/upgrade approved for ${sub.school_name} (${sub.submission_ref}).`
          : `Renewal submission ${sub.submission_ref} rejected.`
      );
      await loadAll();
      await onRefreshSchools();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleSchoolAction(
    school: School,
    action: 'ACTIVATE' | 'SUSPEND' | 'RENEW' | 'EXTEND' | 'CHANGE_PLAN' | 'EXPIRE'
  ) {
    setSaving(true);
    try {
      const planIdStr = selectedPlanBySchool[school.id];
      const extDaysStr = extendDaysBySchool[school.id];
      await apiJson(`/api/saas/schools/${school.id}/subscription-action`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          planId: planIdStr ? Number(planIdStr) : undefined,
          extendDays: action === 'EXTEND' ? Number(extDaysStr || 30) : undefined,
          notes: `Super Admin action: ${action}`,
        }),
      });
      onNotify('success', `Updated subscription for ${school.name} (${action}).`);
      await loadAll();
      await onRefreshSchools();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function openHistory(school: School) {
    try {
      const res = await apiJson<{ effectiveStatus: string; history: Array<Record<string, unknown>> }>(
        `/api/saas/schools/${school.id}/subscription-history`
      );
      setHistoryDrawer({
        schoolName: school.name,
        effectiveStatus: res.effectiveStatus,
        history: res.history,
      });
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  function startEditPlan(p: SaasSubscriptionPlan) {
    let mods: Record<string, boolean> = {};
    try {
      mods = p.allowed_modules ?? JSON.parse(p.allowed_modules_json || '{}');
    } catch {
      mods = {};
    }
    let feats: string[] = [];
    try {
      feats = p.features ?? JSON.parse(p.features_json || '[]');
    } catch {
      feats = [];
    }
    setPlanForm({
      id: p.id,
      code: p.code,
      name_en: p.name_en,
      name_fr: p.name_fr,
      description_en: p.description_en,
      description_fr: p.description_fr,
      billing_period: p.billing_period,
      duration_days: p.duration_days,
      price: p.price,
      currency: p.currency,
      max_students: p.max_students,
      max_staff: p.max_staff,
      storage_limit_mb: p.storage_limit_mb,
      allowed_modules: Object.fromEntries(ALL_MODULE_KEYS.map((m) => [m.key, mods[m.key] !== false])),
      featuresText: feats.join('\n'),
      trial_enabled: Boolean(p.trial_enabled),
      trial_days: p.trial_days,
      grace_period_days: p.grace_period_days,
      expired_mode: p.expired_mode === 'SUSPENDED' ? 'SUSPENDED' : 'READ_ONLY',
      allow_upgrade: Boolean(p.allow_upgrade),
      allow_downgrade: Boolean(p.allow_downgrade),
      is_featured: Boolean(p.is_featured),
      is_active: Boolean(p.is_active),
      sort_order: p.sort_order,
    });
  }

  async function savePlan(e: React.FormEvent) {
    e.preventDefault();
    if (!planForm) return;
    setSaving(true);
    try {
      const payload = {
        code: planForm.code,
        name_en: planForm.name_en,
        name_fr: planForm.name_fr || planForm.name_en,
        description_en: planForm.description_en,
        description_fr: planForm.description_fr,
        billing_period: planForm.billing_period,
        duration_days: Number(planForm.duration_days),
        price: Number(planForm.price),
        currency: planForm.currency,
        max_students: Number(planForm.max_students),
        max_staff: Number(planForm.max_staff),
        storage_limit_mb: Number(planForm.storage_limit_mb),
        allowed_modules: planForm.allowed_modules,
        features: planForm.featuresText
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean),
        trial_enabled: planForm.trial_enabled,
        trial_days: Number(planForm.trial_days),
        grace_period_days: Number(planForm.grace_period_days),
        expired_mode: planForm.expired_mode,
        allow_upgrade: planForm.allow_upgrade,
        allow_downgrade: planForm.allow_downgrade,
        is_featured: planForm.is_featured,
        is_active: planForm.is_active,
        sort_order: Number(planForm.sort_order),
      };

      if (planForm.id) {
        await apiJson(`/api/saas/plans/${planForm.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onNotify('success', `Subscription plan "${planForm.name_en}" updated.`);
      } else {
        await apiJson('/api/saas/plans', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotify('success', `Subscription plan "${planForm.name_en}" created.`);
      }
      setPlanForm(null);
      await loadAll();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function deleteOrArchivePlan(p: SaasSubscriptionPlan) {
    setSaving(true);
    try {
      const res = await apiJson<{ archived?: boolean; deleted?: boolean; message?: string }>(`/api/saas/plans/${p.id}`, {
        method: 'DELETE',
      });
      onNotify('success', res.message || `Plan "${p.name_en}" ${res.archived ? 'archived' : 'deleted'}.`);
      await loadAll();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function savePlatformSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!settingsForm) return;
    setSaving(true);
    try {
      const accepted_currencies = currenciesInput
        .split(',')
        .map((c) => c.trim().toUpperCase())
        .filter(Boolean);
      await apiJson('/api/saas/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...settingsForm,
          accepted_currencies: accepted_currencies.length > 0 ? accepted_currencies : ['XAF'],
        }),
      });
      onNotify('success', 'Platform SaaS, Mobile Money, onboarding, and SEO settings saved.');
      await loadAll();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function provisionSuperAdmin(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiJson<{ id: number; email: string }>('/api/saas/super-admins', {
        method: 'POST',
        body: JSON.stringify(superAdminForm),
      });
      onNotify('success', `Authorized Super Admin account activated for ${res.email}.`);
      setSuperAdminForm({ fullName: '', email: '', phone: '', password: '' });
      await loadAll();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  const filteredSchools = schools.filter((sc) => {
    const q = schoolSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      sc.name.toLowerCase().includes(q) ||
      sc.slug.toLowerCase().includes(q) ||
      (sc.city || '').toLowerCase().includes(q)
    );
  });

  const subTabs: Array<{ id: ControlSubTab; label: string; icon: typeof ShieldCheck; badge?: number }> = [
    {
      id: 'applications',
      label: 'Onboarding & Payment Proofs',
      icon: Smartphone,
      badge: (overview?.pendingApps ?? 0) + renewalPayments.filter((r) => r.status === 'PENDING_REVIEW').length,
    },
    { id: 'schools', label: 'Schools & Subscriptions', icon: Building2, badge: overview?.schoolsTotal },
    { id: 'plans', label: 'Plans & Quotas', icon: Layers },
    { id: 'developer_api', label: 'Developer API Marketplace', icon: Code2 },
    { id: 'settings', label: 'Platform, MoMo & Rules', icon: Settings },
    { id: 'website_seo', label: 'Public Website, Policies & SEO', icon: Globe },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <ShieldCheck className="w-6 h-6 text-[#0F2942] dark:text-amber-400" />
            Super Admin SaaS Control Center
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Control subscription plans, Mobile Money payment verification, school onboarding approvals, platform rules, and public SEO storefront.
          </p>
        </div>
        <button
          type="button"
          onClick={() => loadAll()}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Data
        </button>
      </div>

      {overview && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <span className="text-xs text-slate-500">Registered Schools</span>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums">{overview.schoolsTotal}</p>
            <span className="text-[11px] text-emerald-700 dark:text-emerald-400">{overview.activeSchools} active</span>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <span className="text-xs text-slate-500">Pending Onboarding</span>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
              {overview.pendingApps}
            </p>
            <span className="text-[11px] text-slate-500">Awaiting review / proof</span>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <span className="text-xs text-slate-500">Pending Proofs</span>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-sky-700 dark:text-sky-400">
              {overview.pendingProofs}
            </p>
            <span className="text-[11px] text-slate-500">New &amp; renewal MoMo proofs</span>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <span className="text-xs text-slate-500">Expired / Suspended</span>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-rose-700 dark:text-rose-400">
              {overview.expiredSchools + overview.suspendedSchools}
            </p>
            <span className="text-[11px] text-slate-500">
              {overview.expiredSchools} expired · {overview.suspendedSchools} suspended
            </span>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 col-span-2 lg:col-span-1">
            <span className="text-xs text-slate-500">Verified SaaS Revenue</span>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatMoney(overview.totalSaasRevenue, settingsForm?.default_currency || 'XAF', lang)}
            </p>
            <span className="text-[11px] text-slate-500">Confirmed platform subscriptions</span>
          </div>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {subTabs.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#0F2942] text-white dark:bg-amber-600'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{t.label}</span>
              {typeof t.badge === 'number' && t.badge > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono font-bold ${
                    active ? 'bg-white/20 text-white' : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Proof / Document Viewer Modal */}
      {proofViewer && (
        <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3 shadow-sm">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold">Protected Proof / Document Preview · {proofViewer.title}</span>
            <button
              type="button"
              onClick={() => {
                URL.revokeObjectURL(proofViewer.url);
                setProofViewer(null);
              }}
              className="px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
            >
              Close Preview
            </button>
          </div>
          {proofViewer.mime.includes('pdf') ? (
            <iframe src={proofViewer.url} title={proofViewer.title} className="w-full h-96 rounded-lg border" />
          ) : (
            <img src={proofViewer.url} alt={proofViewer.title} className="max-h-96 rounded-lg border object-contain" />
          )}
        </div>
      )}

      {/* SUB-TAB 1: ONBOARDING & PAYMENT PROOFS */}
      {subTab === 'applications' && (
        <div className="space-y-8">
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-lg font-bold">New School Onboarding Applications</h2>
              <select
                value={appStatusFilter}
                onChange={(e) => setAppStatusFilter(e.target.value)}
                className="px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900"
              >
                <option value="">All Application Statuses</option>
                <option value="PAYMENT_UNDER_REVIEW">Payment Under Review</option>
                <option value="PENDING_PAYMENT">Pending Payment</option>
                <option value="ADDITIONAL_INFO_REQUIRED">Additional Info Required</option>
                <option value="ACTIVE">Activated</option>
                <option value="PAYMENT_REJECTED">Rejected</option>
              </select>
            </div>

            {applications.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
                No school onboarding applications match the selected filter.
              </div>
            ) : (
              <div className="space-y-4">
                {applications.map((app) => {
                  const latestProof = app.paymentSubmissions?.[0];
                  const isActivated = app.status === 'ACTIVE' || app.status === 'APPROVED';
                  return (
                    <div
                      key={app.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
                    >
                      <div className="flex flex-col md:flex-row md:items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-semibold text-slate-500">
                              {app.application_number}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                                isActivated
                                  ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                                  : app.status === 'PAYMENT_UNDER_REVIEW'
                                    ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-300'
                                    : app.status === 'PAYMENT_REJECTED'
                                      ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                              }`}
                            >
                              {app.status.replace(/_/g, ' ')}
                            </span>
                          </div>
                          <h3 className="font-display text-lg font-bold mt-1">{app.school_name}</h3>
                          <p className="text-xs text-slate-500">
                            {app.school_type} · {app.city}, {app.country} · Reg #: {app.registration_number || 'N/A'}
                          </p>
                        </div>

                        <div className="text-left md:text-right text-xs space-y-0.5">
                          <p className="font-bold text-sm">
                            {app.plan_name_en} ({app.plan_code})
                          </p>
                          <p className="font-mono font-semibold text-[#0F2942] dark:text-amber-400">
                            {formatMoney(app.plan_price ?? 0, app.plan_currency || app.currency, lang)} · {app.duration_days} days
                          </p>
                          {app.assigned_school_slug && (
                            <p className="font-mono text-emerald-700 dark:text-emerald-400">
                              Tenant slug: {app.assigned_school_slug}
                            </p>
                          )}
                        </div>
                      </div>

                      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                        <div>
                          <span className="text-slate-500 block">Applicant Administrator</span>
                          <span className="font-semibold">{app.admin_full_name}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Admin Email</span>
                          <span className="font-mono">{app.admin_email}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Admin / School Phone</span>
                          <span className="font-mono">{app.admin_phone || app.school_phone || '—'}</span>
                        </div>
                        <div>
                          <span className="text-slate-500 block">Submitted</span>
                          <span className="font-mono">{app.created_at}</span>
                        </div>
                      </div>

                      {/* Accreditation / Supporting Docs */}
                      {app.documents && app.documents.length > 0 && (
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="text-slate-500 font-semibold">Documents:</span>
                          {app.documents.map((d) => (
                            <button
                              key={d.id}
                              type="button"
                              onClick={() => inspectAppDoc(app.id, d.id, `${d.doc_type} · ${d.original_filename}`)}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              {d.doc_type}: {d.original_filename}
                            </button>
                          ))}
                        </div>
                      )}

                      {/* Submitted Payment Proofs */}
                      {app.paymentSubmissions && app.paymentSubmissions.length > 0 ? (
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-2">
                          <p className="text-xs font-bold uppercase tracking-wide text-slate-500">
                            Mobile Money Payment Submissions ({app.paymentSubmissions.length})
                          </p>
                          {app.paymentSubmissions.map((sub) => (
                            <div
                              key={sub.id}
                              className="flex flex-wrap items-center justify-between gap-3 text-xs border-t border-slate-200 dark:border-slate-800 pt-2 first:border-t-0 first:pt-0"
                            >
                              <div className="space-y-0.5">
                                <p className="font-mono font-semibold">
                                  {sub.submission_ref} · {sub.payment_method} · Tx: {sub.transaction_ref || 'N/A'}
                                </p>
                                <p className="text-slate-600 dark:text-slate-400">
                                  Amount: <strong>{formatMoney(sub.amount_submitted, sub.currency, lang)}</strong> · Sender:{' '}
                                  {sub.sender_number || '—'} · Date: {sub.payment_date} · Status: <strong>{sub.status}</strong>
                                </p>
                              </div>
                              {sub.proof_original_filename && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    inspectProof(sub.id, `${sub.submission_ref} (${sub.proof_original_filename})`)
                                  }
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold hover:bg-slate-100"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  Inspect Proof
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-xs text-amber-700 dark:text-amber-400 font-medium">
                          No Mobile Money payment proof uploaded yet for this application.
                        </p>
                      )}

                      {!isActivated && (
                        <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row gap-3">
                          <input
                            type="number"
                            placeholder={`Confirmed (${latestProof?.amount_submitted ?? app.plan_price ?? 0})`}
                            value={confirmedAmounts[app.id] ?? ''}
                            onChange={(e) => setConfirmedAmounts({ ...confirmedAmounts, [app.id]: e.target.value })}
                            className="lg:w-44 px-3 py-2 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                          <input
                            placeholder="Review notes, info request instructions, or rejection reason"
                            value={reviewNotes[app.id] ?? ''}
                            onChange={(e) => setReviewNotes({ ...reviewNotes, [app.id]: e.target.value })}
                            className="flex-1 px-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                          />
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleVerifyApplication(app, 'CONFIRM_ACTIVATE')}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-emerald-700 text-white hover:bg-emerald-600 disabled:opacity-50 whitespace-nowrap"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Confirm &amp; Activate School
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleVerifyApplication(app, 'REQUEST_INFO')}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-amber-500 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 whitespace-nowrap"
                            >
                              <Clock className="w-3.5 h-3.5" />
                              Request Info
                            </button>
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleVerifyApplication(app, 'REJECT')}
                              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border border-rose-500 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 whitespace-nowrap"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Renewal & Upgrade Proofs from Existing Schools */}
          <div className="space-y-4">
            <h2 className="font-display text-lg font-bold">School Renewal &amp; Upgrade Payment Proofs</h2>
            {renewalPayments.length === 0 ? (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-sm text-slate-500">
                No tenant renewal or plan upgrade payment proofs submitted yet.
              </div>
            ) : (
              <div className="space-y-3">
                {renewalPayments.map((rp) => (
                  <div
                    key={rp.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="font-mono text-xs text-slate-500">
                          {rp.submission_ref} · {rp.purpose} · {rp.status}
                        </p>
                        <h3 className="font-display font-bold text-base">
                          {rp.school_name} ({rp.school_slug}) → {rp.plan_name_en} ({rp.plan_code})
                        </h3>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          {rp.payment_method} · Tx: <span className="font-mono">{rp.transaction_ref}</span> · Submitted:{' '}
                          <strong>{formatMoney(rp.amount_submitted, rp.currency, lang)}</strong> · Sender:{' '}
                          {rp.sender_number || '—'}
                        </p>
                      </div>
                      {rp.proof_original_filename && (
                        <button
                          type="button"
                          onClick={() => inspectProof(rp.id, `${rp.submission_ref} (${rp.proof_original_filename})`)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          Inspect Proof
                        </button>
                      )}
                    </div>

                    {rp.status === 'PENDING_REVIEW' && (
                      <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row gap-2">
                        <input
                          type="number"
                          placeholder={`Confirmed (${rp.amount_submitted})`}
                          value={renewalAmounts[rp.id] ?? ''}
                          onChange={(e) => setRenewalAmounts({ ...renewalAmounts, [rp.id]: e.target.value })}
                          className="lg:w-40 px-3 py-1.5 text-xs font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <input
                          placeholder="Verification / rejection note"
                          value={renewalNotes[rp.id] ?? ''}
                          onChange={(e) => setRenewalNotes({ ...renewalNotes, [rp.id]: e.target.value })}
                          className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                        />
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleRenewalAction(rp, true)}
                          className="px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-emerald-700 text-white hover:bg-emerald-600"
                        >
                          Approve &amp; Apply {rp.purpose}
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => handleRenewalAction(rp, false)}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-rose-500 text-rose-700 dark:text-rose-300"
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

      {/* SUB-TAB 2: SCHOOLS & SUBSCRIPTION LIFECYCLE */}
      {subTab === 'schools' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold">School Tenants &amp; Subscription Lifecycle</h2>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
              <input
                placeholder="Search school name, slug, city..."
                value={schoolSearch}
                onChange={(e) => setSchoolSearch(e.target.value)}
                className="pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 w-64"
              />
            </div>
          </div>

          {historyDrawer && (
            <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold">
                  Subscription Audit History — {historyDrawer.schoolName} (Effective Status: {historyDrawer.effectiveStatus})
                </h3>
                <button
                  type="button"
                  onClick={() => setHistoryDrawer(null)}
                  className="px-2.5 py-1 text-xs font-semibold rounded border border-slate-300 dark:border-slate-700"
                >
                  Close
                </button>
              </div>
              {historyDrawer.history.length === 0 ? (
                <p className="text-xs text-slate-500">No subscription history entries yet.</p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                  {historyDrawer.history.map((h, i) => (
                    <div key={i} className="py-2 flex flex-wrap justify-between gap-2">
                      <div>
                        <span className="font-mono font-bold">{String(h.action)}</span> · Plan:{' '}
                        <span>{String(h.plan_name_en || h.plan_code || '—')}</span>
                        {Boolean(h.notes) && <p className="text-slate-500">{String(h.notes)}</p>}
                      </div>
                      <div className="text-right font-mono text-slate-500">
                        <p>{String(h.created_at)}</p>
                        {Boolean(h.ends_at) && <p>Ends: {String(h.ends_at).slice(0, 10)}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {filteredSchools.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-500">
              No schools found. Schools appear once registered or approved from the onboarding queue.
            </div>
          ) : (
            <div className="space-y-3">
              {filteredSchools.map((sc) => (
                <div
                  key={sc.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-base font-bold">{sc.name}</h3>
                        <span className="font-mono text-xs text-slate-500">({sc.slug})</span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                            sc.subscription_status === 'ACTIVE'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300'
                              : sc.subscription_status === 'GRACE_PERIOD'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300'
                          }`}
                        >
                          {sc.subscription_status}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Plan: <strong>{sc.sub_plan_name || sc.subscription_plan}</strong> · Students:{' '}
                        <span className="font-mono">
                          {sc.student_count ?? 0} / {sc.sub_max_students ?? '∞'}
                        </span>{' '}
                        · Staff:{' '}
                        <span className="font-mono">
                          {sc.staff_count ?? 0} / {sc.sub_max_staff ?? '∞'}
                        </span>{' '}
                        · Expires:{' '}
                        <span className="font-mono">{sc.sub_ends_at ? sc.sub_ends_at.slice(0, 10) : 'Unlimited'}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => openHistory(sc)}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      View History
                    </button>
                  </div>

                  <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center gap-2 text-xs">
                    <select
                      value={selectedPlanBySchool[sc.id] ?? (sc.sub_plan_id ? String(sc.sub_plan_id) : '')}
                      onChange={(e) => setSelectedPlanBySchool({ ...selectedPlanBySchool, [sc.id]: e.target.value })}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">Keep current plan</option>
                      {plans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name_en} ({formatMoney(p.price, p.currency, lang)})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSchoolAction(sc, 'CHANGE_PLAN')}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      Apply Plan
                    </button>

                    <select
                      value={extendDaysBySchool[sc.id] ?? '30'}
                      onChange={(e) => setExtendDaysBySchool({ ...extendDaysBySchool, [sc.id]: e.target.value })}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="30">+30 days</option>
                      <option value="90">+90 days</option>
                      <option value="180">+180 days</option>
                      <option value="365">+365 days</option>
                    </select>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSchoolAction(sc, 'EXTEND')}
                      className="px-3 py-1.5 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold"
                    >
                      Extend
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSchoolAction(sc, 'RENEW')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold"
                    >
                      Renew Full Cycle
                    </button>
                    {sc.subscription_status === 'SUSPENDED' || sc.is_active === 0 ? (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleSchoolAction(sc, 'ACTIVATE')}
                        className="px-3 py-1.5 rounded-lg border border-emerald-600 text-emerald-700 dark:text-emerald-400 font-semibold"
                      >
                        Reactivate
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleSchoolAction(sc, 'SUSPEND')}
                        className="px-3 py-1.5 rounded-lg border border-rose-500 text-rose-700 dark:text-rose-300 font-semibold"
                      >
                        Suspend
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleSchoolAction(sc, 'EXPIRE')}
                      className="px-3 py-1.5 rounded-lg border border-amber-500 text-amber-700 dark:text-amber-300 font-semibold"
                    >
                      Force Expire
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: SUBSCRIPTION PLANS & QUOTAS */}
      {subTab === 'plans' && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold">Subscription Plans, Pricing &amp; Feature Quotas</h2>
              <p className="text-xs text-slate-500">
                Changes reflect immediately on the public pricing page and enforce student/staff/module limits server-side.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPlanForm(emptyPlanForm())}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-[#0F2942] text-white dark:bg-amber-600"
            >
              <Plus className="w-3.5 h-3.5" />
              Create New Plan
            </button>
          </div>

          {planForm && (
            <form
              onSubmit={savePlan}
              className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-5 text-xs"
            >
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <h3 className="font-display text-base font-bold">
                  {planForm.id ? `Edit Plan: ${planForm.code}` : 'New Subscription Plan'}
                </h3>
                <button
                  type="button"
                  onClick={() => setPlanForm(null)}
                  className="px-3 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold"
                >
                  Cancel
                </button>
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Plan Code *</label>
                  <input
                    required
                    disabled={Boolean(planForm.id)}
                    placeholder="e.g. PRO_BILINGUAL"
                    value={planForm.code}
                    onChange={(e) => setPlanForm({ ...planForm, code: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 disabled:opacity-60 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Name (English) *</label>
                  <input
                    required
                    value={planForm.name_en}
                    onChange={(e) => setPlanForm({ ...planForm, name_en: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Name (French)</label>
                  <input
                    value={planForm.name_fr}
                    onChange={(e) => setPlanForm({ ...planForm, name_fr: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Billing Period</label>
                  <select
                    value={planForm.billing_period}
                    onChange={(e) =>
                      setPlanForm({ ...planForm, billing_period: e.target.value as PlanFormState['billing_period'] })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="MONTHLY">Monthly</option>
                    <option value="TERMLY">Termly</option>
                    <option value="ANNUAL">Annual</option>
                    <option value="CUSTOM">Custom</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1">Price *</label>
                  <input
                    type="number"
                    min={0}
                    required
                    value={planForm.price}
                    onChange={(e) => setPlanForm({ ...planForm, price: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Currency</label>
                  <input
                    value={planForm.currency}
                    onChange={(e) => setPlanForm({ ...planForm, currency: e.target.value.toUpperCase() })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Duration (Days)</label>
                  <input
                    type="number"
                    min={1}
                    value={planForm.duration_days}
                    onChange={(e) => setPlanForm({ ...planForm, duration_days: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Grace Period (Days)</label>
                  <input
                    type="number"
                    min={0}
                    value={planForm.grace_period_days}
                    onChange={(e) => setPlanForm({ ...planForm, grace_period_days: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>

                <div>
                  <label className="block font-semibold mb-1">Max Students</label>
                  <input
                    type="number"
                    min={1}
                    value={planForm.max_students}
                    onChange={(e) => setPlanForm({ ...planForm, max_students: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Max Staff</label>
                  <input
                    type="number"
                    min={1}
                    value={planForm.max_staff}
                    onChange={(e) => setPlanForm({ ...planForm, max_staff: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Storage Limit (MB)</label>
                  <input
                    type="number"
                    min={64}
                    value={planForm.storage_limit_mb}
                    onChange={(e) => setPlanForm({ ...planForm, storage_limit_mb: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Expired Mode</label>
                  <select
                    value={planForm.expired_mode}
                    onChange={(e) =>
                      setPlanForm({ ...planForm, expired_mode: e.target.value as 'READ_ONLY' | 'SUSPENDED' })
                    }
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="READ_ONLY">Read-Only (Block New Enrollments/Writes)</option>
                    <option value="SUSPENDED">Suspended (Full Lockout)</option>
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Description (English)</label>
                  <textarea
                    rows={2}
                    value={planForm.description_en}
                    onChange={(e) => setPlanForm({ ...planForm, description_en: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Description (French)</label>
                  <textarea
                    rows={2}
                    value={planForm.description_fr}
                    onChange={(e) => setPlanForm({ ...planForm, description_fr: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold mb-1">Feature Highlights (one bullet per line)</label>
                <textarea
                  rows={4}
                  value={planForm.featuresText}
                  onChange={(e) => setPlanForm({ ...planForm, featuresText: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div>
                <label className="block font-semibold mb-2">Allowed School Modules</label>
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {ALL_MODULE_KEYS.map((m) => (
                    <label key={m.key} className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={Boolean(planForm.allowed_modules[m.key])}
                        onChange={(e) =>
                          setPlanForm({
                            ...planForm,
                            allowed_modules: { ...planForm.allowed_modules, [m.key]: e.target.checked },
                          })
                        }
                      />
                      <span>{m.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={planForm.is_active}
                    onChange={(e) => setPlanForm({ ...planForm, is_active: e.target.checked })}
                  />
                  Active on Public Pricing Page
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={planForm.is_featured}
                    onChange={(e) => setPlanForm({ ...planForm, is_featured: e.target.checked })}
                  />
                  Featured / Recommended
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={planForm.allow_upgrade}
                    onChange={(e) => setPlanForm({ ...planForm, allow_upgrade: e.target.checked })}
                  />
                  Allow Upgrades
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={planForm.allow_downgrade}
                    onChange={(e) => setPlanForm({ ...planForm, allow_downgrade: e.target.checked })}
                  />
                  Allow Downgrades
                </label>
                <div className="ml-auto">
                  <button
                    type="submit"
                    disabled={saving}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {planForm.id ? 'Update Plan' : 'Save New Plan'}
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="grid md:grid-cols-3 gap-4">
            {plans.map((p) => (
              <div
                key={p.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between space-y-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs text-slate-500">{p.code}</span>
                    <div className="flex gap-1.5">
                      {Boolean(p.is_featured) && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800">
                          Featured
                        </span>
                      )}
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          p.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700'
                        }`}
                      >
                        {p.is_active ? 'ACTIVE' : 'ARCHIVED'}
                      </span>
                    </div>
                  </div>
                  <h3 className="font-display text-lg font-bold">{p.name_en}</h3>
                  <p className="font-mono text-xl font-bold text-[#0F2942] dark:text-amber-400">
                    {formatMoney(p.price, p.currency, lang)}{' '}
                    <span className="text-xs font-normal text-slate-500">/ {p.billing_period} ({p.duration_days}d)</span>
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{p.description_en}</p>
                  <div className="text-xs font-mono text-slate-500 pt-1 space-y-0.5">
                    <p>Max Students: {p.max_students} · Max Staff: {p.max_staff}</p>
                    <p>Grace: {p.grace_period_days}d · Storage: {p.storage_limit_mb} MB</p>
                    <p>Schools: {p.assigned_count ?? 0} · Applications: {p.application_count ?? 0}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2 pt-3 border-t border-slate-200 dark:border-slate-800 text-xs">
                  <button
                    type="button"
                    onClick={() => startEditPlan(p)}
                    className="flex-1 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Edit Plan
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteOrArchivePlan(p)}
                    className="p-1.5 rounded-lg border border-rose-300 text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30"
                    title="Archive or delete plan"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* SUB-TAB 4: GROUP A, C & D SETTINGS (PLATFORM, MOBILE MONEY & ONBOARDING RULES) */}
      {subTab === 'settings' && settingsForm && (
        <form onSubmit={savePlatformSettings} className="space-y-6 text-xs">
          {/* Group A: SaaS Platform Settings */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <Building2 className="w-4 h-4" />
              SaaS Platform Identity &amp; Lifecycle Defaults
            </h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold mb-1">Platform Name</label>
                <input
                  value={settingsForm.platform_name}
                  onChange={(e) => setSettingsForm({ ...settingsForm, platform_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Legal Operating Company</label>
                <input
                  value={settingsForm.company_legal_name}
                  onChange={(e) => setSettingsForm({ ...settingsForm, company_legal_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Support Email</label>
                <input
                  type="email"
                  value={settingsForm.support_email}
                  onChange={(e) => setSettingsForm({ ...settingsForm, support_email: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Support Phone / WhatsApp</label>
                <input
                  value={settingsForm.support_phone}
                  onChange={(e) => setSettingsForm({ ...settingsForm, support_phone: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Tagline (EN)</label>
                <input
                  value={settingsForm.platform_tagline_en}
                  onChange={(e) => setSettingsForm({ ...settingsForm, platform_tagline_en: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Tagline (FR)</label>
                <input
                  value={settingsForm.platform_tagline_fr}
                  onChange={(e) => setSettingsForm({ ...settingsForm, platform_tagline_fr: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Company Address</label>
                <input
                  value={settingsForm.company_address}
                  onChange={(e) => setSettingsForm({ ...settingsForm, company_address: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Default Currency</label>
                <input
                  value={settingsForm.default_currency}
                  onChange={(e) => setSettingsForm({ ...settingsForm, default_currency: e.target.value.toUpperCase() })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold mb-1">Default Days</label>
                  <input
                    type="number"
                    min={1}
                    value={settingsForm.default_duration_days}
                    onChange={(e) => setSettingsForm({ ...settingsForm, default_duration_days: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Grace Days</label>
                  <input
                    type="number"
                    min={0}
                    value={settingsForm.default_grace_days}
                    onChange={(e) => setSettingsForm({ ...settingsForm, default_grace_days: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                  />
                </div>
              </div>
            </div>
            <div className="flex flex-wrap gap-5 pt-2">
              <label className="inline-flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={settingsForm.registration_enabled}
                  onChange={(e) => setSettingsForm({ ...settingsForm, registration_enabled: e.target.checked })}
                />
                Public School Onboarding Registration Open
              </label>
              <label className="inline-flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={settingsForm.auto_expire_enabled}
                  onChange={(e) => setSettingsForm({ ...settingsForm, auto_expire_enabled: e.target.checked })}
                />
                Auto-Transition Expired Subscriptions
              </label>
            </div>
          </div>

          {/* Group C: Platform Mobile Money Payment Settings */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <CreditCard className="w-4 h-4" />
              Platform Mobile Money Collection &amp; Proof Rules
            </h2>
            <div className="grid md:grid-cols-2 gap-5">
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
                <label className="inline-flex items-center gap-2 font-bold text-sm">
                  <input
                    type="checkbox"
                    checked={settingsForm.mtn_momo_enabled}
                    onChange={(e) => setSettingsForm({ ...settingsForm, mtn_momo_enabled: e.target.checked })}
                  />
                  Enable MTN Mobile Money Subscriptions
                </label>
                <input
                  placeholder="MTN MoMo Account Holder Name"
                  value={settingsForm.mtn_momo_account_name}
                  onChange={(e) => setSettingsForm({ ...settingsForm, mtn_momo_account_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="MTN MoMo Number (e.g. +237670000000)"
                  value={settingsForm.mtn_momo_number}
                  onChange={(e) => setSettingsForm({ ...settingsForm, mtn_momo_number: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
                <textarea
                  rows={2}
                  placeholder="MTN MoMo payment instructions"
                  value={settingsForm.mtn_momo_instructions}
                  onChange={(e) => setSettingsForm({ ...settingsForm, mtn_momo_instructions: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-3">
                <label className="inline-flex items-center gap-2 font-bold text-sm">
                  <input
                    type="checkbox"
                    checked={settingsForm.orange_money_enabled}
                    onChange={(e) => setSettingsForm({ ...settingsForm, orange_money_enabled: e.target.checked })}
                  />
                  Enable Orange Money Subscriptions
                </label>
                <input
                  placeholder="Orange Money Account Holder Name"
                  value={settingsForm.orange_money_account_name}
                  onChange={(e) => setSettingsForm({ ...settingsForm, orange_money_account_name: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Orange Money Number (e.g. +237690000000)"
                  value={settingsForm.orange_money_number}
                  onChange={(e) => setSettingsForm({ ...settingsForm, orange_money_number: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
                <textarea
                  rows={2}
                  placeholder="Orange Money payment instructions"
                  value={settingsForm.orange_money_instructions}
                  onChange={(e) => setSettingsForm({ ...settingsForm, orange_money_instructions: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Accepted Currencies (comma-separated)</label>
                <input
                  value={currenciesInput}
                  onChange={(e) => setCurrenciesInput(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Super Admin Payment Alert Email</label>
                <input
                  type="email"
                  value={settingsForm.payment_alert_email}
                  onChange={(e) => setSettingsForm({ ...settingsForm, payment_alert_email: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-5">
              <label className="inline-flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={settingsForm.require_proof_upload}
                  onChange={(e) => setSettingsForm({ ...settingsForm, require_proof_upload: e.target.checked })}
                />
                Require Payment Proof Screenshot / PDF Upload
              </label>
              <label className="inline-flex items-center gap-2 font-semibold">
                <input
                  type="checkbox"
                  checked={settingsForm.require_transaction_ref}
                  onChange={(e) => setSettingsForm({ ...settingsForm, require_transaction_ref: e.target.checked })}
                />
                Require Mobile Money Transaction Reference ID
              </label>
            </div>
          </div>

          {/* Group D: School Registration & Email Notification Templates */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="font-display text-base font-bold">School Onboarding Rules &amp; Email Templates</h2>
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <p className="font-semibold mb-2">Mandatory Application Fields</p>
                <div className="grid grid-cols-2 gap-2">
                  {REGISTRATION_FIELD_OPTIONS.map((opt) => (
                    <label key={opt.key} className="inline-flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={settingsForm.required_fields.includes(opt.key)}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            required_fields: e.target.checked
                              ? [...settingsForm.required_fields, opt.key]
                              : settingsForm.required_fields.filter((k) => k !== opt.key),
                          })
                        }
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
              <div>
                <p className="font-semibold mb-2">Optional / Requested Supporting Documents</p>
                <div className="space-y-2">
                  {REGISTRATION_DOC_OPTIONS.map((opt) => (
                    <label key={opt.key} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={settingsForm.required_docs.includes(opt.key)}
                        onChange={(e) =>
                          setSettingsForm({
                            ...settingsForm,
                            required_docs: e.target.checked
                              ? [...settingsForm.required_docs, opt.key]
                              : settingsForm.required_docs.filter((k) => k !== opt.key),
                          })
                        }
                      />
                      <span>{opt.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="grid md:grid-cols-2 gap-3 pt-2">
              <div>
                <label className="block font-semibold mb-1">Email Template: Application Submitted</label>
                <textarea
                  rows={2}
                  value={settingsForm.email_app_submitted_tpl}
                  onChange={(e) => setSettingsForm({ ...settingsForm, email_app_submitted_tpl: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Email Template: Additional Info Requested</label>
                <textarea
                  rows={2}
                  value={settingsForm.email_more_info_tpl}
                  onChange={(e) => setSettingsForm({ ...settingsForm, email_more_info_tpl: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Email Template: Payment / Application Rejected</label>
                <textarea
                  rows={2}
                  value={settingsForm.email_rejected_tpl}
                  onChange={(e) => setSettingsForm({ ...settingsForm, email_rejected_tpl: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Email Template: School Approved &amp; Activated</label>
                <textarea
                  rows={2}
                  value={settingsForm.email_activated_tpl}
                  onChange={(e) => setSettingsForm({ ...settingsForm, email_activated_tpl: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Platform, Payment & Onboarding Settings'}
            </button>
          </div>
        </form>
      )}

      {subTab === 'settings' && settingsForm && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 text-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-bold flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-[#0F2942] dark:text-amber-400" />
                Authorized Platform Super Administrators
              </h2>
              <p className="text-slate-600 dark:text-slate-400 mt-1">
                Super Admin claims are strictly restricted to pre-authorized administrator emails. Provision remaining authorized accounts here.
              </p>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-4">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2">
              <div className="font-semibold text-slate-700 dark:text-slate-200">Authorized Allowlist Status</div>
              <ul className="space-y-1.5">
                {allowedSuperAdminEmails.map((allowedEmail) => {
                  const account = superAdmins.find((u) => u.email.toLowerCase() === allowedEmail.toLowerCase());
                  return (
                    <li
                      key={allowedEmail}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800"
                    >
                      <span className="font-mono text-[11px]">{allowedEmail}</span>
                      {account ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-semibold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {account.is_active ? 'Active' : 'Inactive'}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 font-semibold">
                          <Clock className="w-3.5 h-3.5" />
                          Unclaimed
                        </span>
                      )}
                    </li>
                  );
                })}
              </ul>
              {superAdmins.length > 0 && (
                <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="font-semibold text-slate-700 dark:text-slate-200 mb-1">Existing Super Admin Accounts</div>
                  <div className="space-y-1">
                    {superAdmins.map((u) => {
                      const onAllowlist = allowedSuperAdminEmails.some((e) => e.toLowerCase() === u.email.toLowerCase());
                      return (
                        <div key={u.id} className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                          <span>
                            {u.full_name} (<span className="font-mono">{u.email}</span>)
                          </span>
                          <span className={onAllowlist ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>
                            {onAllowlist ? 'Allowlisted' : 'Not on allowlist'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <form onSubmit={provisionSuperAdmin} className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-3">
              <div className="font-semibold text-slate-700 dark:text-slate-200">Activate Another Authorized Super Admin</div>
              <div>
                <label className="block font-semibold mb-1">Authorized Email</label>
                <select
                  required
                  value={superAdminForm.email}
                  onChange={(e) => setSuperAdminForm({ ...superAdminForm, email: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px]"
                >
                  <option value="">Select authorized email...</option>
                  {allowedSuperAdminEmails
                    .filter((em) => !superAdmins.some((u) => u.email.toLowerCase() === em.toLowerCase()))
                    .map((em) => (
                      <option key={em} value={em}>
                        {em}
                      </option>
                    ))}
                </select>
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={superAdminForm.fullName}
                    onChange={(e) => setSuperAdminForm({ ...superAdminForm, fullName: e.target.value })}
                    placeholder="Administrator Name"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">Phone</label>
                  <input
                    type="text"
                    value={superAdminForm.phone}
                    onChange={(e) => setSuperAdminForm({ ...superAdminForm, phone: e.target.value })}
                    placeholder="+2376..."
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>
              <div>
                <label className="block font-semibold mb-1">Initial Password (min 8 chars)</label>
                <input
                  type="password"
                  required
                  minLength={8}
                  value={superAdminForm.password}
                  onChange={(e) => setSuperAdminForm({ ...superAdminForm, password: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={
                    saving ||
                    !superAdminForm.email ||
                    allowedSuperAdminEmails.every((em) =>
                      superAdmins.some((u) => u.email.toLowerCase() === em.toLowerCase())
                    )
                  }
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Activate Authorized Super Admin
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* SUB-TAB 5: GROUP E — PUBLIC WEBSITE, POLICIES & SEO SETTINGS */}
      {subTab === 'website_seo' && settingsForm && (
        <form onSubmit={savePlatformSettings} className="space-y-6 text-xs">
          {/* Homepage Copy & Visibility */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="font-display text-base font-bold">Public SaaS Homepage Content &amp; Sections</h2>
            <div className="grid md:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">Hero Headline (EN)</label>
                <input
                  value={settingsForm.hero_headline_en}
                  onChange={(e) => setSettingsForm({ ...settingsForm, hero_headline_en: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Hero Headline (FR)</label>
                <input
                  value={settingsForm.hero_headline_fr}
                  onChange={(e) => setSettingsForm({ ...settingsForm, hero_headline_fr: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Hero Subheadline (EN)</label>
                <textarea
                  rows={2}
                  value={settingsForm.hero_subheadline_en}
                  onChange={(e) => setSettingsForm({ ...settingsForm, hero_subheadline_en: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Hero Subheadline (FR)</label>
                <textarea
                  rows={2}
                  value={settingsForm.hero_subheadline_fr}
                  onChange={(e) => setSettingsForm({ ...settingsForm, hero_subheadline_fr: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Overview Body (EN)</label>
                <textarea
                  rows={2}
                  value={settingsForm.overview_body_en}
                  onChange={(e) => setSettingsForm({ ...settingsForm, overview_body_en: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Overview Body (FR)</label>
                <textarea
                  rows={2}
                  value={settingsForm.overview_body_fr}
                  onChange={(e) => setSettingsForm({ ...settingsForm, overview_body_fr: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Subscription Payment Guide (EN)</label>
                <textarea
                  rows={2}
                  value={settingsForm.payment_explanation_en}
                  onChange={(e) => setSettingsForm({ ...settingsForm, payment_explanation_en: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Subscription Payment Guide (FR)</label>
                <textarea
                  rows={2}
                  value={settingsForm.payment_explanation_fr}
                  onChange={(e) => setSettingsForm({ ...settingsForm, payment_explanation_fr: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>

            <div className="pt-2">
              <p className="font-semibold mb-2">Homepage Section Visibility Controls</p>
              <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2">
                {SECTION_KEYS.map((s) => (
                  <label key={s.key} className="inline-flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={Boolean(settingsForm.visible_sections[s.key])}
                      onChange={(e) =>
                        setSettingsForm({
                          ...settingsForm,
                          visible_sections: { ...settingsForm.visible_sections, [s.key]: e.target.checked },
                        })
                      }
                    />
                    <span>{s.label}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>

          {/* FAQ Editor */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold">Frequently Asked Questions ({settingsForm.faqs.length})</h2>
              <button
                type="button"
                onClick={() =>
                  setSettingsForm({
                    ...settingsForm,
                    faqs: [...settingsForm.faqs, { q_en: '', q_fr: '', a_en: '', a_fr: '' }],
                  })
                }
                className="inline-flex items-center gap-1 px-3 py-1 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> Add FAQ
              </button>
            </div>
            <div className="space-y-3">
              {settingsForm.faqs.map((faq, idx) => (
                <div key={idx} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 grid md:grid-cols-2 gap-2">
                  <input
                    placeholder="Question (EN)"
                    value={faq.q_en}
                    onChange={(e) => {
                      const next = [...settingsForm.faqs];
                      next[idx] = { ...next[idx], q_en: e.target.value };
                      setSettingsForm({ ...settingsForm, faqs: next });
                    }}
                    className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    placeholder="Question (FR)"
                    value={faq.q_fr}
                    onChange={(e) => {
                      const next = [...settingsForm.faqs];
                      next[idx] = { ...next[idx], q_fr: e.target.value };
                      setSettingsForm({ ...settingsForm, faqs: next });
                    }}
                    className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <textarea
                    rows={2}
                    placeholder="Answer (EN)"
                    value={faq.a_en}
                    onChange={(e) => {
                      const next = [...settingsForm.faqs];
                      next[idx] = { ...next[idx], a_en: e.target.value };
                      setSettingsForm({ ...settingsForm, faqs: next });
                    }}
                    className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <div className="flex gap-2">
                    <textarea
                      rows={2}
                      placeholder="Answer (FR)"
                      value={faq.a_fr}
                      onChange={(e) => {
                        const next = [...settingsForm.faqs];
                        next[idx] = { ...next[idx], a_fr: e.target.value };
                        setSettingsForm({ ...settingsForm, faqs: next });
                      }}
                      className="flex-1 px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setSettingsForm({
                          ...settingsForm,
                          faqs: settingsForm.faqs.filter((_, i) => i !== idx),
                        })
                      }
                      className="p-2 text-rose-600 self-start"
                      aria-label="Remove FAQ"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Policies & About Pages */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
            <h2 className="font-display text-base font-bold">About, Privacy, Terms &amp; Payment Policy Pages</h2>
            <div className="grid md:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold mb-1">About Page (EN)</label>
                <textarea
                  rows={3}
                  value={settingsForm.about_content_en}
                  onChange={(e) => setSettingsForm({ ...settingsForm, about_content_en: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">About Page (FR)</label>
                <textarea
                  rows={3}
                  value={settingsForm.about_content_fr}
                  onChange={(e) => setSettingsForm({ ...settingsForm, about_content_fr: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Privacy Policy (EN)</label>
                <textarea
                  rows={3}
                  value={settingsForm.privacy_policy_en}
                  onChange={(e) => setSettingsForm({ ...settingsForm, privacy_policy_en: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Terms of Service (EN)</label>
                <textarea
                  rows={3}
                  value={settingsForm.terms_content_en}
                  onChange={(e) => setSettingsForm({ ...settingsForm, terms_content_en: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Subscription &amp; Mobile Money Payment Policy (EN)</label>
                <textarea
                  rows={3}
                  value={settingsForm.payment_policy_en}
                  onChange={(e) => setSettingsForm({ ...settingsForm, payment_policy_en: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Footer Copyright Text</label>
                <input
                  value={settingsForm.footer_copyright}
                  onChange={(e) => setSettingsForm({ ...settingsForm, footer_copyright: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 mb-3"
                />
                <label className="inline-flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={settingsForm.cookie_consent_enabled}
                    onChange={(e) => setSettingsForm({ ...settingsForm, cookie_consent_enabled: e.target.checked })}
                  />
                  Show Cookie Consent Notice on Public Storefront
                </label>
              </div>
            </div>
          </div>

          {/* SEO & AdSense */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="font-display text-base font-bold">Global SaaS SEO, Sitemap &amp; AdSense Configuration</h2>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold mb-1">SEO Title</label>
                <input
                  value={settingsForm.seo_title}
                  onChange={(e) => setSettingsForm({ ...settingsForm, seo_title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Canonical Base URL</label>
                <input
                  placeholder="https://yourdomain.com"
                  value={settingsForm.canonical_base_url}
                  onChange={(e) => setSettingsForm({ ...settingsForm, canonical_base_url: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Robots Directive</label>
                <input
                  value={settingsForm.robots_directive}
                  onChange={(e) => setSettingsForm({ ...settingsForm, robots_directive: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div className="sm:col-span-2 lg:col-span-3">
                <label className="block font-semibold mb-1">SEO Meta Description</label>
                <textarea
                  rows={2}
                  value={settingsForm.seo_meta_description}
                  onChange={(e) => setSettingsForm({ ...settingsForm, seo_meta_description: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">SEO Keywords</label>
                <input
                  value={settingsForm.seo_keywords}
                  onChange={(e) => setSettingsForm({ ...settingsForm, seo_keywords: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">OpenGraph Title</label>
                <input
                  value={settingsForm.og_title}
                  onChange={(e) => setSettingsForm({ ...settingsForm, og_title: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">OpenGraph Image URL</label>
                <input
                  value={settingsForm.og_image_url}
                  onChange={(e) => setSettingsForm({ ...settingsForm, og_image_url: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Google AdSense Publisher ID (ca-pub-...)</label>
                <input
                  placeholder="ca-pub-1234567890123456"
                  value={settingsForm.adsense_publisher_id}
                  onChange={(e) => setSettingsForm({ ...settingsForm, adsense_publisher_id: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
                />
              </div>
              <div className="flex flex-wrap items-center gap-4 pt-5">
                <label className="inline-flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={settingsForm.sitemap_enabled}
                    onChange={(e) => setSettingsForm({ ...settingsForm, sitemap_enabled: e.target.checked })}
                  />
                  Enable /sitemap.xml
                </label>
                <label className="inline-flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={settingsForm.adsense_enabled}
                    onChange={(e) => setSettingsForm({ ...settingsForm, adsense_enabled: e.target.checked })}
                  />
                  Enable /ads.txt &amp; Public AdSense
                </label>
              </div>
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving...' : 'Save Public Website & SEO Settings'}
            </button>
          </div>
        </form>
      )}

      {subTab === 'developer_api' && <DeveloperApiAdminPanel lang={lang} onNotify={onNotify} />}
    </div>
  );
}
