import { useEffect, useState } from 'react';
import { Award, CheckCircle2, ImagePlus, PenTool, ShieldCheck, Upload } from 'lucide-react';
import { apiFormData, apiJson, fetchAuthenticatedBlob, resolveApiUrl } from '../../api';
import type { AdminSignature, BrandingAsset, School } from '../../types';
import { SignaturePad } from '../SignaturePad';

interface BrandingAndSignaturePanelProps {
  school: School | null;
  canSettings: boolean;
  canSignature: boolean;
  onNotify: (type: 'success' | 'error', msg: string) => void;
  onSchoolUpdated: (school: School) => void;
}

const ASSET_TYPES: Array<{ value: BrandingAsset['asset_type']; label: string }> = [
  { value: 'MAIN_LOGO', label: 'Primary School Logo' },
  { value: 'ALT_LOGO', label: 'Secondary / Emblem Logo' },
  { value: 'LIGHT_LOGO', label: 'Light Logo (Dark Backgrounds)' },
  { value: 'DARK_LOGO', label: 'Dark Logo (Light Backgrounds)' },
  { value: 'FAVICON', label: 'Browser Favicon (ICO / PNG / SVG)' },
  { value: 'APP_ICON', label: 'App / Mobile Icon' },
  { value: 'STAMP', label: 'Official School Stamp / Seal' },
  { value: 'LETTERHEAD', label: 'Official Letterhead Header' },
  { value: 'BANNER', label: 'Public Banner / Campus Header' },
];

