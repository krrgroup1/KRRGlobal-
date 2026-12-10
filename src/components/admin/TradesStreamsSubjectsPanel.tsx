import { useEffect, useState } from 'react';
import {
  Archive,
  BookOpen,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  GitBranch,
  Layers,
  Plus,
  Sparkles,
  Trash2,
  Users,
  Wrench,
} from 'lucide-react';
import { apiJson, fetchAuthenticatedBlob } from '../../api';
import type {
  AcademicClass,
  AcademicSubject,
  CurriculumAssignment,
  CurriculumVersion,
  EducationStream,
  ElectiveGroup,
  TeacherSubjectAssignment,
  TechnicalTrade,
} from '../../types';

interface TradesStreamsSubjectsPanelProps {
  canEdit: boolean;
  classes: AcademicClass[];
  staffList: Array<{ id: number; full_name: string; role: string }>;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onUpdated: () => void;
}

type SubView = 'trades' | 'streams' | 'subjects' | 'assignments' | 'versions_teachers';

export function TradesStreamsSubjectsPanel({
  canEdit,
  classes,
  staffList,
  onNotify,
  onUpdated,
}: TradesStreamsSubjectsPanelProps) {
  const [view, setView] = useState<SubView>('trades');
  const [loading, setLoading] = useState(true);

  const [academicYears, setAcademicYears] = useState<Array<{ id: number; name: string; is_current: number }>>([]);
  const [trades, setTrades] = useState<TechnicalTrade[]>([]);
  const [streams, setStreams] = useState<EducationStream[]>([]);
  const [subjects, setSubjects] = useState<AcademicSubject[]>([]);
  const [electiveGroups, setElectiveGroups] = useState<ElectiveGroup[]>([]);
  const [versions, setVersions] = useState<CurriculumVersion[]>([]);
  const [assignments, setAssignments] = useState<CurriculumAssignment[]>([]);
  const [teacherAssignments, setTeacherAssignments] = useState<TeacherSubjectAssignment[]>([]);

  // Filters & Preview
  const [systemFilter, setSystemFilter] = useState('');
  const [previewScope, setPreviewScope] = useState({
    academicYearId: '',
    educationSystem: 'ANGLOPHONE',
    pathwayType: 'TECHNICAL',
    tradeId: '',
    streamId: '',
    classId: '',
  });
  const [previewResult, setPreviewResult] = useState<{
    subjects: Array<Record<string, unknown>>;
    compulsoryCount: number;
    electiveCount: number;
    totalCoefficient: number;
  } | null>(null);

  // Forms
  const [editingTrade, setEditingTrade] = useState<TechnicalTrade | null>(null);
  const [tradeForm, setTradeForm] = useState({
    systemCode: 'ANGLOPHONE',
    code: '',
    nameEn: '',
    nameFr: '',
    descriptionEn: '',
    practicalFocus: '',
    examBoard: '',
  });

  const [editingStream, setEditingStream] = useState<EducationStream | null>(null);
  const [streamForm, setStreamForm] = useState({
    systemCode: 'ANGLOPHONE',
    pathwayType: 'GENERAL',
    streamCategory: 'STREAM',
    code: '',
    nameEn: '',
    nameFr: '',
    descriptionEn: '',
    minElectives: '0',
    maxElectives: '3',
  });

  const [editingSubject, setEditingSubject] = useState<AcademicSubject | null>(null);
  const [subjectForm, setSubjectForm] = useState({
    nameEn: '',
    nameFr: '',
    code: '',
    subjectType: 'CORE',
    department: '',
    coefficient: '2',
    defaultHasPractical: false,
  });

  const [groupForm, setGroupForm] = useState({
    academicYearId: '',
    educationSystem: 'ANGLOPHONE',
    tradeId: '',
    streamId: '',
    nameEn: '',
    nameFr: '',
    minSelect: '0',
    maxSelect: '2',
  });

  const [assignForm, setAssignForm] = useState({
    academicYearId: '',
    curriculumVersionId: '',
    educationSystem: 'ANGLOPHONE',
    pathwayType: 'TECHNICAL',
    tradeId: '',
    streamId: '',
    classId: '',
    subjectId: '',
    isCompulsory: true,
    electiveGroupId: '',
    prerequisiteSubjectId: '',
    coefficient: '3',
    creditHours: '3',
    caWeightPct: '30',
    practicalWeightPct: '20',
    examWeightPct: '50',
    hasPractical: true,
    examFormat: 'WRITTEN_AND_PRACTICAL',
  });

  const [versionForm, setVersionForm] = useState({
    academicYearId: '',
    title: 'Annual Curriculum Baseline',
    notes: '',
    copyFromYearId: '',
    copyFromVersionId: '',
    publishNow: true,
  });

  const [teacherForm, setTeacherForm] = useState({
    teacherUserId: '',
    academicYearId: '',
    classId: '',
    tradeId: '',
    streamId: '',
    subjectId: '',
  });

  async function loadOverview() {
    setLoading(true);
    try {
      const res = await apiJson<{
        academicYears: typeof academicYears;
        trades: TechnicalTrade[];
        streams: EducationStream[];
        subjects: AcademicSubject[];
        electiveGroups: ElectiveGroup[];
        curriculumVersions: CurriculumVersion[];
        assignments: CurriculumAssignment[];
        teacherAssignments: TeacherSubjectAssignment[];
      }>('/api/school/curriculum/overview');

      setAcademicYears(res.academicYears);
      setTrades(res.trades);
      setStreams(res.streams);
      setSubjects(res.subjects);
      setElectiveGroups(res.electiveGroups);
      setVersions(res.curriculumVersions);
      setAssignments(res.assignments);
      setTeacherAssignments(res.teacherAssignments);

      const curYear = res.academicYears.find((y) => y.is_current === 1) ?? res.academicYears[0];
      if (curYear) {
        const yId = String(curYear.id);
        setPreviewScope((p) => (p.academicYearId ? p : { ...p, academicYearId: yId }));
        setGroupForm((p) => (p.academicYearId ? p : { ...p, academicYearId: yId }));
        setAssignForm((p) => (p.academicYearId ? p : { ...p, academicYearId: yId }));
        setVersionForm((p) => (p.academicYearId ? p : { ...p, academicYearId: yId }));
        setTeacherForm((p) => (p.academicYearId ? p : { ...p, academicYearId: yId }));
      }
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOverview();
  }, []);

  async function seedTradePresets(systemCode: 'ANGLOPHONE' | 'FRANCOPHONE') {
    try {
      const res = await apiJson<{ added: number }>('/api/school/trades/seed-presets', {
        method: 'POST',
        body: JSON.stringify({ systemCode }),
      });
      onNotify('success', `Imported ${res.added} ${systemCode.toLowerCase()} starter technical trade(s).`);
      await loadOverview();
      onUpdated();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function saveTrade(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingTrade) {
        await apiJson(`/api/school/trades/${editingTrade.id}`, {
          method: 'PATCH',
          body: JSON.stringify(tradeForm),
        });
        onNotify('success', 'Technical trade updated.');
        setEditingTrade(null);
      } else {
        await apiJson('/api/school/trades', {
          method: 'POST',
          body: JSON.stringify(tradeForm),
        });
        onNotify('success', 'Technical trade created.');
      }
      setTradeForm({
        systemCode: tradeForm.systemCode,
        code: '',
        nameEn: '',
        nameFr: '',
        descriptionEn: '',
        practicalFocus: '',
        examBoard: '',
      });
      await loadOverview();
      onUpdated();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function toggleTradeActive(tr: TechnicalTrade) {
    try {
      await apiJson(`/api/school/trades/${tr.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: tr.is_active === 0 }),
      });
      onNotify('success', tr.is_active === 0 ? `Trade "${tr.name_en}" reactivated.` : `Trade "${tr.name_en}" deactivated safely.`);
      await loadOverview();
      onUpdated();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function deleteTrade(tr: TechnicalTrade) {
    try {
      await apiJson(`/api/school/trades/${tr.id}`, { method: 'DELETE' });
      onNotify('success', `Trade "${tr.name_en}" deleted.`);
      await loadOverview();
      onUpdated();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function seedStreamPresets(systemCode?: 'ANGLOPHONE' | 'FRANCOPHONE') {
    try {
      const res = await apiJson<{ added: number }>('/api/school/streams/seed-presets', {
        method: 'POST',
        body: JSON.stringify(systemCode ? { systemCode } : {}),
      });
      onNotify('success', `Imported ${res.added} starter stream/series definition(s).`);
      await loadOverview();
      onUpdated();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function saveStream(e: React.FormEvent) {
    e.preventDefault();
    try {
      const payload = {
        ...streamForm,
        minElectives: Number(streamForm.minElectives || 0),
        maxElectives: Number(streamForm.maxElectives || 3),
      };
      if (editingStream) {
        await apiJson(`/api/school/streams/${editingStream.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        onNotify('success', 'Stream / Series updated.');
        setEditingStream(null);
      } else {
        await apiJson('/api/school/streams', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotify('success', 'Stream / Series created.');
      }
      setStreamForm({
        systemCode: streamForm.systemCode,
        pathwayType: 'GENERAL',
        streamCategory: streamForm.systemCode === 'FRANCOPHONE' ? 'SERIES' : 'STREAM',
        code: '',
        nameEn: '',
        nameFr: '',
        descriptionEn: '',
        minElectives: '0',
        maxElectives: '3',
      });
      await loadOverview();
      onUpdated();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function toggleStreamActive(st: EducationStream) {
    try {
      await apiJson(`/api/school/streams/${st.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: st.is_active === 0 }),
      });
      onNotify('success', st.is_active === 0 ? `Stream "${st.name_en}" reactivated.` : `Stream "${st.name_en}" deactivated.`);
      await loadOverview();
      onUpdated();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function deleteStream(st: EducationStream) {
    try {
      await apiJson(`/api/school/streams/${st.id}`, { method: 'DELETE' });
      onNotify('success', `Stream "${st.name_en}" deleted.`);
      await loadOverview();
      onUpdated();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function saveSubject(e: React.FormEvent) {
    e.preventDefault();
    try {
      if (editingSubject) {
        await apiJson(`/api/school/subjects/${editingSubject.id}`, {
          method: 'PATCH',
          body: JSON.stringify({
            name: subjectForm.nameEn,
            nameEn: subjectForm.nameEn,
            nameFr: subjectForm.nameFr,
            subjectType: subjectForm.subjectType,
            department: subjectForm.department,
            coefficient: Number(subjectForm.coefficient || 1),
            defaultHasPractical: subjectForm.defaultHasPractical,
          }),
        });
        onNotify('success', 'Subject catalogue entry updated.');
        setEditingSubject(null);
      } else {
        await apiJson('/api/school/subjects', {
          method: 'POST',
          body: JSON.stringify({
            name: subjectForm.nameEn,
            nameEn: subjectForm.nameEn,
            nameFr: subjectForm.nameFr,
            code: subjectForm.code,
            subjectType: subjectForm.subjectType,
            department: subjectForm.department,
            coefficient: Number(subjectForm.coefficient || 1),
            defaultHasPractical: subjectForm.defaultHasPractical,
          }),
        });
        onNotify('success', 'Bilingual subject created.');
      }
      setSubjectForm({
        nameEn: '',
        nameFr: '',
        code: '',
        subjectType: 'CORE',
        department: '',
        coefficient: '2',
        defaultHasPractical: false,
      });
      await loadOverview();
      onUpdated();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function saveElectiveGroup(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiJson('/api/school/elective-groups', {
        method: 'POST',
        body: JSON.stringify({
          ...groupForm,
          academicYearId: Number(groupForm.academicYearId),
          tradeId: groupForm.tradeId ? Number(groupForm.tradeId) : undefined,
          streamId: groupForm.streamId ? Number(groupForm.streamId) : undefined,
          minSelect: Number(groupForm.minSelect || 0),
          maxSelect: Number(groupForm.maxSelect || 1),
        }),
      });
      onNotify('success', 'Elective group rule created.');
      setGroupForm((p) => ({ ...p, nameEn: '', nameFr: '' }));
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function saveCurriculumAssignment(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiJson('/api/school/curriculum/assignments', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: Number(assignForm.academicYearId),
          curriculumVersionId: assignForm.curriculumVersionId ? Number(assignForm.curriculumVersionId) : undefined,
          educationSystem: assignForm.educationSystem,
          pathwayType: assignForm.pathwayType,
          tradeId: assignForm.tradeId ? Number(assignForm.tradeId) : undefined,
          streamId: assignForm.streamId ? Number(assignForm.streamId) : undefined,
          classId: assignForm.classId ? Number(assignForm.classId) : undefined,
          subjectId: Number(assignForm.subjectId),
          isCompulsory: assignForm.isCompulsory,
          electiveGroupId: assignForm.electiveGroupId ? Number(assignForm.electiveGroupId) : undefined,
          prerequisiteSubjectId: assignForm.prerequisiteSubjectId ? Number(assignForm.prerequisiteSubjectId) : undefined,
          coefficient: Number(assignForm.coefficient || 1),
          creditHours: Number(assignForm.creditHours || 2),
          caWeightPct: Number(assignForm.caWeightPct || 0),
          practicalWeightPct: Number(assignForm.practicalWeightPct || 0),
          examWeightPct: Number(assignForm.examWeightPct || 0),
          hasPractical: assignForm.hasPractical,
          examFormat: assignForm.examFormat,
        }),
      });
      onNotify('success', 'Subject assigned to curriculum with assessment weights.');
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function removeAssignment(id: number) {
    try {
      await apiJson(`/api/school/curriculum/assignments/${id}`, { method: 'DELETE' });
      onNotify('success', 'Subject assignment removed.');
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function runPreview() {
    try {
      const qs = new URLSearchParams();
      if (previewScope.academicYearId) qs.set('academicYearId', previewScope.academicYearId);
      if (previewScope.educationSystem) qs.set('educationSystem', previewScope.educationSystem);
      if (previewScope.pathwayType) qs.set('pathwayType', previewScope.pathwayType);
      if (previewScope.tradeId) qs.set('tradeId', previewScope.tradeId);
      if (previewScope.streamId) qs.set('streamId', previewScope.streamId);
      if (previewScope.classId) qs.set('classId', previewScope.classId);

      const res = await apiJson<NonNullable<typeof previewResult>>(`/api/school/curriculum/preview?${qs.toString()}`);
      setPreviewResult(res);
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function exportCurriculum(format: 'pdf' | 'csv') {
    try {
      const { blobUrl } = await fetchAuthenticatedBlob(`/api/school/curriculum/export?format=${format}`);
      window.open(blobUrl, '_blank', 'noopener');
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function createOrCopyVersion(e: React.FormEvent) {
    e.preventDefault();
    try {
      const res = await apiJson<{ version: number; status: string; copiedAssignments: number }>('/api/school/curriculum/versions', {
        method: 'POST',
        body: JSON.stringify({
          academicYearId: Number(versionForm.academicYearId),
          title: versionForm.title,
          notes: versionForm.notes,
          publishNow: versionForm.publishNow,
          copyFromYearId: versionForm.copyFromYearId ? Number(versionForm.copyFromYearId) : undefined,
          copyFromVersionId: versionForm.copyFromVersionId ? Number(versionForm.copyFromVersionId) : undefined,
        }),
      });
      onNotify(
        'success',
        `Curriculum v${res.version} (${res.status}) saved${res.copiedAssignments ? ` with ${res.copiedAssignments} copied subject assignment(s)` : ''}.`
      );
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function publishVersion(id: number) {
    try {
      await apiJson(`/api/school/curriculum/versions/${id}/publish`, { method: 'PATCH' });
      onNotify('success', 'Curriculum version published.');
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function assignTeacher(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiJson('/api/school/teacher-assignments', {
        method: 'POST',
        body: JSON.stringify({
          teacherUserId: Number(teacherForm.teacherUserId),
          academicYearId: Number(teacherForm.academicYearId),
          classId: Number(teacherForm.classId),
          tradeId: teacherForm.tradeId ? Number(teacherForm.tradeId) : undefined,
          streamId: teacherForm.streamId ? Number(teacherForm.streamId) : undefined,
          subjectId: Number(teacherForm.subjectId),
        }),
      });
      onNotify('success', 'Teacher assigned to class/subject.');
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function removeTeacherAssignment(id: number) {
    try {
      await apiJson(`/api/school/teacher-assignments/${id}`, { method: 'DELETE' });
      onNotify('success', 'Teacher assignment removed.');
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  const weightSum =
    Number(assignForm.caWeightPct || 0) +
    Number(assignForm.practicalWeightPct || 0) +
    Number(assignForm.examWeightPct || 0);

  const teachersOnly = staffList.filter((s) => ['teacher', 'principal', 'school_owner'].includes(s.role));

  if (loading) {
    return <div className="h-48 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      {/* Header & Exports */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold">
            Trades, Streams, Series &amp; Subject Curriculum
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Configure school-defined Technical Trades, General Streams &amp; Francophone Series, bilingual subjects, assessment weights, and curriculum versions without forced equivalence.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <button
            type="button"
            onClick={() => exportCurriculum('pdf')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export Curriculum PDF
          </button>
          <button
            type="button"
            onClick={() => exportCurriculum('csv')}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Export Excel CSV
          </button>
        </div>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3 text-xs font-semibold">
        {(
          [
            { id: 'trades', label: `Technical Trades (${trades.length})`, icon: Wrench },
            { id: 'streams', label: `General Streams & Series (${streams.length})`, icon: GitBranch },
            { id: 'subjects', label: `Bilingual Subjects (${subjects.length})`, icon: BookOpen },
            { id: 'assignments', label: `Curriculum & Weights (${assignments.length})`, icon: Layers },
            { id: 'versions_teachers', label: `Versions (${versions.length}) & Teachers`, icon: Users },
          ] as Array<{ id: SubView; label: string; icon: typeof Wrench }>
        ).map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setView(item.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg transition-colors whitespace-nowrap ${
                view === item.id
                  ? 'bg-[#0F2942] text-white dark:bg-amber-600'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 1. TECHNICAL TRADES */}
      {view === 'trades' && (
        <div className="space-y-6">
          {canEdit && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold">
                    {editingTrade ? `Edit Trade: ${editingTrade.name_en}` : 'Add Technical Trade / Specialization'}
                  </h2>
                  <p className="text-slate-500 mt-0.5">
                    Import optional starter presets (Building Construction, Moto Mechanic, EPS, Bespoke Tailoring, Welding, Plumbing, ICT, etc.) or create custom trades independently per system.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => seedTradePresets('ANGLOPHONE')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Import Starter Trades (Anglophone)
                  </button>
                  <button
                    type="button"
                    onClick={() => seedTradePresets('FRANCOPHONE')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Import Starter Trades (Francophone)
                  </button>
                </div>
              </div>

              <form onSubmit={saveTrade} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <select
                  value={tradeForm.systemCode}
                  onChange={(e) => setTradeForm({ ...tradeForm, systemCode: e.target.value })}
                  disabled={Boolean(editingTrade)}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="ANGLOPHONE">Anglophone Technical</option>
                  <option value="FRANCOPHONE">Francophone Technique</option>
                </select>
                <input
                  required
                  placeholder="Trade Code (e.g. BC, MM, EPS, BT)"
                  value={tradeForm.code}
                  onChange={(e) => setTradeForm({ ...tradeForm, code: e.target.value.toUpperCase() })}
                  className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  required
                  placeholder="Trade Name (English)"
                  value={tradeForm.nameEn}
                  onChange={(e) => setTradeForm({ ...tradeForm, nameEn: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Nom de la spécialité (Français)"
                  value={tradeForm.nameFr}
                  onChange={(e) => setTradeForm({ ...tradeForm, nameFr: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Practical Workshop Focus"
                  value={tradeForm.practicalFocus}
                  onChange={(e) => setTradeForm({ ...tradeForm, practicalFocus: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Exam Board (e.g. TVEE, OBEC, MINESEC)"
                  value={tradeForm.examBoard}
                  onChange={(e) => setTradeForm({ ...tradeForm, examBoard: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Description (EN)"
                  value={tradeForm.descriptionEn}
                  onChange={(e) => setTradeForm({ ...tradeForm, descriptionEn: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <div className="flex gap-2">
                  {editingTrade && (
                    <button
                      type="button"
                      onClick={() => setEditingTrade(null)}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    className="flex-1 px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    {editingTrade ? 'Update Trade' : 'Save Trade'}
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-display text-base font-bold">Configured School Technical Trades</h3>
              <select
                value={systemFilter}
                onChange={(e) => setSystemFilter(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">All Systems</option>
                <option value="ANGLOPHONE">Anglophone</option>
                <option value="FRANCOPHONE">Francophone</option>
              </select>
            </div>

            {trades.length === 0 ? (
              <p className="text-xs text-slate-500">
                No technical trades configured yet. Import starter presets above or create a custom trade.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Code</th>
                      <th className="py-2 pr-3">System</th>
                      <th className="py-2 pr-3">Trade Name (EN / FR)</th>
                      <th className="py-2 pr-3">Practical Workshop Focus</th>
                      <th className="py-2 pr-3">Status</th>
                      {canEdit && <th className="py-2 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {trades
                      .filter((tr) => !systemFilter || tr.system_code === systemFilter)
                      .map((tr) => (
                        <tr key={tr.id} className={tr.is_active === 0 ? 'opacity-50' : ''}>
                          <td className="py-2.5 pr-3 font-mono font-bold">{tr.code}</td>
                          <td className="py-2.5 pr-3 font-mono">{tr.system_code}</td>
                          <td className="py-2.5 pr-3">
                            <span className="font-semibold">{tr.name_en}</span>
                            {tr.name_fr && tr.name_fr !== tr.name_en && (
                              <span className="block text-[11px] text-slate-500">FR: {tr.name_fr}</span>
                            )}
                          </td>
                          <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-400">
                            {tr.practical_focus || '—'}
                          </td>
                          <td className="py-2.5 pr-3 font-semibold">{tr.is_active === 1 ? 'ACTIVE' : 'INACTIVE'}</td>
                          {canEdit && (
                            <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingTrade(tr);
                                  setTradeForm({
                                    systemCode: tr.system_code,
                                    code: tr.code,
                                    nameEn: tr.name_en,
                                    nameFr: tr.name_fr,
                                    descriptionEn: tr.description_en,
                                    practicalFocus: tr.practical_focus,
                                    examBoard: tr.exam_board,
                                  });
                                }}
                                className="underline font-semibold text-[#0F2942] dark:text-amber-400"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleTradeActive(tr)}
                                className="inline-flex items-center gap-1 underline text-amber-700 dark:text-amber-400"
                              >
                                <Archive className="w-3 h-3" />
                                {tr.is_active === 1 ? 'Deactivate' : 'Reactivate'}
                              </button>
                              <button
                                type="button"
                                onClick={() => deleteTrade(tr)}
                                className="inline-flex items-center gap-1 underline text-rose-600 dark:text-rose-400"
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
            )}
          </div>
        </div>
      )}

      {/* 2. GENERAL EDUCATION STREAMS & FRANCOPHONE SERIES */}
      {view === 'streams' && (
        <div className="space-y-6">
          {canEdit && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-bold">
                    {editingStream ? `Edit Stream / Series: ${editingStream.name_en}` : 'Configure General Streams & Francophone Series'}
                  </h2>
                  <p className="text-slate-500 mt-0.5">
                    Define Science / Arts / Commercial streams or Francophone Série C / A / SES with min/max elective rules.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => seedStreamPresets()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Import Starter Streams &amp; Series
                </button>
              </div>

              <form onSubmit={saveStream} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                <select
                  value={streamForm.systemCode}
                  onChange={(e) =>
                    setStreamForm({
                      ...streamForm,
                      systemCode: e.target.value,
                      streamCategory: e.target.value === 'FRANCOPHONE' ? 'SERIES' : 'STREAM',
                    })
                  }
                  disabled={Boolean(editingStream)}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="ANGLOPHONE">Anglophone System</option>
                  <option value="FRANCOPHONE">Francophone System</option>
                </select>
                <select
                  value={streamForm.streamCategory}
                  onChange={(e) => setStreamForm({ ...streamForm, streamCategory: e.target.value })}
                  disabled={Boolean(editingStream)}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="STREAM">Stream (Science / Arts / Commercial)</option>
                  <option value="SERIES">Francophone Series (Série C / A / SES)</option>
                </select>
                <input
                  required
                  placeholder="Code (e.g. SCI, ARTS, SERIE_C)"
                  value={streamForm.code}
                  onChange={(e) => setStreamForm({ ...streamForm, code: e.target.value.toUpperCase() })}
                  disabled={Boolean(editingStream)}
                  className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  required
                  placeholder="Name (EN)"
                  value={streamForm.nameEn}
                  onChange={(e) => setStreamForm({ ...streamForm, nameEn: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Nom (FR)"
                  value={streamForm.nameFr}
                  onChange={(e) => setStreamForm({ ...streamForm, nameFr: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="number"
                  min="0"
                  placeholder="Min Electives"
                  value={streamForm.minElectives}
                  onChange={(e) => setStreamForm({ ...streamForm, minElectives: e.target.value })}
                  className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="number"
                  min="0"
                  placeholder="Max Electives"
                  value={streamForm.maxElectives}
                  onChange={(e) => setStreamForm({ ...streamForm, maxElectives: e.target.value })}
                  className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <div className="flex gap-2">
                  {editingStream && (
                    <button
                      type="button"
                      onClick={() => setEditingStream(null)}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    className="flex-1 px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold"
                  >
                    {editingStream ? 'Update Stream' : '+ Add Stream / Series'}
                  </button>
                </div>
              </form>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h3 className="font-display text-base font-bold">Configured Streams &amp; Series</h3>
            {streams.length === 0 ? (
              <p className="text-xs text-slate-500">No streams or series configured yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Code</th>
                      <th className="py-2 pr-3">System · Category</th>
                      <th className="py-2 pr-3">Name (EN / FR)</th>
                      <th className="py-2 pr-3">Elective Limits</th>
                      <th className="py-2 pr-3">Status</th>
                      {canEdit && <th className="py-2 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {streams.map((st) => (
                      <tr key={st.id} className={st.is_active === 0 ? 'opacity-50' : ''}>
                        <td className="py-2.5 pr-3 font-mono font-bold">{st.code}</td>
                        <td className="py-2.5 pr-3 font-mono">
                          {st.system_code} · {st.stream_category}
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="font-semibold">{st.name_en}</span>
                          {st.name_fr && st.name_fr !== st.name_en && (
                            <span className="block text-[11px] text-slate-500">FR: {st.name_fr}</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums">
                          {st.min_electives}–{st.max_electives} electives
                        </td>
                        <td className="py-2.5 pr-3 font-semibold">{st.is_active === 1 ? 'ACTIVE' : 'INACTIVE'}</td>
                        {canEdit && (
                          <td className="py-2.5 text-right whitespace-nowrap space-x-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingStream(st);
                                setStreamForm({
                                  systemCode: st.system_code,
                                  pathwayType: st.pathway_type,
                                  streamCategory: st.stream_category,
                                  code: st.code,
                                  nameEn: st.name_en,
                                  nameFr: st.name_fr,
                                  descriptionEn: st.description_en,
                                  minElectives: String(st.min_electives),
                                  maxElectives: String(st.max_electives),
                                });
                              }}
                              className="underline font-semibold text-[#0F2942] dark:text-amber-400"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => toggleStreamActive(st)}
                              className="underline text-amber-700 dark:text-amber-400"
                            >
                              {st.is_active === 1 ? 'Deactivate' : 'Reactivate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => deleteStream(st)}
                              className="underline text-rose-600 dark:text-rose-400"
                            >
                              Delete
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. BILINGUAL SUBJECTS CATALOGUE */}
      {view === 'subjects' && (
        <div className="space-y-6">
          {canEdit && (
            <form
              onSubmit={saveSubject}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs"
            >
              <h2 className="font-display text-base font-bold">
                {editingSubject ? `Edit Subject: ${editingSubject.name}` : 'Create Bilingual Subject'}
              </h2>
              <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <input
                  required
                  placeholder="Subject Name (EN)"
                  value={subjectForm.nameEn}
                  onChange={(e) => setSubjectForm({ ...subjectForm, nameEn: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="Nom de la matière (FR)"
                  value={subjectForm.nameFr}
                  onChange={(e) => setSubjectForm({ ...subjectForm, nameFr: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  required
                  disabled={Boolean(editingSubject)}
                  placeholder="Subject Code (e.g. PHY301, TECH_DRA)"
                  value={subjectForm.code}
                  onChange={(e) => setSubjectForm({ ...subjectForm, code: e.target.value.toUpperCase() })}
                  className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <select
                  value={subjectForm.subjectType}
                  onChange={(e) => setSubjectForm({ ...subjectForm, subjectType: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                >
                  <option value="CORE">Core Subject</option>
                  <option value="SPECIALIZATION">Trade / Series Specialization</option>
                  <option value="ELECTIVE">Elective Subject</option>
                  <option value="PRACTICAL">Practical / Workshop Subject</option>
                </select>
                <input
                  placeholder="Department (e.g. Sciences, Civil Eng)"
                  value={subjectForm.department}
                  onChange={(e) => setSubjectForm({ ...subjectForm, department: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  type="number"
                  min="0.5"
                  step="0.5"
                  placeholder="Default Coefficient"
                  value={subjectForm.coefficient}
                  onChange={(e) => setSubjectForm({ ...subjectForm, coefficient: e.target.value })}
                  className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <label className="flex items-center gap-2 font-medium px-2">
                  <input
                    type="checkbox"
                    checked={subjectForm.defaultHasPractical}
                    onChange={(e) => setSubjectForm({ ...subjectForm, defaultHasPractical: e.target.checked })}
                  />
                  Includes Practical Assessment
                </label>
                <div className="flex gap-2">
                  {editingSubject && (
                    <button
                      type="button"
                      onClick={() => setEditingSubject(null)}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="submit"
                    className="flex-1 px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold"
                  >
                    {editingSubject ? 'Update Subject' : '+ Create Subject'}
                  </button>
                </div>
              </div>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h3 className="font-display text-base font-bold mb-4">School Subject Catalogue ({subjects.length})</h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                  <tr>
                    <th className="py-2 pr-3">Code</th>
                    <th className="py-2 pr-3">Name (EN / FR)</th>
                    <th className="py-2 pr-3">Type</th>
                    <th className="py-2 pr-3">Department</th>
                    <th className="py-2 pr-3 text-right">Coef</th>
                    <th className="py-2 pr-3">Practical</th>
                    {canEdit && <th className="py-2 text-right">Edit</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {subjects.map((sb) => (
                    <tr key={sb.id} className={sb.is_active === 0 ? 'opacity-50' : ''}>
                      <td className="py-2.5 pr-3 font-mono font-bold">{sb.code}</td>
                      <td className="py-2.5 pr-3">
                        <span className="font-semibold">{sb.name_en || sb.name}</span>
                        {sb.name_fr && sb.name_fr !== (sb.name_en || sb.name) && (
                          <span className="block text-[11px] text-slate-500">FR: {sb.name_fr}</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 font-mono">{sb.subject_type || 'CORE'}</td>
                      <td className="py-2.5 pr-3">{sb.department || '—'}</td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums font-bold">{sb.coefficient}</td>
                      <td className="py-2.5 pr-3">{sb.default_has_practical ? 'Yes' : 'Written Only'}</td>
                      {canEdit && (
                        <td className="py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingSubject(sb);
                              setSubjectForm({
                                nameEn: sb.name_en || sb.name,
                                nameFr: sb.name_fr || sb.name,
                                code: sb.code,
                                subjectType: sb.subject_type || 'CORE',
                                department: sb.department || '',
                                coefficient: String(sb.coefficient),
                                defaultHasPractical: Boolean(sb.default_has_practical),
                              });
                            }}
                            className="underline font-semibold text-[#0F2942] dark:text-amber-400"
                          >
                            Edit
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
      )}

      {/* 4. CURRICULUM ASSIGNMENTS, ELECTIVE GROUPS & LIVE PREVIEW */}
      {view === 'assignments' && (
        <div className="space-y-6">
          {canEdit && (
            <div className="grid lg:grid-cols-3 gap-6 text-xs">
              <form
                onSubmit={saveCurriculumAssignment}
                className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="font-display text-base font-bold">
                    Assign Subject to Trade / Stream / Series / Class
                  </h2>
                  <span
                    className={`font-mono font-semibold ${
                      Math.abs(weightSum - 100) < 0.01
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    Total Weight: {weightSum}% (Must equal 100%)
                  </span>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <select
                    required
                    value={assignForm.academicYearId}
                    onChange={(e) => setAssignForm({ ...assignForm, academicYearId: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {academicYears.map((ay) => (
                      <option key={ay.id} value={ay.id}>
                        Year: {ay.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={assignForm.educationSystem}
                    onChange={(e) => setAssignForm({ ...assignForm, educationSystem: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="ANGLOPHONE">Anglophone System</option>
                    <option value="FRANCOPHONE">Francophone System</option>
                  </select>
                  <select
                    value={assignForm.pathwayType}
                    onChange={(e) => setAssignForm({ ...assignForm, pathwayType: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="TECHNICAL">Technical Pathway</option>
                    <option value="GENERAL">General Pathway</option>
                  </select>

                  <select
                    value={assignForm.tradeId}
                    onChange={(e) =>
                      setAssignForm({
                        ...assignForm,
                        tradeId: e.target.value,
                        streamId: e.target.value ? '' : assignForm.streamId,
                      })
                    }
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Target Trade (optional)</option>
                    {trades.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        [{tr.code}] {tr.name_en} ({tr.system_code})
                      </option>
                    ))}
                  </select>
                  <select
                    value={assignForm.streamId}
                    onChange={(e) =>
                      setAssignForm({
                        ...assignForm,
                        streamId: e.target.value,
                        tradeId: e.target.value ? '' : assignForm.tradeId,
                      })
                    }
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Target Stream / Series (optional)</option>
                    {streams.map((st) => (
                      <option key={st.id} value={st.id}>
                        [{st.code}] {st.name_en} ({st.system_code})
                      </option>
                    ))}
                  </select>
                  <select
                    value={assignForm.classId}
                    onChange={(e) => setAssignForm({ ...assignForm, classId: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Specific Class Level (optional)</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.education_system || 'ANGLOPHONE'})
                      </option>
                    ))}
                  </select>

                  <select
                    required
                    value={assignForm.subjectId}
                    onChange={(e) => setAssignForm({ ...assignForm, subjectId: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Select Subject *</option>
                    {subjects.map((sb) => (
                      <option key={sb.id} value={sb.id}>
                        [{sb.code}] {sb.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={assignForm.electiveGroupId}
                    onChange={(e) => setAssignForm({ ...assignForm, electiveGroupId: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Elective Group (optional)</option>
                    {electiveGroups.map((eg) => (
                      <option key={eg.id} value={eg.id}>
                        {eg.name_en} ({eg.min_select}–{eg.max_select})
                      </option>
                    ))}
                  </select>
                  <select
                    value={assignForm.prerequisiteSubjectId}
                    onChange={(e) => setAssignForm({ ...assignForm, prerequisiteSubjectId: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Prerequisite Subject (optional)</option>
                    {subjects.map((sb) => (
                      <option key={sb.id} value={sb.id}>
                        Prereq: {sb.name}
                      </option>
                    ))}
                  </select>

                  <input
                    type="number"
                    min="0.5"
                    step="0.5"
                    placeholder="Coefficient"
                    value={assignForm.coefficient}
                    onChange={(e) => setAssignForm({ ...assignForm, coefficient: e.target.value })}
                    className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <div className="grid grid-cols-3 gap-1.5 sm:col-span-2">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      placeholder="CA %"
                      value={assignForm.caWeightPct}
                      onChange={(e) => setAssignForm({ ...assignForm, caWeightPct: e.target.value })}
                      className="px-2 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      type="number"
                      min="0"
                      max="100"
                      placeholder="Prac %"
                      value={assignForm.practicalWeightPct}
                      onChange={(e) => setAssignForm({ ...assignForm, practicalWeightPct: e.target.value })}
                      className="px-2 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    <input
                      type="number"
                      min="0"
                      max="100"
                      placeholder="Exam %"
                      value={assignForm.examWeightPct}
                      onChange={(e) => setAssignForm({ ...assignForm, examWeightPct: e.target.value })}
                      className="px-2 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap gap-4">
                    <label className="inline-flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={assignForm.isCompulsory}
                        onChange={(e) => setAssignForm({ ...assignForm, isCompulsory: e.target.checked })}
                      />
                      Compulsory Subject
                    </label>
                    <label className="inline-flex items-center gap-2 font-medium">
                      <input
                        type="checkbox"
                        checked={assignForm.hasPractical}
                        onChange={(e) => setAssignForm({ ...assignForm, hasPractical: e.target.checked })}
                      />
                      Practical Component Required
                    </label>
                  </div>
                  <button
                    type="submit"
                    disabled={Math.abs(weightSum - 100) > 0.01}
                    className="px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold disabled:opacity-50"
                  >
                    + Assign Subject
                  </button>
                </div>
              </form>

              {/* Elective Group Builder */}
              <form
                onSubmit={saveElectiveGroup}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3"
              >
                <h3 className="font-display text-sm font-bold">Elective Subject Group</h3>
                <p className="text-slate-500">Group optional electives with min/max selection limits.</p>
                <input
                  required
                  placeholder="Group Name (e.g. Science Electives)"
                  value={groupForm.nameEn}
                  onChange={(e) => setGroupForm({ ...groupForm, nameEn: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min="0"
                    placeholder="Min Select"
                    value={groupForm.minSelect}
                    onChange={(e) => setGroupForm({ ...groupForm, minSelect: e.target.value })}
                    className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <input
                    type="number"
                    min="1"
                    placeholder="Max Select"
                    value={groupForm.maxSelect}
                    onChange={(e) => setGroupForm({ ...groupForm, maxSelect: e.target.value })}
                    className="px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  + Create Elective Group
                </button>
              </form>
            </div>
          )}

          {/* Live Curriculum Preview */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-display text-sm font-bold">Live Resolved Curriculum Preview</h3>
              <button
                type="button"
                onClick={runPreview}
                className="px-4 py-1.5 rounded-lg bg-[#0F2942] text-white font-semibold"
              >
                Preview Resolved Curriculum
              </button>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-2">
              <select
                value={previewScope.academicYearId}
                onChange={(e) => setPreviewScope({ ...previewScope, academicYearId: e.target.value })}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {academicYears.map((ay) => (
                  <option key={ay.id} value={ay.id}>
                    {ay.name}
                  </option>
                ))}
              </select>
              <select
                value={previewScope.educationSystem}
                onChange={(e) => setPreviewScope({ ...previewScope, educationSystem: e.target.value })}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="ANGLOPHONE">Anglophone</option>
                <option value="FRANCOPHONE">Francophone</option>
              </select>
              <select
                value={previewScope.tradeId}
                onChange={(e) => setPreviewScope({ ...previewScope, tradeId: e.target.value, streamId: '' })}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Any Trade</option>
                {trades.map((tr) => (
                  <option key={tr.id} value={tr.id}>
                    {tr.code} — {tr.name_en}
                  </option>
                ))}
              </select>
              <select
                value={previewScope.streamId}
                onChange={(e) => setPreviewScope({ ...previewScope, streamId: e.target.value, tradeId: '' })}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">Any Stream / Series</option>
                {streams.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.code} — {st.name_en}
                  </option>
                ))}
              </select>
              <select
                value={previewScope.classId}
                onChange={(e) => setPreviewScope({ ...previewScope, classId: e.target.value })}
                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="">All Levels</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            {previewResult && (
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <p className="font-mono font-semibold text-slate-600 dark:text-slate-300">
                  Compulsory: {previewResult.compulsoryCount} · Electives: {previewResult.electiveCount} · Total Coefficients: {previewResult.totalCoefficient}
                </p>
                {previewResult.subjects.length === 0 ? (
                  <p className="text-slate-500">No subjects matched this scope yet.</p>
                ) : (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                    {previewResult.subjects.map((sub, i) => (
                      <div key={i} className="p-2.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950">
                        <p className="font-semibold">
                          {String(sub.subject_code)} — {String(sub.subject_name)}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {Number(sub.is_compulsory) === 1 ? 'Compulsory' : 'Elective'} · Coef {String(sub.coefficient)} · CA {String(sub.ca_weight_pct)}% / Prac {String(sub.practical_weight_pct)}% / Exam {String(sub.exam_weight_pct)}%
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Assigned Curriculum Rules Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6">
            <h3 className="font-display text-base font-bold mb-4">Active Curriculum Subject Mappings ({assignments.length})</h3>
            {assignments.length === 0 ? (
              <p className="text-xs text-slate-500">No curriculum subject assignments configured yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                    <tr>
                      <th className="py-2 pr-3">Scope (Trade / Stream / Class)</th>
                      <th className="py-2 pr-3">Subject</th>
                      <th className="py-2 pr-3">Requirement</th>
                      <th className="py-2 pr-3 text-right">Coef</th>
                      <th className="py-2 pr-3">Assessment Weights</th>
                      {canEdit && <th className="py-2 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {assignments.map((a) => (
                      <tr key={a.id}>
                        <td className="py-2.5 pr-3">
                          <span className="font-semibold">
                            {[
                              a.trade_code ? `Trade: ${a.trade_code}` : '',
                              a.stream_code ? `Stream: ${a.stream_code}` : '',
                              a.class_name ? `Class: ${a.class_name}` : '',
                            ]
                              .filter(Boolean)
                              .join(' · ') || 'General'}
                          </span>
                          <span className="block font-mono text-[11px] text-slate-500">
                            {a.academic_year_name} · {a.education_system} · {a.pathway_type}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span className="font-mono font-bold">{a.subject_code}</span> {a.subject_name}
                          {a.prerequisite_subject_name && (
                            <span className="block text-[11px] text-slate-500">Prereq: {a.prerequisite_subject_name}</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          {a.is_compulsory === 1 ? 'Compulsory' : `Elective${a.elective_group_name ? ` (${a.elective_group_name})` : ''}`}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono font-bold tabular-nums">{a.coefficient}</td>
                        <td className="py-2.5 pr-3 font-mono tabular-nums">
                          CA {a.ca_weight_pct}% / Prac {a.practical_weight_pct}% / Exam {a.exam_weight_pct}%
                        </td>
                        {canEdit && (
                          <td className="py-2.5 text-right">
                            <button
                              type="button"
                              onClick={() => removeAssignment(a.id)}
                              className="underline text-rose-600 dark:text-rose-400"
                            >
                              Remove
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 5. CURRICULUM VERSIONS & TEACHER ASSIGNMENTS */}
      {view === 'versions_teachers' && (
        <div className="grid lg:grid-cols-2 gap-6 text-xs">
          {/* Versioning & Copy From Prior Year */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <Copy className="w-4 h-4" />
              Curriculum Versions &amp; Copy From Prior Year
            </h2>
            {canEdit && (
              <form onSubmit={createOrCopyVersion} className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    required
                    value={versionForm.academicYearId}
                    onChange={(e) => setVersionForm({ ...versionForm, academicYearId: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    {academicYears.map((ay) => (
                      <option key={ay.id} value={ay.id}>
                        Target Year: {ay.name}
                      </option>
                    ))}
                  </select>
                  <input
                    required
                    placeholder="Version Title"
                    value={versionForm.title}
                    onChange={(e) => setVersionForm({ ...versionForm, title: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <select
                    value={versionForm.copyFromYearId}
                    onChange={(e) => setVersionForm({ ...versionForm, copyFromYearId: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Start Fresh (or Copy From Year)</option>
                    {academicYears.map((ay) => (
                      <option key={ay.id} value={ay.id}>
                        Copy From: {ay.name}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-2 font-medium px-2">
                    <input
                      type="checkbox"
                      checked={versionForm.publishNow}
                      onChange={(e) => setVersionForm({ ...versionForm, publishNow: e.target.checked })}
                    />
                    Publish Immediately
                  </label>
                </div>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold">
                  Create / Copy Curriculum Version
                </button>
              </form>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {versions.length === 0 ? (
                <p className="text-slate-500">No curriculum snapshots saved yet.</p>
              ) : (
                versions.map((v) => (
                  <div key={v.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">
                        v{v.version} — {v.title}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        {v.academic_year_name} · {v.status}
                      </p>
                    </div>
                    {canEdit && v.status !== 'PUBLISHED' && (
                      <button
                        type="button"
                        onClick={() => publishVersion(v.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold"
                      >
                        <CheckCircle2 className="w-3 h-3" />
                        Publish
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Teacher Subject Assignments */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <h2 className="font-display text-base font-bold flex items-center gap-2">
              <Users className="w-4 h-4" />
              Teacher Subject Allocations (RBAC Grading Scope)
            </h2>
            {canEdit && (
              <form onSubmit={assignTeacher} className="space-y-3 border-b border-slate-200 dark:border-slate-800 pb-4">
                <div className="grid grid-cols-2 gap-2">
                  <select
                    required
                    value={teacherForm.teacherUserId}
                    onChange={(e) => setTeacherForm({ ...teacherForm, teacherUserId: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Select Teacher *</option>
                    {teachersOnly.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.full_name} ({st.role})
                      </option>
                    ))}
                  </select>
                  <select
                    required
                    value={teacherForm.classId}
                    onChange={(e) => setTeacherForm({ ...teacherForm, classId: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Select Class *</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                  <select
                    required
                    value={teacherForm.subjectId}
                    onChange={(e) => setTeacherForm({ ...teacherForm, subjectId: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Select Subject *</option>
                    {subjects.map((sb) => (
                      <option key={sb.id} value={sb.id}>
                        {sb.code} — {sb.name}
                      </option>
                    ))}
                  </select>
                  <select
                    value={teacherForm.tradeId}
                    onChange={(e) => setTeacherForm({ ...teacherForm, tradeId: e.target.value })}
                    className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Trade Scope (optional)</option>
                    {trades.map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        {tr.code} — {tr.name_en}
                      </option>
                    ))}
                  </select>
                </div>
                <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold">
                  + Assign Teacher to Subject
                </button>
              </form>
            )}

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {teacherAssignments.length === 0 ? (
                <p className="text-slate-500">No teacher subject allocations yet.</p>
              ) : (
                teacherAssignments.map((ta) => (
                  <div key={ta.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold">
                        {ta.teacher_name} → {ta.subject_code} {ta.subject_name}
                      </p>
                      <p className="font-mono text-[11px] text-slate-500">
                        Class: {ta.class_name}
                        {ta.trade_name ? ` · Trade: ${ta.trade_name}` : ''}
                        {ta.stream_name ? ` · Stream: ${ta.stream_name}` : ''}
                      </p>
                    </div>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => removeTeacherAssignment(ta.id)}
                        className="underline text-rose-600 dark:text-rose-400"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
