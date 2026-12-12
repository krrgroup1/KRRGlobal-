export type UserRole =
  | 'platform_super_admin'
  | 'school_owner'
  | 'principal'
  | 'bursar'
  | 'accountant'
  | 'admissions_officer'
  | 'teacher'
  | 'parent'
  | 'student';

export interface User {
  id: number;
  school_id: number | null;
  full_name: string;
  email: string;
  phone: string;
  role: UserRole;
  language: 'en' | 'fr';
}

export interface School {
  id: number;
  slug: string;
  name: string;
  short_name?: string;
  legal_name?: string;
  school_type?: string;
  education_systems_json?: string;
  education_pathways_json?: string;
  slogan: string;
  logo_url: string;
  main_logo_url?: string;
  favicon_url?: string;
  country: string;
  currency: string;
  timezone: string;
  address: string;
  postal_address?: string;
  city: string;
  region: string;
  division?: string;
  gps_location?: string;
  phone: string;
  secondary_phone?: string;
  whatsapp_contact?: string;
  email: string;
  admissions_email?: string;
  finance_email?: string;
  admin_email?: string;
  website: string;
  social_links_json?: string;
  opening_hours?: string;
  default_language?: 'en' | 'fr';
  available_languages_json?: string;
  registration_number: string;
  authorization_ref?: string;
  tax_id: string;
  receipt_declaration: string;
  authorized_signatory_name: string;
  authorized_signatory_title: string;
  white_label_footer: number;
  copyright_text?: string;
  copyright_year_auto?: number;
  footer_description?: string;
  quick_links_json?: string;
  main_nav_json?: string;
  footer_nav_json?: string;
  emergency_contact_info?: string;
  seo_title: string;
  seo_description: string;
  seo_keywords: string;
  public_description: string;
  academic_programmes: string;
  facilities: string;
  faqs_json?: string;
  subscription_plan: string;
  subscription_status: string;
  is_active?: number;
  student_count?: number;
  staff_count?: number;
  admission_count?: number;
  confirmed_revenue?: number;
  sub_plan_id?: number | null;
  sub_plan_name?: string | null;
  sub_ends_at?: string | null;
  sub_max_students?: number | null;
  sub_max_staff?: number | null;
}

export interface EducationPathway {
  id: number;
  school_id: number;
  system_code: 'ANGLOPHONE' | 'FRANCOPHONE';
  pathway_type: 'GENERAL' | 'TECHNICAL';
  code: string;
  name_en: string;
  name_fr: string;
  description_en: string;
  description_fr: string;
  is_active: number;
}

export interface AcademicClass {
  id: number;
  school_id: number;
  academic_year_id: number;
  academic_year_name?: string;
  name: string;
  name_en?: string;
  name_fr?: string;
  level_code?: string;
  section: string;
  stream?: string;
  capacity?: number;
  department?: string;
  class_teacher_user_id?: number | null;
  class_teacher_name?: string | null;
  exam_category?: string;
  next_class_id?: number | null;
  next_class_name?: string | null;
  admission_eligible?: number;
  level_order: number;
  min_promotion_average: number;
  education_system?: 'ANGLOPHONE' | 'FRANCOPHONE' | string;
  pathway_type?: 'GENERAL' | 'TECHNICAL' | string;
  pathway_id?: number | null;
  pathway_name_en?: string | null;
  pathway_name_fr?: string | null;
  trade_id?: number | null;
  trade_code?: string | null;
  trade_name_en?: string | null;
  trade_name_fr?: string | null;
  stream_id?: number | null;
  stream_code?: string | null;
  stream_name_en?: string | null;
  stream_name_fr?: string | null;
  is_active?: number;
  student_count?: number;
}

export interface TechnicalTrade {
  id: number;
  school_id: number;
  system_code: 'ANGLOPHONE' | 'FRANCOPHONE' | string;
  code: string;
  name_en: string;
  name_fr: string;
  description_en: string;
  description_fr: string;
  practical_focus: string;
  exam_board: string;
  is_active: number;
}

export interface EducationStream {
  id: number;
  school_id: number;
  system_code: 'ANGLOPHONE' | 'FRANCOPHONE' | string;
  pathway_type: 'GENERAL' | 'TECHNICAL' | string;
  stream_category: 'STREAM' | 'SERIES' | string;
  code: string;
  name_en: string;
  name_fr: string;
  description_en: string;
  description_fr: string;
  min_electives: number;
  max_electives: number;
  is_active: number;
}

export interface AcademicSubject {
  id: number;
  school_id: number;
  name: string;
  name_en?: string;
  name_fr?: string;
  code: string;
  description_en?: string;
  description_fr?: string;
  subject_type?: string;
  department?: string;
  coefficient: number;
  default_has_practical?: number;
  is_active?: number;
}

