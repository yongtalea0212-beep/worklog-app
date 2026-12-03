// app/lib/team/constants.js — shared enums/labels (safe for server and client).
export const STATUSES = ['todo', 'in_progress', 'in_review', 'need_revision', 'completed']
export const STATUS_TH = {
  todo: 'To Do', in_progress: 'กำลังทำ', in_review: 'รอตรวจ', need_revision: 'ต้องแก้ไข', completed: 'เสร็จแล้ว', overdue: 'เลยกำหนด',
}
export const PRIORITIES = ['low', 'normal', 'high', 'urgent']
export const PRIORITY_TH = { low: 'ต่ำ', normal: 'ปกติ', high: 'สูง', urgent: 'ด่วนมาก' }
export const ROLE_TH = { owner: 'Owner', admin: 'Admin', member: 'Member', viewer: 'Viewer' }

/** Bangkok-local YYYY-MM-DD. */
export function bkkToday(d = new Date()) {
  return new Date(d.getTime() + 7 * 3600000).toISOString().slice(0, 10)
}
/** Overdue is derived (not stored) so it can never drift from the due date. */
export function displayStatus(task, today = bkkToday()) {
  if (task.status !== 'completed' && task.due_date && task.due_date < today) return 'overdue'
  return task.status
}
