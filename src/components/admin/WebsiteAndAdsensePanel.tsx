import { useEffect, useState } from 'react';
import { CheckCircle2, ExternalLink, FileText, Globe, Plus, ShieldCheck, XCircle } from 'lucide-react';
import { apiJson } from '../../api';
import type { PublicPage, School, WebsiteAdSettings, WebsiteReadiness } from '../../types';

interface WebsiteAndAdsensePanelProps {
  school: School | null;
  onNotify: (type: 'success' | 'error', msg: string) => void;
}

export function WebsiteAndAdsensePanel({ school, onNotify }: WebsiteAndAdsensePanelProps) {
  const [pages, setPages] = useState<PublicPage[]>([]);
  const [selectedSlug, setSelectedSlug] = useState('home');
  const [newCustomSlug, setNewCustomSlug] = useState('');
  const [pageDraft, setPageDraft] = useState<PublicPage | null>(null);
  const [savingPage, setSavingPage] = useState(false);

  const [ads, setAds] = useState<WebsiteAdSettings>({
    adsense_publisher_id: '',
    auto_ads_enabled: 0,
    ads_enabled: 0,
    ad_units_json: '{}',
    placements_json: '{"header":false,"sidebar":true,"in_content":false,"footer":false}',
    show_desktop: 1,
    show_mobile: 1,
    ads_txt_content: '',
    cookie_consent_enabled: 1,
  });
  const [placements, setPlacements] = useState({
    header: false,
    sidebar: true,
    in_content: false,
    footer: false,
  });
  const [savingAds, setSavingAds] = useState(false);

  const [readiness, setReadiness] = useState<WebsiteReadiness | null>(null);

  async function loadWebsiteConfig() {
    try {
      const [pRes, aRes, rRes] = await Promise.all([
        apiJson<{ pages: PublicPage[] }>('/api/school/public-pages'),
        apiJson<{ settings: WebsiteAdSettings }>('/api/school/website-ads'),
        apiJson<WebsiteReadiness>('/api/school/website-readiness'),
      ]);
      setPages(pRes.pages);
      const active = pRes.pages.find((p) => p.slug === selectedSlug) ?? pRes.pages[0] ?? null;
      setPageDraft(active);
      if (active) setSelectedSlug(active.slug);

      setAds(aRes.settings);
      try {
        const pl = JSON.parse(aRes.settings.placements_json || '{}');
        setPlacements({
          header: Boolean(pl.header),
          sidebar: Boolean(pl.sidebar),
          in_content: Boolean(pl.in_content),
          footer: Boolean(pl.footer),
        });
      } catch {
        // default placements
      }
      setReadiness(rRes);
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  useEffect(() => {
    loadWebsiteConfig();
  }, [school?.id]);

  function selectPage(slug: string) {
    setSelectedSlug(slug);
    const found = pages.find((p) => p.slug === slug) ?? null;
    setPageDraft(found);
  }

  function createCustomPageDraft() {
    const clean = newCustomSlug
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/^-+|-+$/g, '');
    if (!clean) {
      onNotify('error', 'Enter a valid URL slug (e.g. boarding-life).');
      return;
    }
    const existing = pages.find((p) => p.slug === clean);
    if (existing) {
      selectPage(clean);
      setNewCustomSlug('');
      return;
    }
    const blank: PublicPage = {
      slug: clean,
      page_type: 'CUSTOM',
      title_en: clean.replace(/-/g, ' '),
      title_fr: clean.replace(/-/g, ' '),
      summary_en: '',
      summary_fr: '',
      body_en: '',
      body_fr: '',
      seo_title: '',
      seo_description: '',
      status: 'DRAFT',
      show_in_nav: 1,
      show_in_footer: 1,
      sort_order: 12,
      customized: true,
    };
    setPages((prev) => [...prev, blank]);
    setSelectedSlug(clean);
    setPageDraft(blank);
    setNewCustomSlug('');
  }

  async function savePublicPage(e: React.FormEvent) {
    e.preventDefault();
    if (!pageDraft) return;
    setSavingPage(true);
    try {
      await apiJson(`/api/school/public-pages/${encodeURIComponent(pageDraft.slug)}`, {
        method: 'PUT',
        body: JSON.stringify({
          pageType: pageDraft.page_type,
          titleEn: pageDraft.title_en,
          titleFr: pageDraft.title_fr,
          summaryEn: pageDraft.summary_en,
          summaryFr: pageDraft.summary_fr,
          bodyEn: pageDraft.body_en,
          bodyFr: pageDraft.body_fr,
          seoTitle: pageDraft.seo_title,
          seoDescription: pageDraft.seo_description,
          status: pageDraft.status,
          showInNav: Boolean(pageDraft.show_in_nav),
          showInFooter: Boolean(pageDraft.show_in_footer),
          sortOrder: pageDraft.sort_order,
        }),
      });
      onNotify('success', `Public page "/${pageDraft.slug}" saved (${pageDraft.status}).`);
      await loadWebsiteConfig();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setSavingPage(false);
    }
  }

  async function saveAdSenseConfig(e: React.FormEvent) {
    e.preventDefault();
    setSavingAds(true);
    try {
      await apiJson('/api/school/website-ads', {
        method: 'PUT',
        body: JSON.stringify({
          adsensePublisherId: ads.adsense_publisher_id,
          autoAdsEnabled: Boolean(ads.auto_ads_enabled),
          adsEnabled: Boolean(ads.ads_enabled),
          placements,
          showDesktop: Boolean(ads.show_desktop),
          showMobile: Boolean(ads.show_mobile),
          adsTxtContent: ads.ads_txt_content,
          cookieConsentEnabled: Boolean(ads.cookie_consent_enabled),
        }),
      });
      onNotify('success', 'Google AdSense & public compliance settings saved.');
      await loadWebsiteConfig();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setSavingAds(false);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold">Public School Website, Legal Pages &amp; Google AdSense</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Edit bilingual institutional &amp; compliance pages, monitor SEO/AdSense readiness, and configure public-only AdSense placements.
        </p>
      </div>

      {/* Live Technical Readiness Checklist */}
      {readiness && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
            <div>
              <h2 className="font-display text-lg font-bold flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
                Public Website &amp; AdSense Readiness ({readiness.readinessScore}%)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">{readiness.note}</p>
            </div>
            <div className="flex flex-wrap gap-2 text-xs font-semibold">
              <a
                href={readiness.technicalEndpoints.sitemapXml}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                sitemap.xml <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={readiness.technicalEndpoints.robotsTxt}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                robots.txt <ExternalLink className="w-3 h-3" />
              </a>
              <a
                href={readiness.technicalEndpoints.adsTxt}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                ads.txt <ExternalLink className="w-3 h-3" />
              </a>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
            {readiness.checks.map((chk) => (
              <div
                key={chk.key}
                className={`p-3 rounded-lg border flex items-center gap-2.5 ${
                  chk.passed
                    ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20'
                    : 'border-amber-200 dark:border-amber-900/60 bg-amber-50/40 dark:bg-amber-950/20'
                }`}
              >
                {chk.passed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 text-amber-600 shrink-0" />
                )}
                <span>{chk.label}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bilingual Public Pages Editor */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <FileText className="w-5 h-5 text-[#0F2942] dark:text-amber-400" />
            Bilingual Public Pages Manager (EN / FR)
          </h2>
          {school && pageDraft && (
            <a
              href={`/?school=${encodeURIComponent(school.slug)}&page=${encodeURIComponent(pageDraft.slug)}`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              Preview Public Page <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>

        <div className="grid lg:grid-cols-12 gap-6 text-xs">
          <div className="lg:col-span-4 space-y-3">
            <div className="flex gap-2">
              <input
                placeholder="New custom slug (e.g. clubs)"
                value={newCustomSlug}
                onChange={(e) => setNewCustomSlug(e.target.value)}
                className="flex-1 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
              <button
                type="button"
                onClick={createCustomPageDraft}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-[#0F2942] text-white font-semibold"
              >
                <Plus className="w-3.5 h-3.5" /> Add
              </button>
            </div>
            <div className="space-y-1 max-h-96 overflow-y-auto pr-1">
              {pages.map((p) => (
                <button
                  key={p.slug}
                  type="button"
                  onClick={() => selectPage(p.slug)}
                  className={`w-full text-left px-3 py-2 rounded-lg border flex items-center justify-between gap-2 ${
                    selectedSlug === p.slug
                      ? 'border-[#0F2942] bg-slate-100 dark:bg-slate-800 dark:border-amber-500 font-semibold'
                      : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-950'
                  }`}
                >
                  <span className="truncate">
                    /{p.slug} — {p.title_en}
                  </span>
                  <span className="font-mono text-[10px] text-slate-500 shrink-0">{p.status}</span>
                </button>
              ))}
            </div>
          </div>

          {pageDraft && (
            <form onSubmit={savePublicPage} className="lg:col-span-8 space-y-3">
              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">English Title *</label>
                  <input
                    required
                    value={pageDraft.title_en}
                    onChange={(e) => setPageDraft({ ...pageDraft, title_en: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">French Title</label>
                  <input
                    value={pageDraft.title_fr}
                    onChange={(e) => setPageDraft({ ...pageDraft, title_fr: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">Publishing Status</label>
                  <select
                    value={pageDraft.status}
                    onChange={(e) => setPageDraft({ ...pageDraft, status: e.target.value as PublicPage['status'] })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="PUBLISHED">Published</option>
                    <option value="DRAFT">Draft</option>
                    <option value="SCHEDULED">Scheduled</option>
                    <option value="ARCHIVED">Archived</option>
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">English Summary</label>
                  <input
                    value={pageDraft.summary_en}
                    onChange={(e) => setPageDraft({ ...pageDraft, summary_en: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">French Summary</label>
                  <input
                    value={pageDraft.summary_fr}
                    onChange={(e) => setPageDraft({ ...pageDraft, summary_fr: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">English Content Body</label>
                  <textarea
                    rows={5}
                    value={pageDraft.body_en}
                    onChange={(e) => setPageDraft({ ...pageDraft, body_en: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">French Content Body</label>
                  <textarea
                    rows={5}
                    value={pageDraft.body_fr}
                    onChange={(e) => setPageDraft({ ...pageDraft, body_fr: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <input
                  placeholder="SEO Title Override"
                  value={pageDraft.seo_title || ''}
                  onChange={(e) => setPageDraft({ ...pageDraft, seo_title: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
                <input
                  placeholder="SEO Description Override"
                  value={pageDraft.seo_description || ''}
                  onChange={(e) => setPageDraft({ ...pageDraft, seo_description: e.target.value })}
                  className="px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap gap-4">
                  <label className="flex items-center gap-1.5 font-semibold">
                    <input
                      type="checkbox"
                      checked={Boolean(pageDraft.show_in_nav)}
                      onChange={(e) => setPageDraft({ ...pageDraft, show_in_nav: e.target.checked ? 1 : 0 })}
                    />
                    Show in Header Menu
                  </label>
                  <label className="flex items-center gap-1.5 font-semibold">
                    <input
                      type="checkbox"
                      checked={Boolean(pageDraft.show_in_footer)}
                      onChange={(e) => setPageDraft({ ...pageDraft, show_in_footer: e.target.checked ? 1 : 0 })}
                    />
                    Show in Footer Menu
                  </label>
                </div>
                <button
                  type="submit"
                  disabled={savingPage}
                  className="px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C] disabled:opacity-50"
                >
                  {savingPage ? 'Saving Page...' : `Save "/${pageDraft.slug}"`}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      {/* Google AdSense & Public Placement Controls */}
      <form
        onSubmit={saveAdSenseConfig}
        className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 text-xs"
      >
        <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
          <h2 className="font-display text-lg font-bold flex items-center gap-2">
            <Globe className="w-5 h-5 text-[#0F2942] dark:text-amber-400" />
            Google AdSense, Ads.txt &amp; Cookie Compliance
          </h2>
          <p className="text-slate-500 mt-0.5">
            Strict exclusion policy: Ads are permanently disabled on Admin Dashboards, Authentication Modals, Parent Portals, Mobile Money Proof Upload screens, and Receipt Verification lookups.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <div>
            <label className="block font-semibold text-slate-500 mb-1">Google AdSense Publisher ID</label>
            <input
              placeholder="ca-pub-XXXXXXXXXXXXXXXX"
              value={ads.adsense_publisher_id}
              onChange={(e) => setAds({ ...ads, adsense_publisher_id: e.target.value })}
              className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold text-slate-500 mb-1">Custom ads.txt Lines (optional override)</label>
            <input
              placeholder="google.com, pub-XXXXXXXXXXXXXXXX, DIRECT, f08c47fec0942fa0"
              value={ads.ads_txt_content || ''}
              onChange={(e) => setAds({ ...ads, ads_txt_content: e.target.value })}
              className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
            />
          </div>
        </div>

        <div className="flex flex-wrap gap-5 pt-1">
          <label className="flex items-center gap-1.5 font-semibold">
            <input
              type="checkbox"
              checked={Boolean(ads.ads_enabled)}
              onChange={(e) => setAds({ ...ads, ads_enabled: e.target.checked ? 1 : 0 })}
            />
            Enable Ads on Eligible Public Pages
          </label>
          <label className="flex items-center gap-1.5 font-semibold">
            <input
              type="checkbox"
              checked={Boolean(ads.auto_ads_enabled)}
              onChange={(e) => setAds({ ...ads, auto_ads_enabled: e.target.checked ? 1 : 0 })}
            />
            Auto Ads Mode
          </label>
          <label className="flex items-center gap-1.5 font-semibold">
            <input
              type="checkbox"
              checked={Boolean(ads.cookie_consent_enabled)}
              onChange={(e) => setAds({ ...ads, cookie_consent_enabled: e.target.checked ? 1 : 0 })}
            />
            Show Cookie Consent Bar
          </label>
          <label className="flex items-center gap-1.5 font-semibold">
            <input
              type="checkbox"
              checked={Boolean(ads.show_desktop)}
              onChange={(e) => setAds({ ...ads, show_desktop: e.target.checked ? 1 : 0 })}
            />
            Desktop Viewports
          </label>
          <label className="flex items-center gap-1.5 font-semibold">
            <input
              type="checkbox"
              checked={Boolean(ads.show_mobile)}
              onChange={(e) => setAds({ ...ads, show_mobile: e.target.checked ? 1 : 0 })}
            />
            Mobile Viewports
          </label>
        </div>

        <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
          <span className="font-semibold text-slate-600 dark:text-slate-300 block">Public Page Ad Placements</span>
          <div className="flex flex-wrap gap-4">
            {(['header', 'sidebar', 'in_content', 'footer'] as const).map((slot) => (
              <label key={slot} className="flex items-center gap-1.5 capitalize">
                <input
                  type="checkbox"
                  checked={placements[slot]}
                  onChange={(e) => setPlacements({ ...placements, [slot]: e.target.checked })}
                />
                {slot.replace('_', ' ')} slot
              </label>
            ))}
          </div>
        </div>

        <button
          type="submit"
          disabled={savingAds}
          className="px-5 py-2.5 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C] disabled:opacity-50"
        >
          {savingAds ? 'Saving...' : 'Save Website Advertising & Compliance Settings'}
        </button>
      </form>
    </div>
  );
}
