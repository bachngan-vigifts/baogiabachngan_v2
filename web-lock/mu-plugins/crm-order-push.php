<?php
/**
 * Plugin Name: CRM order push (Lock)
 * Description: Gui don sang CRM ngay khi khach dat hang (ca thanh toan dang khoi), qua dung webhook "order.updated" dang bat. Doi trang thai ve sau van do webhook WooCommerce gui. Chay sau khi trang da tra ve cho khach, khong lam cham thanh toan. Xoa file nay de go.
 */
if (!defined('ABSPATH')) { exit; }

final class Lnl_Crm_Order_Push {
	private static $queue = array();
	private static $hooked = false;

	public static function boot() {
		add_action('woocommerce_checkout_order_processed', array(__CLASS__, 'queue_id'), 99, 1);
		add_action('woocommerce_store_api_checkout_order_processed', array(__CLASS__, 'queue_order'), 99, 1);
	}

	public static function queue_order($order) {
		if (is_object($order) && method_exists($order, 'get_id')) { self::queue_id($order->get_id()); }
	}

	public static function queue_id($order_id) {
		$order_id = absint($order_id);
		if (!$order_id) { return; }
		self::$queue[$order_id] = true;
		if (!self::$hooked) {
			self::$hooked = true;
			add_action('shutdown', array(__CLASS__, 'flush'), 999);
		}
	}

	/** Webhook order.updated dang bat, gui ve CRM (cong /integrations/woocommerce/lock/order). */
	private static function webhook() {
		if (!function_exists('wc_get_webhook') || !class_exists('WC_Data_Store')) { return null; }
		$store = WC_Data_Store::load('webhook');
		foreach ($store->search_webhooks(array('status' => 'active', 'limit' => 20)) as $id) {
			$hook = wc_get_webhook($id);
			if ($hook && $hook->get_topic() === 'order.updated' && strpos($hook->get_delivery_url(), '/integrations/woocommerce/lock/order') !== false) { return $hook; }
		}
		return null;
	}

	public static function flush() {
		if (!self::$queue) { return; }
		$ids = array_keys(self::$queue);
		self::$queue = array();
		// Tra trang cho khach truoc, roi moi gui sang CRM.
		if (function_exists('litespeed_finish_request')) { litespeed_finish_request(); }
		elseif (function_exists('fastcgi_finish_request')) { fastcgi_finish_request(); }
		try {
			$hook = self::webhook();
			if (!$hook) { return; }
			foreach (array_slice($ids, 0, 10) as $id) {
				$order = wc_get_order($id);
				if (!$order || $order->get_status() === 'checkout-draft') { continue; }
				// Cung noi dung, chu ky va nhat ky giao nhu webhook WooCommerce; CRM ghi theo ma don nen gui lap khong tao trung.
				$hook->deliver($id);
			}
		} catch (\Throwable $e) {
			if (function_exists('wc_get_logger')) { wc_get_logger()->warning('CRM order push failed: ' . $e->getMessage(), array('source' => 'crm-order-push')); }
		}
	}
}
Lnl_Crm_Order_Push::boot();