export function BrandingAndSignaturePanel({
  school,
  canSettings,
  canSignature,
  onNotify,
  onSchoolUpdated,
}: BrandingAndSignaturePanelProps) {
  const [profile, setProfile] = useState<Record<string, string>>({});
  const [savingProfile, setSavingProfile] = useState(false);

  const [assets, setAssets] = useState<BrandingAsset[]>([]);
  const [uploadAssetType, setUploadAssetType] = useState<BrandingAsset['asset_type']>('MAIN_LOGO');
  const [assetFile, setAssetFile] = useState<File | null>(null);
  const [uploadingAsset, setUploadingAsset] = useState(false);

  const [signatures, setSignatures] = useState<AdminSignature[]>([]);
  const [stamps, setStamps] = useState<Array<{ id: number; original_filename: string; is_active: number }>>([]);
  const [sigPreviewUrls, setSigPreviewUrls] = useState<Record<number, string>>({});
  const [sigMode, setSigMode] = useState<'DRAWN' | 'UPLOAD'>('DRAWN');
  const [drawnPng, setDrawnPng] = useState<string | null>(null);
  const [sigFile, setSigFile] = useState<File | null>(null);
  const [sigForm, setSigForm] = useState({
    adminFullName: '',
    officialDesignation: '',
    stampAssetId: '',
    signatureDate: new Date().toISOString().slice(0, 10),
  });
  const [savingSig, setSavingSig] = useState(false);

  useEffect(() => {
    if (!school) return;
    setProfile({
      name: school.name || '',
      short_name: school.short_name || '',
      legal_name: school.legal_name || '',
      school_type: school.school_type || '',
      slogan: school.slogan || '',
      registration_number: school.registration_number || '',
      authorization_ref: school.authorization_ref || '',
      tax_id: school.tax_id || '',
      address: school.address || '',
      postal_address: school.postal_address || '',
      city: school.city || '',
      region: school.region || '',
      division: school.division || '',
      country: school.country || 'CM',
      currency: school.currency || 'XAF',
      gps_location: school.gps_location || '',
      phone: school.phone || '',
      secondary_phone: school.secondary_phone || '',
      whatsapp_contact: school.whatsapp_contact || '',
      email: school.email || '',
      admissions_email: school.admissions_email || '',
      finance_email: school.finance_email || '',
      admin_email: school.admin_email || '',
      website: school.website || '',
      opening_hours: school.opening_hours || '',
      default_language: school.default_language || 'en',
      authorized_signatory_name: school.authorized_signatory_name || '',
      authorized_signatory_title: school.authorized_signatory_title || '',
      receipt_declaration: school.receipt_declaration || '',
      seo_title: school.seo_title || '',
      seo_description: school.seo_description || '',
      seo_keywords: school.seo_keywords || '',
      public_description: school.public_description || '',
      academic_programmes: school.academic_programmes || '',
      facilities: school.facilities || '',
      copyright_text: school.copyright_text || '',
      footer_description: school.footer_description || '',
      emergency_contact_info: school.emergency_contact_info || '',
    });
    setSigForm((p) => ({
      ...p,
      adminFullName: p.adminFullName || school.authorized_signatory_name || '',
      officialDesignation: p.officialDesignation || school.authorized_signatory_title || 'Principal / Bursar',
    }));
  }, [school]);

  async function loadAssetsAndSignatures() {
    try {
      const requests: Array<Promise<unknown>> = [apiJson<{ assets: BrandingAsset[] }>('/api/school/branding-assets')];
      if (canSignature) {
        requests.push(
          apiJson<{
            signatures: AdminSignature[];
            stamps: Array<{ id: number; original_filename: string; is_active: number }>;
          }>('/api/school/signatures')
        );
      }
      const results = await Promise.all(requests);
      const aRes = results[0] as { assets: BrandingAsset[] };
      setAssets(aRes.assets);

      if (canSignature && results[1]) {
        const sRes = results[1] as {
          signatures: AdminSignature[];
          stamps: Array<{ id: number; original_filename: string; is_active: number }>;
        };
        setSignatures(sRes.signatures);
        setStamps(sRes.stamps);

        const nextUrls: Record<number, string> = {};
        await Promise.all(
          sRes.signatures.slice(0, 6).map(async (sig) => {
            try {
              const { blobUrl } = await fetchAuthenticatedBlob(`/api/school/signatures/${sig.id}/image`);
              nextUrls[sig.id] = blobUrl;
            } catch {
              // ignore single preview failure
            }
          })
        );
        setSigPreviewUrls(nextUrls);
      }
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  useEffect(() => {
    loadAssetsAndSignatures();
  }, [school?.id, canSignature]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await apiJson<{ school: School }>('/api/school/settings', {
        method: 'PATCH',
        body: JSON.stringify(profile),
      });
      onSchoolUpdated(res.school);
      onNotify('success', 'Institutional profile, contact desk, SEO, and receipt credentials updated.');
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setSavingProfile(false);
    }
  }

  async function uploadBrandingAsset(e: React.FormEvent) {
    e.preventDefault();
    if (!assetFile) {
      onNotify('error', 'Choose an image file first.');
      return;
    }
    setUploadingAsset(true);
    try {
      const fd = new FormData();
      fd.append('assetType', uploadAssetType);
      fd.append('asset', assetFile);
      await apiFormData('/api/school/branding-assets', fd);
      setAssetFile(null);
      onNotify('success', `${uploadAssetType.replace(/_/g, ' ')} uploaded and activated.`);
      await loadAssetsAndSignatures();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setUploadingAsset(false);
    }
  }

  async function activateAsset(id: number) {
    try {
      await apiJson(`/api/school/branding-assets/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: true }),
      });
      onNotify('success', 'Branding asset activated.');
      await loadAssetsAndSignatures();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function saveSignature(e: React.FormEvent) {
    e.preventDefault();
    if (!sigForm.adminFullName.trim() || !sigForm.officialDesignation.trim()) {
      onNotify('error', 'Signatory full name and official designation are required.');
      return;
    }
    if (sigMode === 'DRAWN' && !drawnPng) {
      onNotify('error', 'Please draw a signature inside the canvas pad before saving.');
      return;
    }
    if (sigMode === 'UPLOAD' && !sigFile) {
      onNotify('error', 'Select a PNG/JPG signature image to upload.');
      return;
    }
    setSavingSig(true);
    try {
      const fd = new FormData();
      fd.append('adminFullName', sigForm.adminFullName.trim());
      fd.append('officialDesignation', sigForm.officialDesignation.trim());
      fd.append('signatureMode', sigMode);
      fd.append('signatureDate', sigForm.signatureDate);
      if (sigForm.stampAssetId) fd.append('stampAssetId', sigForm.stampAssetId);
      if (sigMode === 'UPLOAD' && sigFile) {
        fd.append('signature', sigFile);
      } else if (drawnPng) {
        fd.append('signatureDataUrl', drawnPng);
      }

      const res = await apiFormData<{ id: number; version: number }>('/api/school/signatures', fd);
      setSigFile(null);
      setDrawnPng(null);
      onNotify('success', `Official receipt signature v${res.version} saved and activated. Historical signatures are preserved.`);
      await loadAssetsAndSignatures();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setSavingSig(false);
    }
  }

  async function activateSignature(id: number) {
    try {
      await apiJson(`/api/school/signatures/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: true }),
      });
      onNotify('success', 'Selected signature version activated for new receipts.');
      await loadAssetsAndSignatures();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold">Institutional Profile, Branding &amp; Official Receipt Signatures</h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
          Configure verified school identity, upload logos/favico/stamps, and record versioned digital administrator signatures stamped onto official PDF receipts.
        </p>
      </div>

      {/* Section 20: Official Receipt Digital Signature */}
      {canSignature && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
            <div>
              <h2 className="font-display text-lg font-bold flex items-center gap-2">
                <PenTool className="w-5 h-5 text-[#0F2942] dark:text-amber-400" />
                Official Digital Receipt Signature Configuration
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Every confirmed PDF receipt embeds the active signature, school stamp (if PNG/JPEG), approving administrator identity, and SHA-256 checksum. Older signatures are never overwritten.
              </p>
            </div>
            <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-1 bg-slate-50 dark:bg-slate-950 text-xs font-semibold">
              <button
                type="button"
                onClick={() => setSigMode('DRAWN')}
                className={`px-3 py-1.5 rounded-md ${sigMode === 'DRAWN' ? 'bg-[#0F2942] text-white dark:bg-amber-600' : 'text-slate-600 dark:text-slate-300'}`}
              >
                Draw Digital Signature
              </button>
              <button
                type="button"
                onClick={() => setSigMode('UPLOAD')}
                className={`px-3 py-1.5 rounded-md ${sigMode === 'UPLOAD' ? 'bg-[#0F2942] text-white dark:bg-amber-600' : 'text-slate-600 dark:text-slate-300'}`}
              >
                Upload PNG / JPG Signature
              </button>
            </div>
          </div>

          <form onSubmit={saveSignature} className="grid lg:grid-cols-12 gap-6 text-xs">
            <div className="lg:col-span-6 space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">Authorized Signatory Name *</label>
                  <input
                    required
                    placeholder="e.g. Dr. Nkeng Emmanuel"
                    value={sigForm.adminFullName}
                    onChange={(e) => setSigForm({ ...sigForm, adminFullName: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">Official Designation *</label>
                  <input
                    required
                    placeholder="e.g. Principal / School Bursar"
                    value={sigForm.officialDesignation}
                    onChange={(e) => setSigForm({ ...sigForm, officialDesignation: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">Effective Date</label>
                  <input
                    type="date"
                    value={sigForm.signatureDate}
                    onChange={(e) => setSigForm({ ...sigForm, signatureDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-500 mb-1">Link Official Stamp (optional)</label>
                  <select
                    value={sigForm.stampAssetId}
                    onChange={(e) => setSigForm({ ...sigForm, stampAssetId: e.target.value })}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  >
                    <option value="">Auto / Active School Stamp</option>
                    {stamps.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.original_filename} {st.is_active ? '(Active)' : ''}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {sigMode === 'DRAWN' ? (
                <SignaturePad onChangeDataUrl={setDrawnPng} />
              ) : (
                <div className="p-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 space-y-2">
                  <label className="block font-semibold text-slate-600 dark:text-slate-300">
                    Upload Transparent PNG or JPG Signature (max 5 MB)
                  </label>
                  <input
                    type="file"
                    accept=".png,.jpg,.jpeg,.webp"
                    onChange={(e) => setSigFile(e.target.files?.[0] ?? null)}
                    className="w-full"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={savingSig}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold hover:opacity-95 disabled:opacity-50"
              >
                <ShieldCheck className="w-4 h-4" />
                {savingSig ? 'Saving Versioned Signature...' : 'Save & Activate Official Signature'}
              </button>
            </div>

            <div className="lg:col-span-6 space-y-3">
              <h3 className="font-bold text-sm text-slate-700 dark:text-slate-200">
                Signature Version History ({signatures.length})
              </h3>
              {signatures.length === 0 ? (
                <p className="text-slate-500 py-4">
                  No digital signature configured yet. Receipts will use text signatory fallback until a signature is saved.
                </p>
              ) : (
                <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                  {signatures.map((sig) => (
                    <div
                      key={sig.id}
                      className={`p-3 rounded-lg border flex items-center justify-between gap-3 ${
                        sig.is_active
                          ? 'border-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-28 h-12 rounded border border-slate-200 dark:border-slate-700 bg-white flex items-center justify-center overflow-hidden shrink-0">
                          {sigPreviewUrls[sig.id] ? (
                            <img src={sigPreviewUrls[sig.id]} alt={`Signature v${sig.version}`} className="max-h-11 object-contain" />
                          ) : (
                            <span className="text-[10px] text-slate-400">v{sig.version}</span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold truncate">
                            v{sig.version} · {sig.admin_full_name}
                          </p>
                          <p className="text-slate-500 truncate">
                            {sig.official_designation} · {sig.signature_mode} · {sig.signature_date}
                          </p>
                        </div>
                      </div>
                      {sig.is_active ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" /> Active
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => activateSignature(sig.id)}
                          className="px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold shrink-0"
                        >
                          Activate
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </form>
        </div>
      )}

      {/* Section 19: Institutional Branding Assets */}
      {canSettings && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-bold flex items-center gap-2">
              <ImagePlus className="w-5 h-5 text-[#0F2942] dark:text-amber-400" />
              School Logos, Favicon, Official Stamp &amp; Letterhead Assets
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Accepts PNG, JPG, WebP, or sanitized SVG (max 5 MB). Note: Upload PNG or JPG for Primary Logo and Stamp so PDFKit embeds them directly onto official A4 receipts.
            </p>
          </div>

          <form onSubmit={uploadBrandingAsset} className="grid sm:grid-cols-12 gap-3 text-xs items-end">
            <div className="sm:col-span-4">
              <label className="block font-semibold text-slate-500 mb-1">Asset Slot</label>
              <select
                value={uploadAssetType}
                onChange={(e) => setUploadAssetType(e.target.value as BrandingAsset['asset_type'])}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                {ASSET_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="sm:col-span-5">
              <label className="block font-semibold text-slate-500 mb-1">Image File (PNG, JPG, WebP, SVG)</label>
              <input
                required
                type="file"
                accept=".png,.jpg,.jpeg,.webp,.svg"
                onChange={(e) => setAssetFile(e.target.files?.[0] ?? null)}
                className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={uploadingAsset}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C] disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploadingAsset ? 'Uploading...' : 'Upload & Activate'}
              </button>
            </div>
          </form>

          {assets.length > 0 && (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {assets.map((a) => (
                <div
                  key={a.id}
                  className={`p-3 rounded-lg border flex items-center gap-3 ${
                    a.is_active
                      ? 'border-emerald-400 bg-emerald-50/30 dark:bg-emerald-950/15'
                      : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <img
                    src={resolveApiUrl(`/api/public/branding-assets/${a.id}`)}
                    alt={a.asset_type}
                    className="w-12 h-12 rounded border border-slate-200 dark:border-slate-700 object-contain bg-white shrink-0"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold truncate">{a.asset_type.replace(/_/g, ' ')}</p>
                    <p className="text-slate-500 truncate">{a.original_filename}</p>
                    {a.is_active ? (
                      <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Active</span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => activateAsset(a.id)}
                        className="text-[#0F2942] dark:text-amber-400 font-semibold underline"
                      >
                        Set Active
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Section 19: Expanded Institutional Identity & Contact Profile */}
      {canSettings && (
        <form
          onSubmit={saveProfile}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 text-xs"
        >
          <div className="border-b border-slate-200 dark:border-slate-800 pb-3">
            <h2 className="font-display text-lg font-bold flex items-center gap-2">
              <Award className="w-5 h-5 text-[#0F2942] dark:text-amber-400" />
              Institutional Profile, Governance, Contacts &amp; SEO
            </h2>
            <p className="text-slate-500 mt-0.5">
              Verified registration numbers and tax IDs stored here populate your official receipts and public institutional pages. Leave blank if unissued.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {[
              ['name', 'Official School Name'],
              ['short_name', 'Short Name / Acronym'],
              ['legal_name', 'Legal Registered Entity Name'],
              ['school_type', 'School Type (Bilingual, Technical, Grammar...)'],
              ['slogan', 'School Motto / Slogan'],
              ['registration_number', 'Ministry Registration / Order No'],
              ['authorization_ref', 'MINESEC / MINEDUB Authorization Ref'],
              ['tax_id', 'Verified NIU / Tax ID'],
              ['country', 'Country Code (e.g. CM)'],
              ['region', 'Region'],
              ['division', 'Division / Department'],
              ['city', 'City / Town'],
              ['address', 'Street / Campus Location'],
              ['postal_address', 'Postal Box (B.P. / P.O. Box)'],
              ['gps_location', 'GPS Coordinates / Landmark'],
              ['currency', 'Currency (XAF, USD, EUR)'],
              ['phone', 'Primary Phone'],
              ['secondary_phone', 'Secondary Phone'],
              ['whatsapp_contact', 'Official WhatsApp Desk'],
              ['email', 'General Email'],
              ['admissions_email', 'Admissions Desk Email'],
              ['finance_email', 'Bursar / Finance Email'],
              ['admin_email', 'Administration Email'],
              ['website', 'Official Custom Domain / URL'],
              ['opening_hours', 'Office Opening Hours'],
              ['authorized_signatory_name', 'Default Receipt Signatory Name'],
              ['authorized_signatory_title', 'Default Signatory Title'],
              ['seo_title', 'Public SEO Title'],
              ['seo_keywords', 'SEO Keywords'],
              ['copyright_text', 'Footer Copyright Text'],
            ].map(([key, label]) => (
              <div key={key}>
                <label className="block font-semibold text-slate-500 mb-1">{label}</label>
                <input
                  value={profile[key] ?? ''}
                  onChange={(e) => setProfile({ ...profile, [key]: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>
            ))}
            <div>
              <label className="block font-semibold text-slate-500 mb-1">Default Public Language</label>
              <select
                value={profile.default_language ?? 'en'}
                onChange={(e) => setProfile({ ...profile, default_language: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              >
                <option value="en">English (EN)</option>
                <option value="fr">Français (FR)</option>
              </select>
            </div>
          </div>

          <div className="grid md:grid-cols-2 gap-3">
            <div>
              <label className="block font-semibold text-slate-500 mb-1">Public School Description</label>
              <textarea
                rows={3}
                value={profile.public_description ?? ''}
                onChange={(e) => setProfile({ ...profile, public_description: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-500 mb-1">SEO Meta Description</label>
              <textarea
                rows={3}
                value={profile.seo_description ?? ''}
                onChange={(e) => setProfile({ ...profile, seo_description: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-500 mb-1">Academic Programmes Overview</label>
              <textarea
                rows={2}
                value={profile.academic_programmes ?? ''}
                onChange={(e) => setProfile({ ...profile, academic_programmes: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-500 mb-1">Official Receipt Declaration</label>
              <textarea
                rows={2}
                value={profile.receipt_declaration ?? ''}
                onChange={(e) => setProfile({ ...profile, receipt_declaration: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-500 mb-1">Campus Facilities Summary</label>
              <textarea
                rows={2}
                value={profile.facilities ?? ''}
                onChange={(e) => setProfile({ ...profile, facilities: e.target.value })}
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-500 mb-1">Footer Description &amp; Emergency Info</label>
              <textarea
                rows={2}
                value={profile.emergency_contact_info ?? ''}
                onChange={(e) => setProfile({ ...profile, emergency_contact_info: e.target.value })}
                placeholder="Emergency duty desk phone / campus security hours"
                className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={savingProfile}
            className="px-5 py-2.5 rounded-lg bg-[#0F2942] text-white font-semibold hover:bg-[#163A5C] disabled:opacity-50"
          >
            {savingProfile ? 'Saving Profile...' : 'Save Complete Institutional Profile'}
          </button>
        </form>
      )}
    </div>
  );
}
