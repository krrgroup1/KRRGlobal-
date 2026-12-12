import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Code2,
  Eye,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  XCircle,
} from 'lucide-react';
import { apiJson, fetchAuthenticatedBlob } from '../../api';
import { formatMoney, Lang } from '../../i18n';
import type {
  DeveloperAccount,
  DeveloperApiKey,
  DeveloperApiOrder,
  DeveloperApiPlan,
} from '../../types';

interface DeveloperApiAdminPanelProps {
  lang: Lang;
  onNotify: (type: 'success' | 'error', message: string) => void;
}

interface AdminApiOverviewPayload {
  metrics: {
    totalDevelopers: number;
    pendingOrders: number;
    activeKeys: number;
    totalApiCalls: number;
    totalApiRevenue: number;
  };
  plans: DeveloperApiPlan[];
  developers: DeveloperAccount[];
  orders: DeveloperApiOrder[];
  keys: DeveloperApiKey[];
}

const SCOPE_OPTIONS = [
  'usage:read',
  'schools:read',
  'academics:read',
  'fees:read',
  'verify:read',
  'admissions:write',
];

export function DeveloperApiAdminPanel({ lang, onNotify }: DeveloperApiAdminPanelProps) {
  const [data, setData] = useState<AdminApiOverviewPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string>('');
  const [reviewNotes, setReviewNotes] = useState<Record<number, string>>({});
  const [proofPreview, setProofPreview] = useState<{ url: string; mime: string; title: string } | null>(null);

  // Create API Plan form
  const [showNewPlan, setShowNewPlan] = useState(false);
  const [planForm, setPlanForm] = useState({
    code: '',
    name_en: '',
    name_fr: '',
    description_en: '',
    billing_period: 'MONTHLY' as 'MONTHLY' | 'ANNUAL' | 'LIFETIME',
    duration_days: '30',
    price: '25000',
    currency: 'XAF',
    monthly_request_quota: '50000',
    rate_limit_per_minute: '120',
    max_api_keys: '3',
    allowed_scopes: ['usage:read', 'schools:read', 'academics:read', 'verify:read'],
    featuresText: '50,000 requests / month\n120 requests / minute\nUp to 3 active API keys',
    is_featured: false,
  });

  async function loadOverview() {
    setLoading(true);
    try {
      const payload = await apiJson<AdminApiOverviewPayload>('/api/saas/developer-api/overview');
      setData(payload);
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOverview();
  }, []);

  async function handleViewProof(order: DeveloperApiOrder) {
    try {
      const { blobUrl, mimeType } = await fetchAuthenticatedBlob(`/api/saas/developer-api/orders/${order.id}/proof`);
      setProofPreview((prev) => {
        if (prev) URL.revokeObjectURL(prev.url);
        return { url: blobUrl, mime: mimeType, title: `${order.order_number} · ${order.transaction_ref}` };
      });
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function handleReviewOrder(orderId: number, action: 'APPROVE' | 'REJECT') {
    const note = (reviewNotes[orderId] || '').trim();
    if (action === 'REJECT' && !note) {
      onNotify('error', 'Enter a clear rejection reason before rejecting an API payment order.');
      return;
    }
    setBusyId(`order-${orderId}`);
    try {
      await apiJson(`/api/saas/developer-api/orders/${orderId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          action,
          reviewNote: note || (action === 'APPROVE' ? 'Mobile Money payment verified.' : ''),
        }),
      });
      onNotify(
        'success',
        action === 'APPROVE' ? 'Developer API license approved and activated.' : 'Developer API order rejected.'
      );
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setBusyId('');
    }
  }

  async function handleRevokeKey(keyId: number) {
    setBusyId(`key-${keyId}`);
    try {
      await apiJson(`/api/saas/developer-api/keys/${keyId}/revoke`, { method: 'POST' });
      onNotify('success', 'Developer API key revoked.');
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setBusyId('');
    }
  }

  async function handleToggleDevStatus(dev: DeveloperAccount) {
    const next = dev.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
    setBusyId(`dev-${dev.id}`);
    try {
      await apiJson(`/api/saas/developer-api/developers/${dev.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status: next }),
      });
      onNotify('success', `Developer ${dev.email} marked ${next}.`);
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setBusyId('');
    }
  }

  async function handleTogglePlanActive(plan: DeveloperApiPlan) {
    setBusyId(`plan-${plan.id}`);
    try {
      await apiJson(`/api/saas/developer-api/plans/${plan.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_active: !plan.is_active }),
      });
      onNotify('success', `API plan ${plan.code} ${plan.is_active ? 'deactivated' : 'activated'}.`);
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setBusyId('');
    }
  }

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault();
    setBusyId('new-plan');
    try {
      await apiJson('/api/saas/developer-api/plans', {
        method: 'POST',
        body: JSON.stringify({
          code: planForm.code,
          name_en: planForm.name_en,
          name_fr: planForm.name_fr || planForm.name_en,
          description_en: planForm.description_en,
          billing_period: planForm.billing_period,
          duration_days: Number(planForm.duration_days),
          price: Number(planForm.price),
          currency: planForm.currency,
          monthly_request_quota: Number(planForm.monthly_request_quota),
          rate_limit_per_minute: Number(planForm.rate_limit_per_minute),
          max_api_keys: Number(planForm.max_api_keys),
          allowed_scopes: planForm.allowed_scopes,
          features: planForm.featuresText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          is_featured: planForm.is_featured,
          is_active: true,
        }),
      });
      onNotify('success', 'New commercial Developer API plan published.');
      setShowNewPlan(false);
      setPlanForm({ ...planForm, code: '', name_en: '', name_fr: '', description_en: '' });
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setBusyId('');
    }
  }

  if (loading && !data) {
    return (
      <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-500">
        Loading Developer API Marketplace overview...
      </div>
    );
  }

  const metrics = data?.metrics;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <Code2 className="w-5 h-5 text-[#0F2942] dark:text-amber-400" />
            Commercial Developer API Marketplace
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Verify Mobile Money API license purchases, configure commercial API tiers, and govern issued developer keys.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNewPlan((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 text-xs font-semibold"
          >
            <Plus className="w-3.5 h-3.5" />
            New API Plan
          </button>
          <button
            type="button"
            onClick={loadOverview}
            disabled={loading}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Metrics Strip */}
      {metrics && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <span className="text-xs text-slate-500">Developers</span>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums">{metrics.totalDevelopers}</p>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <span className="text-xs text-slate-500">Pending API Orders</span>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-amber-700 dark:text-amber-400">
              {metrics.pendingOrders}
            </p>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <span className="text-xs text-slate-500">Active API Keys</span>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-sky-700 dark:text-sky-400">
              {metrics.activeKeys}
            </p>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
            <span className="text-xs text-slate-500">Total API Requests</span>
            <p className="mt-1 font-mono text-2xl font-bold tabular-nums">
              {Number(metrics.totalApiCalls || 0).toLocaleString()}
            </p>
          </div>
          <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 col-span-2 lg:col-span-1">
            <span className="text-xs text-slate-500">API License Revenue</span>
            <p className="mt-1 font-mono text-xl font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatMoney(metrics.totalApiRevenue, 'XAF', lang)}
            </p>
          </div>
        </div>
      )}

      {/* Proof Preview */}
      {proofPreview && (
        <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between text-xs font-semibold">
            <span>Payment Proof Preview · {proofPreview.title}</span>
            <button
              type="button"
              onClick={() => {
                URL.revokeObjectURL(proofPreview.url);
                setProofPreview(null);
              }}
              className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700"
            >
              Close Preview
            </button>
          </div>
          {proofPreview.mime.includes('pdf') ? (
            <iframe title={proofPreview.title} src={proofPreview.url} className="w-full h-96 rounded border" />
          ) : (
            <img src={proofPreview.url} alt={proofPreview.title} className="max-h-96 rounded border mx-auto" />
          )}
        </div>
      )}

      {/* New Plan Creation Form */}
      {showNewPlan && (
        <form
          onSubmit={handleCreatePlan}
          className="rounded-xl border border-[#0F2942] dark:border-amber-500 bg-white dark:bg-slate-900 p-5 space-y-4 text-xs"
        >
          <h3 className="font-display text-sm font-bold">Publish New Commercial Developer API Tier</h3>
          <div className="grid sm:grid-cols-4 gap-3">
            <input
              required
              placeholder="Code (e.g. DEV_PARTNER)"
              value={planForm.code}
              onChange={(e) => setPlanForm({ ...planForm, code: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
            />
            <input
              required
              placeholder="English Name *"
              value={planForm.name_en}
              onChange={(e) => setPlanForm({ ...planForm, name_en: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              placeholder="French Name"
              value={planForm.name_fr}
              onChange={(e) => setPlanForm({ ...planForm, name_fr: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              value={planForm.billing_period}
              onChange={(e) =>
                setPlanForm({ ...planForm, billing_period: e.target.value as 'MONTHLY' | 'ANNUAL' | 'LIFETIME' })
              }
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="MONTHLY">MONTHLY</option>
              <option value="ANNUAL">ANNUAL</option>
              <option value="LIFETIME">LIFETIME</option>
            </select>
          </div>
          <div className="grid sm:grid-cols-5 gap-3">
            <div>
              <label className="block font-semibold mb-1">Price ({planForm.currency})</label>
              <input
                type="number"
                min={0}
                value={planForm.price}
                onChange={(e) => setPlanForm({ ...planForm, price: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Duration (Days)</label>
              <input
                type="number"
                min={1}
                value={planForm.duration_days}
                onChange={(e) => setPlanForm({ ...planForm, duration_days: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Monthly Quota</label>
              <input
                type="number"
                min={100}
                value={planForm.monthly_request_quota}
                onChange={(e) => setPlanForm({ ...planForm, monthly_request_quota: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Rate / Min</label>
              <input
                type="number"
                min={10}
                value={planForm.rate_limit_per_minute}
                onChange={(e) => setPlanForm({ ...planForm, rate_limit_per_minute: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
            <div>
              <label className="block font-semibold mb-1">Max API Keys</label>
              <input
                type="number"
                min={1}
                value={planForm.max_api_keys}
                onChange={(e) => setPlanForm({ ...planForm, max_api_keys: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono"
              />
            </div>
          </div>

          <input
            placeholder="Short commercial description"
            value={planForm.description_en}
            onChange={(e) => setPlanForm({ ...planForm, description_en: e.target.value })}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />

          <div>
            <label className="block font-semibold mb-1">Allowed API Scopes</label>
            <div className="flex flex-wrap gap-2">
              {SCOPE_OPTIONS.map((sc) => (
                <label
                  key={sc}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 font-mono"
                >
                  <input
                    type="checkbox"
                    checked={planForm.allowed_scopes.includes(sc)}
                    onChange={(e) => {
                      if (e.target.checked)
                        setPlanForm({ ...planForm, allowed_scopes: [...planForm.allowed_scopes, sc] });
                      else
                        setPlanForm({
                          ...planForm,
                          allowed_scopes: planForm.allowed_scopes.filter((x) => x !== sc),
                        });
                    }}
                  />
                  <span>{sc}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between">
            <label className="inline-flex items-center gap-2 font-semibold">
              <input
                type="checkbox"
                checked={planForm.is_featured}
                onChange={(e) => setPlanForm({ ...planForm, is_featured: e.target.checked })}
              />
              Mark as Popular / Featured Plan
            </label>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setShowNewPlan(false)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === 'new-plan'}
                className="px-4 py-1.5 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold"
              >
                {busyId === 'new-plan' ? 'Publishing...' : 'Publish Plan'}
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Purchase Orders Queue */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-sm font-bold">
            Developer API Payment Verification Queue ({data?.orders.length || 0})
          </h3>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
          {!data || data.orders.length === 0 ? (
            <p className="p-4 text-slate-500">No developer API purchase orders submitted yet.</p>
          ) : (
            data.orders.map((ord) => (
              <div key={ord.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-slate-900 dark:text-white">{ord.order_number}</span>
                    <span
                      className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded ${
                        ord.status === 'APPROVED'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                          : ord.status === 'REJECTED'
                            ? 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-900/50 dark:text-amber-300'
                      }`}
                    >
                      {ord.status}
                    </span>
                    <span className="font-semibold">{ord.plan_name}</span>
                    <span className="font-mono font-bold text-[#0F2942] dark:text-amber-400">
                      {formatMoney(ord.amount, ord.currency, lang)}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">
                    Developer: <strong>{ord.developer_name}</strong> ({ord.developer_email})
                    {ord.company_name ? ` · ${ord.company_name}` : ''}
                  </p>
                  <p className="font-mono text-[11px] text-slate-500">
                    {ord.payment_method} · Ref: {ord.transaction_ref} · Sender: {ord.sender_number || '—'} · Date:{' '}
                    {ord.payment_date || '—'}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {ord.proof_stored_filename && (
                    <button
                      type="button"
                      onClick={() => handleViewProof(ord)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                    >
                      <Eye className="w-3.5 h-3.5" />
                      View Proof
                    </button>
                  )}
                  {ord.status === 'PAYMENT_UNDER_REVIEW' && (
                    <>
                      <input
                        placeholder="Verification / rejection note..."
                        value={reviewNotes[ord.id] || ''}
                        onChange={(e) => setReviewNotes({ ...reviewNotes, [ord.id]: e.target.value })}
                        className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-52"
                      />
                      <button
                        type="button"
                        disabled={busyId === `order-${ord.id}`}
                        onClick={() => handleReviewOrder(ord.id, 'APPROVE')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold hover:bg-emerald-600 disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve &amp; Activate
                      </button>
                      <button
                        type="button"
                        disabled={busyId === `order-${ord.id}`}
                        onClick={() => handleReviewOrder(ord.id, 'REJECT')}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold hover:bg-rose-50 dark:hover:bg-rose-950/40 disabled:opacity-50"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Configured Commercial API Plans */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="font-display text-sm font-bold">Configured API Plans ({data?.plans.length || 0})</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="p-3">Plan</th>
                <th className="p-3">Price</th>
                <th className="p-3">Monthly Quota</th>
                <th className="p-3">Rate / Min</th>
                <th className="p-3">Keys</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(data?.plans || []).map((pl) => (
                <tr key={pl.id}>
                  <td className="p-3">
                    <div className="font-semibold">{pl.name_en}</div>
                    <div className="font-mono text-[11px] text-slate-500">{pl.code}</div>
                  </td>
                  <td className="p-3 font-mono font-semibold">
                    {formatMoney(pl.price, pl.currency, lang)} / {pl.billing_period.toLowerCase()}
                  </td>
                  <td className="p-3 font-mono tabular-nums">{pl.monthly_request_quota.toLocaleString()}</td>
                  <td className="p-3 font-mono tabular-nums">{pl.rate_limit_per_minute}/min</td>
                  <td className="p-3 font-mono tabular-nums">{pl.max_api_keys}</td>
                  <td className="p-3">
                    <span
                      className={`font-mono text-[11px] font-bold px-2 py-0.5 rounded ${
                        pl.is_active
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                          : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {pl.is_active ? 'ACTIVE' : 'INACTIVE'}
                    </span>
                  </td>
                  <td className="p-3 text-right">
                    <button
                      type="button"
                      disabled={busyId === `plan-${pl.id}`}
                      onClick={() => handleTogglePlanActive(pl)}
                      className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold"
                    >
                      {pl.is_active ? 'Deactivate' : 'Activate'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Issued API Keys & Registered Developers */}
      <div className="grid lg:grid-cols-2 gap-6">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <KeyRound className="w-4 h-4 text-[#0F2942] dark:text-amber-400" />
            <h3 className="font-display text-sm font-bold">Issued API Keys ({data?.keys.length || 0})</h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-80 overflow-y-auto">
            {!data || data.keys.length === 0 ? (
              <p className="p-4 text-slate-500">No API keys generated yet.</p>
            ) : (
              data.keys.map((k) => (
                <div key={k.id} className="p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold">
                      {k.key_name} <span className="font-mono text-slate-500">({k.key_prefix})</span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {k.developer_email} · {k.plan_name} · {Number(k.total_requests || 0).toLocaleString()} calls
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span
                      className={`font-mono text-[10px] font-bold px-1.5 py-0.5 rounded ${
                        k.status === 'ACTIVE'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/50 dark:text-emerald-300'
                          : 'bg-rose-100 text-rose-800 dark:bg-rose-900/50 dark:text-rose-300'
                      }`}
                    >
                      {k.status}
                    </span>
                    {k.status === 'ACTIVE' && (
                      <button
                        type="button"
                        disabled={busyId === `key-${k.id}`}
                        onClick={() => handleRevokeKey(k.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 font-semibold"
                      >
                        <Trash2 className="w-3 h-3" />
                        Revoke
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#0F2942] dark:text-amber-400" />
            <h3 className="font-display text-sm font-bold">Registered Developers ({data?.developers.length || 0})</h3>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs max-h-80 overflow-y-auto">
            {!data || data.developers.length === 0 ? (
              <p className="p-4 text-slate-500">No developer accounts registered yet.</p>
            ) : (
              data.developers.map((dev) => (
                <div key={dev.id} className="p-3.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="font-semibold">
                      {dev.full_name} {dev.company_name ? `· ${dev.company_name}` : ''}
                    </div>
                    <div className="font-mono text-[11px] text-slate-500">{dev.email}</div>
                    {dev.intended_use_case && (
                      <div className="text-[11px] text-slate-500 mt-0.5">{dev.intended_use_case}</div>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={busyId === `dev-${dev.id}`}
                    onClick={() => handleToggleDevStatus(dev)}
                    className={`px-2.5 py-1 rounded border font-semibold shrink-0 ${
                      dev.status === 'ACTIVE'
                        ? 'border-rose-300 text-rose-700 dark:border-rose-800 dark:text-rose-300'
                        : 'border-emerald-300 text-emerald-700 dark:border-emerald-800 dark:text-emerald-300'
                    }`}
                  >
                    {dev.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
