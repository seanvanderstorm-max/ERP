export const collectionEmailTemplates = [
  { id: 'supplement-possible', label: 'Supplement Possible' },
  { id: 'supplement-submitted', label: 'Supplement Submitted' },
  { id: 'final-approved-invoice', label: 'Final Approved Invoice' },
];

function singleLine(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
}

export function collectionEmailDraft(templateId, context = {}) {
  const customer = singleLine(context.customerName);
  const job = singleLine(context.jobLabel);
  const greeting = customer ? `Hello ${customer},` : 'Hello,';
  const project = job ? `the roofing work for ${job}` : 'your roofing project';
  const subjectSuffix = job ? ` — ${job}` : '';
  const signoff = 'Thank you,\nThe roofing team';
  let subject;
  let paragraphs;

  switch (templateId) {
    case 'supplement-possible':
      subject = 'Possible supplement' + subjectSuffix;
      paragraphs = [
        `We’re reviewing ${project}. Some work may fall outside the original estimate. If a supplement is needed, we’ll explain what it covers and let you know the next steps.`,
        'Please reply if you have any questions about the estimate.',
      ];
      break;
    case 'supplement-submitted':
      subject = 'Supplement submitted for review' + subjectSuffix;
      paragraphs = [
        `We’ve submitted a supplement for ${project}. We’ll follow up when we receive a response or need more information.`,
        'If you receive an update in the meantime, please forward it to us.',
      ];
      break;
    case 'final-approved-invoice': {
      const approved = context.invoiceApproved === true;
      const reference = singleLine(context.invoiceNumber);
      const amount = approved && singleLine(context.invoiceAmount);
      const due = approved && singleLine(context.dueDate);
      const invoice = reference ? `invoice ${reference}` : 'invoice';
      subject = (context.invoiceApproved === false ? 'Invoice follow-up' : 'Final approved invoice') + (reference ? ` ${reference}` : subjectSuffix);
      paragraphs = [
        `I’m following up on the ${context.invoiceApproved === false ? '' : 'final approved '}${invoice} for ${project}.`,
        [amount && `Invoice total: ${amount}`, due && `Due date: ${due}`].filter(Boolean).join('\n'),
        'Please reply if you would like a copy of the invoice or have questions about any of the charges.',
      ];
      break;
    }
    default:
      throw new Error('Choose an email template.');
  }

  return { subject, body: [greeting, ...paragraphs, signoff].filter(Boolean).join('\n\n') };
}

export function collectionEmailLink({ recipient, subject, body }) {
  const address = recipient.trim();
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*$/i.test(address) ||
      address.length > 254) {
    throw new Error('Enter one recipient email address.');
  }
  if (!subject.trim() || /[\u0000-\u001f\u007f]/.test(subject)) {
    throw new Error('Enter a subject on one line.');
  }
  if (!body.trim()) throw new Error('Enter an email message.');
  const message = body.replace(/\r\n?|\n/g, '\r\n');
  return `mailto:${encodeURIComponent(address).replace('%40', '@')}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`;
}
