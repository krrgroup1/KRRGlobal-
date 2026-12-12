<?php
declare(strict_types=1);

namespace KrrGlobalWp;

if (!defined('ABSPATH')) {
    exit;
}

final class RestApi
{
    private const NS = 'krr-global/v1';

    public static function init(): void
    {
        add_action('rest_api_init', [self::class, 'register_routes']);
    }

    public static function register_routes(): void
    {
        register_rest_route(self::NS, '/health', [
            'methods' => 'GET',
            'permission_callback' => '__return_true',
            'callback' => [self::class, 'get_health'],
        ]);

        register_rest_route(self::NS, '/public/schools', [
            'methods' => 'GET',
            'permission_callback' => '__return_true',
            'callback' => [self::class, 'get_public_schools'],
        ]);

        register_rest_route(self::NS, '/public/schools/(?P<slug>[a-zA-Z0-9\-]+)', [
            'methods' => 'GET',
            'permission_callback' => '__return_true',
            'callback' => [self::class, 'get_public_school_detail'],
        ]);

        register_rest_route(self::NS, '/public/verify/(?P<code>[A-Za-z0-9\-]+)', [
            'methods' => 'GET',
            'permission_callback' => '__return_true',
            'callback' => [self::class, 'verify_document'],
        ]);

        register_rest_route(self::NS, '/public/school-applications', [
            'methods' => 'POST',
            'permission_callback' => '__return_true',
            'callback' => [self::class, 'submit_saas_application'],
        ]);

        register_rest_route(self::NS, '/public/admissions', [
            'methods' => 'POST',
            'permission_callback' => '__return_true',
            'callback' => [self::class, 'submit_admission'],
        ]);

        register_rest_route(self::NS, '/portal/summary', [
            'methods' => 'GET',
            'permission_callback' => static fn (): bool => is_user_logged_in(),
            'callback' => [self::class, 'get_authenticated_portal_summary'],
        ]);

        register_rest_route(self::NS, '/bursar/submit-proof', [
            'methods' => 'POST',
            'permission_callback' => static fn (): bool => is_user_logged_in(),
            'callback' => [self::class, 'submit_payment_proof'],
        ]);

        register_rest_route(self::NS, '/bursar/verify', [
            'methods' => 'POST',
            'permission_callback' => static fn (): bool => is_user_logged_in() && (current_user_can('krr_verify_payments') || Security::is_authorized_super_admin()),
            'callback' => [self::class, 'verify_payment'],
        ]);

        register_rest_route(self::NS, '/teacher/marks', [
            'methods' => 'POST',
            'permission_callback' => static fn (): bool => is_user_logged_in() && (current_user_can('krr_enter_marks') || Security::is_authorized_super_admin()),
            'callback' => [self::class, 'save_teacher_marks'],
        ]);

        register_rest_route(self::NS, '/teacher/attendance', [
            'methods' => 'POST',
            'permission_callback' => static fn (): bool => is_user_logged_in() && (current_user_can('krr_enter_marks') || current_user_can('krr_manage_school') || Security::is_authorized_super_admin()),
            'callback' => [self::class, 'record_attendance'],
        ]);

        register_rest_route(self::NS, '/school/publish-report-card', [
            'methods' => 'POST',
            'permission_callback' => static fn (): bool => is_user_logged_in() && (current_user_can('krr_manage_school') || Security::is_authorized_super_admin()),
            'callback' => [self::class, 'publish_report_card'],
        ]);

        register_rest_route(self::NS, '/school/installments', [
            'methods' => 'POST',
            'permission_callback' => static fn (): bool => is_user_logged_in() && (current_user_can('krr_manage_school') || current_user_can('krr_verify_payments') || Security::is_authorized_super_admin()),
            'callback' => [self::class, 'create_installment_plan'],
        ]);

        register_rest_route(self::NS, '/school/signatures', [
            'methods' => 'POST',
            'permission_callback' => static fn (): bool => is_user_logged_in() && (current_user_can('krr_manage_school') || Security::is_authorized_super_admin()),
            'callback' => [self::class, 'save_admin_signature'],
        ]);

        register_rest_route(self::NS, '/notifications/send-reminders', [
            'methods' => 'POST',
            'permission_callback' => static fn (): bool => is_user_logged_in() && (current_user_can('krr_manage_school') || current_user_can('krr_verify_payments') || Security::is_authorized_super_admin()),
            'callback' => [self::class, 'dispatch_fee_reminders'],
        ]);

        register_rest_route(self::NS, '/super-admin/applications/(?P<id>\d+)/approve', [
            'methods' => 'POST',
            'permission_callback' => static fn (): bool => Security::is_authorized_super_admin(),
            'callback' => [self::class, 'approve_saas_application'],
        ]);
    }

