import {test} from 'node:test';
import assert from 'node:assert/strict';
import {validWorksheetEvent} from '../src/lib/variance-worksheet.mjs';
import {validWorksheetLinks} from '../src/lib/worksheet-supplement-links.mjs';

test('a return belongs to an earlier preparation and requires the independent reviewer and retained reason',()=>{
  const h='a'.repeat(64),claim={id:'c',jobId:'j',branchId:'b'},pin={revision:1,sha256:h,sourceReference:'source'};
  const event={claimId:'c',jobId:'j',branchId:'b',sha256:h,revision:2,previousSha256:h,status:'returned',actor:'controller',preparedBy:'preparer',
    returnReason:'Identify the east elevation.',carrier:pin,contractor:pin,carrierSubtotalCents:'0',contractorSubtotalCents:'0',differenceCents:'0',lines:[]};
  assert.ok(validWorksheetEvent(event,claim));
  for(const change of [{returnReason:''},{actor:'preparer'},{returnReason:'Two\nlines'},{status:'approved'}])
    assert.equal(validWorksheetEvent({...event,...change},claim),false);
  const s={id:'s',revision:1,sha256:h,status:'draft',requestedCents:'100'},report={claimId:'c',supplement:s,revision:0,correctionRevision:0,
    worksheet:{revision:2,sha256:h,status:'returned',superseded:false},linkedCents:'0',remainingCents:'100',eligibleLines:[]};
  assert.ok(validWorksheetLinks(report,claim,s));
  assert.equal(validWorksheetLinks({...report,eligibleLines:[{code:'C',disposition:'pursue_supplement',note:'Wrong approval',differenceCents:'100'}]},claim,s),false);
});
