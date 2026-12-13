import type {V} from '../claims/amendment-base.js';
import {deadlineFacts,deadlineInput,isDeadline,projectDeadline,retainedDeadlineCommand} from './depreciation-deadlines.js';
import {evidenceItemFacts,evidenceItemInput,isFileEvidence,projectEvidenceItem,retainedEvidenceItem} from './depreciation-evidence.js';
import {packetFacts,packetInput,projectPacket,retainedPacketInput} from './depreciation-packets.js';
import {packetReviewInput,projectReview,retainedReview,reviewFacts} from './depreciation-reviews.js';
import {filingFacts,filingInput,isFiling,projectFiling,retainedFiling} from './depreciation-filings.js';
import {deficiencyFacts,deficiencyInput,isDeficiency,projectDeficiency,retainedDeficiency} from './depreciation-deficiencies.js';
import {isDeficiencyReply,projectReply,replyFacts,replyInput,retainedReply} from './depreciation-replies.js';
import {carrierDecisionFacts,carrierDecisionInput,isCarrierDecision,projectCarrierDecision,retainedCarrierDecision} from './depreciation-decisions.js';
import {isReceiptMatch,projectReceiptMatch,receiptMatchFacts,receiptMatchInput,retainedReceiptMatch} from './depreciation-receipt-matches.js';
import {projectRecoverability,recoverabilityFacts,recoverabilityInput,retainedRecoverability} from './depreciation-recoverability.js';

type FileWorkflow={accepts:(action:string)=>boolean,input:(p:V)=>V,retained:(e:V)=>V,facts:(cmd:V,file:V|null,eventId:string,createdAt:string,actor:string,events:V[],related?:V)=>V,project:(file:V,e:V)=>V};
const workflows:FileWorkflow[]=[
  {accepts:isDeadline,input:deadlineInput,retained:retainedDeadlineCommand,facts:(cmd,file,_eventId,createdAt)=>deadlineFacts(cmd,file,createdAt),project:projectDeadline},
  {accepts:isFileEvidence,input:evidenceItemInput,retained:retainedEvidenceItem,facts:evidenceItemFacts,project:projectEvidenceItem},
  {accepts:action=>action==='prepare_packet',input:packetInput,retained:retainedPacketInput,facts:packetFacts,project:projectPacket},
  {accepts:action=>action==='review_packet',input:packetReviewInput,retained:retainedReview,facts:reviewFacts,project:projectReview},
  {accepts:isFiling,input:filingInput,retained:retainedFiling,facts:filingFacts,project:projectFiling},
  {accepts:isDeficiency,input:deficiencyInput,retained:retainedDeficiency,facts:deficiencyFacts,project:projectDeficiency},
  {accepts:isDeficiencyReply,input:replyInput,retained:retainedReply,facts:replyFacts,project:projectReply},
  {accepts:isCarrierDecision,input:carrierDecisionInput,retained:retainedCarrierDecision,facts:carrierDecisionFacts,project:projectCarrierDecision},
  {accepts:isReceiptMatch,input:receiptMatchInput,retained:retainedReceiptMatch,facts:receiptMatchFacts,project:projectReceiptMatch},
  {accepts:a=>a==='review_recoverability',input:recoverabilityInput,retained:retainedRecoverability,facts:recoverabilityFacts,project:projectRecoverability}
];
export const fileWorkflow=(action:string)=>workflows.find(w=>w.accepts(action));