    public static function get_health(): \WP_REST_Response
    {
        if (BridgeClient::is_bridge_mode()) {
            $upstream = BridgeClient::health_check();
            return new \WP_REST_Response([
                'ok' => $upstream['ok'],
                'mode' => 'bridge',
                'wordpress_plugin_version' => KRR_GLOBAL_VERSION,
                'upstream' => $upstream['data'] ?? $upstream['error'],
            ], $upstream['ok'] ? 200 : 502);
        }

        global $wpdb;
        $migs = (int) $wpdb->get_var("SELECT COUNT(*) FROM {$wpdb->prefix}krr_schema_migrations");
        $schools = (int) $wpdb->get_var("SELECT COUNT(*) FROM {$wpdb->prefix}krr_schools WHERE is_active = 1");
        $privateDir = Installer::ensure_private_storage();

        return new \WP_REST_Response([
            'ok' => true,
            'mode' => 'wordpress_native',
            'wordpress_plugin_version' => KRR_GLOBAL_VERSION,
            'applied_migrations' => $migs,
            'active_schools' => $schools,
            'private_storage_writable' => is_writable($privateDir),
        ], 200);
    }

    public static function get_public_schools(): \WP_REST_Response
    {
        if (BridgeClient::is_bridge_mode()) {
            $res = BridgeClient::fetch_public_schools();
            return new \WP_REST_Response($res['data'] ?? ['schools' => []], $res['status'] ?: 200);
        }

        global $wpdb;
        $schools = $wpdb->get_results(
            "SELECT id, slug, name, short_name, school_type, country, city, currency, slogan, website, subscription_status
             FROM {$wpdb->prefix}krr_schools WHERE is_active = 1 ORDER BY name ASC",
            ARRAY_A
        ) ?: [];

        return new \WP_REST_Response(['schools' => $schools], 200);
    }

    public static function get_public_school_detail(\WP_REST_Request $req): \WP_REST_Response
    {
        $slug = sanitize_title((string) $req['slug']);
        if (BridgeClient::is_bridge_mode()) {
            $res = BridgeClient::fetch_school_profile($slug);
            return new \WP_REST_Response($res['data'] ?? ['error' => 'Not found'], $res['status'] ?: 404);
        }

        global $wpdb;
        $school = $wpdb->get_row(
            $wpdb->prepare(
                "SELECT id, slug, name, short_name, school_type, country, city, currency, address, phone, email, website, slogan, logo_attachment_id
                 FROM {$wpdb->prefix}krr_schools WHERE slug = %s AND is_active = 1 LIMIT 1",
                $slug
            ),
            ARRAY_A
        );
        if (!$school) {
            return new \WP_REST_Response(['error' => 'School not found.'], 404);
        }

        $sid = (int) $school['id'];
        $classes = $wpdb->get_results(
            $wpdb->prepare("SELECT id, name, education_system, pathway_type, stream_or_trade FROM {$wpdb->prefix}krr_classes WHERE school_id = %d AND is_active = 1 ORDER BY level_order ASC, name ASC", $sid),
            ARRAY_A
        ) ?: [];
        $announcements = $wpdb->get_results(
            $wpdb->prepare("SELECT id, title, body, created_at FROM {$wpdb->prefix}krr_announcements WHERE school_id = %d AND is_public = 1 ORDER BY created_at DESC LIMIT 8", $sid),
            ARRAY_A
        ) ?: [];
        $accounts = $wpdb->get_results(
            $wpdb->prepare("SELECT method, account_name, phone_number, instructions FROM {$wpdb->prefix}krr_school_payment_accounts WHERE school_id = %d AND is_active = 1", $sid),
            ARRAY_A
        ) ?: [];

        return new \WP_REST_Response([
            'school' => $school,
            'classes' => $classes,
            'announcements' => $announcements,
            'payment_accounts' => $accounts,
        ], 200);
    }

