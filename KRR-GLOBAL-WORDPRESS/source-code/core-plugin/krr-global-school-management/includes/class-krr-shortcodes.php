<?php
declare(strict_types=1);

namespace KrrGlobalWp;

if (!defined('ABSPATH')) {
    exit;
}

final class Shortcodes
{
    public static function init(): void
    {
        add_action('wp_enqueue_scripts', [self::class, 'enqueue_assets']);

        add_shortcode('krr_virtual_school', [self::class, 'render_virtual_school']);
        add_shortcode('krr_school_directory', [self::class, 'render_school_directory']);
        add_shortcode('krr_school_register', [self::class, 'render_school_register']);
        add_shortcode('krr_admissions_apply', [self::class, 'render_admissions_apply']);
        add_shortcode('krr_portal_login', [self::class, 'render_portal_router']);
        add_shortcode('krr_super_admin_portal', [self::class, 'render_portal_router']);
        add_shortcode('krr_school_admin_portal', [self::class, 'render_portal_router']);
        add_shortcode('krr_bursar_portal', [self::class, 'render_portal_router']);
        add_shortcode('krr_teacher_portal', [self::class, 'render_portal_router']);
        add_shortcode('krr_student_portal', [self::class, 'render_portal_router']);
        add_shortcode('krr_parent_portal', [self::class, 'render_portal_router']);
        add_shortcode('krr_receipt_verify', [self::class, 'render_verify_receipt']);
        add_shortcode('krr_report_card_verify', [self::class, 'render_verify_report_card']);
    }

    public static function enqueue_assets(): void
    {
        wp_register_style('krr-portals-css', KRR_GLOBAL_PLUGIN_URL . 'assets/css/krr-portals.css', [], KRR_GLOBAL_VERSION);
        wp_register_script('krr-portals-js', KRR_GLOBAL_PLUGIN_URL . 'assets/js/krr-portals.js', [], KRR_GLOBAL_VERSION, true);
        wp_localize_script('krr-portals-js', 'KrrPortalConfig', [
            'restBase' => esc_url_raw(rest_url('krr-global/v1/')),
            'nonce' => wp_create_nonce('wp_rest'),
        ]);
    }

    public static function render_school_directory(): string
    {
        wp_enqueue_style('krr-portals-css');
        global $wpdb;

        $schools = BridgeClient::is_bridge_mode()
            ? ((BridgeClient::fetch_public_schools()['data']['schools'] ?? []))
            : ($wpdb->get_results("SELECT id, slug, name, school_type, country, city, slogan FROM {$wpdb->prefix}krr_schools WHERE is_active = 1 ORDER BY name ASC", ARRAY_A) ?: []);

        ob_start();
        echo '<div class="krr-portal-card"><h3>Partner Schools Directory</h3>';
        if (empty($schools)) {
            echo '<p>No active partner schools registered yet.</p>';
        } else {
            echo '<div class="krr-grid">';
            foreach ($schools as $s) {
                $url = home_url('/school/' . rawurlencode((string) $s['slug']) . '/');
                echo '<article class="krr-school-tile"><h4>' . esc_html((string) $s['name']) . '</h4>';
                echo '<p>' . esc_html(trim(($s['school_type'] ?? '') . ' — ' . ($s['city'] ?? '') . ' ' . ($s['country'] ?? ''))) . '</p>';
                echo '<a class="krr-btn" href="' . esc_url($url) . '">Open School Portal</a></article>';
            }
            echo '</div>';
        }
        echo '</div>';
        return (string) ob_get_clean();
    }

