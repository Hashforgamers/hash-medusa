import { deliverNotifications } from '../lib/hash/notifications'
export default async function notifications({container}:any){await deliverNotifications(container,50)}
export const config={name:'hash-notifications',schedule:'* * * * *'}