    public static function verify_document(\WP_REST_Request $req): \WP_REST_Response
    {
        $code = strtoupper(trim(sanitize_text_field((string) $req['code'])));
        if (!preg_match('/^[A-Z0-9\-]{4,64}$/', $code)) {
            return new \WP_REST_Response(['verified' => false, 'error' => 'Invalid verification code format.'], 400);
        }

        if (BridgeClient::is_bridge_mode()) {
            $res = BridgeClient::verify_document($code);
            return new \WP_REST_Response($res['data'] ?? ['verified' => false], $res['status'] ?: 200);
        }

        global $wpdb;
        if (str_starts_with($code, 'KRR-RC-')) {
            $rc = $wpdb->get_row(
                $wpdb->prepare(
                    "SELECT r.verification_code, r.term, r.weighted_average, r.subject_count, r.status, r.issued_at,
                            sc.name AS school_name, st.full_name AS student_name, st.student_reg_no
                     FROM {$wpdb->prefix}krr_report_cards r
                     JOIN {$wpdb->prefix}krr_schools sc ON sc.id = r.school_id
                     JOIN {$wpdb->prefix}krr_students st ON st.id = r.student_id
                     WHERE r.verification_code = %s LIMIT 1",
                    $code
                ),
                ARRAY_A
            );
            if (!$rc) {
                return new \WP_REST_Response(['verified' => false, 'error' => 'Report card verification code not found.'], 404);
            }
            return new \WP_REST_Response(['verified' => $rc['status'] === 'VALID', 'reportCard' => $rc], 200);
        }

        $rec = $wpdb->get_row(
            $wpdb->prepare(
                "SELECT r.receipt_number, r.verification_code, r.amount, r.currency, r.payment_method, r.status, r.issued_at,
                        sc.name AS school_name, st.full_name AS student_name, st.student_reg_no
                 FROM {$wpdb->prefix}krr_official_receipts r
                 JOIN {$wpdb->prefix}krr_schools sc ON sc.id = r.school_id
                 JOIN {$wpdb->prefix}krr_students st ON st.id = r.student_id
                 WHERE r.verification_code = %s OR r.receipt_number = %s LIMIT 1",
                $code,
                $code
            ),
            ARRAY_A
        );
        if (!$rec) {
            return new \WP_REST_Response(['verified' => false, 'error' => 'Receipt verification code not found.'], 404);
        }
        return new \WP_REST_Response(['verified' => $rec['status'] === 'ISSUED', 'receipt' => $rec], 200);
    }

    public static function submit_saas_application(\WP_REST_Request $req): \WP_REST_Response
    {
        if (BridgeClient::is_bridge_mode()) {
            $res = BridgeClient::request('POST', '/api/public/school-applications', $req->get_json_params() ?: $req->get_body_params());
            return new \WP_REST_Response($res['data'] ?? ['error' => $res['error']], $res['status'] ?: 200);
        }

        $p = $req->get_json_params() ?: $req->get_body_params();
        $schoolName = sanitize_text_field((string) ($p['school_name'] ?? ''));
        $adminName = sanitize_text_field((string) ($p['admin_name'] ?? ''));
        $adminEmail = sanitize_email((string) ($p['admin_email'] ?? ''));
        $adminPhone = sanitize_text_field((string) ($p['admin_phone'] ?? ''));

        if ($schoolName === '' || $adminName === '' || $adminEmail === '' || $adminPhone === '') {
            return new \WP_REST_Response(['error' => 'School name and administrator name, email, and phone are required.'], 400);
        }

        global $wpdb;
        $appNo = 'APP-' . gmdate('Y') . '-' . strtoupper(bin2hex(random_bytes(3)));
        $wpdb->insert($wpdb->prefix . 'krr_saas_applications', [
            'application_number' => $appNo,
            'school_name' => $schoolName,
            'school_type' => sanitize_text_field((string) ($p['school_type'] ?? 'Bilingual Secondary')),
            'country' => sanitize_text_field((string) ($p['country'] ?? 'Cameroon')),
            'city' => sanitize_text_field((string) ($p['city'] ?? '')),
            'admin_name' => $adminName,
            'admin_email' => $adminEmail,
            'admin_phone' => $adminPhone,
            'plan_code' => sanitize_text_field((string) ($p['plan_code'] ?? 'STARTER')),
            'payment_method' => sanitize_text_field((string) ($p['payment_method'] ?? 'MTN_MOMO')),
            'transaction_ref' => strtoupper(sanitize_text_field((string) ($p['transaction_ref'] ?? ''))),
            'amount_submitted' => (float) ($p['amount_submitted'] ?? 0),
            'status' => 'PENDING_REVIEW',
        ]);

        Security::log_audit(null, null, 'saas_application', $appNo, 'SAAS_APPLICATION_SUBMITTED', ['school' => $schoolName]);
        return new \WP_REST_Response(['ok' => true, 'application_number' => $appNo, 'status' => 'PENDING_REVIEW'], 201);
    }

