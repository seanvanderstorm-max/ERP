import {test} from 'node:test';
import assert from 'node:assert/strict';
import {compactJournalEvidence} from '../src/bank-preparation/packet.js';

const proof=(versionId:string,branchId:string)=>({jobId:'job',documentId:'document',versionId,branchId,documentRevision:1,number:1,filename:'proof.pdf',mediaType:'application/pdf',byteLength:10,sha256:'a'.repeat(64),scanState:'clean',scanEngine:'test-scanner'});

test('journal evidence keeps all original branch identities while removing nested financial payloads',()=>{
 const a=proof('version-a','branch-a'),moved=proof('version-a','branch-b'),b=proof('version-b','branch-c');
 const payload={documents:[moved],sourceProofs:[b],privateTransaction:'never copy this',source:{snapshot:{packet:{documents:[a,moved],sourceProofs:[b],privateHistory:'never copy this either'}}}};
 const compact=compactJournalEvidence(payload),refs=compact.packet.documents;
 assert.deepEqual(refs,[a,moved,b]);
 assert.deepEqual(compact.packet.sourceProofs,[]);assert.doesNotMatch(JSON.stringify(compact),/never copy|privateTransaction|privateHistory/);
});

test('different historical verdict or revision metadata is retained for recovery validation',()=>{
 const first=proof('version-a','branch-a'),later={...first,documentRevision:2};
 const compact=compactJournalEvidence({documents:[later],sourceProofs:[first,first]});
 assert.equal(compact.packet.documents.length,2);
 assert.deepEqual(compact.packet.documents.map((p:any)=>p.documentRevision).sort(),[1,2]);
 const nullable={...first,scanState:'quarantined',scanEngine:null};assert.deepEqual(compactJournalEvidence({documents:[nullable],sourceProofs:[]}).packet.documents,[nullable]);
});

test('many generations preserve bounded proof-only evidence without nesting previous payloads',()=>{
 const p=proof('version','branch');let evidence=compactJournalEvidence({documents:[p],sourceProofs:[]});
 const initial=JSON.stringify(evidence);
 for(let n=0;n<100;n++){
  const retained={documents:[p],sourceProofs:[],source:{snapshot:{packet:{documents:[p],sourceProofs:[],bookRows:[{journalEvidence:evidence}],privateRows:[{amountCents:'900000'}]}}}};
  evidence=compactJournalEvidence(retained);assert.equal(JSON.stringify(evidence),initial);
 }
});

test('malformed and oversized proof graphs fail closed',()=>{
 assert.throws(()=>compactJournalEvidence({documents:[],sourceProofs:[],source:{packet:{documents:[],sourceProofs:null}}}),{code:'BANK_PREPARATION_INTEGRITY'});
 assert.throws(()=>compactJournalEvidence({documents:[{jobId:'job',documentId:'document',versionId:'version'}],sourceProofs:[]}),{code:'BANK_PREPARATION_INTEGRITY'});
 const {sha256:_sha,...missingHash}=proof('version','branch');assert.throws(()=>compactJournalEvidence({documents:[missingHash],sourceProofs:[]}),{code:'BANK_PREPARATION_INTEGRITY'});
 const tooMany=Array.from({length:10001},(_,n)=>proof('version-'+String(n).padStart(5,'0'),'branch'));
 assert.throws(()=>compactJournalEvidence({documents:tooMany,sourceProofs:[]}),{code:'BANK_PREPARATION_INTEGRITY'});
});