export interface ElectiveGroup {
  id: number;
  academic_year_id: number;
  academic_year_name?: string;
  education_system: string;
  trade_id: number | null;
  trade_name?: string | null;
  stream_id: number | null;
  stream_name?: string | null;
  class_id: number | null;
  class_name?: string | null;
  name_en: string;
  name_fr: string;
  min_select: number;
  max_select: number;
}

export interface CurriculumVersion {
  id: number;
  academic_year_id: number;
  academic_year_name?: string;
  version: number;
  title: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  copied_from_version_id?: number | null;
  notes?: string;
  published_at?: string | null;
  published_by_name?: string | null;
}

export interface CurriculumAssignment {
  id: number;
  academic_year_id: number;
  academic_year_name?: string;
  curriculum_version_id: number | null;
  education_system: string;
  pathway_type: string;
  trade_id: number | null;
  trade_code?: string | null;
  trade_name_en?: string | null;
  stream_id: number | null;
  stream_code?: string | null;
  stream_name_en?: string | null;
  class_id: number | null;
  class_name?: string | null;
  subject_id: number;
  subject_name: string;
  subject_name_en?: string;
  subject_name_fr?: string;
  subject_code: string;
  subject_type?: string;
  is_compulsory: number;
  elective_group_id: number | null;
  elective_group_name?: string | null;
  prerequisite_subject_id: number | null;
  prerequisite_subject_name?: string | null;
  coefficient: number;
  credit_hours: number;
  ca_weight_pct: number;
  practical_weight_pct: number;
  exam_weight_pct: number;
  has_practical: number;
  exam_format: string;
  assessment_title?: string;
  is_active: number;
}

export interface TeacherSubjectAssignment {
  id: number;
  academic_year_id: number;
  academic_year_name?: string;
  teacher_user_id: number;
  teacher_name?: string;
  class_id: number;
  class_name?: string;
  trade_id?: number | null;
  trade_name?: string | null;
  stream_id?: number | null;
  stream_name?: string | null;
  subject_id: number;
  subject_name?: string;
  subject_code?: string;
}

export interface StudentSubjectEnrolment {
  id: number;
  subject_id: number;
  enrolment_type: 'COMPULSORY' | 'ELECTIVE' | string;
  subject_name_snapshot: string;
  subject_code_snapshot: string;
  coefficient_snapshot: number;
  ca_weight_pct: number;
  practical_weight_pct: number;
  exam_weight_pct: number;
  has_practical: number;
}

export interface ReportCardResponse {
  student: Student & { school_name?: string };
  term: string;
  tradeOrStreamLabel: string;
  totalCoefficient: number;
  weightedAverage: number;
  verificationCode?: string | null;
  verificationStatus?: string | null;
  snapshotHash?: string | null;
  subjects: Array<{
    subjectId: number;
    subjectCode: string;
    subjectName: string;
    enrolmentType: string;
    coefficient: number;
    caScore: number;
    classTestScore?: number;
    assignmentScore?: number;
    practicalScore: number;
    examScore: number;
    totalScore: number;
    maxScore?: number;
    percentage?: number;
    weightedScore: number;
    gradeLetter: string;
    remarks?: string;
    submissionStatus?: string;
    hasPractical: boolean;
    hasResult: boolean;
  }>;
}

export interface FeeStructure {
  id: number;
  school_id: number;
  academic_year_id: number;
  academic_year_name?: string;
  class_id: number | null;
  class_name?: string | null;
  class_ids_json?: string;
  education_system?: string;
  pathway_type?: string;
  trade_id?: number | null;
  trade_code?: string | null;
  trade_name_en?: string | null;
  stream_id?: number | null;
  stream_code?: string | null;
  stream_name_en?: string | null;
  category: string;
  title: string;
  description?: string;
  amount: number;
  currency: string;
  due_date: string;
  is_mandatory: number;
  student_category?: string;
  effective_start_date?: string;
  expiry_date?: string;
  is_active?: number;
}

export interface InstallmentPolicy {
  id: number;
  school_id: number;
  academic_year_id: number;
  class_id: number | null;
  class_name?: string | null;
  education_system?: string;
  pathway_type?: string;
  name: string;
  min_initial_payment_pct: number;
  num_installments: number;
  min_installment_amount: number;
  first_installment_amount?: number | null;
  subsequent_installment_amounts_json?: string;
  installment_percentages_json?: string;
  payment_deadlines_json?: string;
  max_period_days: number;
  grace_days: number;
  late_fee_policy: string;
  allow_custom_dates: number;
  allow_partial_payments?: number;
  registration_paid_separately?: number;
  admission_conditional_on_payment?: number;
  is_active: number;
}

