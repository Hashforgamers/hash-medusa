/** SQL for the items of one order as JSON: [{title, thumbnail, quantity}]. `orderId` is a column name, never user input. */
export const orderItemsSql = (orderId: string) => `(SELECT jsonb_agg(jsonb_build_object('title',li.title,'thumbnail',li.thumbnail,'quantity',oi.quantity) ORDER BY li.created_at)
  FROM "order" n JOIN order_item oi ON oi.order_id=n.id AND oi.version=n.version AND oi.deleted_at IS NULL JOIN order_line_item li ON li.id=oi.item_id WHERE n.id=${orderId})`
