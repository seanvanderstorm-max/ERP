import type {Pool} from 'pg';
import {processingFixture} from './processing-fixture.js';
import {fixtureSource} from './extraction-corpus.js';
import {uploadDocument} from '../../src/documents/service.js';
import {takeoffCommand} from '../../src/takeoffs/service.js';
import {provisionMembership} from '../../scripts/provision-identity.js';
import {extractionWorkerGrants} from '../../src/extraction/service.js';
import {syntheticExtractionAdapter} from './extraction-adapter.js';
export async function extractionFixture(db:{pool:Pool;owner:Pool},id='pitch-five-twelve'){
 const f=await processingFixture(db);const upload={jobId:f.job.id,key:'extraction-source',filename:'synthetic-extraction.png',mediaType:'image/png',bytes:fixtureSource(id)},file=(await uploadDocument(db.pool,f.ctx,upload,f.options)).result;const {jobId,...p}=f.input;const takeoff=(await takeoffCommand(db.pool,f.ctx,'revise',{...p,documentId:file.document.id,sourceVersionId:file.version.id,reason:'Explicit labelled synthetic extraction source'},'extraction-source-revision',f.takeoff.id,1)).result.record;
 const m=await provisionMembership(db.owner,{issuer:'https://extraction.synthetic.invalid',subject:'extraction-worker',tenantId:f.ctx.tenantId,entityId:f.ctx.entityId,branchIds:[...f.ctx.branchIds],grants:extractionWorkerGrants,operator:'synthetic-extraction-test',reason:'Separately scoped offline extraction worker'}),worker={...f.worker,subject:m.id,grants:extractionWorkerGrants};return {...f,takeoff,file,upload,worker,workerId:m.id,extraction:{adapter:syntheticExtractionAdapter(db.pool,f.ctx)}};
}