export interface FeeDiscount {
  id: number;
  name: string;
  discount_type: 'SIBLING' | 'SCHOLARSHIP' | 'STAFF_CHILD' | 'EXEMPTION' | 'SPECIAL_ARRANGEMENT';
  value_type: 'PERCENTAGE' | 'FIXED';
  value_amount: number;
  applies_to_category: string;
  description: string;
  is_active: number;
}

export interface FeeAdjustment {
  id: number;
  student_id: number;
  student_name?: string;
  student_reg_no?: string;
  invoice_id: number;
  invoice_number?: string;
  invoice_title?: string;
  adjustment_type: 'DISCOUNT' | 'EXEMPTION' | 'WAIVER' | 'SURCHARGE' | 'CORRECTION';
  amount_delta: number;
  previous_total: number;
  new_total: number;
  reason: string;
  effective_date: string;
  status: string;
  approved_by_name?: string;
  created_at: string;
}

export interface StudentFeeSnapshot {
  id: number;
  student_id: number;
  academic_year_id: number;
  class_id: number | null;
  education_system: string;
  pathway_type: string;
  student_category: string;
  fee_items_json: string;
  installment_policy_json: string;
  total_billed: number;
  created_at: string;
}

export interface BrandingAsset {
  id: number;
  school_id: number;
  asset_type:
    | 'MAIN_LOGO'
    | 'ALT_LOGO'
    | 'LIGHT_LOGO'
    | 'DARK_LOGO'
    | 'FAVICON'
    | 'APP_ICON'
    | 'STAMP'
    | 'LETTERHEAD'
    | 'BANNER';
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  is_active: number;
  created_at: string;
}

export interface AdminSignature {
  id: number;
  school_id: number;
  admin_user_id: number;
  admin_full_name: string;
  official_designation: string;
  signature_mode: 'UPLOAD' | 'DRAWN';
  mime_type: string;
  stamp_asset_id: number | null;
  version: number;
  signature_date: string;
  is_active: number;
  created_at: string;
}

export interface PublicPage {
  id?: number | null;
  slug: string;
  page_type: string;
  title_en: string;
  title_fr: string;
  summary_en: string;
  summary_fr: string;
  body_en: string;
  body_fr: string;
  seo_title?: string;
  seo_description?: string;
  status: 'DRAFT' | 'PUBLISHED' | 'SCHEDULED' | 'ARCHIVED';
  scheduled_at?: string | null;
  show_in_nav: number;
  show_in_footer: number;
  sort_order: number;
  customized?: boolean;
}

export interface WebsiteAdSettings {
  school_id?: number;
  adsense_publisher_id: string;
  auto_ads_enabled: number;
  ads_enabled: number;
  ad_units_json: string;
  placements_json: string;
  show_desktop: number;
  show_mobile: number;
  ads_txt_content?: string;
  cookie_consent_enabled: number;
}

export interface WebsiteReadiness {
  readinessScore: number;
  checks: Array<{ key: string; label: string; passed: boolean }>;
  technicalEndpoints: { sitemapXml: string; robotsTxt: string; adsTxt: string };
  note: string;
}

export interface AdmissionDoc {
  id: number;
  doc_type: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  created_at: string;
}

export interface OcrExtraction {
  id: number;
  document_id: number;
  admission_id: number | null;
  original_filename?: string;
  app_student_name?: string;
  application_number?: string;
  provider: string;
  extracted_student_name: string;
  extracted_academic_year: string;
  extracted_class: string;
  extracted_average: number | null;
  extracted_subjects_json: string;
  uncertain_flags_json: string;
  promotion_eligible: number | null;
  comparison_notes: string;
  verification_status: 'PENDING_REVIEW' | 'VERIFIED' | 'REJECTED' | 'CLARIFICATION_REQUESTED';
  corrected_json: string;
  created_at: string;
}

export interface Admission {
  id: number;
  application_number: string;
  status: string;
  student_full_name: string;
  date_of_birth: string;
  gender: string;
  nationality: string;
  previous_school: string;
  previous_academic_year: string;
  previous_class: string;
  requested_class_id: number | null;
  requested_class_name?: string;
  requested_class_section?: string;
  education_system?: string;
  pathway_type?: string;
  trade_id?: number | null;
  effective_trade_id?: number | null;
  trade_code?: string | null;
  trade_name?: string | null;
  stream_id?: number | null;
  effective_stream_id?: number | null;
  stream_code?: string | null;
  stream_name?: string | null;
  student_category?: string;
  selected_elective_ids_json?: string;
  parent_full_name: string;
  telephone: string;
  email: string;
  residential_address: string;
  emergency_contact: string;
  rejection_reason: string;
  correction_note: string;
  history_json: string;
  documents: AdmissionDoc[];
  ocrExtractions: OcrExtraction[];
  created_at: string;
  updated_at: string;
}

