import { useEffect, useState } from 'react';
import { CalendarClock, Download, FileSpreadsheet, Percent, Plus, Scale, Trash2 } from 'lucide-react';
import { apiJson, fetchAuthenticatedBlob } from '../../api';
import { formatMoney, Lang } from '../../i18n';
import type {
  AcademicClass,
  EducationStream,
  FeeAdjustment,
  FeeDiscount,
  FeeStructure,
  InstallmentPolicy,
  Student,
  StudentInvoice,
  TechnicalTrade,
} from '../../types';

interface FeeManagementPanelProps {
  currency: string;
  lang: Lang;
  academicYears: Array<{ id: number; name: string }>;
  classes: AcademicClass[];
  trades?: TechnicalTrade[];
  streams?: EducationStream[];
  feeStructures: FeeStructure[];
  students: Student[];
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onRefresh: () => void;
}

const FEE_CATEGORIES = [
  'REGISTRATION',
  'RE_REGISTRATION',
  'ADMISSION_APPLICATION',
  'LATE_REGISTRATION',
  'TUITION',
  'EXAMINATION',
  'PRACTICAL_WORKSHOP',
  'LABORATORY',
  'DEVELOPMENT',
  'LIBRARY',
  'ICT_COMPUTER',
  'SPORTS',
  'UNIFORM',
  'TEXTBOOKS',
  'TRANSPORT',
  'BOARDING',
  'OTHER',
];

