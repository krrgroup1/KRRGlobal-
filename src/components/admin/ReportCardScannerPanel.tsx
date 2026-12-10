import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Eye,
  FileSearch,
  QrCode,
  RefreshCw,
  Save,
  ScanSearch,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Upload,
  XCircle,
} from 'lucide-react';
import { apiFormData, apiJson, fetchAuthenticatedBlob } from '../../api';
import type {
  Admission,
  ReportCardRecord,
  ReportCardScanCheck,
  ReportCardScanEntry,
  ReportCardScannerConfig,
  Student,
} from '../../types';

interface ReportCardScannerPanelProps {
  canConfigure: boolean;
  canReview: boolean;
  students: Student[];
  admissions: Admission[];
  onNotify: (type: 'success' | 'error', message: string) => void;
}

interface ScanOutcome {
  scanId: number;
  verdict: 'AUTHENTIC' | 'SUSPICIOUS_REVIEW' | 'FRAUD_DETECTED' | 'UNVERIFIED_EXTERNAL';
  trustScore: number;
  checks: ReportCardScanCheck[];
  fraudFlags: string[];
  matchedRecord: Record<string, unknown> | null;
  extracted: {
    studentName?: string;
    schoolName?: string;
    academicYear?: string;
    term?: string;
    classLevel?: string;
    verificationCode?: string;
    overallAverage?: number | null;
    subjects?: Array<{
      subject: string;
      finalScore: number | null;
      coefficient: number | null;
      grade: string;
    }>;
  };
  recomputedAverage: number | null;
  aiAnalysisStatus: string;
  aiAnalysisMessage: string;
}