export interface Student {
  id: number;
  student_reg_no: string;
  full_name: string;
  date_of_birth: string;
  gender: string;
  nationality: string;
  class_id: number | null;
  class_name?: string;
  class_section?: string;
  academic_year_id: number | null;
  academic_year_name?: string;
  parent_name?: string;
  parent_phone?: string;
  student_category?: string;
  education_system?: string;
  pathway_type?: string;
  trade_id?: number | null;
  trade_code?: string | null;
  trade_name?: string | null;
  stream_id?: number | null;
  stream_code?: string | null;
  stream_name?: string | null;
  status: string;
}

export interface ParentSummary {
  id: number;
  user_id: number;
  full_name: string;
  phone: string;
  whatsapp_number: string;
  email: string;
  address: string;
  emergency_contact: string;
  child_count: number;
}

export interface InstallmentSchedule {
  id: number;
  installment_number: number;
  amount_due: number;
  amount_paid: number;
  due_date: string;
  status: 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE' | 'WAIVED';
  paid_at: string | null;
}

export interface StudentInvoice {
  id: number;
  student_id: number;
  student_name: string;
  student_reg_no: string;
  class_id?: number;
  class_name?: string;
  academic_year_name: string;
  invoice_number: string;
  title: string;
  category: string;
  total_amount: number;
  confirmed_paid: number;
  pending_submitted: number;
  status: string;
  due_date: string;
  installmentPlan: { id: number; status: string; num_installments: number } | null;
  installmentSchedules: InstallmentSchedule[];
}

export interface PaymentAccount {
  id: number;
  method: 'MTN_MOMO' | 'ORANGE_MONEY';
  account_holder_name: string;
  phone_number: string;
  instructions: string;
  is_active: number;
}

export interface PaymentSubmission {
  id: number;
  submission_ref: string;
  student_id: number;
  student_name: string;
  student_reg_no: string;
  parent_name: string;
  parent_phone: string;
  invoice_id: number;
  invoice_number: string;
  invoice_title: string;
  invoice_total: number;
  invoice_paid: number;
  payment_method: 'MTN_MOMO' | 'ORANGE_MONEY';
  amount_submitted: number;
  sender_number: string;
  receiving_account_number: string;
  transaction_ref: string;
  transaction_date: string;
  transaction_time: string;
  notes: string;
  status:
    | 'PENDING_ADMINISTRATOR_VERIFICATION'
    | 'CONFIRMED'
    | 'REJECTED'
    | 'ADDITIONAL_EVIDENCE_REQUIRED'
    | 'FLAGGED_INVESTIGATION';
  proof_id: number | null;
  proof_filename: string | null;
  proof_mime: string | null;
  receipt_id: number | null;
  receipt_number: string | null;
  verification_code: string | null;
  created_at: string;
}

export interface OfficialReceipt {
  id: number;
  receipt_number: string;
  verification_code: string;
  qr_payload: string;
  amount: number;
  currency: string;
  amount_in_words: string;
  previous_balance: number;
  remaining_balance: number;
  language: string;
  status: string;
  issued_at: string;
  student_name: string;
  student_reg_no: string;
  payment_method: 'MTN_MOMO' | 'ORANGE_MONEY';
  transaction_ref: string;
  confirmed_at: string;
  approving_admin_name?: string;
  approving_admin_designation?: string;
  document_sha256?: string;
  signature_config_version?: number;
}

export interface ReportCardScannerConfig {
  school_id: number;
  scanner_enabled: number;
  allow_public_qr_verification: number;
  require_verification_code_for_internal: number;
  check_arithmetic_consistency: number;
  detect_visual_tampering: number;
  require_stamp_and_signature: number;
  detect_duplicate_file_hash: number;
  strict_student_name_match: number;
  max_subject_score: number;
  min_passing_average: number;
  average_tolerance: number;
  auto_authentic_threshold: number;
  fraud_flag_threshold: number;
  issuer_declaration: string;
  updated_at?: string;
}

export interface ReportCardRecord {
  id: number;
  student_id: number;
  student_name: string;
  student_reg_no: string;
  class_name: string | null;
  academic_year_name: string | null;
  term: string;
  verification_code: string;
  snapshot_hash: string;
  document_sha256: string;
  weighted_average: number;
  total_coefficient: number;
  subject_count: number;
  status: 'VALID' | 'REVOKED';
  revoked_reason: string;
  issued_at: string;
}

export interface ReportCardScanCheck {
  key: string;
  label: string;
  status: 'PASS' | 'WARN' | 'FAIL' | 'SKIPPED';
  detail: string;
}

