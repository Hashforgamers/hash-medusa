import { reconcileOrder } from "../lib/hash/settlements"
import { deliverNotifications } from "../lib/hash/notifications"
export default async function handler({ event, container }: any) { await reconcileOrder(container,event.data.id); await deliverNotifications(container,5).catch(()=>{}) }
export const config = { event: ["order.placed", "order.canceled"] }
