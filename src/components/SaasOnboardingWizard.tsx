import { useState } from 'react';
import {
  CheckCircle2,
  ClipboardCheck,
  Copy,
  FileUp,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { apiFormData, apiJson } from '../api';
import { formatMoney, Lang } from '../i18n';
import type { SaasPaymentSubmission, SaasPublicSettings, SaasSchoolApplication, SaasSubscriptionPlan } from '../types';

interface SaasOnboardingWizardProps {
  lang: Lang;
  settings: SaasPublicSettings;
  plans: SaasSubscriptionPlan[];
  initialPlanId?: number | null;
  initialMode?: 'onboard' | 'track';
  onClose: () => void;
  onOpenSignIn: (email?: string) => void;
}

export function SaasOnboardingWizard({
  lang,
  settings,
  plans,
  initialPlanId,
  initialMode = 'onboard',
  onClose,
  onOpenSignIn,
}: SaasOnboardingWizardProps) {
  const [mode, setMode] = useState<'onboard' | 'track'>(initialMode);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [selectedPlanId, setSelectedPlanId] = useState<number>(
    initialPlanId || plans.find((p) => p.is_featured)?.id || plans[0]?.id || 0
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [copiedKey, setCopiedKey] = useState('');

  // Step 2: School & Admin Application Form
  const [appForm, setAppForm] = useState({
    schoolName: '',
    schoolType: 'BILINGUAL_SECONDARY',
    registrationNumber: '',
    country: 'CM',
    city: '',
    address: '',
    schoolPhone: '',
    schoolEmail: '',
    currency: settings.default_currency || 'XAF',
    adminFullName: '',
    adminEmail: '',
    adminPhone: '',
    password: '',
  });
  const [docFile, setDocFile] = useState<File | null>(null);

  // Created/tracked application state
  const [applicationNumber, setApplicationNumber] = useState('');
  const [applicantEmailForProof, setApplicantEmailForProof] = useState('');

  // Step 3: Payment Proof Upload Form
  const [proofForm, setProofForm] = useState({
    paymentMethod: settings.mtn_momo_enabled ? ('MTN_MOMO' as const) : ('ORANGE_MONEY' as const),
    amountSubmitted: '',
    transactionRef: '',
    paymentDate: new Date().toISOString().slice(0, 10),
    senderNumber: '',
    notes: '',
  });
  const [proofFile, setProofFile] = useState<File | null>(null);

  // Tracker state
  const [trackAppNumber, setTrackAppNumber] = useState('');
  const [trackEmail, setTrackEmail] = useState('');
  const [trackedData, setTrackedData] = useState<{
    application: SaasSchoolApplication;
    submissions: SaasPaymentSubmission[];
  } | null>(null);

  const selectedPlan = plans.find((p) => p.id === selectedPlanId) || plans[0];

  function copyValue(key: string, val: string) {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(''), 1800);
  }

  async function submitApplication(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedPlan) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await apiJson<{
        applicationNumber: string;
        status: string;
        plan: SaasSubscriptionPlan;
      }>('/api/public/school-applications', {
        method: 'POST',
        body: JSON.stringify({
          planId: selectedPlan.id,
          ...appForm,
          language: lang,
        }),
      });

      if (docFile) {
        const docFd = new FormData();
        docFd.append('adminEmail', appForm.adminEmail.trim().toLowerCase());
        docFd.append('docType', 'AUTHORIZATION_LETTER');
        docFd.append('file', docFile);
        await apiFormData(`/api/public/school-applications/${encodeURIComponent(res.applicationNumber)}/documents`, docFd);
      }

      setApplicationNumber(res.applicationNumber);
      setApplicantEmailForProof(appForm.adminEmail.trim().toLowerCase());
      setTrackAppNumber(res.applicationNumber);
      setTrackEmail(appForm.adminEmail.trim().toLowerCase());
      setProofForm((p) => ({ ...p, amountSubmitted: String(selectedPlan.price) }));
      setNotice(
        `Application ${res.applicationNumber} saved (${res.status}). Complete your ${selectedPlan.price} ${selectedPlan.currency} Mobile Money transfer below and upload payment proof.`
      );
      setStep(3);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function submitPaymentProof(e: React.FormEvent) {
    e.preventDefault();
    const targetAppNo = applicationNumber || trackAppNumber;
    const targetEmail = applicantEmailForProof || trackEmail;
    if (!targetAppNo || !targetEmail) {
      setError('Application number and administrator email are required.');
      return;
    }
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('adminEmail', targetEmail);
      fd.append('paymentMethod', proofForm.paymentMethod);
      fd.append('amountSubmitted', proofForm.amountSubmitted || String(selectedPlan?.price || 0));
      fd.append('transactionRef', proofForm.transactionRef);
      fd.append('paymentDate', proofForm.paymentDate);
      fd.append('senderNumber', proofForm.senderNumber);
      fd.append('notes', proofForm.notes);
      if (proofFile) {
        fd.append('proof', proofFile);
      }
      const res = await apiFormData<{ submissionRef: string; status: string }>(
        `/api/public/school-applications/${encodeURIComponent(targetAppNo)}/payment-proof`,
        fd
      );
      setNotice(
        `Payment proof ${res.submissionRef} uploaded. Application status is now PAYMENT UNDER REVIEW. Our administrator will manually verify your transfer before activating your school.`
      );
      setProofForm((p) => ({ ...p, transactionRef: '', notes: '' }));
      setProofFile(null);
      await fetchTrackStatus(targetAppNo, targetEmail);
      setMode('track');
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function fetchTrackStatus(appNoOverride?: string, emailOverride?: string) {
    const appNo = (appNoOverride ?? trackAppNumber).trim();
    const mail = (emailOverride ?? trackEmail).trim();
    if (!appNo || !mail) {
      setError('Enter both your Application Number and Administrator Email.');
      return;
    }
    setError('');
    setBusy(true);
    try {
      const data = await apiJson<{
        application: SaasSchoolApplication;
        submissions: SaasPaymentSubmission[];
      }>('/api/public/school-applications/track', {
        method: 'POST',
        body: JSON.stringify({ applicationNumber: appNo, adminEmail: mail }),
      });
      setTrackedData(data);
      setApplicationNumber(data.application.application_number);
      setApplicantEmailForProof(data.application.admin_email);
    } catch (err) {
      setTrackedData(null);
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const canPayAction =
    trackedData &&
    ['PENDING_PAYMENT', 'ADDITIONAL_INFO_REQUIRED', 'PAYMENT_REJECTED', 'DRAFT', 'SUBMITTED'].includes(
      trackedData.application.status
    );

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="w-full max-w-3xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 my-8 shadow-2xl space-y-5">
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              {settings.platform_name} · Controlled School Onboarding
            </p>
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white mt-0.5">
              {mode === 'onboard'
                ? lang === 'fr'
                  ? 'Inscription Établissement & Vérification Paiement'
                  : 'Register Your School & Verify Subscription'
                : lang === 'fr'
                  ? 'Suivi de Demande d’Inscription'
                  : 'Track School Onboarding Application'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close onboarding modal"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="flex flex-wrap gap-2 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold">
          <button
            type="button"
            onClick={() => {
              setMode('onboard');
              setError('');
            }}
            className={`px-4 py-2 rounded-lg transition-colors ${
              mode === 'onboard'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            1–4. New School Application
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('track');
              setError('');
            }}
            className={`px-4 py-2 rounded-lg transition-colors ${
              mode === 'track'
                ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            5–7. Track Status / Resubmit Proof
          </button>
        </div>

        {error && (
          <div className="p-3.5 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-xs font-medium text-rose-700 dark:text-rose-300">
            {error}
          </div>
        )}
        {notice && (
          <div className="p-3.5 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-xs font-medium text-emerald-700 dark:text-emerald-300">
            {notice}
          </div>
        )}

        {!settings.registration_enabled && mode === 'onboard' ? (
          <div className="p-6 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/50 dark:bg-amber-950/20 text-sm space-y-2">
            <p className="font-bold text-slate-900 dark:text-white">
              New School Registration Temporarily Paused
            </p>
            <p className="text-slate-600 dark:text-slate-300">
              Platform administration is not accepting new school applications at this moment. Please contact{' '}
              <span className="font-mono font-semibold">{settings.support_email}</span> ({settings.support_phone}).
            </p>
          </div>
        ) : mode === 'onboard' ? (
          <>
            {/* Step Progress Indicator */}
            <div className="grid grid-cols-3 gap-2 text-xs font-semibold">
              {[
                [1, 'Step 1 · Select Plan'],
                [2, 'Step 2 · School & Admin Info'],
                [3, 'Step 3–4 · Pay & Upload Proof'],
              ].map(([num, label]) => (
                <button
                  key={num}
                  type="button"
                  disabled={num === 3 && !applicationNumber}
                  onClick={() => setStep(num as 1 | 2 | 3)}
                  className={`py-2 px-3 rounded-lg border text-left transition-colors disabled:opacity-50 ${
                    step === num
                      ? 'border-[#0F2942] bg-[#0F2942] text-white dark:border-amber-500 dark:bg-amber-600'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {step === 1 && (
              <div className="space-y-4">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Choose your subscription tier. Your school workspace activates only after you submit payment proof and our Super Admin confirms receipt.
                </p>
                <div className="grid sm:grid-cols-3 gap-4">
                  {plans.map((p) => {
                    const active = p.id === selectedPlanId;
                    return (
                      <div
                        key={p.id}
                        onClick={() => setSelectedPlanId(p.id)}
                        className={`cursor-pointer rounded-xl border p-4 flex flex-col justify-between transition-all ${
                          active
                            ? 'border-[#0F2942] ring-2 ring-[#0F2942]/20 dark:border-amber-500 dark:ring-amber-500/20 bg-slate-50 dark:bg-slate-950'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display font-bold text-sm text-slate-900 dark:text-white">
                              {lang === 'fr' ? p.name_fr || p.name_en : p.name_en}
                            </span>
                            {p.is_featured === 1 && (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                Popular
                              </span>
                            )}
                          </div>
                          <p className="mt-2 font-mono text-lg font-bold text-[#0F2942] dark:text-amber-400">
                            {formatMoney(p.price, p.currency, lang)}
                            <span className="text-[11px] font-normal text-slate-500"> / {p.duration_days}d</span>
                          </p>
                          <p className="mt-1.5 text-xs text-slate-600 dark:text-slate-400">
                            Up to {p.max_students} students · {p.max_staff} staff
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedPlanId(p.id);
                            setStep(2);
                          }}
                          className={`mt-4 w-full py-2 rounded-lg text-xs font-semibold ${
                            active
                              ? 'bg-[#0F2942] text-white dark:bg-amber-600'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {active ? 'Selected · Continue →' : 'Choose Plan'}
                        </button>
                      </div>
                    );
                  })}
                </div>
                {selectedPlan && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => setStep(2)}
                      className="px-5 py-2.5 rounded-lg bg-[#0F2942] text-white text-sm font-semibold hover:bg-[#163A5C] dark:bg-amber-600"
                    >
                      Continue to School Details →
                    </button>
                  </div>
                )}
              </div>
            )}

            {step === 2 && selectedPlan && (
              <form onSubmit={submitApplication} className="space-y-3 text-sm">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span>
                    Plan: <strong>{selectedPlan.name_en}</strong> ({formatMoney(selectedPlan.price, selectedPlan.currency, lang)} · {selectedPlan.billing_period})
                  </span>
                  <button type="button" onClick={() => setStep(1)} className="text-[#0F2942] dark:text-amber-400 hover:underline font-semibold">
                    Change Plan
                  </button>
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <input
                    required
                    placeholder="Official School Name *"
                    value={appForm.schoolName}
                    onChange={(e) => setAppForm({ ...appForm, schoolName: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <select
                    value={appForm.schoolType}
                    onChange={(e) => setAppForm({ ...appForm, schoolType: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="BILINGUAL_SECONDARY">Bilingual General &amp; Technical Secondary</option>
                    <option value="GENERAL_SECONDARY">General Secondary College / Lycée</option>
                    <option value="TECHNICAL_VOCATIONAL">Technical &amp; Vocational High School</option>
                    <option value="PRIMARY_NURSERY">Primary &amp; Nursery School</option>
                    <option value="HIGHER_INSTITUTE">Higher / Polytechnic Institute</option>
                  </select>
                </div>

                <div className="grid sm:grid-cols-3 gap-3">
                  <input
                    required
                    placeholder="Country (e.g. CM) *"
                    value={appForm.country}
                    onChange={(e) => setAppForm({ ...appForm, country: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    required
                    placeholder="City *"
                    value={appForm.city}
                    onChange={(e) => setAppForm({ ...appForm, city: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    placeholder="Ministry / Reg Number"
                    value={appForm.registrationNumber}
                    onChange={(e) => setAppForm({ ...appForm, registrationNumber: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <input
                    required
                    placeholder="Official School Phone *"
                    value={appForm.schoolPhone}
                    onChange={(e) => setAppForm({ ...appForm, schoolPhone: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    type="email"
                    placeholder="School Official Email"
                    value={appForm.schoolEmail}
                    onChange={(e) => setAppForm({ ...appForm, schoolEmail: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>

                <input
                  placeholder="Campus Physical Address"
                  value={appForm.address}
                  onChange={(e) => setAppForm({ ...appForm, address: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />

                <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-3">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    School Administrator Account Credentials (Activated Upon Payment Verification)
                  </p>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <input
                      required
                      placeholder="Administrator Full Name *"
                      value={appForm.adminFullName}
                      onChange={(e) => setAppForm({ ...appForm, adminFullName: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      required
                      placeholder="Administrator Phone *"
                      value={appForm.adminPhone}
                      onChange={(e) => setAppForm({ ...appForm, adminPhone: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <input
                      required
                      type="email"
                      placeholder="Administrator Login Email *"
                      value={appForm.adminEmail}
                      onChange={(e) => setAppForm({ ...appForm, adminEmail: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      required
                      type="password"
                      minLength={8}
                      placeholder="Administrator Password (min 8 chars) *"
                      value={appForm.password}
                      onChange={(e) => setAppForm({ ...appForm, password: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <label className="block text-xs text-slate-600 dark:text-slate-400">
                    Optional School Authorization / Registration Document (PDF/JPG/PNG)
                    <input
                      type="file"
                      accept=".pdf,.jpg,.jpeg,.png"
                      onChange={(e) => setDocFile(e.target.files?.[0] || null)}
                      className="mt-1 block w-full text-xs"
                    />
                  </label>
                </div>

                <div className="flex justify-between pt-2">
                  <button
                    type="button"
                    onClick={() => setStep(1)}
                    className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
                  >
                    ← Back
                  </button>
                  <button
                    disabled={busy}
                    type="submit"
                    className="px-5 py-2.5 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C] dark:bg-amber-600 disabled:opacity-50"
                  >
                    {busy ? 'Submitting Application...' : 'Submit Application & View Payment Instructions →'}
                  </button>
                </div>
              </form>
            )}

            {step === 3 && (
              <div className="space-y-4">
                <div className="p-4 rounded-xl border border-amber-300 dark:border-amber-700 bg-amber-50/70 dark:bg-amber-950/30 text-xs space-y-1.5">
                  <p className="font-bold text-slate-900 dark:text-white">
                    Application Reference: <span className="font-mono">{applicationNumber}</span>
                  </p>
                  <p className="text-slate-600 dark:text-slate-300">
                    Save this reference number! Transfer{' '}
                    <strong>{selectedPlan ? formatMoney(selectedPlan.price, selectedPlan.currency, lang) : ''}</strong> to one of the active KRR GLOBAL accounts below, then upload your payment proof.
                  </p>
                </div>

                {/* Live Platform Payment Accounts */}
                <div className="grid sm:grid-cols-2 gap-3 text-xs">
                  {settings.mtn_momo_enabled && (
                    <div className="p-4 rounded-xl border border-yellow-300 dark:border-yellow-700 bg-yellow-50/60 dark:bg-yellow-950/20 space-y-1.5">
                      <p className="font-bold text-slate-900 dark:text-white">MTN Mobile Money</p>
                      <p className="text-slate-600 dark:text-slate-300">{settings.mtn_momo_account_name}</p>
                      <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-950 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700">
                        <span className="font-mono font-bold text-sm">{settings.mtn_momo_number}</span>
                        <button
                          type="button"
                          onClick={() => copyValue('mtn', settings.mtn_momo_number)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F2942] dark:text-amber-400"
                        >
                          <Copy className="w-3 h-3" />
                          {copiedKey === 'mtn' ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{settings.mtn_momo_instructions}</p>
                    </div>
                  )}
                  {settings.orange_money_enabled && (
                    <div className="p-4 rounded-xl border border-orange-300 dark:border-orange-700 bg-orange-50/60 dark:bg-orange-950/20 space-y-1.5">
                      <p className="font-bold text-slate-900 dark:text-white">Orange Money</p>
                      <p className="text-slate-600 dark:text-slate-300">{settings.orange_money_account_name}</p>
                      <div className="flex items-center justify-between gap-2 bg-white dark:bg-slate-950 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700">
                        <span className="font-mono font-bold text-sm">{settings.orange_money_number}</span>
                        <button
                          type="button"
                          onClick={() => copyValue('om', settings.orange_money_number)}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#0F2942] dark:text-amber-400"
                        >
                          <Copy className="w-3 h-3" />
                          {copiedKey === 'om' ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <p className="text-slate-600 dark:text-slate-400 leading-relaxed">{settings.orange_money_instructions}</p>
                    </div>
                  )}
                </div>

                <form onSubmit={submitPaymentProof} className="space-y-3 text-sm pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="grid sm:grid-cols-3 gap-3">
                    <select
                      value={proofForm.paymentMethod}
                      onChange={(e) =>
                        setProofForm({ ...proofForm, paymentMethod: e.target.value as 'MTN_MOMO' | 'ORANGE_MONEY' })
                      }
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      {settings.mtn_momo_enabled && <option value="MTN_MOMO">MTN Mobile Money</option>}
                      {settings.orange_money_enabled && <option value="ORANGE_MONEY">Orange Money</option>}
                    </select>
                    <input
                      required
                      type="number"
                      min="1"
                      placeholder="Amount Paid *"
                      value={proofForm.amountSubmitted}
                      onChange={(e) => setProofForm({ ...proofForm, amountSubmitted: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      required
                      type="date"
                      value={proofForm.paymentDate}
                      onChange={(e) => setProofForm({ ...proofForm, paymentDate: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <input
                      required={settings.require_transaction_ref}
                      placeholder="Transaction Reference ID *"
                      value={proofForm.transactionRef}
                      onChange={(e) => setProofForm({ ...proofForm, transactionRef: e.target.value })}
                      className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      required
                      placeholder="Sender MoMo / OM Number *"
                      value={proofForm.senderNumber}
                      onChange={(e) => setProofForm({ ...proofForm, senderNumber: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                  <input
                    placeholder="Additional notes for billing verifier (optional)"
                    value={proofForm.notes}
                    onChange={(e) => setProofForm({ ...proofForm, notes: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 p-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950">
                    <span className="inline-flex items-center gap-1.5 font-semibold">
                      <FileUp className="w-4 h-4" />
                      Upload Payment Screenshot or PDF Receipt {settings.require_proof_upload ? '*' : '(optional)'}
                    </span>
                    <input
                      required={settings.require_proof_upload}
                      type="file"
                      accept=".jpg,.jpeg,.png,.pdf"
                      onChange={(e) => setProofFile(e.target.files?.[0] || null)}
                      className="mt-2 block w-full text-xs"
                    />
                  </label>
                  <button
                    disabled={busy}
                    type="submit"
                    className="w-full py-2.5 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C] dark:bg-amber-600 disabled:opacity-50"
                  >
                    {busy ? 'Uploading Payment Proof...' : 'Submit Payment Proof for Verification'}
                  </button>
                </form>
              </div>
            )}
          </>
        ) : (
          <div className="space-y-4">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                fetchTrackStatus();
              }}
              className="grid sm:grid-cols-3 gap-3 text-sm"
            >
              <input
                required
                placeholder="Application Number (SAAS-2026-...)"
                value={trackAppNumber}
                onChange={(e) => setTrackAppNumber(e.target.value)}
                className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <input
                required
                type="email"
                placeholder="Administrator Email"
                value={trackEmail}
                onChange={(e) => setTrackEmail(e.target.value)}
                className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                disabled={busy}
                type="submit"
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C] dark:bg-amber-600"
              >
                <Search className="w-4 h-4" />
                Check Status
              </button>
            </form>

            {trackedData && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-5 space-y-4 text-xs">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-slate-500">{trackedData.application.application_number}</p>
                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                      {trackedData.application.school_name}
                    </h3>
                    <p className="text-slate-600 dark:text-slate-400">
                      Plan: {trackedData.application.plan_name_en} ({formatMoney(Number(trackedData.application.plan_price || 0), trackedData.application.plan_currency || 'XAF', lang)})
                    </p>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-full font-bold ${
                      trackedData.application.status === 'ACTIVE'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                        : trackedData.application.status === 'PAYMENT_REJECTED'
                          ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                    }`}
                  >
                    {trackedData.application.status.replace(/_/g, ' ')}
                  </span>
                </div>

                {trackedData.application.info_request_message && (
                  <div className="p-3 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200">
                    <strong>Reviewer Request:</strong> {trackedData.application.info_request_message}
                  </div>
                )}
                {trackedData.application.rejection_reason && (
                  <div className="p-3 rounded-lg border border-rose-300 bg-rose-50 dark:bg-rose-950/40 text-rose-900 dark:text-rose-200">
                    <strong>Rejection Reason:</strong> {trackedData.application.rejection_reason}
                  </div>
                )}

                {trackedData.application.status === 'ACTIVE' && (
                  <div className="p-4 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-semibold">
                      <CheckCircle2 className="w-5 h-5" />
                      <span>Your school workspace is ACTIVE! You can now sign in to your dashboard.</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenSignIn(trackedData.application.admin_email)}
                      className="px-4 py-2 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-600"
                    >
                      Sign In Now →
                    </button>
                  </div>
                )}

                {trackedData.submissions.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <p className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                      <ClipboardCheck className="w-4 h-4" />
                      Payment Proof Submissions ({trackedData.submissions.length})
                    </p>
                    {trackedData.submissions.map((s) => (
                      <div
                        key={s.id}
                        className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2"
                      >
                        <div>
                          <p className="font-mono font-bold">
                            {s.submission_ref} · {s.payment_method} · {s.transaction_ref}
                          </p>
                          <p className="text-slate-500">
                            Amount: {formatMoney(s.amount_submitted, s.currency, lang)} · Submitted: {s.created_at}
                          </p>
                          {s.reviewer_notes && <p className="text-slate-600 dark:text-slate-300 mt-1">Note: {s.reviewer_notes}</p>}
                        </div>
                        <span className="font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800">{s.status}</span>
                      </div>
                    ))}
                  </div>
                )}

                {canPayAction && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => {
                        setProofForm((p) => ({
                          ...p,
                          amountSubmitted: String(trackedData.application.plan_price || ''),
                        }));
                        setMode('onboard');
                        setStep(3);
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold dark:bg-amber-600"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      Upload / Resubmit Payment Proof
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