export function FeeManagementPanel({
  currency,
  lang,
  academicYears,
  classes,
  trades = [],
  streams = [],
  feeStructures,
  students,
  onNotify,
  onRefresh,
}: FeeManagementPanelProps) {
  const [policies, setPolicies] = useState<InstallmentPolicy[]>([]);
  const [discounts, setDiscounts] = useState<FeeDiscount[]>([]);
  const [adjustments, setAdjustments] = useState<FeeAdjustment[]>([]);
  const [invoices, setInvoices] = useState<StudentInvoice[]>([]);
  const [schedules, setSchedules] = useState<Array<Record<string, unknown>>>([]);

  const [feeForm, setFeeForm] = useState({
    academicYearId: '',
    category: 'TUITION',
    title: '',
    description: '',
    amount: '',
    dueDate: new Date(Date.now() + 90 * 86400_000).toISOString().slice(0, 10),
    classIds: [] as number[],
    educationSystem: '',
    pathwayType: '',
    tradeId: '',
    streamId: '',
    studentCategory: 'ALL',
    isMandatory: true,
    effectiveStartDate: '',
    expiryDate: '',
  });
  const [editingFee, setEditingFee] = useState<FeeStructure | null>(null);

  const [polForm, setPolForm] = useState({
    academicYearId: '',
    classId: '',
    name: '',
    numInstallments: '3',
    minInitialPaymentPct: '30',
    firstInstallmentAmount: '',
    minInstallmentAmount: '15000',
    graceDays: '5',
    registrationPaidSeparately: false,
    admissionConditionalOnPayment: false,
    allowPartialPayments: true,
  });

  const [discountForm, setDiscountForm] = useState({
    name: '',
    discountType: 'SIBLING',
    valueType: 'PERCENTAGE',
    valueAmount: '',
    appliesToCategory: 'TUITION',
    description: '',
  });

  const [adjForm, setAdjForm] = useState({
    studentId: '',
    invoiceId: '',
    adjustmentType: 'DISCOUNT',
    amountDelta: '',
    reason: '',
    effectiveDate: new Date().toISOString().slice(0, 10),
  });

  const [scheduleTitle, setScheduleTitle] = useState('Official Academic Fee Schedule');

  async function loadFinanceConfig() {
    try {
      const [polRes, discRes, adjRes, invRes, schRes] = await Promise.all([
        apiJson<{ policies: InstallmentPolicy[] }>('/api/installments/policies'),
        apiJson<{ discounts: FeeDiscount[] }>('/api/school/discounts'),
        apiJson<{ adjustments: FeeAdjustment[] }>('/api/school/fee-adjustments'),
        apiJson<{ invoices: StudentInvoice[] }>('/api/invoices'),
        apiJson<{ schedules: Array<Record<string, unknown>> }>('/api/school/fee-schedules'),
      ]);
      setPolicies(polRes.policies);
      setDiscounts(discRes.discounts);
      setAdjustments(adjRes.adjustments);
      setInvoices(invRes.invoices);
      setSchedules(schRes.schedules);
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  useEffect(() => {
    loadFinanceConfig();
  }, []);

  useEffect(() => {
    if (academicYears.length > 0 && !feeForm.academicYearId) {
      const yId = String(academicYears[0].id);
      setFeeForm((p) => ({ ...p, academicYearId: yId }));
      setPolForm((p) => ({ ...p, academicYearId: yId }));
    }
  }, [academicYears]);

  async function saveFee(e: React.FormEvent) {
    e.preventDefault();
    try {
      const payload = {
        ...feeForm,
        academicYearId: Number(feeForm.academicYearId),
        amount: Number(feeForm.amount),
        classId: feeForm.classIds.length === 1 ? feeForm.classIds[0] : null,
        tradeId: feeForm.tradeId ? Number(feeForm.tradeId) : null,
        streamId: feeForm.streamId ? Number(feeForm.streamId) : null,
      };
      if (editingFee) {
        await apiJson(`/api/school/fee-structures/${editingFee.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onNotify('success', 'Fee updated for future enrollments (existing student snapshots preserved).');
        setEditingFee(null);
      } else {
        await apiJson('/api/school/fee-structures', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotify('success', 'Fee rule created.');
      }
      setFeeForm((p) => ({ ...p, title: '', description: '', amount: '', classIds: [], tradeId: '', streamId: '' }));
      onRefresh();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function deleteOrArchiveFee(id: number) {
    try {
      const res = await apiJson<{ archived?: boolean }>(`/api/school/fee-structures/${id}`, { method: 'DELETE' });
      onNotify('success', res.archived ? 'Fee archived cleanly (referenced by existing student snapshots).' : 'Fee deleted.');
      onRefresh();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function saveInstallmentPolicy(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiJson('/api/installments/policies', {
        method: 'POST',
        body: JSON.stringify({
          ...polForm,
          academicYearId: Number(polForm.academicYearId),
          classId: polForm.classId ? Number(polForm.classId) : null,
          numInstallments: Number(polForm.numInstallments),
          minInitialPaymentPct: Number(polForm.minInitialPaymentPct),
          firstInstallmentAmount: polForm.firstInstallmentAmount ? Number(polForm.firstInstallmentAmount) : undefined,
          minInstallmentAmount: Number(polForm.minInstallmentAmount),
          graceDays: Number(polForm.graceDays),
        }),
      });
      onNotify('success', 'Installment arrangement saved.');
      setPolForm((p) => ({ ...p, name: '', firstInstallmentAmount: '' }));
      await loadFinanceConfig();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function createDiscount(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiJson('/api/school/discounts', {
        method: 'POST',
        body: JSON.stringify({ ...discountForm, valueAmount: Number(discountForm.valueAmount) }),
      });
      onNotify('success', 'Discount template created.');
      setDiscountForm((p) => ({ ...p, name: '', valueAmount: '', description: '' }));
      await loadFinanceConfig();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function applyAdjustment(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiJson('/api/school/fee-adjustments', {
        method: 'POST',
        body: JSON.stringify({
          ...adjForm,
          studentId: Number(adjForm.studentId),
          invoiceId: Number(adjForm.invoiceId),
          amountDelta: Number(adjForm.amountDelta),
        }),
      });
      onNotify('success', 'Authorized student fee adjustment applied and logged.');
      setAdjForm((p) => ({ ...p, amountDelta: '', reason: '' }));
      await loadFinanceConfig();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function publishSchedule(publishNow: boolean) {
    if (!feeForm.academicYearId) return;
    try {
      const res = await apiJson<{ version: number; status: string }>('/api/school/fee-schedules', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: Number(feeForm.academicYearId),
          title: scheduleTitle,
          publishNow,
        }),
      });
      onNotify('success', `Fee schedule v${res.version} saved (${res.status}).`);
      await loadFinanceConfig();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function exportSchedule(format: 'pdf' | 'csv') {
    try {
      const { blobUrl } = await fetchAuthenticatedBlob(`/api/school/fee-schedules/export?format=${format}`);
      window.open(blobUrl, '_blank', 'noopener');
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  const studentInvoices = invoices.filter((i) => String(i.student_id) === adjForm.studentId);

  return (
    <div className="space-y-8">
      {/* 1. Fee Structures */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold">
              Admin-Configurable School Fees (No Fixed Universal Amounts)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Scope charges by single class, multiple classes, pathway/system, and student category. Editing fees only impacts future enrollments—historical student fee snapshots remain untouched.
            </p>
          </div>
          <div className="flex gap-2 text-xs">
            <button
              type="button"
              onClick={() => exportSchedule('pdf')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Download className="w-3.5 h-3.5" />
              Export Fee PDF
            </button>
            <button
              type="button"
              onClick={() => exportSchedule('csv')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>
        </div>

        <form onSubmit={saveFee} className="space-y-3 text-xs border-b border-slate-200 dark:border-slate-800 pb-5">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <select
              value={feeForm.academicYearId}
              onChange={(e) => setFeeForm({ ...feeForm, academicYearId: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {academicYears.map((ay) => (
                <option key={ay.id} value={ay.id}>
                  {ay.name}
                </option>
              ))}
            </select>
            <select
              value={feeForm.category}
              onChange={(e) => setFeeForm({ ...feeForm, category: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {FEE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
            <input
              required
              placeholder="Fee Title (e.g. Form 1 Practical Workshop)"
              value={feeForm.title}
              onChange={(e) => setFeeForm({ ...feeForm, title: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              required
              type="number"
              min="0"
              step="any"
              placeholder={`Amount (${currency})`}
              value={feeForm.amount}
              onChange={(e) => setFeeForm({ ...feeForm, amount: e.target.value })}
              className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />

            <select
              value={feeForm.educationSystem}
              onChange={(e) => setFeeForm({ ...feeForm, educationSystem: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">All Systems</option>
              <option value="ANGLOPHONE">Anglophone System</option>
              <option value="FRANCOPHONE">Francophone System</option>
            </select>
            <select
              value={feeForm.pathwayType}
              onChange={(e) => setFeeForm({ ...feeForm, pathwayType: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">All Pathways</option>
              <option value="GENERAL">General Education</option>
              <option value="TECHNICAL">Technical Education</option>
            </select>
            <select
              value={feeForm.studentCategory}
              onChange={(e) => setFeeForm({ ...feeForm, studentCategory: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ALL">All Student Categories</option>
              <option value="NEW">New Admissions</option>
              <option value="RETURNING">Returning Students</option>
              <option value="DAY">Day Students</option>
              <option value="BOARDER">Boarders</option>
              <option value="SCHOLARSHIP">Scholarship Holders</option>
              <option value="EXTERNAL">External Candidates</option>
            </select>
            <input
              required
              type="date"
              value={feeForm.dueDate}
              onChange={(e) => setFeeForm({ ...feeForm, dueDate: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              value={feeForm.tradeId}
              onChange={(e) => setFeeForm({ ...feeForm, tradeId: e.target.value, streamId: e.target.value ? '' : feeForm.streamId })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">All Trades (or Target Trade)</option>
              {trades
                .filter((tr) => tr.is_active !== 0)
                .map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    Trade: [{tr.code}] {tr.name_en} ({tr.system_code})
                  </option>
                ))}
            </select>
            <select
              value={feeForm.streamId}
              onChange={(e) => setFeeForm({ ...feeForm, streamId: e.target.value, tradeId: e.target.value ? '' : feeForm.tradeId })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">All Streams / Series (or Target Stream)</option>
              {streams
                .filter((st) => st.is_active !== 0)
                .map((st) => (
                  <option key={st.id} value={st.id}>
                    Stream: [{st.code}] {st.name_en} ({st.system_code})
                  </option>
                ))}
            </select>
          </div>

          <div className="grid sm:grid-cols-3 gap-3 items-center">
            <div>
              <span className="block text-[11px] font-semibold text-slate-500 mb-1">
                Target Specific Class(es) — leave unchecked for system/school-wide
              </span>
              <div className="max-h-24 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg p-2 flex flex-wrap gap-2">
                {classes.map((c) => {
                  const checked = feeForm.classIds.includes(c.id);
                  return (
                    <label key={c.id} className="inline-flex items-center gap-1 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setFeeForm((p) => ({
                            ...p,
                            classIds: e.target.checked
                              ? [...p.classIds, c.id]
                              : p.classIds.filter((id) => id !== c.id),
                          }))
                        }
                      />
                      <span>{c.name}</span>
                    </label>
                  );
                })}
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <span className="block text-[11px] text-slate-500 mb-1">Effective From</span>
                <input
                  type="date"
                  value={feeForm.effectiveStartDate}
                  onChange={(e) => setFeeForm({ ...feeForm, effectiveStartDate: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
              <div>
                <span className="block text-[11px] text-slate-500 mb-1">Expires On</span>
                <input
                  type="date"
                  value={feeForm.expiryDate}
                  onChange={(e) => setFeeForm({ ...feeForm, expiryDate: e.target.value })}
                  className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={feeForm.isMandatory}
                  onChange={(e) => setFeeForm({ ...feeForm, isMandatory: e.target.checked })}
                />
                Mandatory Charge
              </label>
              <div className="flex gap-2">
                {editingFee && (
                  <button
                    type="button"
                    onClick={() => setEditingFee(null)}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                  >
                    Cancel
                  </button>
                )}
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold">
                  {editingFee ? 'Update Future Fee' : '+ Save Fee Rule'}
                </button>
              </div>
            </div>
          </div>
        </form>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-2 pr-3">Fee Title</th>
                <th className="py-2 pr-3">Category</th>
                <th className="py-2 pr-3">Target Scope</th>
                <th className="py-2 pr-3">Student Type</th>
                <th className="py-2 pr-3 text-right">Amount</th>
                <th className="py-2 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {feeStructures.map((f) => (
                <tr key={f.id} className={f.is_active === 0 ? 'opacity-50' : ''}>
                  <td className="py-2 pr-3">
                    <span className="font-semibold">{f.title}</span>
                    {!f.is_mandatory && <span className="ml-1.5 text-[11px] text-slate-500">(Optional)</span>}
                  </td>
                  <td className="py-2 pr-3 font-mono">{f.category}</td>
                  <td className="py-2 pr-3">
                    {f.class_name ||
                      (f.class_ids_json && f.class_ids_json !== '[]' ? `Classes ${f.class_ids_json}` : 'All Classes')}
                    {f.education_system ? ` · ${f.education_system}` : ''}
                    {f.pathway_type ? ` · ${f.pathway_type}` : ''}
                    {f.trade_name_en ? ` · Trade: ${f.trade_name_en}` : ''}
                    {f.stream_name_en ? ` · Stream: ${f.stream_name_en}` : ''}
                  </td>
                  <td className="py-2 pr-3 font-mono">{f.student_category || 'ALL'}</td>
                  <td className="py-2 pr-3 text-right font-mono tabular-nums font-bold">
                    {formatMoney(f.amount, f.currency || currency, lang)}
                  </td>
                  <td className="py-2 text-right whitespace-nowrap space-x-2">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingFee(f);
                        let parsedIds: number[] = [];
                        try {
                          parsedIds = JSON.parse(f.class_ids_json || '[]');
                        } catch {
                          parsedIds = [];
                        }
                        if (parsedIds.length === 0 && f.class_id) parsedIds = [f.class_id];
                        setFeeForm({
                          academicYearId: String(f.academic_year_id),
                          category: f.category,
                          title: f.title,
                          description: f.description || '',
                          amount: String(f.amount),
                          dueDate: f.due_date,
                          classIds: parsedIds,
                          educationSystem: f.education_system || '',
                          pathwayType: f.pathway_type || '',
                          tradeId: f.trade_id ? String(f.trade_id) : '',
                          streamId: f.stream_id ? String(f.stream_id) : '',
                          studentCategory: f.student_category || 'ALL',
                          isMandatory: Boolean(f.is_mandatory),
                          effectiveStartDate: f.effective_start_date || '',
                          expiryDate: f.expiry_date || '',
                        });
                      }}
                      className="underline font-semibold text-[#0F2942] dark:text-amber-400"
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      onClick={() => deleteOrArchiveFee(f.id)}
                      className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 underline"
                    >
                      <Trash2 className="w-3 h-3" />
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Fee Schedule Publishing */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={scheduleTitle}
              onChange={(e) => setScheduleTitle(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 w-64"
            />
            <button
              type="button"
              onClick={() => publishSchedule(false)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
            >
              Save Schedule Draft
            </button>
            <button
              type="button"
              onClick={() => publishSchedule(true)}
              className="px-3.5 py-1.5 rounded-lg bg-emerald-700 text-white font-semibold"
            >
              Publish Schedule to Public Fees Page
            </button>
          </div>
          {schedules.length > 0 && (
            <span className="font-mono text-slate-500">
              Latest: v{String(schedules[0].version)} ({String(schedules[0].status)})
            </span>
          )}
        </div>
      </div>

      {/* 2. Class-Specific Installment Policies */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs">
        <h2 className="font-display text-base font-bold flex items-center gap-2">
          <CalendarClock className="w-4 h-4" />
          Class-Specific &amp; School-Wide Installment Plans
        </h2>
        <form onSubmit={saveInstallmentPolicy} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <input
            required
            placeholder="Plan Name (e.g. Form 1 3-Tranche Plan)"
            value={polForm.name}
            onChange={(e) => setPolForm({ ...polForm, name: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <select
            value={polForm.classId}
            onChange={(e) => setPolForm({ ...polForm, classId: e.target.value })}
            className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          >
            <option value="">All Classes (School-Wide)</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                Class-Specific: {c.name}
              </option>
            ))}
          </select>
          <input
            type="number"
            min="2"
            max="12"
            placeholder="Number of Tranches"
            value={polForm.numInstallments}
            onChange={(e) => setPolForm({ ...polForm, numInstallments: e.target.value })}
            className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <input
            type="number"
            min="1"
            max="100"
            placeholder="Initial Tranche %"
            value={polForm.minInitialPaymentPct}
            onChange={(e) => setPolForm({ ...polForm, minInitialPaymentPct: e.target.value })}
            className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <input
            type="number"
            placeholder={`Fixed 1st Tranche (${currency}, optional)`}
            value={polForm.firstInstallmentAmount}
            onChange={(e) => setPolForm({ ...polForm, firstInstallmentAmount: e.target.value })}
            className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={polForm.registrationPaidSeparately}
              onChange={(e) => setPolForm({ ...polForm, registrationPaidSeparately: e.target.checked })}
            />
            Registration Paid Separately
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={polForm.admissionConditionalOnPayment}
              onChange={(e) => setPolForm({ ...polForm, admissionConditionalOnPayment: e.target.checked })}
            />
            Conditional on 1st Payment
          </label>
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold">
            + Create Installment Plan
          </button>
        </form>
        {policies.length > 0 && (
          <div className="divide-y divide-slate-100 dark:divide-slate-800 pt-2">
            {policies.map((pol) => (
              <div key={pol.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{pol.name}</strong> · Scope: {pol.class_name || 'All Classes'} · {pol.num_installments} tranches · Min initial{' '}
                  {pol.first_installment_amount
                    ? `${pol.first_installment_amount.toLocaleString()} ${currency}`
                    : `${pol.min_initial_payment_pct}%`}
                </span>
                <span className="font-mono text-slate-500">Grace: {pol.grace_days}d</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 3. Discounts & Explicit Student Adjustments */}
      <div className="grid lg:grid-cols-2 gap-6 text-xs">
        <form
          onSubmit={createDiscount}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3"
        >
          <h3 className="font-display text-sm font-bold flex items-center gap-2">
            <Percent className="w-4 h-4" />
            Discounts, Scholarships &amp; Exemption Rules
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <input
              required
              placeholder="Discount Name (e.g. Sibling 15%)"
              value={discountForm.name}
              onChange={(e) => setDiscountForm({ ...discountForm, name: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              value={discountForm.discountType}
              onChange={(e) => setDiscountForm({ ...discountForm, discountType: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="SIBLING">Sibling Discount</option>
              <option value="SCHOLARSHIP">Scholarship</option>
              <option value="STAFF_CHILD">Staff Child Discount</option>
              <option value="EXEMPTION">Exemption / Waiver</option>
              <option value="SPECIAL_ARRANGEMENT">Special Arrangement</option>
            </select>
            <select
              value={discountForm.valueType}
              onChange={(e) => setDiscountForm({ ...discountForm, valueType: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="PERCENTAGE">Percentage (%)</option>
              <option value="FIXED">Fixed Amount ({currency})</option>
            </select>
            <input
              required
              type="number"
              min="0"
              placeholder="Value"
              value={discountForm.valueAmount}
              onChange={(e) => setDiscountForm({ ...discountForm, valueAmount: e.target.value })}
              className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold inline-flex items-center gap-1.5">
            <Plus className="w-3.5 h-3.5" />
            Save Discount Rule
          </button>
          {discounts.length > 0 && (
            <div className="pt-2 space-y-1 text-slate-600 dark:text-slate-400">
              {discounts.map((d) => (
                <p key={d.id}>
                  <strong>{d.name}</strong> ({d.discount_type}): {d.value_amount}
                  {d.value_type === 'PERCENTAGE' ? '%' : ` ${currency}`}
                </p>
              ))}
            </div>
          )}
        </form>

        <form
          onSubmit={applyAdjustment}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3"
        >
          <h3 className="font-display text-sm font-bold flex items-center gap-2">
            <Scale className="w-4 h-4" />
            Authorized Student Fee Adjustment (Audited)
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <select
              required
              value={adjForm.studentId}
              onChange={(e) => setAdjForm({ ...adjForm, studentId: e.target.value, invoiceId: '' })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">Select Student</option>
              {students.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.full_name} ({st.student_reg_no})
                </option>
              ))}
            </select>
            <select
              required
              value={adjForm.invoiceId}
              onChange={(e) => setAdjForm({ ...adjForm, invoiceId: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">Select Invoice</option>
              {studentInvoices.map((inv) => (
                <option key={inv.id} value={inv.id}>
                  {inv.invoice_number} — {inv.title} ({inv.total_amount} {currency})
                </option>
              ))}
            </select>
            <select
              value={adjForm.adjustmentType}
              onChange={(e) => setAdjForm({ ...adjForm, adjustmentType: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="DISCOUNT">Discount (-)</option>
              <option value="EXEMPTION">Exemption (-)</option>
              <option value="WAIVER">Waiver (-)</option>
              <option value="CORRECTION">Correction (-)</option>
              <option value="SURCHARGE">Authorized Surcharge (+)</option>
            </select>
            <input
              required
              type="number"
              min="1"
              placeholder={`Amount (${currency})`}
              value={adjForm.amountDelta}
              onChange={(e) => setAdjForm({ ...adjForm, amountDelta: e.target.value })}
              className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <input
            required
            placeholder="Mandatory Written Justification / Authority Reference *"
            value={adjForm.reason}
            onChange={(e) => setAdjForm({ ...adjForm, reason: e.target.value })}
            className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
          />
          <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold">
            Apply Audited Adjustment
          </button>
          {adjustments.length > 0 && (
            <div className="pt-2 space-y-1 text-slate-600 dark:text-slate-400 max-h-28 overflow-y-auto">
              {adjustments.slice(0, 6).map((a) => (
                <p key={a.id}>
                  <strong>{a.student_name}</strong> ({a.adjustment_type}): {a.amount_delta} {currency} — “{a.reason}”
                </p>
              ))}
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
