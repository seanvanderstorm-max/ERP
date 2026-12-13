import { collectionEmailDraft, collectionEmailTemplates } from './collection-email-templates.mjs';

const endpoint = '/v1/me/collection-email-templates';
const demoKey = 'roofus.demo.personal-collection-email-wording.v1';
const known = value => collectionEmailTemplates.some(template => template.id === value);
export const subjectLimit = 200;
export const bodyLimit = 10000;

export function validateWording({ subject, body }) {
  if (typeof subject !== 'string' || !subject.trim() || subject.length > subjectLimit || /[\u0000-\u001f\u007f]/.test(subject)) {
    throw new Error('Enter a subject on one line, up to 200 characters.');
  }
  if (typeof body !== 'string' || !body.trim() || body.length > bodyLimit) {
    throw new Error('Enter a message of up to 10,000 characters.');
  }
  return { subject, body };
}

export function templateDraft(id, context, preference) {
  if (!preference) return collectionEmailDraft(id, context);
  const singleLine = value => typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '';
  const values = {
    customer: singleLine(context.customerName) || 'there',
    job: singleLine(context.jobLabel) || 'your roofing project',
    invoice: singleLine(context.invoiceNumber) || 'your invoice',
  };
  const fill = text => text.replace(/\{\{(customer|job|invoice)\}\}/g, (_, key) => values[key]);
  return { subject: fill(preference.subject), body: fill(preference.body) };
}

function indexTemplates(templates) {
  if (!Array.isArray(templates)) throw new Error('Could not read your saved templates.');
  const result = {};
  for (const value of templates) {
    if (!value || !known(value.templateId) || typeof value.version !== 'string' || !value.version || result[value.templateId]) {
      throw new Error('Could not read your saved templates.');
    }
    validateWording(value);
    result[value.templateId] = value;
  }
  return result;
}

function readDemo(storage) {
  return indexTemplates(JSON.parse(storage.getItem(demoKey) || '[]'));
}

export async function loadWording(api, demo) {
  if (api) return indexTemplates((await api.request(endpoint)).templates);
  if (demo) return readDemo(window.localStorage);
  throw new Error('Sign in to load personal templates.');
}

export async function persistWording(api, demo, id, values, expectedVersion) {
  if (!known(id)) throw new Error('Choose a template.');
  const isReset = values === null;
  const wording = isReset ? null : validateWording(values);
  if (api) {
    const response = await api.mutate(endpoint + '/' + id, {
      method: isReset ? 'DELETE' : 'PUT', payload: { ...wording, expectedVersion },
    });
    if (isReset && response?.reset !== true) throw new Error('Could not verify the template reset.');
    return isReset ? null : indexTemplates([response?.template])[id];
  }
  if (!demo) throw new Error('Sign in to save personal templates.');
  const store = window.localStorage;
  const current = readDemo(store);
  if ((current[id]?.version ?? null) !== expectedVersion) {
    throw Object.assign(new Error('Your template changed.'), { status: 409 });
  }
  if (isReset) delete current[id];
  else current[id] = { ...wording, templateId: id, version: crypto.randomUUID() };
  store.setItem(demoKey, JSON.stringify(Object.values(current)));
  return current[id] ?? null;
}
