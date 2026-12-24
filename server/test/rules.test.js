const test = require('node:test');
const assert = require('node:assert/strict');
const { dueAt, isOverdue, HOUR } = require('../src/rules');

const created = new Date('2026-06-01T08:00:00.000Z');

test('T01 SLA: urgent 4 h, normal 24 h, low 72 h from creation', () => {
  assert.equal(dueAt(created, 'urgent').getTime(), created.getTime() + 4 * HOUR);
  assert.equal(dueAt(created, 'normal').getTime(), created.getTime() + 24 * HOUR);
  assert.equal(dueAt(created, 'low').getTime(), created.getTime() + 72 * HOUR);
});

test('T02 overdue: before due is not overdue', () => {
  const due = dueAt(created, 'urgent');
  assert.equal(isOverdue({ status: 'New', due_at: due }, new Date(due.getTime() - 1)), false);
});

test('T03 overdue: exactly at due time is not overdue', () => {
  const due = dueAt(created, 'urgent');
  assert.equal(isOverdue({ status: 'Assigned', due_at: due }, new Date(due)), false);
});

test('T04 overdue: one millisecond after due is overdue', () => {
  const due = dueAt(created, 'urgent');
  assert.equal(isOverdue({ status: 'Triaged', due_at: due }, new Date(due.getTime() + 1)), true);
});

test('T05 overdue: Resolved and Closed are never overdue', () => {
  const late = new Date(created.getTime() + 1000 * HOUR);
  for (const status of ['Resolved', 'Closed']) {
    assert.equal(isOverdue({ status, due_at: dueAt(created, 'urgent') }, late), false);
  }
});