    public static function submit_admission(\WP_REST_Request $req): \WP_REST_Response
    {
        $p = $req->get_json_params() ?: $req->get_body_params();
        $schoolId = absint($p['school_id'] ?? 0);
        if ($schoolId <= 0) {
            return new \WP_REST_Response(['error' => 'Valid school_id is required.'], 400);
        }

        try {
            $res = AcademicsService::submit_admission($schoolId, $p, $_FILES['document'] ?? null);
            return new \WP_REST_Response($res, 201);
        } catch (\Throwable $e) {
            return new \WP_REST_Response(['error' => $e->getMessage()], 400);
        }
    }

    public static function get_authenticated_portal_summary(\WP_REST_Request $req): \WP_REST_Response
    {
        $uid = get_current_user_id();
        $reqSchool = absint($req->get_param('school_id') ?? 0);
        $scope = Security::resolve_school_scope($uid, $reqSchool);
        if (!$scope) {
            return new \WP_REST_Response(['error' => 'No active school assignment found for this account.'], 403);
        }

        return new \WP_REST_Response([
            'user_id' => $uid,
            'school_id' => $scope['school_id'],
            'school_role' => $scope['school_role'],
            'is_super_admin' => Security::is_authorized_super_admin($uid),
        ], 200);
    }

    public static function submit_payment_proof(\WP_REST_Request $req): \WP_REST_Response
    {
        $uid = get_current_user_id();
        $p = $req->get_json_params() ?: $req->get_body_params();
        $scope = Security::resolve_school_scope($uid, absint($p['school_id'] ?? 0));
        if (!$scope || $scope['school_id'] <= 0) {
            return new \WP_REST_Response(['error' => 'School authorization required.'], 403);
        }

        $files = $req->get_file_params();
        $proofFile = $files['proof'] ?? ($_FILES['proof'] ?? null);

        try {
            $res = FinanceService::submit_payment_proof($scope['school_id'], $uid, $p, is_array($proofFile) ? $proofFile : null);
            return new \WP_REST_Response($res, 201);
        } catch (\Throwable $e) {
            return new \WP_REST_Response(['error' => $e->getMessage()], 400);
        }
    }

    public static function verify_payment(\WP_REST_Request $req): \WP_REST_Response
    {
        $uid = get_current_user_id();
        $p = $req->get_json_params() ?: $req->get_body_params();
        $scope = Security::resolve_school_scope($uid, absint($p['school_id'] ?? 0));
        if (!$scope || !in_array($scope['school_role'], ['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'], true)) {
            return new \WP_REST_Response(['error' => 'Authorized bursar or school administrator access required.'], 403);
        }

        try {
            $res = FinanceService::verify_submission(
                $scope['school_id'],
                absint($p['submission_id'] ?? 0),
                $uid,
                (string) ($p['action'] ?? 'CONFIRM'),
                (float) ($p['confirmed_amount'] ?? 0),
                (string) ($p['note'] ?? '')
            );
            return new \WP_REST_Response($res, 200);
        } catch (\Throwable $e) {
            return new \WP_REST_Response(['error' => $e->getMessage()], 400);
        }
    }

    public static function save_teacher_marks(\WP_REST_Request $req): \WP_REST_Response
    {
        $uid = get_current_user_id();
        $p = $req->get_json_params() ?: $req->get_body_params();
        $scope = Security::resolve_school_scope($uid, absint($p['school_id'] ?? 0));
        if (!$scope || !in_array($scope['school_role'], ['platform_super_admin', 'school_owner', 'principal', 'teacher'], true)) {
            return new \WP_REST_Response(['error' => 'Teacher or academic administrator access required.'], 403);
        }

        try {
            $res = AcademicsService::save_teacher_marks(
                $scope['school_id'],
                $uid,
                sanitize_text_field((string) ($p['term'] ?? 'Term 1')),
                absint($p['student_id'] ?? 0),
                absint($p['class_id'] ?? 0),
                absint($p['subject_id'] ?? 0),
                (float) ($p['ca_score'] ?? 0),
                (float) ($p['practical_score'] ?? 0),
                (float) ($p['exam_score'] ?? 0),
                sanitize_text_field((string) ($p['remark'] ?? '')),
                !empty($p['submit_final'])
            );
            return new \WP_REST_Response($res, 200);
        } catch (\Throwable $e) {
            return new \WP_REST_Response(['error' => $e->getMessage()], 400);
        }
    }

