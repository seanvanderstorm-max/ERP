import {bad,headPin,wording,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {journalStamp} from './collection-job-journal.js';
import {fileConflict} from './depreciation-errors.js';
import {sourceParagraph} from './mortgage-draws.js';
import {sourceDay} from './mortgage-endorsements.js';

export function followupInput(p:V){
  exact(p,['action','expectedRevision','expectedSha256','ownerName','nextAction','evidenceRequest','dueDate','reason']);
  return {action:p.action,...headPin(p),ownerName:wording(p.ownerName,200,'the assigned person or desk'),nextAction:sourceParagraph(p.nextAction,1000,'the next collection action'),
    evidenceRequest:sourceParagraph(p.evidenceRequest,1000,'the supporting information to request'),dueDate:sourceDay(p.dueDate),
    reason:p.reason===null?null:wording(p.reason,500,'the reason for the reassignment or correction')};
}
export function followupFacts(cmd:V,dispute:V){
  if(dispute.status!=='open')return fileConflict('Select an open dispute for this assignment.');
  if(cmd.dueDate<dispute.disputedDate)return bad('Choose a due date on or after the original dispute date.');
  const prior=dispute.followups?.current??null;
  if(prior&&!cmd.reason||!prior&&cmd.reason!==null)return bad('Include a reason for changes to an existing assignment; leave it blank on the first assignment.');
  if(prior&&['ownerName','nextAction','evidenceRequest','dueDate'].every(k=>prior[k]===cmd[k]))return fileConflict('The assigned owner, next action, evidence request and due date are unchanged.');
  return {ownerName:cmd.ownerName,nextAction:cmd.nextAction,evidenceRequest:cmd.evidenceRequest,dueDate:cmd.dueDate,reason:cmd.reason,prior:prior?.event??null};
}
export function projectFollowup(dispute:V,e:V):V{
  const current={...e.data,...journalStamp(e)};return {...dispute,revision:e.revision,sha256:e.sha256,followups:{items:[...(dispute.followups?.items??[]),current],current}};
}