    public static function render_virtual_school($atts = []): string
    {
        wp_enqueue_style('krr-portals-css');
        $slug = (string) get_query_var('krr_school_slug', '');
        if ($slug === '' && isset($_GET['school'])) {
            $slug = sanitize_title((string) wp_unslash($_GET['school']));
        }
        if ($slug === '') {
            return self::render_school_directory();
        }

        $req = new \WP_REST_Request('GET', '/krr-global/v1/public/schools/' . $slug);
        $req->set_param('slug', $slug);
        $res = RestApi::get_public_school_detail($req);
        if ($res->status !== 200 || empty($res->data['school'])) {
            return '<div class="krr-portal-card"><p>School microsite not found or inactive.</p></div>';
        }

        $s = $res->data['school'];
        ob_start();
        echo '<section class="krr-portal-card">';
        echo '<h2>' . esc_html((string) $s['name']) . '</h2>';
        if (!empty($s['slogan'])) {
            echo '<p><em>' . esc_html((string) $s['slogan']) . '</em></p>';
        }
        echo '<p>' . esc_html(trim(($s['city'] ?? '') . ', ' . ($s['country'] ?? ''))) . '</p>';
        echo '<h3>Public Announcements</h3>';
        if (empty($res->data['announcements'])) {
            echo '<p>No public announcements yet.</p>';
        } else {
            foreach ($res->data['announcements'] as $ann) {
                echo '<div class="krr-sub-card"><strong>' . esc_html((string) $ann['title']) . '</strong><p>' . esc_html((string) $ann['body']) . '</p></div>';
            }
        }
        echo self::render_admissions_apply(['school_id' => (int) $s['id']]);
        echo '</section>';
        return (string) ob_get_clean();
    }

    public static function render_school_register(): string
    {
        wp_enqueue_style('krr-portals-css');
        wp_enqueue_script('krr-portals-js');
        global $wpdb;
        $plans = $wpdb->get_results("SELECT code, name_en, price, currency, billing_period FROM {$wpdb->prefix}krr_saas_plans WHERE is_active = 1 ORDER BY price ASC", ARRAY_A) ?: [];

        ob_start();
        ?>
        <div class="krr-portal-card">
          <h3>Register a School on KRR GLOBAL</h3>
          <p>Submit your school details and MTN Mobile Money / Orange Money payment reference for Super Admin verification.</p>
          <form class="krr-ajax-form" data-endpoint="public/school-applications">
            <label>School Name <input type="text" name="school_name" required /></label>
            <label>School Type
              <select name="school_type">
                <option value="Bilingual Secondary">Bilingual Secondary</option>
                <option value="Technical &amp; Vocational">Technical &amp; Vocational</option>
                <option value="Anglophone Secondary">Anglophone Secondary</option>
                <option value="Francophone Lycée">Francophone Lycée</option>
              </select>
            </label>
            <label>Country <input type="text" name="country" value="Cameroon" required /></label>
            <label>City <input type="text" name="city" required /></label>
            <label>Administrator Full Name <input type="text" name="admin_name" required /></label>
            <label>Administrator Email <input type="email" name="admin_email" required /></label>
            <label>Administrator Phone <input type="text" name="admin_phone" required /></label>
            <label>Subscription Plan
              <select name="plan_code">
                <?php foreach ($plans as $p) : ?>
                  <option value="<?= esc_attr((string) $p['code']) ?>"><?= esc_html((string) $p['name_en'] . ' — ' . number_format((float) $p['price'], 0) . ' ' . $p['currency'] . ' (' . $p['billing_period'] . ')') ?></option>
                <?php endforeach; ?>
              </select>
            </label>
            <label>Payment Method
              <select name="payment_method">
                <option value="MTN_MOMO">MTN Mobile Money</option>
                <option value="ORANGE_MONEY">Orange Money</option>
              </select>
            </label>
            <label>Transaction Reference <input type="text" name="transaction_ref" placeholder="e.g. MP260401..." required /></label>
            <label>Amount Paid <input type="number" min="0" name="amount_submitted" required /></label>
            <button type="submit" class="krr-btn">Submit School Application</button>
            <div class="krr-form-status" aria-live="polite"></div>
          </form>
        </div>
        <?php
        return (string) ob_get_clean();
    }

