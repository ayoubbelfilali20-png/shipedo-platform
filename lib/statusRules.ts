/**
 * Who may change an order's status.
 *
 * - An order that is "shipped_to_agent" (Sent to agent) is locked: only
 *   admin and team leaders may move it to another status.
 * - Follow-up agents may do exactly one thing: shipped_to_agent → delivered_by_agent.
 * - Everyone else keeps their normal rights on orders that are not Sent to agent.
 *
 * Shared by the /api/orders/status route (enforcement) and the pages (to hide
 * buttons the user cannot use).
 */

export type StatusActor = 'admin' | 'teamleader' | 'followup' | 'agent' | 'storage' | 'seller' | 'delivery'

export const STATUS_ACTORS: StatusActor[] = ['admin', 'teamleader', 'followup', 'agent', 'storage', 'seller', 'delivery']

export function canChangeStatus(actor: StatusActor | null | undefined, from: string, to: string): boolean {
  if (from === to) return true
  if (actor === 'admin' || actor === 'teamleader') return true
  if (actor === 'followup') return from === 'shipped_to_agent' && to === 'delivered_by_agent'
  if (from === 'shipped_to_agent') return false
  return !!actor
}

/** True when this actor cannot change the order's status at all (no allowed target). */
export function statusLocked(actor: StatusActor | null | undefined, from: string): boolean {
  if (actor === 'admin' || actor === 'teamleader') return false
  if (actor === 'followup') return from !== 'shipped_to_agent'
  return from === 'shipped_to_agent'
}

export const LOCKED_MSG = 'Sent to agent orders can only be changed by admin or team leader'

/** Client-side: which staff role is using a /dashboard page (admin or team leader). */
export function dashboardActor(): StatusActor {
  if (typeof window === 'undefined') return 'admin'
  try {
    if (localStorage.getItem('shipedo_admin')) return 'admin'
    if (localStorage.getItem('shipedo_teamleader')) return 'teamleader'
  } catch {}
  return 'admin'
}