export interface ReportCardScanEntry {
  id: number;
  scan_source: 'UPLOAD' | 'CAMERA' | 'QR_CODE' | 'ADMISSION_DOC';
  original_filename: string;
  stored_filename: string;
  file_sha256: string;
  entered_verification_code: string;
  extracted_verification_code: string;
  extracted_student_name: string;
  extracted_school_name: string;
  extracted_academic_year: string;
  extracted_term: string;
  extracted_class_level: string;
  claimed_average: number | null;
  recomputed_average: number | null;
  checks_json: string;
  fraud_flags_json: string;
  trust_score: number;
  verdict: 'AUTHENTIC' | 'SUSPICIOUS_REVIEW' | 'FRAUD_DETECTED' | 'UNVERIFIED_EXTERNAL';
  review_status: 'PENDING' | 'CONFIRMED_LEGITIMATE' | 'CONFIRMED_FRAUD';
  review_notes: string;
  matched_verification_code?: string | null;
  scanned_by_name?: string | null;
  admission_number?: string | null;
  linked_student_name?: string | null;
  created_at: string;
}

export interface SchoolModuleSettings {
  school_id: number;
  library_enabled: number;
  resources_enabled: number;
  transport_enabled: number;
  boarding_enabled: number;
  messaging_enabled: number;
  timetable_enabled: number;
  hr_attendance_enabled: number;
}

export interface Department {
  id: number;
  school_id: number;
  code: string;
  name_en: string;
  name_fr: string;
  head_user_id: number | null;
  head_name?: string | null;
}

export interface StaffProfile {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  role: string;
  language: 'en' | 'fr';
  is_active: number;
  created_at?: string;
  department_id?: number | null;
  department_name?: string | null;
  staff_code?: string | null;
  job_title?: string | null;
  employment_type?: string | null;
  employment_status?: string | null;
  hire_date?: string | null;
}

export interface AttendanceRecord {
  id: number;
  school_id: number;
  student_id: number;
  student_name: string;
  student_reg_no?: string;
  class_id: number | null;
  class_name: string | null;
  attendance_date: string;
  status: 'PRESENT' | 'ABSENT' | 'LATE' | 'EXCUSED';
  note: string;
}

export interface TimetableSlot {
  id: number;
  school_id: number;
  class_id: number;
  class_name: string;
  subject_id: number;
  subject_name: string;
  teacher_user_id: number | null;
  teacher_name?: string | null;
  day_of_week: number;
  start_time: string;
  end_time: string;
  room_label: string;
}

export interface SchoolEvent {
  id: number;
  school_id?: number;
  title_en: string;
  title_fr: string;
  event_type: string;
  start_date: string;
  end_date: string;
  location: string;
  description: string;
  is_public: number;
}

export interface LeaveRequestRecord {
  id: number;
  school_id: number;
  requester_user_id: number;
  requester_name: string;
  student_id: number | null;
  student_name?: string | null;
  leave_type: string;
  start_date: string;
  end_date: string;
  reason: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  review_note: string;
  created_at?: string;
}

export interface DisciplinaryRecord {
  id: number;
  school_id: number;
  student_id: number;
  student_name: string;
  student_reg_no?: string;
  incident_date: string;
  category: string;
  severity: 'LOW' | 'MODERATE' | 'HIGH';
  description: string;
  action_taken: string;
  parent_notified: number;
  recorded_by_name?: string | null;
}

export interface ClassRankingEntry {
  studentId: number;
  fullName: string;
  studentRegNo: string;
  subjectCount: number;
  weightedAverage: number;
  rank: number;
}

export interface PortalMessage {
  id: number;
  school_id: number;
  sender_user_id: number;
  sender_name: string;
  sender_role?: string;
  recipient_user_id: number | null;
  recipient_name?: string | null;
  recipient_role?: string | null;
  student_id: number | null;
  subject: string;
  body: string;
  created_at: string;
}

export interface LibraryBook {
  id: number;
  school_id: number;
  title: string;
  author: string;
  isbn: string;
  category: string;
  copies_total: number;
  copies_available: number;
  shelf_code: string;
}

export interface LibraryLoan {
  id: number;
  school_id: number;
  book_id: number;
  book_title: string;
  student_id: number;
  student_name: string;
  student_reg_no?: string;
  borrowed_at: string;
  due_date: string;
  returned_at?: string | null;
  status: 'BORROWED' | 'RETURNED' | 'OVERDUE';
}

export interface SchoolResource {
  id: number;
  school_id: number;
  class_id: number | null;
  class_name?: string | null;
  subject_id: number | null;
  subject_name?: string | null;
  title: string;
  resource_type: string;
  url_or_ref: string;
  description: string;
  is_public: number;
  created_at?: string;
}

export interface TransportRoute {
  id: number;
  school_id: number;
  route_name: string;
  driver_name: string;
  driver_phone: string;
  vehicle_plate: string;
  annual_fee: number;
  stops_summary: string;
}

export interface TransportAllocation {
  id: number;
  school_id: number;
  route_id: number;
  route_name: string;
  student_id: number;
  student_name: string;
  student_reg_no?: string;
  pickup_stop: string;
  status: string;
}

