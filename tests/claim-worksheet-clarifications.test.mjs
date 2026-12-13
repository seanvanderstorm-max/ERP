import {test} from 'node:test';
import assert from 'node:assert/strict';
import {scopeLineKey} from '../src/lib/claim-roof-location.mjs';
import {questionFacts,resolutionFacts,validQuestionPage,validDueDate} from '../src/lib/claim-worksheet-questions.mjs';

const sha='a'.repeat(64);
const worksheet={id:'work-id',revision:3,sha256:sha,status:'returned'};
const lineKey=scopeLineKey('RF','East slope');
const carrier={code:'RF',roofLocation:'East slope',amountCents:'5600',description:'Ridge cap'};
const line={code:lineKey,sourceCode:'RF',roofLocation:'East slope',carrier,contractor:null};
const choice={key:lineKey,line};
const draft={lineKey,ownerName:'  Field desk ',dueDate:'2028-02-29',question:' Confirm this elevation. '};
const question={id:'question-id',revision:2,sha256:sha,worksheet,line:choice,ownerName:'Field desk',dueDate:draft.dueDate,
  question:'Confirm this elevation.',askedBy:'estimator',askedAt:'2026-11-20T18:03:00Z',status:'open',resolution:null};
const report={revision:2,sha256:sha,worksheet,superseded:false,lineCandidates:[choice],items:[question],nextBeforeRevision:null,openCount:2};

test('a clarification captures the exact worksheet and located line with a named owner and real due date',()=>{
  assert.deepEqual(questionFacts(report,draft),{action:'ask',worksheetRevision:3,worksheetSha256:sha,lineKey,
    ownerName:'Field desk',dueDate:'2028-02-29',question:'Confirm this elevation.'});
  assert.throws(()=>questionFacts({...report,superseded:true},draft));
  for(const change of [{lineKey:'RF'},{dueDate:'2027-02-29'},{question:'  '},{ownerName:'Field\nDesk'}])
    assert.throws(()=>questionFacts(report,{...draft,...change}));
  for(const date of ['0000-12-31','2026-04-31','13/01/2026'])assert.equal(validDueDate(date),false);
});

test('checks retained source, strict pagination and blank report before displaying questions',()=>{
  assert.equal(validQuestionPage(report),true);
  assert.equal(validQuestionPage({...report,items:[],lineCandidates:[],revision:0,sha256:null,worksheet:null,openCount:0}),true);
  assert.equal(validQuestionPage({...report,nextBeforeRevision:2},3),true);
  for(const change of [{items:[question,question]},{nextBeforeRevision:1},{lineCandidates:[choice,choice]},
    {lineCandidates:[{key:'RF',line}]},{items:[{...question,line:{key:lineKey,line:{...line,carrier:{...carrier,amountCents:'garbage'}}}}]}])
    assert.equal(validQuestionPage({...report,...change}),false);
});

test('resolves the originally selected question even after a replacement worksheet or source edition',()=>{
  const newer={...report,worksheet:{...worksheet,revision:4},superseded:true,lineCandidates:[]};
  const resolution={questionId:question.id,questionSha256:question.sha256,evidenceDate:'2026-11-20',
    evidenceReference:' Source photograph 3 ',answer:' Confirmed east slope. '};
  assert.deepEqual(resolutionFacts(newer,resolution,'2026-11-21'),{action:'resolve',questionId:question.id,
    evidenceDate:'2026-11-20',evidenceReference:'Source photograph 3',answer:'Confirmed east slope.'});
  for(const change of [{questionId:'unrelated'},{questionSha256:'2'.repeat(64)},{evidenceDate:'2026-11-22'},
    {evidenceDate:'2026-02-29'},{evidenceReference:'   '},{answer:'Split\nwords'}])
    assert.throws(()=>resolutionFacts(newer,{...resolution,...change},'2026-11-21'));
});

test('resolved history preserves original due dates and requires evidence later than its own question',()=>{
  const resolution={id:'answer-id',revision:4,sha256:'d'.repeat(64),evidenceDate:'2026-11-20',
    evidenceReference:'Inspection log',answer:'Confirmed east slope.',resolvedBy:'foreman',resolvedAt:'2026-11-21T12:10:00Z'};
  const resolved={...question,status:'resolved',resolution};
  const page={...report,revision:4,items:[{...question,id:'sibling',revision:3,dueDate:'2026-12-21'},resolved],openCount:1};
  assert.equal(validQuestionPage(page),true);
  assert.throws(()=>resolutionFacts(page,{questionId:question.id,questionSha256:question.sha256}));
  for(const patch of [{revision:2},{revision:5},{resolvedBy:''},{evidenceReference:''},{answer:''}])
    assert.equal(validQuestionPage({...page,items:[{...resolved,resolution:{...resolution,...patch}}]}),false);
});