export function ReportCardScannerPanel({
  canConfigure,
  canReview,
  students,
  admissions,
  onNotify,
}: ReportCardScannerPanelProps) {
  const [subTab, setSubTab] = useState<'scan' | 'rules' | 'registry'>('scan');
  const [loading, setLoading] = useState(true);
  const [config, setConfig] = useState<ReportCardScannerConfig | null>(null);
  const [issuedRecords, setIssuedRecords] = useState<ReportCardRecord[]>([]);
  const [scans, setScans] = useState<ReportCardScanEntry[]>([]);

  // Scanner inputs
  const [verificationCode, setVerificationCode] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [selectedAdmissionId, setSelectedAdmissionId] = useState('');
  const [claimedStudentName, setClaimedStudentName] = useState('');
  const [claimedAverage, setClaimedAverage] = useState('');
  const [scanFile, setScanFile] = useState<File | null>(null);
  const [scanSource, setScanSource] = useState<'UPLOAD' | 'CAMERA' | 'QR_CODE'>('UPLOAD');
  const [scanning, setScanning] = useState(false);
  const [lastOutcome, setLastOutcome] = useState<ScanOutcome | null>(null);

  // Live Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState('');

  // Revocation inline UI (avoids window.prompt)
  const [revokingId, setRevokingId] = useState<number | null>(null);
  const [revokeReason, setRevokeReason] = useState('');
  const [savingRules, setSavingRules] = useState(false);

  async function loadOverview() {
    setLoading(true);
    try {
      const data = await apiJson<{
        config: ReportCardScannerConfig;
        issuedRecords: ReportCardRecord[];
        scans: ReportCardScanEntry[];
      }>('/api/school/report-card-scanner/overview');
      setConfig(data.config);
      setIssuedRecords(data.issuedRecords);
      setScans(data.scans);
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadOverview();
    return () => {
      stopCamera();
    };
  }, []);

  function stopCamera() {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    setCameraActive(false);
  }

  async function startCamera() {
    setCameraError('');
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Live camera capture is unavailable in this browser context. Upload a scan file or enter QR code instead.');
      return;
    }
    try {
      const mediaStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = mediaStream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = mediaStream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (err) {
      setCameraError(`Unable to open camera: ${(err as Error).message}`);
    }
  }

  function captureCameraSnapshot() {
    const video = videoRef.current;
    if (!video || video.videoWidth === 0) return;
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const captured = new File([blob], `camera-report-card-${Date.now()}.jpg`, { type: 'image/jpeg' });
        setScanFile(captured);
        setScanSource('CAMERA');
        stopCamera();
        onNotify('success', 'Camera snapshot captured and ready to verify.');
      },
      'image/jpeg',
      0.92
    );
  }

  async function runScan(e: React.FormEvent) {
    e.preventDefault();
    if (!scanFile && !verificationCode.trim()) {
      onNotify('error', 'Upload a report card image/PDF, capture a camera snapshot, or enter a KRR verification code.');
      return;
    }
    setScanning(true);
    try {
      const fd = new FormData();
      if (scanFile) {
        fd.append('file', scanFile);
        fd.append('scanSource', scanSource);
      } else {
        fd.append('scanSource', 'QR_CODE');
      }
      if (verificationCode.trim()) fd.append('verificationCode', verificationCode.trim());
      if (selectedStudentId) fd.append('studentId', selectedStudentId);
      if (selectedAdmissionId) fd.append('admissionId', selectedAdmissionId);
      if (claimedStudentName.trim()) fd.append('claimedStudentName', claimedStudentName.trim());
      if (claimedAverage.trim()) fd.append('claimedAverage', claimedAverage.trim());

      const outcome = await apiFormData<ScanOutcome>('/api/school/report-card-scanner/scan', fd);
      setLastOutcome(outcome);
      onNotify(
        outcome.verdict === 'FRAUD_DETECTED' ? 'error' : 'success',
        `Scan #${outcome.scanId} completed: ${outcome.verdict.replace(/_/g, ' ')} (Trust Score ${outcome.trustScore}/100).`
      );
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setScanning(false);
    }
  }

  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!config) return;
    setSavingRules(true);
    try {
      const res = await apiJson<{ config: ReportCardScannerConfig }>('/api/school/report-card-scanner/config', {
        method: 'PUT',
        body: JSON.stringify(config),
      });
      setConfig(res.config);
      onNotify('success', 'Report card scanner and anti-fraud rules saved.');
    } catch (err) {
      onNotify('error', (err as Error).message);
    } finally {
      setSavingRules(false);
    }
  }

  async function reviewScan(scanId: number, reviewStatus: 'CONFIRMED_LEGITIMATE' | 'CONFIRMED_FRAUD') {
    try {
      await apiJson(`/api/school/report-card-scanner/scans/${scanId}/review`, {
        method: 'PATCH',
        body: JSON.stringify({ reviewStatus }),
      });
      onNotify('success', `Scan #${scanId} marked ${reviewStatus.replace(/_/g, ' ')}.`);
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function updateRecordStatus(recordId: number, status: 'VALID' | 'REVOKED', reason?: string) {
    try {
      await apiJson(`/api/school/report-card-scanner/records/${recordId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reason: reason || '' }),
      });
      setRevokingId(null);
      setRevokeReason('');
      onNotify('success', `Official report card record updated to ${status}.`);
      await loadOverview();
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  async function openScanFile(scanId: number) {
    try {
      const { blobUrl } = await fetchAuthenticatedBlob(`/api/school/report-card-scanner/scans/${scanId}/file`);
      window.open(blobUrl, '_blank', 'noopener');
    } catch (err) {
      onNotify('error', (err as Error).message);
    }
  }

  function renderVerdictHeader(verdict: string, score: number) {
    if (verdict === 'AUTHENTIC') {
      return (
        <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-bold text-sm">
          <CheckCircle2 className="w-5 h-5" />
          <span>AUTHENTIC REPORT CARD · Trust Score {score}/100</span>
        </div>
      );
    }
    if (verdict === 'FRAUD_DETECTED') {
      return (
        <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-bold text-sm">
          <XCircle className="w-5 h-5" />
          <span>FRAUD DETECTED · Trust Score {score}/100</span>
        </div>
      );
    }
    return (
      <div className="flex items-center gap-2 text-amber-700 dark:text-amber-400 font-bold text-sm">
        <AlertTriangle className="w-5 h-5" />
        <span>{verdict.replace(/_/g, ' ')} · Trust Score {score}/100</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold flex items-center gap-2">
            <ScanSearch className="w-6 h-6 text-[#0F2942] dark:text-amber-400" />
            Report Card Scanner &amp; Anti-Fraud Verification
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mt-1">
            Verify report card legitimacy via QR/verification code, uploaded PDF/image, or live camera snapshot against configurable anti-fraud rules.
          </p>
        </div>

        <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 p-1 bg-white dark:bg-slate-900 text-xs font-semibold">
          <button
            type="button"
            onClick={() => setSubTab('scan')}
            className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
              subTab === 'scan' ? 'bg-[#0F2942] text-white dark:bg-amber-600' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Live Scanner
          </button>
          <button
            type="button"
            onClick={() => setSubTab('rules')}
            className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
              subTab === 'rules' ? 'bg-[#0F2942] text-white dark:bg-amber-600' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Anti-Fraud Rules Config
          </button>
          <button
            type="button"
            onClick={() => setSubTab('registry')}
            className={`px-3 py-1.5 rounded-md whitespace-nowrap ${
              subTab === 'registry' ? 'bg-[#0F2942] text-white dark:bg-amber-600' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Issued Codes ({issuedRecords.length}) &amp; Scans ({scans.length})
          </button>
        </div>
      </div>

      {loading ? (
        <div className="h-40 rounded-xl bg-slate-200 dark:bg-slate-800 animate-pulse" />
      ) : (
        <>
          {subTab === 'scan' && (
            <div className="space-y-6">
              <form
                onSubmit={runScan}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <h2 className="font-display text-base font-bold">Scan &amp; Inspect Report Card</h2>
                    <p className="text-slate-500 mt-0.5">
                      Scanner Status: {config?.scanner_enabled ? 'ACTIVE' : 'DISABLED'} · Auto-Authentic Threshold: {config?.auto_authentic_threshold ?? 80}/100
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={cameraActive ? stopCamera : startCamera}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      {cameraActive ? 'Close Camera' : 'Use Live Camera'}
                    </button>
                    <button
                      type="button"
                      onClick={loadOverview}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 font-semibold"
                    >
                      <RefreshCw className="w-3.5 h-3.5" /> Refresh
                    </button>
                  </div>
                </div>

                {cameraError && (
                  <div className="p-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200">
                    {cameraError}
                  </div>
                )}

                {cameraActive && (
                  <div className="p-4 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-950 text-white space-y-3">
                    <video ref={videoRef} playsInline muted className="w-full max-h-80 rounded-lg object-contain mx-auto bg-black" />
                    <div className="flex justify-center gap-3">
                      <button
                        type="button"
                        onClick={captureCameraSnapshot}
                        className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
                      >
                        Capture Report Card Photo
                      </button>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="px-4 py-2 rounded-lg border border-slate-600 text-slate-200 font-semibold"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      QR / Verification Code (optional if printed on file)
                    </label>
                    <div className="relative">
                      <QrCode className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        placeholder="KRR-RC-... or paste scanned QR URL"
                        value={verificationCode}
                        onChange={(e) => setVerificationCode(e.target.value)}
                        className="w-full pl-8 pr-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Report Card File (PDF / JPG / PNG)
                    </label>
                    <input
                      type="file"
                      accept=".jpg,.jpeg,.png,.pdf"
                      onChange={(e) => {
                        setScanFile(e.target.files?.[0] ?? null);
                        setScanSource('UPLOAD');
                      }}
                      className="w-full px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                    {scanFile && (
                      <p className="mt-1 text-[11px] font-mono text-emerald-700 dark:text-emerald-400">
                        Selected ({scanSource}): {scanFile.name}
                      </p>
                    )}
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Link Enrolled Student (Optional Identity Check)
                    </label>
                    <select
                      value={selectedStudentId}
                      onChange={(e) => setSelectedStudentId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">None / Auto-match by code</option>
                      {students.map((st) => (
                        <option key={st.id} value={st.id}>
                          {st.full_name} ({st.student_reg_no})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Link Admission Application (Optional)
                    </label>
                    <select
                      value={selectedAdmissionId}
                      onChange={(e) => setSelectedAdmissionId(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    >
                      <option value="">None</option>
                      {admissions.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.application_number} — {a.student_full_name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Claimed Student Name (Optional Cross-Check)
                    </label>
                    <input
                      placeholder="Student name printed on card"
                      value={claimedStudentName}
                      onChange={(e) => setClaimedStudentName(e.target.value)}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">
                      Claimed Term Average /20 (Optional Cross-Check)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      placeholder="e.g. 14.50"
                      value={claimedAverage}
                      onChange={(e) => setClaimedAverage(e.target.value)}
                      className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <span className="text-slate-500">
                    Runs cryptographic ledger lookup, arithmetic audit, duplicate SHA-256 detection, and visual tampering inspection.
                  </span>
                  <button
                    type="submit"
                    disabled={scanning || !config?.scanner_enabled}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold hover:opacity-95 disabled:opacity-50"
                  >
                    <Upload className="w-4 h-4" />
                    {scanning ? 'Scanning & Verifying...' : 'Verify Report Card Legitimacy'}
                  </button>
                </div>
              </form>

              {lastOutcome && (
                <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-6 space-y-5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                    {renderVerdictHeader(lastOutcome.verdict, lastOutcome.trustScore)}
                    <span className="font-mono text-slate-500">
                      Scan #{lastOutcome.scanId} · Forensics: {lastOutcome.aiAnalysisStatus}
                    </span>
                  </div>

                  <p className="text-slate-600 dark:text-slate-300">{lastOutcome.aiAnalysisMessage}</p>

                  {lastOutcome.fraudFlags.length > 0 && (
                    <div className="p-3.5 rounded-lg border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200">
                      <strong>Fraud / Integrity Alerts:</strong> {lastOutcome.fraudFlags.join(' · ')}
                    </div>
                  )}

                  {lastOutcome.matchedRecord && (
                    <div className="p-4 rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/20 grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                      <div>
                        <span className="text-slate-500 block">Official Holder</span>
                        <span className="font-bold">
                          {String(lastOutcome.matchedRecord.student_name)} ({String(lastOutcome.matchedRecord.student_reg_no)})
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Verification Code &amp; Status</span>
                        <span className="font-mono font-bold">
                          {String(lastOutcome.matchedRecord.verification_code)} · {String(lastOutcome.matchedRecord.status)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Class &amp; Term</span>
                        <span>
                          {String(lastOutcome.matchedRecord.class_name || 'N/A')} · {String(lastOutcome.matchedRecord.term)}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Official Weighted Average</span>
                        <span className="font-mono font-bold">
                          {Number(lastOutcome.matchedRecord.weighted_average).toFixed(2)} / 20
                        </span>
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <h3 className="font-display text-sm font-bold">Configurable Rule Verification Matrix</h3>
                    <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                      {lastOutcome.checks.map((chk) => (
                        <div key={chk.key} className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                          <div>
                            <p className="font-semibold text-slate-900 dark:text-slate-100">{chk.label}</p>
                            <p className="text-slate-600 dark:text-slate-400 mt-0.5">{chk.detail}</p>
                          </div>
                          <span
                            className={`font-mono font-bold shrink-0 ${
                              chk.status === 'PASS'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : chk.status === 'FAIL'
                                  ? 'text-rose-700 dark:text-rose-400'
                                  : chk.status === 'WARN'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-slate-500'
                            }`}
                          >
                            {chk.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {subTab === 'rules' && config && (
            <form
              onSubmit={saveConfig}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-6 text-xs"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <Settings2 className="w-4 h-4 text-[#0F2942] dark:text-amber-400" />
                  <div>
                    <h2 className="font-display text-base font-bold">Configurable Anti-Fraud &amp; Verification Rules</h2>
                    <p className="text-slate-500">
                      Tailor verification thresholds, arithmetic tolerances, tampering checks, and public QR verification per school.
                    </p>
                  </div>
                </div>
                {!canConfigure && (
                  <span className="font-semibold text-amber-700 dark:text-amber-400">
                    Read-only (Principal / School Owner only)
                  </span>
                )}
              </div>

              <div className="grid sm:grid-cols-2 gap-4">
                {[
                  ['scanner_enabled', 'Enable Report Card Fraud Scanner'],
                  ['allow_public_qr_verification', 'Allow Public QR & Code Verification on School Portal'],
                  ['require_verification_code_for_internal', 'Require KRR-RC Code on Documents Naming This School'],
                  ['check_arithmetic_consistency', 'Verify Subject Score Ranges & Weighted Average Math'],
                  ['detect_visual_tampering', 'Run Visual Tampering & Digit Manipulation Forensics'],
                  ['require_stamp_and_signature', 'Check Official Stamp & Principal Signature Presence'],
                  ['detect_duplicate_file_hash', 'Flag Duplicate File SHA-256 Reused Across Applicants'],
                  ['strict_student_name_match', 'Enforce Student Name Match Against Linked Admission/Student'],
                ].map(([field, label]) => {
                  const key = field as keyof ReportCardScannerConfig;
                  return (
                    <label
                      key={field}
                      className="flex items-center justify-between gap-3 p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 cursor-pointer"
                    >
                      <span className="font-semibold text-slate-800 dark:text-slate-200">{label}</span>
                      <input
                        type="checkbox"
                        disabled={!canConfigure}
                        checked={Boolean(config[key])}
                        onChange={(e) => setConfig({ ...config, [key]: e.target.checked ? 1 : 0 })}
                      />
                    </label>
                  );
                })}
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">Max Subject Score</label>
                  <input
                    type="number"
                    step="0.5"
                    disabled={!canConfigure}
                    value={config.max_subject_score}
                    onChange={(e) => setConfig({ ...config, max_subject_score: Number(e.target.value) })}
                    className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">Min Passing Avg</label>
                  <input
                    type="number"
                    step="0.5"
                    disabled={!canConfigure}
                    value={config.min_passing_average}
                    onChange={(e) => setConfig({ ...config, min_passing_average: Number(e.target.value) })}
                    className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">Average Tolerance (±)</label>
                  <input
                    type="number"
                    step="0.05"
                    disabled={!canConfigure}
                    value={config.average_tolerance}
                    onChange={(e) => setConfig({ ...config, average_tolerance: Number(e.target.value) })}
                    className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">Authentic Min Score</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    disabled={!canConfigure}
                    value={config.auto_authentic_threshold}
                    onChange={(e) => setConfig({ ...config, auto_authentic_threshold: Number(e.target.value) })}
                    className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">Fraud Flag Below</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    disabled={!canConfigure}
                    value={config.fraud_flag_threshold}
                    onChange={(e) => setConfig({ ...config, fraud_flag_threshold: Number(e.target.value) })}
                    className="w-full px-3 py-2 font-mono rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-600 dark:text-slate-400 mb-1">
                  Official PDF Verification Footer Declaration
                </label>
                <textarea
                  rows={2}
                  disabled={!canConfigure}
                  value={config.issuer_declaration}
                  onChange={(e) => setConfig({ ...config, issuer_declaration: e.target.value })}
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                />
              </div>

              {canConfigure && (
                <button
                  type="submit"
                  disabled={savingRules}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#0F2942] text-white dark:bg-amber-600 font-semibold disabled:opacity-50"
                >
                  <Save className="w-4 h-4" />
                  {savingRules ? 'Saving Rules...' : 'Save Anti-Fraud Scanner Configuration'}
                </button>
              )}
            </form>
          )}

          {subTab === 'registry' && (
            <div className="space-y-6 text-xs">
              {/* Official Issued Cryptographic Report Cards */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="font-display text-base font-bold flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    Official Issued Report Card Verification Codes ({issuedRecords.length})
                  </h2>
                </div>
                {issuedRecords.length === 0 ? (
                  <p className="text-slate-500">
                    No official report cards issued yet. Open any student’s Report Card or PDF to mint its cryptographic QR verification record.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left">
                      <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <tr>
                          <th className="py-2 pr-3">Verification Code</th>
                          <th className="py-2 pr-3">Student</th>
                          <th className="py-2 pr-3">Class &amp; Term</th>
                          <th className="py-2 pr-3 text-right">Average</th>
                          <th className="py-2 pr-3">Status</th>
                          {canConfigure && <th className="py-2 text-right">Action</th>}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {issuedRecords.map((rec) => (
                          <tr key={rec.id}>
                            <td className="py-2.5 pr-3 font-mono font-bold">{rec.verification_code}</td>
                            <td className="py-2.5 pr-3">
                              {rec.student_name} ({rec.student_reg_no})
                            </td>
                            <td className="py-2.5 pr-3">
                              {rec.class_name || 'N/A'} · {rec.term} ({rec.academic_year_name})
                            </td>
                            <td className="py-2.5 pr-3 text-right font-mono font-bold">
                              {rec.weighted_average.toFixed(2)} / 20
                            </td>
                            <td className="py-2.5 pr-3">
                              <span
                                className={`font-mono font-bold ${
                                  rec.status === 'VALID' ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-700 dark:text-rose-400'
                                }`}
                              >
                                {rec.status}
                              </span>
                            </td>
                            {canConfigure && (
                              <td className="py-2.5 text-right whitespace-nowrap">
                                {rec.status === 'VALID' ? (
                                  revokingId === rec.id ? (
                                    <div className="inline-flex items-center gap-1.5">
                                      <input
                                        placeholder="Revocation reason"
                                        value={revokeReason}
                                        onChange={(e) => setRevokeReason(e.target.value)}
                                        className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950"
                                      />
                                      <button
                                        type="button"
                                        onClick={() => updateRecordStatus(rec.id, 'REVOKED', revokeReason)}
                                        className="px-2 py-1 rounded bg-rose-700 text-white font-semibold"
                                      >
                                        Confirm
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setRevokingId(null);
                                          setRevokeReason('');
                                        }}
                                        className="px-2 py-1 rounded border border-slate-300 dark:border-slate-700"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => setRevokingId(rec.id)}
                                      className="text-rose-700 dark:text-rose-400 font-semibold underline"
                                    >
                                      Revoke
                                    </button>
                                  )
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => updateRecordStatus(rec.id, 'VALID')}
                                    className="text-emerald-700 dark:text-emerald-400 font-semibold underline"
                                  >
                                    Reinstate
                                  </button>
                                )}
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Scan Audit Log */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
                <h2 className="font-display text-base font-bold flex items-center gap-2">
                  <FileSearch className="w-4 h-4 text-[#0F2942] dark:text-amber-400" />
                  Verification &amp; Fraud Scan Audit Log ({scans.length})
                </h2>
                {scans.length === 0 ? (
                  <p className="text-slate-500">No report cards scanned yet.</p>
                ) : (
                  <div className="space-y-3">
                    {scans.map((sc) => {
                      let flags: string[] = [];
                      try {
                        flags = JSON.parse(sc.fraud_flags_json || '[]');
                      } catch {
                        flags = [];
                      }
                      return (
                        <div key={sc.id} className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div>
                              <p className="font-bold text-sm">
                                Scan #{sc.id} · {sc.extracted_student_name || sc.linked_student_name || 'Unidentified'} ·{' '}
                                <span
                                  className={
                                    sc.verdict === 'AUTHENTIC'
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : sc.verdict === 'FRAUD_DETECTED'
                                        ? 'text-rose-700 dark:text-rose-400'
                                        : 'text-amber-700 dark:text-amber-400'
                                  }
                                >
                                  {sc.verdict} ({sc.trust_score}/100)
                                </span>
                              </p>
                              <p className="font-mono text-slate-500">
                                Source: {sc.scan_source} · Code: {sc.matched_verification_code || sc.entered_verification_code || sc.extracted_verification_code || 'None'} · Review: {sc.review_status} · {sc.created_at}
                              </p>
                            </div>
                            <div className="flex flex-wrap items-center gap-2">
                              {sc.stored_filename && (
                                <button
                                  type="button"
                                  onClick={() => openScanFile(sc.id)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-300 dark:border-slate-700 font-semibold"
                                >
                                  <Eye className="w-3.5 h-3.5" /> View Scan
                                </button>
                              )}
                              {canReview && (
                                <>
                                  <button
                                    type="button"
                                    onClick={() => reviewScan(sc.id, 'CONFIRMED_LEGITIMATE')}
                                    className="px-2.5 py-1 rounded bg-emerald-700 text-white font-semibold"
                                  >
                                    Confirm Legitimate
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => reviewScan(sc.id, 'CONFIRMED_FRAUD')}
                                    className="px-2.5 py-1 rounded border border-rose-400 text-rose-700 dark:text-rose-300 font-semibold"
                                  >
                                    Confirm Fraud
                                  </button>
                                </>
                              )}
                            </div>
                          </div>
                          {flags.length > 0 && (
                            <p className="text-rose-700 dark:text-rose-400 font-mono flex items-center gap-1.5">
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                              Flags: {flags.join(', ')}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