    public static function approve_saas_application(\WP_REST_Request $req): \WP_REST_Response
    {
        global $wpdb;
        $appId = absint($req['id']);
        $app = $wpdb->get_row(
            $wpdb->prepare("SELECT * FROM {$wpdb->prefix}krr_saas_applications WHERE id = %d", $appId),
            ARRAY_A
        );
        if (!$app) {
            return new \WP_REST_Response(['error' => 'Application not found.'], 404);
        }
        if ((string) $app['status'] === 'APPROVED') {
            return new \WP_REST_Response(['error' => 'Application already approved.'], 409);
        }

        $slug = sanitize_title((string) $app['school_name']);
        if ((int) $wpdb->get_var($wpdb->prepare("SELECT id FROM {$wpdb->prefix}krr_schools WHERE slug = %s", $slug)) > 0) {
            $slug .= '-' . wp_generate_password(4, false, false);
        }

        $wpdb->insert($wpdb->prefix . 'krr_schools', [
            'slug' => $slug,
            'name' => (string) $app['school_name'],
            'school_type' => (string) $app['school_type'],
            'country' => (string) $app['country'],
            'city' => (string) $app['city'],
            'email' => (string) $app['admin_email'],
            'phone' => (string) $app['admin_phone'],
            'subscription_status' => 'ACTIVE',
            'subscription_plan_code' => (string) $app['plan_code'],
            'is_active' => 1,
        ]);
        $schoolId = (int) $wpdb->insert_id;

        $wpdb->update($wpdb->prefix . 'krr_saas_applications', [
            'status' => 'APPROVED',
            'created_school_id' => $schoolId,
        ], ['id' => $appId]);

        Security::log_audit($schoolId, get_current_user_id(), 'school', (string) $schoolId, 'SAAS_SCHOOL_APPROVED', ['app' => $app['application_number']]);
        return new \WP_REST_Response(['ok' => true, 'school_id' => $schoolId, 'slug' => $slug], 201);
    }

    public static function record_attendance(\WP_REST_Request $req): \WP_REST_Response
    {
        $uid = get_current_user_id();
        $p = $req->get_json_params() ?: $req->get_body_params();
        $scope = Security::resolve_school_scope($uid, absint($p['school_id'] ?? 0));
        if (!$scope || !in_array($scope['school_role'], ['platform_super_admin', 'school_owner', 'principal', 'teacher'], true)) {
            return new \WP_REST_Response(['error' => 'Teacher or school administrator access required.'], 403);
        }

        try {
            $res = AcademicsService::record_attendance(
                $scope['school_id'],
                absint($p['student_id'] ?? 0),
                absint($p['class_id'] ?? 0),
                sanitize_text_field((string) ($p['attendance_date'] ?? gmdate('Y-m-d'))),
                sanitize_text_field((string) ($p['status'] ?? 'PRESENT')),
                sanitize_text_field((string) ($p['note'] ?? '')),
                $uid
            );
            return new \WP_REST_Response($res, 200);
        } catch (\Throwable $e) {
            return new \WP_REST_Response(['error' => $e->getMessage()], 400);
        }
    }

    public static function publish_report_card(\WP_REST_Request $req): \WP_REST_Response
    {
        $uid = get_current_user_id();
        $p = $req->get_json_params() ?: $req->get_body_params();
        $scope = Security::resolve_school_scope($uid, absint($p['school_id'] ?? 0));
        if (!$scope || !in_array($scope['school_role'], ['platform_super_admin', 'school_owner', 'principal'], true)) {
            return new \WP_REST_Response(['error' => 'School administrator access required to publish official report cards.'], 403);
        }

        try {
            $res = AcademicsService::publish_student_report_card(
                $scope['school_id'],
                absint($p['student_id'] ?? 0),
                sanitize_text_field((string) ($p['term'] ?? 'Term 1')),
                $uid
            );
            return new \WP_REST_Response($res, 201);
        } catch (\Throwable $e) {
            return new \WP_REST_Response(['error' => $e->getMessage()], 400);
        }
    }

