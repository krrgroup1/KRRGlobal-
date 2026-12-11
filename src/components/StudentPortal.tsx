import { FormEvent, useEffect, useState } from 'react';
import {
  BookOpen,
  CalendarDays,
  Clock,
  Globe,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Moon,
  ShieldCheck,
  Sun,
  Wallet,
  X,
} from 'lucide-react';
import { apiJson } from '../api';
import { formatMoney, Lang, t } from '../i18n';
import type { School, StudentPortalData, User } from '../types';
import { ChangePasswordCard } from './ChangePasswordCard';

interface StudentPortalProps {
  user: User;
  school: School;
  lang: Lang;
  onChangeLang: (lang: Lang) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onLogout: () => void;
}

type StudentTab = 'overview' | 'academics' | 'schedule' | 'resources' | 'messages' | 'security';

const DAY_NAMES_EN = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const DAY_NAMES_FR = ['', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

export function StudentPortal({
  user,
  school,
  lang,
  onChangeLang,
  theme,
  onToggleTheme,
  onLogout,
}: StudentPortalProps) {
  const [tab, setTab] = useState<StudentTab>('overview');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [data, setData] = useState<StudentPortalData | null>(null);
  const [contacts, setContacts] = useState<Array<{ id: number; full_name: string; role: string }>>([]);
  const [transcript, setTranscript] = useState<{
    cumulativeAverage: number;
    totalCoefficient: number;
    results: Array<Record<string, unknown>>;
  } | null>(null);
  const [msgForm, setMsgForm] = useState({ recipientUserId: '', subject: '', body: '' });
  const [bannerError, setBannerError] = useState('');
  const [bannerSuccess, setBannerSuccess] = useState('');

  async function loadPortal() {
    try {
      const [portalRes, contactRes] = await Promise.all([
        apiJson<StudentPortalData>('/api/student/portal'),
        apiJson<{ contacts: Array<{ id: number; full_name: string; role: string }> }>('/api/messages/contacts'),
      ]);
      setData(portalRes);
      setContacts(contactRes.contacts);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  useEffect(() => {
    loadPortal();
  }, []);

  async function handleLoadTranscript() {
    if (!data?.student?.id) return;
    try {
      const res = await apiJson<{
        cumulativeAverage: number;
        totalCoefficient: number;
        results: Array<Record<string, unknown>>;
      }>(`/api/students/${data.student.id}/transcript`);
      setTranscript(res);
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  async function handleSendMessage(e: FormEvent) {
    e.preventDefault();
    try {
      await apiJson('/api/messages', {
        method: 'POST',
        body: JSON.stringify({
          recipientUserId: msgForm.recipientUserId ? Number(msgForm.recipientUserId) : null,
          studentId: data?.student?.id ?? null,
          subject: msgForm.subject,
          body: msgForm.body,
        }),
      });
      setBannerSuccess(lang === 'fr' ? 'Message envoyé à l’administration.' : 'Message sent to school staff.');
      setMsgForm({ recipientUserId: '', subject: '', body: '' });
      await loadPortal();
    } catch (err) {
      setBannerError((err as Error).message);
    }
  }

  const navItems: Array<{ id: StudentTab; label: string; icon: typeof LayoutDashboard }> = [
    { id: 'overview', label: lang === 'fr' ? 'Vue générale' : 'Student Overview', icon: LayoutDashboard },
    { id: 'academics', label: lang === 'fr' ? 'Notes & Relevé' : 'Grades & Transcript', icon: GraduationCap },
    { id: 'schedule', label: lang === 'fr' ? 'Emploi du temps & Présences' : 'Timetable & Attendance', icon: CalendarDays },
    { id: 'resources', label: lang === 'fr' ? 'Ressources de cours' : 'Learning Resources', icon: BookOpen },
    { id: 'messages', label: lang === 'fr' ? 'Messagerie école' : 'Messages', icon: MessageSquare },
    { id: 'security', label: lang === 'fr' ? 'Sécurité' : 'Account Security', icon: ShieldCheck },
  ];

  const dayNames = lang === 'fr' ? DAY_NAMES_FR : DAY_NAMES_EN;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col lg:flex-row">
      <aside className="lg:w-68 lg:shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <span className="font-display font-bold text-base tracking-tight block truncate">{school.name}</span>
            <span className="text-[11px] font-mono text-slate-500 uppercase">
              {lang === 'fr' ? 'Portail Élève' : 'Student Portal'}
            </span>
          </div>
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
          <div className="pb-4 border-b border-slate-200 dark:border-slate-800 text-xs">
            <p className="font-semibold text-sm truncate">{user.full_name}</p>
            <p className="font-mono text-slate-500 mt-0.5 truncate">{data?.student?.student_reg_no || user.email}</p>
            {data?.student?.class_name && (
              <p className="text-slate-600 dark:text-slate-400 mt-1">
                {data.student.class_name}
                {data.student.trade_name ? ` · ${data.student.trade_name}` : ''}
                {data.student.stream_name ? ` · ${data.student.stream_name}` : ''}
              </p>
            )}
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

      <main className="flex-1 min-w-0 p-4 sm:p-8 max-w-5xl space-y-6">
        {bannerError && (
          <div className="p-4 rounded-xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 text-sm text-rose-800 dark:text-rose-200 flex justify-between gap-4">
            <span>{bannerError}</span>
            <button type="button" onClick={() => setBannerError('')} className="text-xs font-semibold underline">
              Dismiss
            </button>
          </div>
        )}
        {bannerSuccess && (
          <div className="p-4 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-sm text-emerald-800 dark:text-emerald-200 flex justify-between gap-4">
            <span>{bannerSuccess}</span>
            <button type="button" onClick={() => setBannerSuccess('')} className="text-xs font-semibold underline">
              Dismiss
            </button>
          </div>
        )}

        {!data ? (
          <div className="p-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-sm text-slate-500">
            {lang === 'fr' ? 'Chargement du dossier élève...' : 'Loading your student portal...'}
          </div>
        ) : (
          <>
            {tab === 'overview' && (
              <div className="space-y-6">
                <div>
                  <h1 className="font-display text-2xl font-bold">{data.student.full_name}</h1>
                  <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
                    {data.student.student_reg_no} · {data.student.class_name || 'Unassigned Class'} ·{' '}
                    {data.student.academic_year_name || 'Current Year'}
                  </p>
                </div>

                <div className="grid sm:grid-cols-3 gap-4 text-xs">
                  <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <span className="text-slate-500">{lang === 'fr' ? 'Notes publiées' : 'Published Subjects'}</span>
                    <p className="mt-2 font-mono text-2xl font-bold">{data.results.length}</p>
                  </div>
                  <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <span className="text-slate-500">{lang === 'fr' ? 'Enregistrements de présence' : 'Attendance Entries'}</span>
                    <p className="mt-2 font-mono text-2xl font-bold">{data.attendance.length}</p>
                  </div>
                  <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                    <span className="text-slate-500 inline-flex items-center gap-1">
                      <Wallet className="w-3.5 h-3.5" /> {lang === 'fr' ? 'Solde scolarité (lecture seule)' : 'Fee Balance (Read-only)'}
                    </span>
                    <p className="mt-2 font-mono text-xl font-bold tabular-nums">
                      {formatMoney(data.feeSummary.balance, school.currency, lang)}
                    </p>
                  </div>
                </div>

                <div className="grid md:grid-cols-2 gap-6 text-xs">
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                    <h2 className="font-display text-base font-bold">
                      {lang === 'fr' ? 'Événements scolaires à venir' : 'Upcoming School Events'}
                    </h2>
                    {data.events.length === 0 ? (
                      <p className="text-slate-500">No upcoming events posted.</p>
                    ) : (
                      <div className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.events.slice(0, 6).map((ev) => (
                          <div key={ev.id} className="py-2">
                            <p className="font-semibold">{lang === 'fr' ? ev.title_fr || ev.title_en : ev.title_en}</p>
                            <p className="font-mono text-slate-500">
                              {ev.start_date} {ev.location ? `· ${ev.location}` : ''}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                    <h2 className="font-display text-base font-bold">
                      {lang === 'fr' ? 'Résumé des frais scolaires' : 'Tuition Invoices Summary'}
                    </h2>
                    <p className="text-slate-500">
                      {lang === 'fr'
                        ? 'Les paiements et preuves Mobile Money sont gérés par votre parent ou tuteur.'
                        : 'Tuition payments and Mobile Money proofs are submitted through the Parent Portal.'}
                    </p>
                    {data.invoices.map((inv) => (
                      <div key={inv.id} className="p-2.5 rounded-lg border border-slate-100 dark:border-slate-800 flex justify-between">
                        <div>
                          <p className="font-semibold">{inv.title}</p>
                          <p className="font-mono text-slate-500">{inv.invoice_number} · {inv.status}</p>
                        </div>
                        <span className="font-mono font-bold tabular-nums">
                          {formatMoney(Math.max(0, inv.total_amount - inv.confirmed_paid), school.currency, lang)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {tab === 'academics' && (
              <div className="space-y-6 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h1 className="font-display text-2xl font-bold">
                      {lang === 'fr' ? 'Notes publiées & Relevé cumulatif' : 'Published Academic Marks & Transcript'}
                    </h1>
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      {lang === 'fr' ? 'Seules les notes validées et publiées sont affichées.' : 'Only finalized marks published by school administration are visible.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleLoadTranscript}
                    className="px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold"
                  >
                    {lang === 'fr' ? 'Charger le relevé cumulatif' : 'Load Cumulative Transcript'}
                  </button>
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 overflow-x-auto">
                  {data.results.length === 0 ? (
                    <p className="text-slate-500">No published academic results yet.</p>
                  ) : (
                    <table className="w-full text-left">
                      <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <tr>
                          <th className="py-2 pr-3">Term</th>
                          <th className="py-2 pr-3">Subject</th>
                          <th className="py-2 pr-3 text-right">Coef</th>
                          <th className="py-2 pr-3 text-right">CA</th>
                          <th className="py-2 pr-3 text-right">Exam</th>
                          <th className="py-2 pr-3 text-right">Final /20</th>
                          <th className="py-2">Grade</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {data.results.map((r) => (
                          <tr key={r.id}>
                            <td className="py-2 pr-3 font-mono">{r.term}</td>
                            <td className="py-2 pr-3 font-semibold">{r.subject_code} — {r.subject_name}</td>
                            <td className="py-2 pr-3 text-right font-mono">{r.coefficient}</td>
                            <td className="py-2 pr-3 text-right font-mono">{Number(r.ca_score).toFixed(1)}</td>
                            <td className="py-2 pr-3 text-right font-mono">{Number(r.exam_score).toFixed(1)}</td>
                            <td className="py-2 pr-3 text-right font-mono font-bold">{Number(r.total_score).toFixed(2)}</td>
                            <td className="py-2 font-mono font-bold">{r.grade_letter}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>

                {transcript && (
                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-white dark:bg-slate-900 p-5 space-y-2">
                    <h2 className="font-display text-base font-bold">
                      Cumulative Average: {transcript.cumulativeAverage.toFixed(2)} / 20 (Total Coefficient: {transcript.totalCoefficient})
                    </h2>
                    <p className="text-slate-500">Aggregated across {transcript.results.length} published subject evaluations.</p>
                  </div>
                )}
              </div>
            )}

            {tab === 'schedule' && (
              <div className="grid md:grid-cols-2 gap-6 text-xs">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                  <h2 className="font-display text-base font-bold flex items-center gap-2">
                    <Clock className="w-4 h-4" /> Class Timetable ({data.timetable.length})
                  </h2>
                  {data.timetable.length === 0 ? (
                    <p className="text-slate-500">No timetable slots published for your class.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {data.timetable.map((slot) => (
                        <div key={slot.id} className="py-2">
                          <p className="font-semibold">
                            {dayNames[slot.day_of_week] || `Day ${slot.day_of_week}`} · {slot.start_time}–{slot.end_time} · {slot.subject_name}
                          </p>
                          <p className="text-slate-500">
                            {slot.teacher_name || 'Staff'} {slot.room_label ? `· Room ${slot.room_label}` : ''}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
                  <h2 className="font-display text-base font-bold">Attendance Record ({data.attendance.length})</h2>
                  {data.attendance.length === 0 ? (
                    <p className="text-slate-500">No attendance logs recorded yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
                      {data.attendance.map((att) => (
                        <div key={att.id} className="py-2 flex justify-between gap-2">
                          <div>
                            <p className="font-mono font-semibold">{att.attendance_date}</p>
                            {att.note && <p className="text-slate-500">{att.note}</p>}
                          </div>
                          <span className="font-mono font-bold">{att.status}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {tab === 'resources' && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3 text-xs">
                <h1 className="font-display text-xl font-bold">
                  {lang === 'fr' ? 'Ressources pédagogiques & Supports' : 'Class Learning Resources & Materials'}
                </h1>
                {!data.modules.resources_enabled ? (
                  <p className="text-slate-500">The learning resources module is disabled by school administration.</p>
                ) : data.resources.length === 0 ? (
                  <p className="text-slate-500">No study resources published for your class yet.</p>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-3">
                    {data.resources.map((res) => (
                      <div key={res.id} className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
                        <p className="font-bold text-sm">{res.title}</p>
                        <p className="font-mono text-slate-500">
                          {res.resource_type} {res.subject_name ? `· ${res.subject_name}` : ''}
                        </p>
                        {res.description && <p className="text-slate-600 dark:text-slate-400">{res.description}</p>}
                        <p className="font-mono break-all text-[#0F2942] dark:text-amber-400 pt-1">{res.url_or_ref}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {tab === 'messages' && (
              <div className="space-y-6 text-xs">
                <form
                  onSubmit={handleSendMessage}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3"
                >
                  <h2 className="font-display text-base font-bold">
                    {lang === 'fr' ? 'Contacter un enseignant ou la direction' : 'Message Teachers or Administration'}
                  </h2>
                  <div className="grid sm:grid-cols-2 gap-3">
                    <select
                      value={msgForm.recipientUserId}
                      onChange={(e) => setMsgForm({ ...msgForm, recipientUserId: e.target.value })}
                      className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">School Administration Desk</option>
                      {contacts.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.full_name} ({c.role.replace(/_/g, ' ')})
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
                    placeholder="Write your question or academic inquiry..."
                    value={msgForm.body}
                    onChange={(e) => setMsgForm({ ...msgForm, body: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                  <button type="submit" className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold">
                    Send Message
                  </button>
                </form>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-3">
                  <h2 className="font-display text-base font-bold">Inbox & Sent ({data.messages.length})</h2>
                  {data.messages.length === 0 ? (
                    <p className="text-slate-500">No messages yet.</p>
                  ) : (
                    data.messages.map((m) => (
                      <div key={m.id} className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 space-y-1">
                        <div className="flex justify-between gap-2">
                          <span className="font-bold">{m.subject}</span>
                          <span className="font-mono text-slate-500">
                            {m.sender_name} → {m.recipient_name || 'Administration'}
                          </span>
                        </div>
                        <p className="whitespace-pre-line">{m.body}</p>
                      </div>
                    ))
                  )}
                </div>
              </div>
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
          </>
        )}
      </main>
    </div>
  );
}