export interface BoardingAllocation {
  id: number;
  school_id: number;
  student_id: number;
  student_name: string;
  student_reg_no?: string;
  dormitory_name: string;
  room_number: string;
  bed_number: string;
  status: string;
}

export interface StudentPortalData {
  student: Student & { academic_year_name?: string; trade_name?: string; stream_name?: string };
  timetable: TimetableSlot[];
  results: Array<{
    id: number;
    term: string;
    subject_name: string;
    subject_code: string;
    coefficient: number;
    ca_score: number;
    practical_score?: number;
    exam_score: number;
    total_score: number;
    grade_letter: string;
  }>;
  attendance: AttendanceRecord[];
  invoices: Array<{
    id: number;
    invoice_number: string;
    title: string;
    category: string;
    total_amount: number;
    confirmed_paid: number;
    status: string;
    due_date: string;
  }>;
  feeSummary: {
    totalFees: number;
    totalPaid: number;
    balance: number;
  };
  events: SchoolEvent[];
  messages: PortalMessage[];
  resources: SchoolResource[];
  modules: SchoolModuleSettings;
}

export interface SaasSubscriptionPlan {
  id: number;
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
  allowed_modules_json: string;
  allowed_modules?: Record<string, boolean>;
  features_json: string;
  features?: string[];
  trial_enabled: number;
  trial_days: number;
  grace_period_days: number;
  expired_mode: 'READ_ONLY' | 'SUSPENDED';
  allow_upgrade: number;
  allow_downgrade: number;
  is_featured: number;
  is_active: number;
  sort_order: number;
  assigned_count?: number;
  application_count?: number;
}