    public static function create_installment_plan(\WP_REST_Request $req): \WP_REST_Response
    {
        $uid = get_current_user_id();
        $p = $req->get_json_params() ?: $req->get_body_params();
        $scope = Security::resolve_school_scope($uid, absint($p['school_id'] ?? 0));
        if (!$scope || !in_array($scope['school_role'], ['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'], true)) {
            return new \WP_REST_Response(['error' => 'School administrator or bursar access required.'], 403);
        }

        try {
            $res = FinanceService::create_installment_plan(
                $scope['school_id'],
                absint($p['fee_structure_id'] ?? 0),
                sanitize_text_field((string) ($p['title'] ?? '')),
                absint($p['installment_count'] ?? 3),
                sanitize_text_field((string) ($p['first_due_date'] ?? gmdate('Y-m-d'))),
                $uid
            );
            return new \WP_REST_Response($res, 201);
        } catch (\Throwable $e) {
            return new \WP_REST_Response(['error' => $e->getMessage()], 400);
        }
    }

    public static function save_admin_signature(\WP_REST_Request $req): \WP_REST_Response
    {
        $uid = get_current_user_id();
        $p = $req->get_json_params() ?: $req->get_body_params();
        $scope = Security::resolve_school_scope($uid, absint($p['school_id'] ?? 0));
        if (!$scope || !in_array($scope['school_role'], ['platform_super_admin', 'school_owner', 'principal'], true)) {
            return new \WP_REST_Response(['error' => 'School administrator access required.'], 403);
        }

        try {
            $sigId = FinanceService::save_admin_signature(
                $scope['school_id'],
                absint($p['wp_user_id'] ?? $uid),
                sanitize_text_field((string) ($p['signer_name'] ?? '')),
                sanitize_text_field((string) ($p['signer_title'] ?? 'Principal / Bursar')),
                absint($p['signature_attachment_id'] ?? 0),
                !isset($p['is_default']) || !empty($p['is_default']),
                $uid
            );
            return new \WP_REST_Response(['ok' => true, 'signature_id' => $sigId], 201);
        } catch (\Throwable $e) {
            return new \WP_REST_Response(['error' => $e->getMessage()], 400);
        }
    }

    public static function dispatch_fee_reminders(\WP_REST_Request $req): \WP_REST_Response
    {
        $uid = get_current_user_id();
        $p = $req->get_json_params() ?: $req->get_body_params();
        $scope = Security::resolve_school_scope($uid, absint($p['school_id'] ?? 0));
        if (!$scope || !in_array($scope['school_role'], ['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'], true)) {
            return new \WP_REST_Response(['error' => 'School administrator or bursar access required.'], 403);
        }

        global $wpdb;
        $sid = $scope['school_id'];
        $channel = strtoupper(sanitize_text_field((string) ($p['channel'] ?? 'EMAIL'))) === 'WHATSAPP' ? 'WHATSAPP' : 'EMAIL';
        $unpaid = $wpdb->get_results(
            $wpdb->prepare(
                "SELECT inv.student_id, inv.title, inv.total_amount, inv.confirmed_paid, inv.currency,
                        st.full_name AS student_name, pa.email AS parent_email, pa.whatsapp_number AS parent_wa, pa.phone AS parent_phone
                 FROM {$wpdb->prefix}krr_student_invoices inv
                 JOIN {$wpdb->prefix}krr_students st ON st.id = inv.student_id
                 LEFT JOIN {$wpdb->prefix}krr_parents pa ON pa.id = st.parent_id
                 WHERE inv.school_id = %d AND inv.status != 'PAID' LIMIT 50",
                $sid
            ),
            ARRAY_A
        ) ?: [];

        $queued = 0;
        foreach ($unpaid as $row) {
            $bal = max(0.0, (float) $row['total_amount'] - (float) $row['confirmed_paid']);
            if ($bal <= 0) {
                continue;
            }
            $recipient = $channel === 'WHATSAPP'
                ? ((string) ($row['parent_wa'] ?: $row['parent_phone']))
                : (string) ($row['parent_email'] ?? '');
            if ($recipient === '') {
                continue;
            }
            $msg = sprintf(
                'Fee reminder for %s (%s): Outstanding balance is %s %s. Submit MTN MoMo / Orange Money proof via your school portal.',
                $row['student_name'],
                $row['title'],
                number_format($bal, 0),
                $row['currency']
            );
            NotificationsService::schedule_reminder($sid, (int) $row['student_id'], $channel, $recipient, 'Tuition Fee Reminder', $msg, current_time('mysql', true));
            $queued++;
        }

        $processed = !empty($p['send_now']) ? NotificationsService::process_due_reminders() : 0;
        return new \WP_REST_Response(['ok' => true, 'queued' => $queued, 'processed' => $processed], 200);
    }
}
