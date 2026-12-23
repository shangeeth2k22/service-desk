const SLA_HOURS = { urgent: 4, normal: 24, low: 72 };
const HOUR = 60 * 60 * 1000; // one hour in milliseconds

// deadline = creation time + hours for this priority
function dueAt(createdAt, priority) {
  return new Date(createdAt.getTime() + SLA_HOURS[priority] * HOUR);
}

module.exports = { SLA_HOURS, HOUR, dueAt };