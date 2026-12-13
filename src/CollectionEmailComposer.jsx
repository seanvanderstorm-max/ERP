import React, { useEffect, useId, useState } from 'react';
import {useInvoiceReminderHold} from './useInvoiceReminderHold.mjs';
import EmailJobComparison from './EmailJobComparison.jsx';
import { Mail } from 'lucide-react';
import { collectionEmailDraft, collectionEmailLink, collectionEmailTemplates } from './lib/collection-email-templates.mjs';
import { bodyLimit, loadWording, persistWording, subjectLimit, templateDraft } from './lib/personal-email-wording.mjs';
import './collection-email-composer.css';

export default function CollectionEmailComposer({ context = {}, api, demo = false, comparisonJobs }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [templateId, setTemplateId] = useState('');
  const [recipient, setRecipient] = useState(context.recipientEmail || '');
  const [drafts, setDrafts] = useState({});
  const [feedback, setFeedback] = useState('');
  const [preferences, setPreferences] = useState({});
  const [loadStatus, setLoadStatus] = useState('loading');
  const [reload, setReload] = useState(0);
  const [editor, setEditor] = useState(null);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const hold=useInvoiceReminderHold(api,context,open&&templateId==='final-approved-invoice');
  const saved = preferences[templateId];
  const draft = templateId && (drafts[templateId] || templateDraft(templateId, context, saved));

  useEffect(() => {
    if (!open) return;
    let active = true;
    setLoadStatus('loading');
    loadWording(api, demo).then(result => {
      if (active) { setPreferences(result); setLoadStatus('ready'); }
    }).catch(() => {
      if (active) setLoadStatus('failed');
    });
    return () => { active = false; };
  }, [open, api, demo, reload]);

  function selectTemplate(nextId) {
    setTemplateId(nextId);
    setFeedback('');
  }

  function changeDraft(field, value) {
    setDrafts(previous => ({
      ...previous, [templateId]: { ...draft, [field]: value },
    }));
    setFeedback('');
  }

  function editTemplate() {
    const wording = saved || collectionEmailDraft(templateId);
    setEditor({subject: wording.subject, body: wording.body, expectedVersion: saved?.version ?? null, reset: false});
    setConflict(false);
    setFeedback('');
  }

  function editWording(field, value) {
    setEditor(previous => ({...previous, [field]: value, reset: false}));
    setFeedback('');
  }

  async function saveWording() {
    if (saving || conflict) return;
    setSaving(true);
    setFeedback('');
    try {
      const value = await persistWording(api, demo, templateId, editor.reset ? null : editor, editor.expectedVersion);
      setPreferences(previous => {
        const updated = {...previous};
        if (value) updated[templateId] = value;
        else delete updated[templateId];
        return updated;
      });
      setEditor(null);
      setFeedback(drafts[templateId] ? 'Template saved. Your edits to this email are still here.' : 'Template saved.');
    } catch (error) {
      if (error.status === 409) {
        setConflict(true);
        setFeedback('This template changed in another session. Copy any edits you want to keep, then load the latest wording.');
      } else setFeedback(error.message || 'Your template could not be saved.');
    } finally { setSaving(false); }
  }

  async function openMail() {
    try {
      if(!await hold.verify())return;
      const link = collectionEmailLink({ recipient, ...draft });
      window.location.assign(link);
      setFeedback('Finish sending in your email app. If it didn’t open, use Copy draft.');
    } catch (error) {
      setFeedback(error.message);
    }
  }

  async function copyDraft() {
    try {
      if(!await hold.verify())return;
      const headers = [recipient.trim() && `To: ${recipient.trim()}`, `Subject: ${draft.subject}`];
      await navigator.clipboard.writeText(headers.filter(Boolean).join('\n') + '\n\n' + draft.body);
      setFeedback('Draft copied.');
    } catch {
      setFeedback('Select and copy the subject and message to paste them into your email app.');
    }
  }

  return <div className="collection-email">
    <button type="button" className="button secondary collection-email-toggle"
      disabled={saving} aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
      <Mail size={16} aria-hidden="true" /> Email
    </button>
    {open && <section id={id} className="collection-email-editor" aria-label="Email draft">
      <label>Email template
        <select disabled={Boolean(editor) || loadStatus === 'loading'} value={templateId} onChange={event => selectTemplate(event.target.value)}>
          <option value="">Choose a template</option>
          {collectionEmailTemplates.map(template =>
            <option key={template.id} value={template.id}>{template.label}</option>)}
        </select>
      </label>
      {loadStatus === 'loading' && <p role="status">Loading your templates…</p>}
      {loadStatus === 'failed' && <p role="alert">Your saved wording could not be loaded. <button type="button" className="text-button" onClick={() => setReload(n => n + 1)}>Try again</button></p>}
      {draft && loadStatus !== 'loading' && !editor && <>
        {loadStatus === 'ready' && <button type="button" className="text-button collection-email-personalize" onClick={editTemplate}>Edit my template</button>}
        <label>Recipient email
          <input type="email" autoComplete="off" value={recipient}
            onChange={event => { setRecipient(event.target.value); setFeedback(''); }} />
        </label>
        <label>Subject
          <input type="text" value={draft.subject} onChange={event => changeDraft('subject', event.target.value)} />
        </label>
        <label>Message
          <textarea rows={8} value={draft.body} onChange={event => changeDraft('body', event.target.value)} />
        </label>
        {saved&&comparisonJobs&&<EmailJobComparison key={templateId+saved.version} {...{api,context,saved,templateId}} jobs={comparisonJobs}/>}
        {context.sourceEdition&&<details><summary>Check invoice before emailing</summary>
          <p>Invoice {context.invoiceNumber||'Reference missing'} · Edition {context.sourceEdition} · {context.sourceState}</p>
          <p>Customer · {context.customerName||'Customer missing'}</p><p>Invoice total · {context.invoiceAmount||'Amount missing'}</p>
          <p>Due date · {context.dueDate||'Date missing'}</p>
          {!recipient.trim()&&<p>Enter a recipient before opening your email app.</p>}
          {context.invoiceApproved!==true&&<p>Final approval has not been verified for this edition.</p>}
        </details>}
        <div className="collection-email-actions">
          {hold.message&&<div role="status"><p>{hold.message}</p>{hold.holds.map(h=><p key={h.id}>{h.reason} · {h.nextDate?'Next review '+h.nextDate:'Review date unassigned'}</p>)}<button type="button" onClick={()=>hold.verify()}>Refresh dispute status</button></div>}
          <button type="button" className="button primary" disabled={hold.blocked} onClick={openMail}>Open in email app</button>
          <button type="button" className="button secondary" disabled={hold.blocked} onClick={copyDraft}>Copy draft</button>
        </div>
      </>}
      {editor && <fieldset className="collection-email-preferences" disabled={saving}>
        <legend>My template wording</legend>
        <p>{demo ? 'Saved in this browser for the sample workspace.' : 'Saved to your RoofUs account for payments and invoices.'} You can use {'{{customer}}'}, {'{{job}}'} or {'{{invoice}}'} to insert details from each record.</p>
        <label>Template subject<input aria-label="Template subject" type="text" maxLength={subjectLimit} value={editor.subject} onChange={e => editWording('subject',e.target.value)} /></label>
        <label>Template message<textarea aria-label="Template message" rows={8} maxLength={bodyLimit} value={editor.body} onChange={e => editWording('body',e.target.value)} /></label>
        {drafts[templateId] && !conflict && <button type="button" className="text-button" onClick={() => {
          setEditor(previous => ({...previous,...draft,reset:false}));
          setFeedback('Remove any customer-specific details before saving this wording for future emails.');
        }}>Use wording from this draft</button>}
        <div className="collection-email-actions">
          <button type="button" className="button primary" disabled={conflict} onClick={saveWording}>{saving ? 'Saving…' : 'Save my wording'}</button>
          {saved && !conflict && <button type="button" className="button secondary" onClick={() => {
            setEditor(previous => ({...previous,...collectionEmailDraft(templateId),reset:true}));
            setFeedback('Choose Save my wording to restore the generic template.');
          }}>Restore generic wording</button>}
          {conflict && <button type="button" className="button secondary" onClick={() => {
            setEditor(null); setConflict(false); setReload(n=>n+1); setFeedback('');
          }}>Load latest wording</button>}
          <button type="button" className="text-button" onClick={() => {
            setEditor(null); setFeedback(''); if (conflict) setReload(n => n+1);
          }}>Cancel</button>
        </div>
      </fieldset>}
      {feedback && <p role="status">{feedback}</p>}
    </section>}
  </div>;
}
