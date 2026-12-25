import type { Todo } from './api'

/** A calendar day as YYYY-MM-DD, the format of `dueDate`. The month is 0 to 11, as in `Date`. */
export function isoDay(year: number, month: number, day: number): string {
  return [String(year).padStart(4, '0'), String(month + 1).padStart(2, '0'), String(day).padStart(2, '0')].join('-')
}

/** Today in the browser's time zone. toISOString() would give the day in UTC. */
export function today(): string {
  const now = new Date()
  return isoDay(now.getFullYear(), now.getMonth(), now.getDate())
}

export function isOverdue(todo: Todo): boolean {
  // YYYY-MM-DD strings sort in calendar order.
  return todo.completedAt === null && todo.dueDate !== null && todo.dueDate < today()
}
