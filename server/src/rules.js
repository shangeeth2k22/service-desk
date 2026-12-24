const SLA_HOURS = { urgent: 4, normal: 24, low: 72 };
const HOUR = 60 * 60 * 1000; // one hour in milliseconds

const CATEGORIES = ['electrical', 'plumbing', 'hvac', 'network'];
const PRIORITIES = ['urgent', 'normal', 'low'];
const STATUSES = ['New', 'Triaged', 'Assigned', 'Resolved', 'Closed'];
const FINISHED = ['Resolved', 'Closed'];

// the only allowed moves: one step forward, no skipping, no going back
const NEXT_STATUS = {
  New: 'Triaged',
  Triaged: 'Assigned',
  Assigned: 'Resolved',
  Resolved: 'Closed',
};

// deadline = creation time + hours for this priority
function dueAt(createdAt, priority) {
  return new Date(createdAt.getTime() + SLA_HOURS[priority] * HOUR);
}

// late only AFTER the due time, and never once resolved or closed
function isOverdue(request, now) {
  if (FINISHED.includes(request.status)) return false;
  return now.getTime() > new Date(request.due_at).getTime();
}

module.exports = {
  SLA_HOURS, HOUR, CATEGORIES, PRIORITIES, STATUSES, FINISHED, NEXT_STATUS,
  dueAt, isOverdue,
};