    public static function render_admissions_apply($atts = []): string
    {
        wp_enqueue_style('krr-portals-css');
        wp_enqueue_script('krr-portals-js');
        $a = shortcode_atts(['school_id' => '0'], $atts);
        global $wpdb;
        $schools = $wpdb->get_results("SELECT id, name FROM {$wpdb->prefix}krr_schools WHERE is_active = 1 ORDER BY name ASC", ARRAY_A) ?: [];
        $fixedSchoolId = absint($a['school_id']);

        ob_start();
        ?>
        <div class="krr-portal-card">
          <h3>Online Student Admission Application</h3>
          <form class="krr-ajax-form" data-endpoint="public/admissions">
            <?php if ($fixedSchoolId > 0) : ?>
              <input type="hidden" name="school_id" value="<?= esc_attr((string) $fixedSchoolId) ?>" />
            <?php else : ?>
              <label>Select School
                <select name="school_id" required>
                  <option value="">Choose school...</option>
                  <?php foreach ($schools as $sc) : ?>
                    <option value="<?= esc_attr((string) $sc['id']) ?>"><?= esc_html((string) $sc['name']) ?></option>
                  <?php endforeach; ?>
                </select>
              </label>
            <?php endif; ?>
            <label>Student Full Name <input type="text" name="student_name" required /></label>
            <label>Date of Birth <input type="date" name="dob" /></label>
            <label>Education System
              <select name="education_system">
                <option value="ANGLOPHONE">Anglophone</option>
                <option value="FRANCOPHONE">Francophone</option>
              </select>
            </label>
            <label>Pathway
              <select name="pathway_type">
                <option value="GENERAL">General Education</option>
                <option value="TECHNICAL">Technical &amp; Vocational</option>
              </select>
            </label>
            <label>Preferred Trade / Stream <input type="text" name="trade_or_stream" placeholder="e.g. Science, Building Construction, Bespoke Tailoring" /></label>
            <label>Parent / Guardian Full Name <input type="text" name="parent_name" required /></label>
            <label>Parent Email <input type="email" name="parent_email" required /></label>
            <label>Parent Phone <input type="text" name="parent_phone" required /></label>
            <button type="submit" class="krr-btn">Submit Admission Application</button>
            <div class="krr-form-status" aria-live="polite"></div>
          </form>
        </div>
        <?php
        return (string) ob_get_clean();
    }

