import test from 'node:test';
import assert from 'node:assert/strict';
import { collectionEmailDraft, collectionEmailLink, collectionEmailTemplates } from '../src/lib/collection-email-templates.mjs';

test('each template is usable without a selected record', () => {
  assert.deepEqual(collectionEmailTemplates.map(t => t.label), [
    'Supplement Possible', 'Supplement Submitted', 'Final Approved Invoice',
  ]);
  for (const { id } of collectionEmailTemplates) {
    const { subject, body } = collectionEmailDraft(id);
    assert.ok(subject.length > 0);
    assert.match(body, /^Hello,\n\n.+/);
    assert.doesNotMatch(body, /undefined|null|\{\{|\[customer\]|attached/i);
  }
});

test('invoice details describe only known facts and never substitute a payment amount for a balance', () => {
  const context = { customerName: 'A. Smith', jobLabel: 'Oak Street', invoiceNumber: 'INV-17',
    invoiceAmount: '$7,000.00', dueDate: 'May 10' };
  const draft = collectionEmailDraft('final-approved-invoice', { ...context, invoiceApproved: true });
  assert.match(draft.subject, /INV-17/);
  assert.match(draft.body, /Hello A\. Smith,/);
  assert.match(draft.body, /Invoice total: \$7,000.00\nDue date: May 10/);
  const generic = collectionEmailDraft('final-approved-invoice', context);
  assert.match(generic.body, /INV-17/);
  assert.match(generic.subject, /Final approved invoice INV-17/);
  assert.doesNotMatch(generic.subject + generic.body, /balance|May 10|7,000/i);
});

test('email handoff preserves the edited recipient, literal query characters and body newlines', () => {
  const link = collectionEmailLink({recipient: 'lee+roof@example.com', subject:'Invoice #12 & update?',
    body:'Hi Lee,\nA & B\n\nThanks,\nTonya'});
  const url = new URL(link);
  assert.equal(decodeURIComponent(url.pathname), 'lee+roof@example.com');
  assert.deepEqual([...url.searchParams], [['subject','Invoice #12 & update?'], ['body','Hi Lee,\r\nA & B\r\n\r\nThanks,\r\nTonya']]);
});

test('invalid destination and malformed message do not create an email handoff', () => {
  const data = { recipient:'one@example.com', subject:'Invoice', body:'Hello' };
  for (const change of [{recipient:'one@example.com?bcc=hidden'}, {recipient:'two@example.com,three@example.com'},
    {subject:'Invoice\r\nBcc: neighbor'}, {subject:'  '}, {body:' '}]) {
    assert.throws(() => collectionEmailLink({...data, ...change}));
  }
});
