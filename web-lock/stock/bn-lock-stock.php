<?php
/**
 * Plugin Name: Bách Ngân – Tồn kho Lock
 * Description: Nhận cập nhật tồn đã xác nhận từ CRM. Mặc định chỉ đọc.
 */
defined('ABSPATH') || exit;

add_action('rest_api_init', static function () {
    register_rest_route('bn-lock/v1', '/stock', [
        'methods' => 'POST',
        'permission_callback' => static function ($request) {
            if (wp_parse_url(home_url(), PHP_URL_HOST) !== 'locknlockonline.com') return false;
            if (current_user_can('manage_woocommerce') && current_user_can('edit_products')
                && wp_verify_nonce($request->get_header('X-WP-Nonce'), 'wp_rest')) return true;
            return defined('BN_LOCK_STOCK_TOKEN') && strlen(BN_LOCK_STOCK_TOKEN) >= 32
                && hash_equals(BN_LOCK_STOCK_TOKEN, (string) $request->get_header('X-BN-Stock'));
        },
        'callback' => 'bn_lock_stock_request',
    ]);
});

function bn_lock_stock_request($request) {
    global $wpdb;
    $body = $request->get_json_params();
    $write = isset($body['changes']);
    if ($write && (!defined('BN_LOCK_STOCK_WRITE') || BN_LOCK_STOCK_WRITE !== true)) {
        return new WP_Error('preview', 'Chỉ xem trước.', ['status'=>403]);
    }
    if ($write && (!is_array($body['changes']) || !$body['changes'] || count($body['changes']) > 50)) {
        return new WP_Error('batch', 'Lô không hợp lệ.', ['status'=>400]);
    }
    $lookup = $wpdb->prefix . 'wc_product_meta_lookup';
    $cursor = max(0, (int) ($body['cursor'] ?? 0));
    if (!$write) {
        // Include duplicate SKUs in counts even across pages. No inherited parent stock.
        $rows = $wpdb->get_results($wpdb->prepare(
            "SELECT l.product_id AS id, l.sku, CASE WHEN EXISTS (SELECT 1 FROM {$wpdb->postmeta} pm WHERE pm.post_id=l.product_id AND pm.meta_key='_manage_stock' AND pm.meta_value='yes') THEN l.stock_quantity ELSE NULL END AS qty,
                    (SELECT COUNT(*) FROM {$lookup} d WHERE d.sku=l.sku) AS copies
             FROM {$lookup} l JOIN {$wpdb->posts} p ON p.ID=l.product_id
             WHERE l.product_id > %d AND p.post_type IN ('product','product_variation')
             AND p.post_status='publish' AND l.sku<>'' ORDER BY l.product_id LIMIT 200", $cursor
        ), ARRAY_A);
        if ($wpdb->last_error) return new WP_Error('lookup','Không đọc được tồn.', ['status'=>503]);
        return ['rows'=>$rows, 'writable'=>defined('BN_LOCK_STOCK_WRITE') && BN_LOCK_STOCK_WRITE === true];
    }
    $out = [];
    foreach ($body['changes'] as $row) {
        $id = absint($row['id'] ?? 0);
        $sku = $row['sku'] ?? '';
        $qty = $row['qty'] ?? null;
        $old = $row['old'] ?? null;
        $ok = false;
        $product = $id ? wc_get_product($id) : false;
        if ($product && (!get_current_user_id() || current_user_can('edit_post', $product->get_parent_id() ?: $id))
            && is_string($sku) && $sku !== '' && $product->get_sku('edit') === $sku
            && $product->is_type(['simple','variation']) && $product->get_status() === 'publish'
            && $product->managing_stock() && $product->get_stock_managed_by_id() === $id
            && !$product->backorders_allowed() && is_int($qty) && $qty >= 0 && $qty <= 9999999
            && is_int($old) && $product->get_stock_quantity('edit') === $old
            && (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM {$lookup} WHERE sku=%s", $sku)) === 1
            && (int) $wpdb->get_var($wpdb->prepare("SELECT COUNT(*) FROM {$wpdb->postmeta} WHERE post_id=%d AND meta_key='_stock' AND meta_value=%s", $id, (string) $old)) === 1) {
            $ok = $qty === $old || wc_update_product_stock($product, $qty, 'set') === $qty;
        }
        $out[] = ['id'=>$id, 'ok'=>$ok];
    }
    return ['results'=>$out];
}

add_action('admin_menu', static function () {
    add_submenu_page('woocommerce', 'Tồn kho Lock', 'Tồn kho Lock', 'manage_woocommerce', 'bn-lock-stock', static function () {
        if (!current_user_can('edit_products')) wp_die('Thiếu quyền sửa sản phẩm.');
        ?>
        <div class="wrap">
          <h1>Tồn kho Lock</h1>
          <p>Nhập số tổng theo SKU. Tồn trên Lock sẽ dùng số từ Excel đến lần đồng bộ CRM tiếp theo. Sổ kho CRM giữ nguyên.</p>
          <button type="button" class="button button-primary" id="bn-lock-file"
            data-url="<?php echo esc_url(rest_url('bn-lock/v1/stock')); ?>"
            data-nonce="<?php echo esc_attr(wp_create_nonce('wp_rest')); ?>">Cập nhật tồn từ Excel</button>
        </div>
        <script type="module" src="<?php echo esc_url(plugins_url('excel.js', __FILE__)); ?>"></script>
        <?php
    });
});
