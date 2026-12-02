import {sql} from 'drizzle-orm';
import {warehouses} from '../../catalog/schema.ts';
import {salesOrders} from '../schema.ts';

/** Read-only display field for an already-scoped sales-order query.
 * Warehouse labels are not POS branch identities and do not grant order access.
 */
export function orderWarehouseName(){
 return sql<string|null>`(select ${warehouses.name} from ${warehouses} where ${warehouses.id}=${salesOrders.warehouseId})`;
}