export interface SaasPublicSettings {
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
  required_fields: string[];
  required_docs: string[];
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

export interface SaasPaymentSubmission {
  id: number;
  submission_ref: string;
  application_id: number | null;
  school_id: number | null;
  school_name?: string;
  school_slug?: string;
  plan_id: number;
  plan_code?: string;
  plan_name_en?: string;
  plan_price?: number;
  purpose: 'NEW_SCHOOL' | 'RENEWAL' | 'UPGRADE' | 'DOWNGRADE';
  payment_method: 'MTN_MOMO' | 'ORANGE_MONEY';
  amount_submitted: number;
  currency: string;
  transaction_ref: string;
  payment_date: string;
  sender_number: string;
  notes: string;
  proof_original_filename: string;
  proof_mime_type: string;
  status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | 'ADDITIONAL_INFO_REQUIRED';
  confirmed_amount: number | null;
  reviewer_notes: string;
  verified_at: string | null;
  created_at: string;
}

export interface SaasSchoolApplication {
  id: number;
  application_number: string;
  plan_id: number;
  plan_code?: string;
  plan_name_en?: string;
  plan_name_fr?: string;
  plan_price?: number;
  plan_currency?: string;
  duration_days?: number;
  billing_period: string;
  school_name: string;
  school_type: string;
  registration_number: string;
  country: string;
  city: string;
  address: string;
  school_phone: string;
  school_email: string;
  currency: string;
  admin_full_name: string;
  admin_email: string;
  admin_phone: string;
  language: string;
  status: string;
  assigned_school_id: number | null;
  assigned_school_slug?: string | null;
  admin_notes: string;
  info_request_message: string;
  rejection_reason: string;
  reviewed_at: string | null;
  activated_at: string | null;
  created_at: string;
  updated_at: string;
  paymentSubmissions?: SaasPaymentSubmission[];
  documents?: Array<{
    id: number;
    doc_type: string;
    original_filename: string;
    mime_type: string;
    size_bytes: number;
    created_at: string;
  }>;
}

export interface TenantSubscriptionSummary {
  subscription: {
    id: number;
    school_id: number;
    plan_id: number | null;
    plan_name: string;
    billing_cycle: string;
    status: string;
    starts_at: string;
    ends_at: string | null;
    grace_ends_at: string | null;
    max_students: number;
    max_staff: number;
    storage_limit_mb: number;
    allowed_modules_json: string;
    expired_mode: string;
  } | null;
  plan: SaasSubscriptionPlan | null;
  effectiveStatus: string;
  isSuspendedBlocked: boolean;
  isExpiredBlocked: boolean;
  limits: {
    maxStudents: number;
    maxStaff: number;
    storageLimitMb: number;
    allowedModules: Record<string, boolean>;
  };
  usage: {
    students: number;
    staff: number;
  };
}

export type MarksSubmissionStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'RETURNED_FOR_CORRECTION'
  | 'PUBLISHED';

export type AssessmentType =
  | 'TERM_COMPOSITE'
  | 'CONTINUOUS_ASSESSMENT'
  | 'CLASS_TEST'
  | 'ASSIGNMENT'
  | 'PRACTICAL'
  | 'EXAM';

export interface TeacherAssignmentRecord {
  id: number;
  school_id: number;
  teacher_user_id: number;
  class_id: number;
  class_name: string;
  class_section?: string;
  education_system?: string;
  pathway_type?: string;
  subject_id: number;
  subject_name: string;
  subject_code?: string;
  coefficient?: number;
  academic_year_id: number;
  academic_year_name?: string;
  is_current_year?: number;
  trade_id?: number | null;
  trade_code?: string | null;
  trade_name?: string | null;
  stream_id?: number | null;
  stream_code?: string | null;
  stream_name?: string | null;
  term?: string;
  marks_deadline?: string;
  notes?: string;
  class_student_count?: number;
  student_count?: number;
  draft_count?: number;
  submitted_count?: number;
  approved_count?: number;
  returned_count?: number;
  published_count?: number;
}

export interface ManagedTeacher {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  language: 'en' | 'fr';
  is_active: number;
  created_at: string;
  department_id?: number | null;
  department_name?: string | null;
  staff_code?: string;
  teacher_id_number: string;
  job_title?: string;
  qualifications?: string;
  specialization?: string;
  employment_type?: string;
  employment_status?: 'ACTIVE' | 'SUSPENDED' | 'INACTIVE' | 'ON_LEAVE' | string;
  hire_date?: string;
  assignments: TeacherAssignmentRecord[];
  workload: {
    assignedClasses: number;
    assignedSubjects: number;
    assignmentPairs: number;
    expectedStudents: number;
    draftCount: number;
    submittedCount: number;
    approvedCount: number;
    returnedCount: number;
    publishedCount: number;
    totalEntries: number;
  };
}

export interface MarksSubmissionLog {
  id: number;
  school_id: number;
  teacher_user_id: number | null;
  teacher_name?: string | null;
  academic_year_id: number | null;
  academic_year_name?: string | null;
  class_id: number | null;
  class_name?: string | null;
  subject_id: number | null;
  subject_name?: string | null;
  subject_code?: string | null;
  term: string;
  action: 'SAVED_DRAFT' | 'SUBMITTED' | 'APPROVED' | 'RETURNED_FOR_CORRECTION' | 'PUBLISHED';
  entries_count: number;
  status_snapshot: string;
  note: string;
  actor_name?: string | null;
  created_at: string;
}

export interface MarksSubmissionProgressItem {
  teacher_user_id: number;
  teacher_name: string;
  teacher_id_number?: string;
  class_id: number;
  class_name: string;
  subject_id: number;
  subject_name: string;
  subject_code: string;
  academic_year_id: number;
  academic_year_name: string;
  assigned_term: string;
  marks_deadline: string;
  class_students: number;
  entered_count: number;
  submitted_count: number;
  approved_count: number;
  returned_count: number;
  published_count: number;
}

export interface AdminMarkEntryRow {
  id: number;
  student_id: number;
  student_name: string;
  student_reg_no: string;
  class_id: number;
  class_name: string;
  subject_id: number;
  subject_name: string;
  subject_code: string;
  academic_year_id: number;
  academic_year_name: string;
  term: string;
  assessment_type: AssessmentType | string;
  ca_score: number;
  class_test_score: number;
  assignment_score: number;
  practical_score: number;
  exam_score: number;
  total_score: number;
  max_score: number;
  percentage: number;
  weighted_score: number;
  grade_letter: string;
  remarks: string;
  assessment_date: string;
  submission_status: MarksSubmissionStatus | string;
  review_note: string;
  teacher_name?: string;
  reviewer_name?: string;
  is_published: number;
  submitted_at?: string | null;
  reviewed_at?: string | null;
}

export interface TeacherMarkGridRow {
  studentId: number;
  studentRegNo: string;
  studentName: string;
  coefficient: number;
  weights: { caWeight: number; pracWeight: number; examWeight: number };
  resultId: number | null;
  assessmentType: AssessmentType | string;
  caScore: number;
  classTestScore: number;
  assignmentScore: number;
  practicalScore: number;
  examScore: number;
  totalScore: number;
  maxScore: number;
  percentage: number;
  weightedScore: number;
  gradeLetter: string;
  remarks: string;
  assessmentDate: string;
  submissionStatus: MarksSubmissionStatus | string;
  reviewNote: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  assessments: Array<Record<string, unknown>>;
}

export interface TeacherDashboardData {
  profile: {
    id: number;
    full_name: string;
    email: string;
    phone: string;
    role: string;
    language: 'en' | 'fr';
    is_active: number;
    teacher_id_number: string;
    staff_code?: string;
    job_title?: string;
    qualifications?: string;
    specialization?: string;
    employment_type?: string;
    employment_status?: string;
    hire_date?: string;
    department_name?: string | null;
    department_name_fr?: string | null;
  };
  academicYears: Array<{ id: number; name: string; start_date: string; end_date: string; is_current: number }>;
  assignments: TeacherAssignmentRecord[];
  classes: Array<{
    id: number;
    name: string;
    section: string;
    academic_year_id: number;
    academic_year_name: string;
    education_system?: string;
    pathway_type?: string;
    trade_code?: string | null;
    trade_name?: string | null;
    stream_code?: string | null;
    stream_name?: string | null;
    students: Array<{
      id: number;
      student_reg_no: string;
      full_name: string;
      gender: string;
      class_id: number;
      academic_year_id: number;
      status: string;
      trade_code?: string | null;
      stream_code?: string | null;
      parent_name?: string;
      parent_phone?: string;
    }>;
  }>;
  announcements: Array<{ id: number; title_en: string; title_fr: string; body_en: string; body_fr: string; created_at: string }>;
  events: SchoolEvent[];
  timetable: TimetableSlot[];
  submissionLogs: MarksSubmissionLog[];
  returnedAlerts: Array<{
    id: number;
    class_id: number;
    class_name: string;
    subject_id: number;
    subject_name: string;
    term: string;
    review_note: string;
    reviewed_at: string;
    student_name: string;
  }>;
}

export interface DeveloperApiScopeDef {
  key: string;
  label: string;
}

export interface DeveloperApiPlan {
  id: number;
  code: string;
  name_en: string;
  name_fr: string;
  description_en: string;
  description_fr: string;
  billing_period: 'MONTHLY' | 'ANNUAL' | 'LIFETIME';
  duration_days: number;
  price: number;
  currency: string;
  monthly_request_quota: number;
  rate_limit_per_minute: number;
  max_api_keys: number;
  allowed_scopes: string[];
  features: string[];
  is_featured: boolean;
  is_active: boolean;
  sort_order: number;
}

export interface DeveloperAccount {
  id: number;
  full_name: string;
  company_name: string;
  email: string;
  phone: string;
  website_url: string;
  intended_use_case: string;
  status: 'ACTIVE' | 'SUSPENDED';
  created_at: string;
}

export interface DeveloperApiOrder {
  id: number;
  order_number: string;
  developer_id: number;
  developer_name?: string;
  developer_email?: string;
  company_name?: string;
  plan_id: number;
  plan_name?: string;
  plan_code?: string;
  school_id: number | null;
  billing_period: string;
  amount: number;
  currency: string;
  payment_method: 'MTN_MOMO' | 'ORANGE_MONEY' | string;
  transaction_ref: string;
  sender_number: string;
  payment_date: string;
  proof_stored_filename: string;
  proof_original_filename: string;
  notes: string;
  status: 'PAYMENT_UNDER_REVIEW' | 'APPROVED' | 'REJECTED' | string;
  reviewed_at: string | null;
  review_note: string;
  created_at: string;
}

export interface DeveloperApiSubscription {
  id: number;
  developer_id: number;
  plan_id: number;
  plan_code?: string;
  plan_name?: string;
  billing_period?: string;
  price?: number;
  currency?: string;
  order_id: number | null;
  school_id: number | null;
  status: 'ACTIVE' | 'EXPIRED' | 'SUSPENDED' | string;
  starts_at: string;
  expires_at: string;
  monthly_request_quota: number;
  rate_limit_per_minute: number;
  max_api_keys: number;
  allowed_scopes: string[];
  requests_used_month: number;
  quota_reset_at: string;
}

export interface DeveloperApiKey {
  id: number;
  subscription_id: number;
  school_id: number | null;
  key_name: string;
  key_prefix: string;
  masked_key?: string;
  scopes: string[];
  allowed_ips: string;
  webhook_url: string;
  status: 'ACTIVE' | 'REVOKED' | string;
  last_used_at: string | null;
  total_requests: number;
  created_at: string;
  revoked_at: string | null;
  plan_name?: string;
  developer_name?: string;
  developer_email?: string;
  expires_at?: string;
  requests_used_month?: number;
  monthly_request_quota?: number;
}

export interface DeveloperApiUsageLog {
  id: number;
  api_key_id: number;
  developer_id: number;
  key_prefix?: string;
  key_name?: string;
  endpoint: string;
  method: string;
  status_code: number;
  latency_ms: number;
  ip_address: string;
  created_at: string;
}

export interface DeveloperApiCatalog {
  baseUrl: string;
  openApiUrl: string;
  scopes: DeveloperApiScopeDef[];
  paymentChannels: {
    mtn_momo_enabled: boolean;
    mtn_momo_number: string;
    mtn_momo_account_name: string;
    mtn_momo_instructions: string;
    orange_money_enabled: boolean;
    orange_money_number: string;
    orange_money_account_name: string;
    orange_money_instructions: string;
    support_email: string;
  };
  plans: DeveloperApiPlan[];
  endpoints: Array<{
    method: string;
    path: string;
    scope: string;
    summary: string;
  }>;
}