    public static function render_portal_router($atts = [], $content = '', $tag = ''): string
    {
        wp_enqueue_style('krr-portals-css');
        wp_enqueue_script('krr-portals-js');

        if (BridgeClient::is_bridge_mode()) {
            $base = BridgeClient::get_base_url();
            if ($base === '') {
                return '<div class="krr-portal-card"><p>KRR GLOBAL Bridge URL is not configured yet in Settings.</p></div>';
            }
            return '<div class="krr-embed-frame"><iframe src="' . esc_url($base . '/?lang=' . rawurlencode((string) get_option('krr_global_default_lang', 'en'))) . '" title="KRR GLOBAL Portal" loading="lazy"></iframe></div>';
        }

        if (!is_user_logged_in()) {
            return '<div class="krr-portal-card"><h3>Sign In to KRR GLOBAL Portal</h3>' . wp_login_form(['echo' => false]) . '</div>';
        }

        $uid = get_current_user_id();
        $scope = Security::resolve_school_scope($uid);
        if (!$scope) {
            return '<div class="krr-portal-card"><p>Your account is authenticated, but no school tenant assignment is active yet.</p></div>';
        }

        $sid = $scope['school_id'];
        $role = $scope['school_role'];
        global $wpdb;

        // Printable receipt view
        if (isset($_GET['krr_print_receipt'])) {
            $rid = absint($_GET['krr_print_receipt']);
            return FinanceService::render_printable_receipt_html($rid, $sid);
        }

        ob_start();
        echo '<div class="krr-portal-shell">';
        echo '<div class="krr-portal-header"><strong>Authenticated Portal</strong> — Role: <code>' . esc_html($role) . '</code> | School ID: <strong>' . esc_html((string) $sid) . '</strong></div>';

        if (in_array($role, ['platform_super_admin', 'school_owner', 'principal', 'bursar', 'accountant'], true)) {
            $pendingCount = (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM {$wpdb->prefix}krr_payment_submissions WHERE school_id = %d AND status = 'PENDING_ADMINISTRATOR_VERIFICATION'", $sid));
            $studentsCount = (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM {$wpdb->prefix}krr_students WHERE school_id = %d AND status = 'ACTIVE'", $sid));
            echo '<p>Active Students: <strong>' . esc_html((string) $studentsCount) . '</strong> | Pending Mobile Money Verifications: <strong>' . esc_html((string) $pendingCount) . '</strong></p>';
            echo '<p><a class="krr-btn" href="' . esc_url(admin_url('admin.php?page=krr-global-school-ops&school_id=' . $sid)) . '">Open School &amp; Bursar Control Panel</a></p>';
        }

        if (in_array($role, ['platform_super_admin', 'school_owner', 'principal', 'teacher'], true)) {
            $subjects = $wpdb->get_results($wpdb->prepare("SELECT id, name_en FROM {$wpdb->prefix}krr_subjects WHERE school_id = %d ORDER BY name_en ASC", $sid), ARRAY_A) ?: [];
            $students = $wpdb->get_results($wpdb->prepare("SELECT id, student_reg_no, full_name, class_id FROM {$wpdb->prefix}krr_students WHERE school_id = %d AND status = 'ACTIVE' ORDER BY full_name ASC LIMIT 100", $sid), ARRAY_A) ?: [];
            ?>
            <div class="krr-sub-card">
              <h4>Teacher Marks Entry</h4>
              <form class="krr-ajax-form" data-endpoint="teacher/marks">
                <input type="hidden" name="school_id" value="<?= esc_attr((string) $sid) ?>" />
                <label>Term <input type="text" name="term" value="Term 1" required /></label>
                <label>Student
                  <select name="student_id" required>
                    <?php foreach ($students as $st) : ?>
                      <option value="<?= esc_attr((string) $st['id']) ?>"><?= esc_html($st['full_name'] . ' (' . $st['student_reg_no'] . ')') ?></option>
                    <?php endforeach; ?>
                  </select>
                </label>
                <label>Subject
                  <select name="subject_id" required>
                    <?php foreach ($subjects as $sb) : ?>
                      <option value="<?= esc_attr((string) $sb['id']) ?>"><?= esc_html((string) $sb['name_en']) ?></option>
                    <?php endforeach; ?>
                  </select>
                </label>
                <label>CA Score <input type="number" step="0.5" min="0" max="20" name="ca_score" value="0" /></label>
                <label>Practical Score <input type="number" step="0.5" min="0" max="20" name="practical_score" value="0" /></label>
                <label>Exam Score <input type="number" step="0.5" min="0" max="20" name="exam_score" value="0" /></label>
                <button type="submit" class="krr-btn">Save Assessment Marks</button>
                <div class="krr-form-status" aria-live="polite"></div>
              </form>
            </div>
            <div class="krr-sub-card">
              <h4>Record Student Attendance</h4>
              <form class="krr-ajax-form" data-endpoint="teacher/attendance">
                <input type="hidden" name="school_id" value="<?= esc_attr((string) $sid) ?>" />
                <label>Student
                  <select name="student_id" required>
                    <?php foreach ($students as $st) : ?>
                      <option value="<?= esc_attr((string) $st['id']) ?>"><?= esc_html($st['full_name'] . ' (' . $st['student_reg_no'] . ')') ?></option>
                    <?php endforeach; ?>
                  </select>
                </label>
                <label>Date <input type="date" name="attendance_date" value="<?= esc_attr(gmdate('Y-m-d')) ?>" required /></label>
                <label>Status
                  <select name="status">
                    <option value="PRESENT">Present</option>
                    <option value="ABSENT">Absent</option>
                    <option value="LATE">Late</option>
                    <option value="EXCUSED">Excused</option>
                  </select>
                </label>
                <label>Note <input type="text" name="note" placeholder="Optional note" /></label>
                <button type="submit" class="krr-btn">Save Attendance</button>
                <div class="krr-form-status" aria-live="polite"></div>
              </form>
            </div>
            <?php
        }

        if (in_array($role, ['platform_super_admin', 'school_owner', 'principal'], true)) {
            $studentsAdmin = $wpdb->get_results($wpdb->prepare("SELECT id, student_reg_no, full_name FROM {$wpdb->prefix}krr_students WHERE school_id = %d AND status = 'ACTIVE' ORDER BY full_name ASC LIMIT 100", $sid), ARRAY_A) ?: [];
            ?>
            <div class="krr-sub-card">
              <h4>Publish Verified Term Report Card</h4>
              <form class="krr-ajax-form" data-endpoint="school/publish-report-card">
                <input type="hidden" name="school_id" value="<?= esc_attr((string) $sid) ?>" />
                <label>Student
                  <select name="student_id" required>
                    <?php foreach ($studentsAdmin as $st) : ?>
                      <option value="<?= esc_attr((string) $st['id']) ?>"><?= esc_html($st['full_name'] . ' (' . $st['student_reg_no'] . ')') ?></option>
                    <?php endforeach; ?>
                  </select>
                </label>
                <label>Term <input type="text" name="term" value="Term 1" required /></label>
                <button type="submit" class="krr-btn">Publish Report Card</button>
                <div class="krr-form-status" aria-live="polite"></div>
              </form>
            </div>
            <?php
        }

        if (in_array($role, ['parent', 'student'], true)) {
            $parentRow = $wpdb->get_row($wpdb->prepare("SELECT id FROM {$wpdb->prefix}krr_parents WHERE school_id = %d AND wp_user_id = %d LIMIT 1", $sid, $uid), ARRAY_A);
            $children = $parentRow
                ? ($wpdb->get_results($wpdb->prepare("SELECT id, student_reg_no, full_name FROM {$wpdb->prefix}krr_students WHERE school_id = %d AND parent_id = %d", $sid, (int) $parentRow['id']), ARRAY_A) ?: [])
                : ($wpdb->get_results($wpdb->prepare("SELECT id, student_reg_no, full_name FROM {$wpdb->prefix}krr_students WHERE school_id = %d AND wp_user_id = %d", $sid, $uid), ARRAY_A) ?: []);
            $accounts = $wpdb->get_results($wpdb->prepare("SELECT method, account_name, phone_number FROM {$wpdb->prefix}krr_school_payment_accounts WHERE school_id = %d AND is_active = 1", $sid), ARRAY_A) ?: [];

            echo '<h4>Linked Student Records, Balances, Installments &amp; Receipts</h4>';
            foreach ($children as $ch) {
                $invoices = $wpdb->get_results($wpdb->prepare("SELECT id, invoice_number, title, total_amount, confirmed_paid, currency, status FROM {$wpdb->prefix}krr_student_invoices WHERE school_id = %d AND student_id = %d", $sid, (int) $ch['id']), ARRAY_A) ?: [];
                $receipts = $wpdb->get_results($wpdb->prepare("SELECT id, receipt_number, verification_code, amount, currency FROM {$wpdb->prefix}krr_official_receipts WHERE school_id = %d AND student_id = %d AND status = 'ISSUED'", $sid, (int) $ch['id']), ARRAY_A) ?: [];
                $reports = $wpdb->get_results($wpdb->prepare("SELECT term, weighted_average, verification_code FROM {$wpdb->prefix}krr_report_cards WHERE school_id = %d AND student_id = %d AND status = 'VALID' ORDER BY id DESC", $sid, (int) $ch['id']), ARRAY_A) ?: [];
                echo '<div class="krr-sub-card"><strong>' . esc_html($ch['full_name'] . ' (' . $ch['student_reg_no'] . ')') . '</strong>';
                foreach ($invoices as $inv) {
                    $bal = max(0.0, (float) $inv['total_amount'] - (float) $inv['confirmed_paid']);
                    echo '<div>' . esc_html($inv['title'] . ': Balance ' . number_format($bal, 0) . ' ' . $inv['currency'] . ' (' . $inv['status'] . ')') . '</div>';
                }
                foreach ($receipts as $rcp) {
                    $pUrl = add_query_arg('krr_print_receipt', (int) $rcp['id']);
                    echo '<div>Receipt <code>' . esc_html($rcp['receipt_number']) . '</code> (' . esc_html($rcp['verification_code']) . ') — <a href="' . esc_url($pUrl) . '">Open Printable Receipt</a></div>';
                }
                foreach ($reports as $rep) {
                    echo '<div>Report Card (' . esc_html($rep['term']) . '): Avg <strong>' . esc_html((string) $rep['weighted_average']) . '</strong> | Verify Code <code>' . esc_html($rep['verification_code']) . '</code></div>';
                }
                if (!empty($invoices) && !empty($accounts)) {
                    ?>
                    <form class="krr-ajax-form" data-endpoint="bursar/submit-proof" enctype="multipart/form-data" style="margin-top:10px;">
                      <input type="hidden" name="school_id" value="<?= esc_attr((string) $sid) ?>" />
                      <input type="hidden" name="student_id" value="<?= esc_attr((string) $ch['id']) ?>" />
                      <label>Invoice
                        <select name="invoice_id" required>
                          <?php foreach ($invoices as $inv) : ?>
                            <option value="<?= esc_attr((string) $inv['id']) ?>"><?= esc_html($inv['invoice_number'] . ' — ' . $inv['title']) ?></option>
                          <?php endforeach; ?>
                        </select>
                      </label>
                      <label>Payment Channel
                        <select name="payment_method" required>
                          <?php foreach ($accounts as $acc) : ?>
                            <option value="<?= esc_attr((string) $acc['method']) ?>"><?= esc_html($acc['method'] . ' (' . $acc['phone_number'] . ')') ?></option>
                          <?php endforeach; ?>
                        </select>
                      </label>
                      <label>Amount Paid <input type="number" min="1" step="100" name="amount_submitted" required /></label>
                      <label>Sender Mobile Number <input type="text" name="sender_number" required /></label>
                      <label>Transaction Ref <input type="text" name="transaction_ref" required /></label>
                      <label>Upload Proof Screenshot (PNG/JPG/PDF) <input type="file" name="proof" accept="image/*,.pdf" /></label>
                      <button type="submit" class="krr-btn">Submit Mobile Money Proof</button>
                      <div class="krr-form-status" aria-live="polite"></div>
                    </form>
                    <?php
                }
                echo '</div>';
            }
        }

        echo '</div>';
        return (string) ob_get_clean();
    }

    public static function render_verify_receipt(): string
    {
        return self::render_verify_box('Enter Receipt Verification Code (e.g. KRRV-...)', 'Verify Official Receipt');
    }

    public static function render_verify_report_card(): string
    {
        return self::render_verify_box('Enter Report Card Verification Code (e.g. KRR-RC-...)', 'Verify Report Card');
    }

    private static function render_verify_box(string $placeholder, string $buttonLabel): string
    {
        wp_enqueue_style('krr-portals-css');
        wp_enqueue_script('krr-portals-js');
        return '<div class="krr-portal-card krr-verify-box"><form class="krr-verify-form"><input type="text" name="code" required placeholder="' . esc_attr($placeholder) . '" /><button type="submit" class="krr-btn">' . esc_html($buttonLabel) . '</button></form><div class="krr-verify-result" aria-live="polite"></div></div>';
    }
}
