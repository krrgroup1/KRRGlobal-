import { useEffect, useState } from 'react';
import { Archive, BookOpen, Check, Layers, Plus, Trash2 } from 'lucide-react';
import { apiJson } from '../../api';
import type { AcademicClass, EducationPathway, EducationStream, TechnicalTrade } from '../../types';

interface AcademicStructurePanelProps {
  canEdit: boolean;
  staffList: Array<{ id: number; full_name: string; role: string }>;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onStructureChanged: () => void;
}

export function AcademicStructurePanel({
  canEdit,
  staffList,
  onNotify,
  onStructureChanged,
}: AcademicStructurePanelProps) {
  const [loading, setLoading] = useState(true);
  const [academicYears, setAcademicYears] = useState<Array<{ id: number; name: string; is_current: number }>>([]);
  const [pathways, setPathways] = useState<EducationPathway[]>([]);
  const [trades, setTrades] = useState<TechnicalTrade[]>([]);
  const [streams, setStreams] = useState<EducationStream[]>([]);
  const [classes, setClasses] = useState<AcademicClass[]>([]);
  const [presets, setPresets] = useState<
    Array<{ key: string; systemCode: string; pathwayType: string; nameEn: string; nameFr: string; levelCount: number }>
  >([]);

  const [filterSystem, setFilterSystem] = useState('');
  const [filterPathway, setFilterPathway] = useState('');
  const [busyKey, setBusyKey] = useState('');

  const [pathwayForm, setPathwayForm] = useState({
    systemCode: 'ANGLOPHONE',
    pathwayType: 'TECHNICAL',
    code: '',
    nameEn: '',
    nameFr: '',
  });

  const [classForm, setClassForm] = useState({
    academicYearId: '',
    educationSystem: 'ANGLOPHONE',
    pathwayType: 'GENERAL',
    pathwayId: '',
    tradeId: '',
    streamId: '',
    name: '',
    nameEn: '',
    nameFr: '',
    levelCode: '',
    section: 'General',
    stream: '',
    capacity: '60',
    department: '',
    classTeacherUserId: '',
    examCategory: '',
    nextClassId: '',
    levelOrder: '10',
    minPromotionAverage: '10',
    admissionEligible: true,
  });

  const [editingClass, setEditingClass] = useState<AcademicClass | null>(null);

  async function loadStructure() {
    setLoading(true);
    try {
      const res = await apiJson<{
        academicYears: typeof academicYears;
        pathways: EducationPathway[];
        trades?: TechnicalTrade[];
        streams?: EducationStream[];
        classes: AcademicClass[];
        presets: typeof presets;
      }>('/api/school/academic-structure');
      setAcademicYears(res.academicYears);
      setPathways(res.pathways);
      setTrades(res.trades || []);
      setStreams(res.streams || []);
      setClasses(res.classes);
      setPresets(res.presets);
      if (res.academicYears.length > 0 && !classForm.academicYearId) {
        setClassForm((p) => ({ ...p, academicYearId: String(res.academicYears[0].id) }));
      }
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadStructure();
  }, []);

  async function applyPreset(presetKey: string) {
    setBusyKey(presetKey);
    try {
      const res = await apiJson<{ createdCount: number }>('/api/school/pathways/preset', {
        method: 'POST',
        body: JSON.stringify({
          presetKey,
          academicYearId: classForm.academicYearId ? Number(classForm.academicYearId) : undefined,
        }),
      });
      onNotify('success', `Pathway structure synced (${res.createdCount} new level(s) added without imposing fixed fees).`);
      await loadStructure();
      onStructureChanged();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setBusyKey('');
    }
  }

  async function handleCreatePathway(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiJson('/api/school/pathways', {
        method: 'POST',
        body: JSON.stringify(pathwayForm),
      });
      onNotify('success', 'Custom education pathway created.');
      setPathwayForm({ systemCode: 'ANGLOPHONE', pathwayType: 'TECHNICAL', code: '', nameEn: '', nameFr: '' });
      await loadStructure();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function handleSaveClass(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingClass) {
        await apiJson(`/api/school/classes/${editingClass.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: classForm.name || classForm.nameEn,
            nameEn: classForm.nameEn,
            nameFr: classForm.nameFr,
            levelCode: classForm.levelCode,
            section: classForm.section,
            stream: classForm.stream,
            capacity: Number(classForm.capacity || 60),
            department: classForm.department,
            classTeacherUserId: classForm.classTeacherUserId ? Number(classForm.classTeacherUserId) : null,
            examCategory: classForm.examCategory,
            nextClassId: classForm.nextClassId ? Number(classForm.nextClassId) : null,
            levelOrder: Number(classForm.levelOrder || 1),
            minPromotionAverage: Number(classForm.minPromotionAverage || 10),
            educationSystem: classForm.educationSystem,
            pathwayType: classForm.pathwayType,
            pathwayId: classForm.pathwayId ? Number(classForm.pathwayId) : null,
            tradeId: classForm.tradeId ? Number(classForm.tradeId) : null,
            streamId: classForm.streamId ? Number(classForm.streamId) : null,
            admissionEligible: classForm.admissionEligible,
          }),
        });
        onNotify('success', 'Class configuration updated.');
        setEditingClass(null);
      } else {
        await apiJson('/api/school/classes', {
          method: 'POST',
          body: JSON.stringify({
            ...classForm,
            academicYearId: Number(classForm.academicYearId),
            pathwayId: classForm.pathwayId ? Number(classForm.pathwayId) : undefined,
            tradeId: classForm.tradeId ? Number(classForm.tradeId) : undefined,
            streamId: classForm.streamId ? Number(classForm.streamId) : undefined,
            classTeacherUserId: classForm.classTeacherUserId ? Number(classForm.classTeacherUserId) : undefined,
            nextClassId: classForm.nextClassId ? Number(classForm.nextClassId) : undefined,
          }),
        });
        onNotify('success', 'Academic level created.');
      }
      setClassForm((p) => ({ ...p, name: '', nameEn: '', nameFr: '', levelCode: '', stream: '', department: '', examCategory: '', tradeId: '', streamId: '' }));
      await loadStructure();
      onStructureChanged();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function toggleClassActive(cls: AcademicClass) {
    try {
      await apiJson(`/api/school/classes/${cls.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: cls.is_active === 0 }),
      });
      onNotify('success', cls.is_active === 0 ? `Class "${cls.name}" reactivated.` : `Class "${cls.name}" archived/deactivated safely.`);
      await loadStructure();
      onStructureChanged();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function deleteClass(cls: AcademicClass) {
    try {
      await apiJson(`/api/school/classes/${cls.id}`, { method: 'DELETE' });
      onNotify('success', `Class "${cls.name}" deleted.`);
      await loadStructure();
      onStructureChanged();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  const filteredClasses = classes.filter((c) => {
    if (filterSystem && (c.education_system || 'ANGLOPHONE') !== filterSystem) return false;
    if (filterPathway && (c.pathway_type || 'GENERAL') !== filterPathway) return false;
    return true;
  });

  if (loading) {
    return <div className="h-40 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      {/* Presets Section */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <Layers className="w-4 h-4 text-[#0F2942] dark:text-amber-400" />
              Cameroon Dual-System Education Pathways (Anglophone &amp; Francophone)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Load Technical or General levels (Year 1–7, Première Année–Terminale, Form 1–Upper Sixth, 6ème–Terminale) dynamically into the database without hardcoded fee amounts.
            </p>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
          {presets.map((p) => {
            const exists = pathways.some(
              (pw) => pw.system_code === p.systemCode && pw.pathway_type === p.pathwayType && pw.is_active === 1
            );
            return (
              <div key={p.key} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col justify-between gap-3">
                <div>
                  <span className="font-mono text-[11px] font-semibold text-slate-500">
                    {p.systemCode} · {p.pathwayType} ({p.levelCount} levels)
                  </span>
                  <p className="font-bold text-sm mt-1">{p.nameEn}</p>
                  <p className="text-slate-500 mt-0.5">{p.nameFr}</p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    disabled={busyKey === p.key}
                    onClick={() => applyPreset(p.key)}
                    className="w-full py-2 px-3 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold hover:opacity-95 disabled:opacity-50 inline-flex items-center justify-center gap-1.5"
                  >
                    {exists ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                    {busyKey === p.key ? 'Syncing...' : exists ? 'Sync Missing Levels' : 'Load Pathway Levels'}
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {canEdit && (
          <form onSubmit={handleCreatePathway} className="pt-4 border-t border-slate-200 dark:border-slate-800 grid sm:grid-cols-6 gap-2 text-xs">
            <select
              value={pathwayForm.systemCode}
              onChange={(e) => setPathwayForm({ ...pathwayForm, systemCode: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ANGLOPHONE">Anglophone System</option>
              <option value="FRANCOPHONE">Francophone System</option>
            </select>
            <select
              value={pathwayForm.pathwayType}
              onChange={(e) => setPathwayForm({ ...pathwayForm, pathwayType: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="TECHNICAL">Technical Education</option>
              <option value="GENERAL">General Education</option>
            </select>
            <input
              placeholder="Code (e.g. TECH_BACC)"
              value={pathwayForm.code}
              onChange={(e) => setPathwayForm({ ...pathwayForm, code: e.target.value })}
              className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              required
              placeholder="Custom Pathway Name (EN)"
              value={pathwayForm.nameEn}
              onChange={(e) => setPathwayForm({ ...pathwayForm, nameEn: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              placeholder="Nom du parcours (FR)"
              value={pathwayForm.nameFr}
              onChange={(e) => setPathwayForm({ ...pathwayForm, nameFr: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <button type="submit" className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800">
              + Add Custom Pathway
            </button>
          </form>
        )}
      </div>

      {/* Add or Edit Class */}
      {canEdit && (
        <form
          onSubmit={handleSaveClass}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs"
        >
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-bold flex items-center gap-2">
              <BookOpen className="w-4 h-4" />
              {editingClass ? `Edit Class: ${editingClass.name}` : 'Create / Configure Academic Class or Level'}
            </h3>
            {editingClass && (
              <button
                type="button"
                onClick={() => setEditingClass(null)}
                className="text-xs font-semibold underline text-slate-500"
              >
                Cancel Edit
              </button>
            )}
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <select
              value={classForm.educationSystem}
              onChange={(e) => setClassForm({ ...classForm, educationSystem: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="ANGLOPHONE">Anglophone System</option>
              <option value="FRANCOPHONE">Francophone System</option>
            </select>
            <select
              value={classForm.pathwayType}
              onChange={(e) => setClassForm({ ...classForm, pathwayType: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="GENERAL">General Education</option>
              <option value="TECHNICAL">Technical Education</option>
            </select>
            <select
              value={classForm.pathwayId}
              onChange={(e) => setClassForm({ ...classForm, pathwayId: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">Linked Pathway (optional)</option>
              {pathways.map((pw) => (
                <option key={pw.id} value={pw.id}>
                  {pw.name_en} ({pw.system_code})
                </option>
              ))}
            </select>
            <select
              value={classForm.academicYearId}
              onChange={(e) => setClassForm({ ...classForm, academicYearId: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              {academicYears.map((ay) => (
                <option key={ay.id} value={ay.id}>
                  {ay.name}
                </option>
              ))}
            </select>

            <input
              required
              placeholder="Primary Class Name (e.g. Year 1 / 6ème)"
              value={classForm.name}
              onChange={(e) => setClassForm({ ...classForm, name: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              placeholder="Display Name (English)"
              value={classForm.nameEn}
              onChange={(e) => setClassForm({ ...classForm, nameEn: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              placeholder="Nom d’affichage (Français)"
              value={classForm.nameFr}
              onChange={(e) => setClassForm({ ...classForm, nameFr: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              placeholder="Class Code (e.g. TECH-FR-1A)"
              value={classForm.levelCode}
              onChange={(e) => setClassForm({ ...classForm, levelCode: e.target.value })}
              className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />

            <input
              placeholder="Section / Track (e.g. Industrial, Commercial)"
              value={classForm.section}
              onChange={(e) => setClassForm({ ...classForm, section: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              placeholder="Stream (e.g. Science, Arts, F3, ESF)"
              value={classForm.stream}
              onChange={(e) => setClassForm({ ...classForm, stream: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              placeholder="Department (e.g. Civil Engineering)"
              value={classForm.department}
              onChange={(e) => setClassForm({ ...classForm, department: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <input
              placeholder="Exam Category (e.g. Probatoire, GCE OL)"
              value={classForm.examCategory}
              onChange={(e) => setClassForm({ ...classForm, examCategory: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />

            <input
              type="number"
              placeholder="Class Capacity"
              value={classForm.capacity}
              onChange={(e) => setClassForm({ ...classForm, capacity: e.target.value })}
              className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
            <select
              value={classForm.classTeacherUserId}
              onChange={(e) => setClassForm({ ...classForm, classTeacherUserId: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">Class Master / Teacher (optional)</option>
              {staffList.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.full_name} ({st.role})
                </option>
              ))}
            </select>
            <select
              value={classForm.nextClassId}
              onChange={(e) => setClassForm({ ...classForm, nextClassId: e.target.value })}
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">Next Progression Class (optional)</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.education_system || 'ANGLOPHONE'})
                </option>
              ))}
            </select>
            <select
              value={classForm.tradeId}
              onChange={(e) =>
                setClassForm({
                  ...classForm,
                  tradeId: e.target.value,
                  streamId: e.target.value ? '' : classForm.streamId,
                })
              }
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">Technical Trade (optional)</option>
              {trades
                .filter((tr) => tr.is_active !== 0 && tr.system_code === classForm.educationSystem)
                .map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.code} — {tr.name_en}
                  </option>
                ))}
            </select>
            <select
              value={classForm.streamId}
              onChange={(e) =>
                setClassForm({
                  ...classForm,
                  streamId: e.target.value,
                  tradeId: e.target.value ? '' : classForm.tradeId,
                })
              }
              className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">Stream / Series (optional)</option>
              {streams
                .filter((st) => st.is_active !== 0 && st.system_code === classForm.educationSystem)
                .map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.code} — {st.name_en}
                  </option>
                ))}
            </select>
            <div className="flex items-center gap-3 px-2">
              <label className="flex items-center gap-2 font-medium">
                <input
                  type="checkbox"
                  checked={classForm.admissionEligible}
                  onChange={(e) => setClassForm({ ...classForm, admissionEligible: e.target.checked })}
                />
                Open to New Admissions
              </label>
            </div>
          </div>

          <button type="submit" className="px-5 py-2 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C]">
            {editingClass ? 'Update Class Configuration' : 'Create Class / Level'}
          </button>
        </form>
      )}

      {/* Dynamic Class Registry */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-display text-base font-bold">Configured Academic Classes ({filteredClasses.length})</h3>
          <div className="flex gap-2 text-xs">
            <select
              value={filterSystem}
              onChange={(e) => setFilterSystem(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">All Systems</option>
              <option value="ANGLOPHONE">Anglophone</option>
              <option value="FRANCOPHONE">Francophone</option>
            </select>
            <select
              value={filterPathway}
              onChange={(e) => setFilterPathway(e.target.value)}
              className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            >
              <option value="">All Pathways</option>
              <option value="GENERAL">General</option>
              <option value="TECHNICAL">Technical</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-2 pr-3">Class (EN / FR)</th>
                <th className="py-2 pr-3">System &amp; Pathway</th>
                <th className="py-2 pr-3">Section / Exam</th>
                <th className="py-2 pr-3">Progression →</th>
                <th className="py-2 pr-3 text-right">Students</th>
                <th className="py-2 pr-3">Status</th>
                {canEdit && <th className="py-2 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredClasses.map((c) => (
                <tr key={c.id} className={c.is_active === 0 ? 'opacity-60' : ''}>
                  <td className="py-2.5 pr-3">
                    <span className="font-semibold">{c.name}</span>
                    {c.level_code && <span className="ml-1.5 font-mono text-[11px] text-slate-500">({c.level_code})</span>}
                    {c.name_fr && c.name_fr !== c.name && (
                      <p className="text-[11px] text-slate-500">FR: {c.name_fr}</p>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 font-mono">
                    {c.education_system || 'ANGLOPHONE'} · {c.pathway_type || 'GENERAL'}
                    {c.trade_code ? ` · ${c.trade_code}` : ''}
                    {c.stream_code ? ` · ${c.stream_code}` : ''}
                  </td>
                  <td className="py-2.5 pr-3">
                    {c.section}
                    {c.stream ? ` / ${c.stream}` : ''}
                    {c.exam_category ? ` · ${c.exam_category}` : ''}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400">{c.next_class_name || 'Terminal / None'}</td>
                  <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                    {c.student_count ?? 0} / {c.capacity ?? 60}
                  </td>
                  <td className="py-2.5 pr-3 font-semibold">{c.is_active === 0 ? 'ARCHIVED' : 'ACTIVE'}</td>
                  {canEdit && (
                    <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingClass(c);
                          setClassForm({
                            academicYearId: String(c.academic_year_id),
                            educationSystem: c.education_system || 'ANGLOPHONE',
                            pathwayType: c.pathway_type || 'GENERAL',
                            pathwayId: c.pathway_id ? String(c.pathway_id) : '',
                            tradeId: c.trade_id ? String(c.trade_id) : '',
                            streamId: c.stream_id ? String(c.stream_id) : '',
                            name: c.name,
                            nameEn: c.name_en || c.name,
                            nameFr: c.name_fr || c.name,
                            levelCode: c.level_code || '',
                            section: c.section,
                            stream: c.stream || '',
                            capacity: String(c.capacity ?? 60),
                            department: c.department || '',
                            classTeacherUserId: c.class_teacher_user_id ? String(c.class_teacher_user_id) : '',
                            examCategory: c.exam_category || '',
                            nextClassId: c.next_class_id ? String(c.next_class_id) : '',
                            levelOrder: String(c.level_order),
                            minPromotionAverage: String(c.min_promotion_average),
                            admissionEligible: c.admission_eligible !== 0,
                          });
                        }}
                        className="underline font-semibold text-[#0F2942] dark:text-amber-400"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => toggleClassActive(c)}
                        className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400 underline"
                      >
                        <Archive className="w-3 h-3" />
                        {c.is_active === 0 ? 'Restore' : 'Archive'}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteClass(c)}
                        className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 underline"
                      >
                        <Trash2 className="w-3 h-3" />
                        Delete
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
