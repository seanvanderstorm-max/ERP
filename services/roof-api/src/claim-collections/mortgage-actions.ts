import type {V} from '../claims/amendment-base.js';
import {checklistFacts,checklistInput,isChecklistAction,projectChecklist,retainedChecklistCommand} from './mortgage-checklist.js';
import {endorsementFacts,endorsementInput,isEndorsementEvidence,projectEndorsement,retainedEndorsementCommand} from './mortgage-endorsement-evidence.js';
import {isPayeeAction,payeeFacts,payeeInput,projectPayee,retainedPayeeCommand} from './mortgage-endorsements.js';
import {isPacketAction,packetFacts,packetInput,projectPacket,retainedPacketCommand} from './mortgage-packets.js';
import {isDocumentIssue,issueFacts,issueInput,projectDocumentIssue,retainedIssueCommand} from './mortgage-document-issues.js';
import {custodyFacts,custodyInput,isCustodyAction,projectCustody,retainedCustodyCommand} from './mortgage-custody.js';
import {drawFacts,drawInput,isDrawTermsAction,projectDraw,retainedDrawCommand} from './mortgage-draws.js';
import {inspectionFacts,inspectionInput,isInspectionSchedule,projectInspection,retainedInspectionCommand} from './mortgage-inspections.js';
import {inspectionResultFacts,isInspectionOutcome,projectInspectionResult,resultInput,retainedResultCommand} from './mortgage-inspection-outcomes.js';
import {isDrawMatch,matchFacts,matchInput,projectMatch,retainedMatchCommand} from './mortgage-draw-matches.js';
import {instrumentFacts,instrumentInput,isInstrumentAction,projectInstrument,retainedInstrumentCommand} from './mortgage-instruments.js';

type CaseWorkflow={
  accepts:(action:string)=>boolean;
  input:(p:V)=>V;
  retained:(e:V)=>V;
  facts:(cmd:V,record:V|null,eventId:string,createdAt:string,source?:V)=>V;
  project:(record:V,e:V)=>V;
};
const workflows:CaseWorkflow[]=[
  {accepts:isPayeeAction,input:payeeInput,retained:retainedPayeeCommand,facts:payeeFacts,project:projectPayee},
  {accepts:isEndorsementEvidence,input:endorsementInput,retained:retainedEndorsementCommand,
    facts:(cmd,record,_id,at)=>endorsementFacts(cmd,record,at),project:projectEndorsement},
  {accepts:isChecklistAction,input:checklistInput,retained:retainedChecklistCommand,facts:checklistFacts,project:projectChecklist},
  {accepts:isPacketAction,input:packetInput,retained:retainedPacketCommand,facts:packetFacts,project:projectPacket},
  {accepts:isDocumentIssue,input:issueInput,retained:retainedIssueCommand,facts:issueFacts,project:projectDocumentIssue},
  {accepts:isCustodyAction,input:custodyInput,retained:retainedCustodyCommand,facts:custodyFacts,project:projectCustody},
  {accepts:isDrawTermsAction,input:drawInput,retained:retainedDrawCommand,facts:drawFacts,project:projectDraw},
  {accepts:isInspectionSchedule,input:inspectionInput,retained:retainedInspectionCommand,facts:inspectionFacts,project:projectInspection},
  {accepts:isInspectionOutcome,input:resultInput,retained:retainedResultCommand,facts:inspectionResultFacts,project:projectInspectionResult},
  {accepts:isDrawMatch,input:matchInput,retained:retainedMatchCommand,facts:matchFacts,project:projectMatch},
  {accepts:isInstrumentAction,input:instrumentInput,retained:retainedInstrumentCommand,facts:instrumentFacts,project:projectInstrument}
];
export const mortgageWorkflow=(action:string)=>workflows.find(w=>w.accepts(action));
