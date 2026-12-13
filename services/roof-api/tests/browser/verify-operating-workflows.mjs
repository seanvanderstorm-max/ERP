import assert from 'node:assert/strict';
import {createServer} from 'node:net';
import path from 'node:path';
import {cp,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {setupDatabase} from '../../dist/tests/helpers/database.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {tenantAWriter,branchAId,branchA2Id} from '../../dist/tests/helpers/principals.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {provisionMembership,operatingGrants,optionalOperatingGrants} from '../../dist/scripts/provision-identity.js';

if(process.env.ROOF_BROWSER_SYNTHETIC!=='roof_phase2a_synthetic')throw Error('Use the marked synthetic browser database.');
const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
const db=await setupDatabase();
let app,issuer,browser,listener;
const web=await mkdtemp(path.join(tmpdir(),'roofus-workflow-build-'));
try{
  issuer=await testIssuer();
  listener=createServer();
  await new Promise((resolve,reject)=>listener.once('error',reject).listen(0,'127.0.0.1',resolve));
  const port=listener.address().port,origin='http://127.0.0.1:'+port;
  const identity=await createIdentityService(db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,
    ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
  await cp(path.resolve('../../dist'),web,{recursive:true});
  const phase=process.argv[2];
  const deliveryFixture=phase==='P9EW'?await (await import('../../dist/tests/helpers/delivery-fixture.js')).deliveryFixture(db):null;
  const scanRecovery=phase==='P9HX'?{scanner:{name:'isolated-recovery-scanner',async scan(){return 'clean';}}}:undefined;
  app=createApp({pool:db.pool,identity,documents:scanRecovery,deliveries:deliveryFixture?.options});await registerWeb(app,web);
  await new Promise((resolve,reject)=>listener.close(err=>err?reject(err):resolve()));
  listener=null;await app.listen({host:'127.0.0.1',port});
  browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
  const errors=[];
  async function login(name,grants=[...operatingGrants,...optionalOperatingGrants],existing=false){
    const subject='workflow-review-'+name;
    if(!existing)await provisionMembership(db.owner,{issuer:issuer.url,subject,tenantId:tenantAWriter.tenantId,entityId:tenantAWriter.entityId,
      branchIds:[branchAId,branchA2Id],grants,operator:'workflow-review',reason:'Synthetic workspace navigation review'});
    issuer.control.subject=subject;
    const phone=phase==='P9MS'||phase==='P9QG'||phase==='P9UB'||phase==='P9XW'||phase==='P9ABR'||phase==='P9AFM'||phase==='P9AJH'||phase==='P9ANC'||phase==='P9AQX'||phase==='P9AUS'||phase==='P9AYN'||phase==='P9BCI'||phase==='P9BGD'||phase==='P9BJY'||phase==='P9BNT'||phase==='P9BRO'||phase==='P9BVJ'||phase==='P10A'||/^P10(?:[B-Z]|[A-C][A-Z])$/.test(phase);
    const context=await browser.newContext({timezoneId:'America/Chicago',...(phone?{viewport:{width:375,height:812}}:{})}),page=await context.newPage();
    page.setDefaultTimeout(20000);page.on('pageerror',e=>errors.push(e.message));
    await page.goto(origin+'/workspace');await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
    const nav=page.getByRole('navigation',{name:'Main navigation',exact:true});
    if(phone)await page.getByRole('button',{name:'Open navigation',exact:true}).click();
    await nav.waitFor();
    if(phone)await page.getByRole('button',{name:'Close navigation',exact:true}).first().click();
    return {page,context,nav};
  }

  const baselineCases = {
    P9IQ: {"key": "estimate-draft-to-in-review", "title": "Time to submit an estimate"},
    P9IR: {"key": "estimate-in-review-to-approved", "title": "Time to approve a submitted estimate"},
    P9IS: {"key": "estimate-in-review-to-draft", "title": "Estimate reviews returned for changes"},
    P9IT: {"key": "estimate-in-review-open", "title": "Estimates waiting for pricing approval"},
    P9IU: {"key": "estimate-draft-open", "title": "Age of unsubmitted estimate drafts"},
    P9IV: {"key": "proposal-draft-to-in-review", "title": "Time to prepare a proposal for review"},
    P9IW: {"key": "proposal-in-review-to-prepared", "title": "Time to clear a proposal for delivery"},
    P9IX: {"key": "proposal-in-review-to-draft", "title": "Proposals returned for rewriting"},
    P9IY: {"key": "proposal-prepared-to-draft", "title": "Prepared proposals reopened for revision"},
    P9IZ: {"key": "proposal-in-review-open", "title": "Proposals awaiting a reviewer"},
    P9JA: {"key": "inspection-scheduled-to-in-progress", "title": "Time from scheduling to first inspection work"},
    P9JB: {"key": "inspection-in-progress-to-completed", "title": "Time from first field findings to completion"},
    P9JC: {"key": "inspection-completed-to-in-progress", "title": "Completed inspections reopened"},
    P9JD: {"key": "inspection-scheduled-to-cancelled", "title": "Inspection appointments cancelled before field work"},
    P9JE: {"key": "inspection-in-progress-open", "title": "Inspections with unfinished findings"},
    P9JF: {"key": "delivery-prepared-to-authorized", "title": "Time to authorize a prepared delivery"},
    P9JG: {"key": "delivery-authorized-to-sent", "title": "Time from authorization to sending"},
    P9JH: {"key": "delivery-sent-to-viewed", "title": "Time to first recorded proposal view"},
    P9JI: {"key": "delivery-viewed-to-executed", "title": "Time from proposal view to signature"},
    P9JJ: {"key": "delivery-viewed-to-declined", "title": "Viewed proposals declined"},
    P9JK: {"key": "delivery-sent-open", "title": "Sent proposals awaiting a first response"},
    P9JL: {"key": "delivery-viewed-open", "title": "Viewed proposals awaiting a decision"},
    P9JM: {"key": "contract-recorded-to-accepted", "title": "Time to accept a recorded contract"},
    P9JN: {"key": "contract-accepted-to-converted", "title": "Time to convert an accepted contract to a job"},
    P9JO: {"key": "contract-recorded-open", "title": "Contracts awaiting independent acceptance"},
    P9JP: {"key": "contract-accepted-open", "title": "Accepted contracts awaiting job creation"},
    P9JQ: {"key": "takeoff-intake-to-review-ready", "title": "Time to produce a reviewable takeoff"},
    P9JR: {"key": "takeoff-review-ready-to-reviewed", "title": "Time to verify extracted quantities"},
    P9JS: {"key": "takeoff-intake-to-failed", "title": "Takeoff processing failures after intake"},
    P9JT: {"key": "takeoff-review-ready-open", "title": "Takeoffs awaiting quantity review"},
    P9JU: {"key": "takeoff-failed-open", "title": "Unrecovered takeoff failures"},
    P9JV: {"key": "order-draft-to-in-review", "title": "Time to submit a purchase order"},
    P9JW: {"key": "order-in-review-to-prepared", "title": "Time to clear a purchase order for issuance"},
    P9JX: {"key": "order-in-review-to-draft", "title": "Purchase orders returned for correction"},
    P9JY: {"key": "order-in-review-open", "title": "Purchase orders waiting for review"},
    P9JZ: {"key": "issue-authorized-to-queued", "title": "Time to queue an authorized supplier order"},
    P9KA: {"key": "issue-processing-to-sent", "title": "Time to record successful supplier dispatch"},
    P9KB: {"key": "issue-processing-to-acknowledged", "title": "Time from supplier dispatch attempt to acknowledgement"},
    P9KC: {"key": "issue-uncertain-open", "title": "Orders with uncertain supplier dispatch"},
    P9KD: {"key": "issue-sent-open", "title": "Issued orders awaiting acknowledgement"},
    P9KE: {"key": "receipt-draft-to-in-review", "title": "Time to submit a material receipt"},
    P9KF: {"key": "receipt-in-review-to-accepted", "title": "Time to verify received materials"},
    P9KG: {"key": "receipt-in-review-to-draft", "title": "Material receipts returned for correction"},
    P9KH: {"key": "receipt-draft-open", "title": "Unsubmitted material receipts"},
    P9KI: {"key": "receipt-in-review-open", "title": "Material receipts awaiting acceptance"},
    P9KJ: {"key": "case-draft-to-in-review", "title": "Time to submit a supplier discrepancy"},
    P9KK: {"key": "case-in-review-to-accepted", "title": "Time to approve a discrepancy remedy"},
    P9KL: {"key": "case-accepted-to-resolved", "title": "Time to complete an approved supplier remedy"},
    P9KM: {"key": "case-accepted-open", "title": "Approved supplier remedies awaiting resolution"},
    P9KN: {"key": "case-in-review-open", "title": "Discrepancy remedies awaiting approval"},
    P9KO: {"key": "plan-draft-to-in-review", "title": "Time to submit a crew plan"},
    P9KP: {"key": "plan-in-review-to-approved", "title": "Time to approve a crew plan"},
    P9KQ: {"key": "plan-in-review-to-draft", "title": "Crew plans returned for revision"},
    P9KR: {"key": "plan-in-review-open", "title": "Crew plans awaiting scheduling approval"},
    P9KS: {"key": "field-draft-to-in-review", "title": "Time to submit daily field records"},
    P9KT: {"key": "field-in-review-to-accepted", "title": "Time to accept crew production records"},
    P9KU: {"key": "field-in-review-to-draft", "title": "Daily reports returned to the field"},
    P9KV: {"key": "field-draft-open", "title": "Daily field reports awaiting submission"},
    P9KW: {"key": "field-in-review-open", "title": "Daily field reports awaiting supervisor review"},
    P9KX: {"key": "progress-draft-to-in-review", "title": "Time to submit an installed progress review"},
    P9KY: {"key": "progress-in-review-to-accepted", "title": "Time to verify installed progress"},
    P9KZ: {"key": "progress-in-review-to-draft", "title": "Progress reviews returned for measurement corrections"},
    P9LA: {"key": "progress-in-review-open", "title": "Installed progress awaiting verification"},
    P9LB: {"key": "punch-draft-to-in-review", "title": "Time to submit punch item evidence"},
    P9LC: {"key": "punch-in-review-to-accepted", "title": "Time to accept punch item evidence"},
    P9LD: {"key": "punch-in-review-to-draft", "title": "Punch evidence returned for correction"},
    P9LE: {"key": "punch-in-review-open", "title": "Punch evidence awaiting a reviewer"},
    P9LF: {"key": "closeout-draft-to-in-review", "title": "Time to assemble a job closeout"},
    P9LG: {"key": "closeout-in-review-to-accepted", "title": "Time to accept a job closeout packet"},
    P9LH: {"key": "closeout-in-review-to-draft", "title": "Closeout packets returned for missing support"},
    P9LI: {"key": "closeout-draft-open", "title": "Unsubmitted closeout packets"},
    P9LJ: {"key": "closeout-in-review-open", "title": "Closeouts awaiting independent review"},
    P9LK: {"key": "source-draft-to-in-review", "title": "Time to submit a job-cost source"},
    P9LL: {"key": "source-in-review-to-accepted", "title": "Time to verify a job-cost source"},
    P9LM: {"key": "source-in-review-to-draft", "title": "Job-cost sources returned for correction"},
    P9LN: {"key": "source-in-review-open", "title": "Job-cost sources waiting for verification"},
    P9LO: {"key": "source-draft-open", "title": "Job-cost evidence awaiting submission"},
    P9LP: {"key": "allocation-draft-to-in-review", "title": "Time to submit a job-cost allocation"},
    P9LQ: {"key": "allocation-in-review-to-accepted", "title": "Time to approve cost coding"},
    P9LR: {"key": "allocation-in-review-to-draft", "title": "Cost allocations returned for recoding"},
    P9LS: {"key": "allocation-in-review-open", "title": "Cost allocations awaiting approval"},
    P9LT: {"key": "change-draft-to-in-review", "title": "Time to submit a cost change"},
    P9LU: {"key": "change-in-review-to-accepted", "title": "Time to approve a cost change"},
    P9LV: {"key": "change-in-review-to-draft", "title": "Cost changes returned for clarification"},
    P9LW: {"key": "change-in-review-open", "title": "Cost changes awaiting review"},
    P9LX: {"key": "variance-draft-to-in-review", "title": "Time to submit a variance explanation"},
    P9LY: {"key": "variance-in-review-to-accepted", "title": "Time to clear a variance explanation"},
    P9LZ: {"key": "variance-in-review-to-draft", "title": "Variance explanations returned to the preparer"},
    P9MA: {"key": "variance-in-review-open", "title": "Cost variances awaiting reviewer action"},
    P9MB: {"key": "variance-draft-open", "title": "Variance explanations still in preparation"},
    P9MC: {"key": "match-draft-to-in-review", "title": "Time to submit an invoice match"},
    P9MD: {"key": "match-in-review-to-accepted", "title": "Time to approve a supplier invoice match"},
    P9ME: {"key": "match-in-review-to-draft", "title": "Invoice matches returned for reconciliation"},
    P9MF: {"key": "match-in-review-open", "title": "Invoice matches awaiting review"},
    P9MG: {"key": "package-draft-to-in-review", "title": "Time to assemble an accounting handoff"},
    P9MH: {"key": "package-in-review-to-accepted", "title": "Time to accept an accounting handoff"},
    P9MI: {"key": "package-in-review-to-draft", "title": "Accounting handoffs returned for correction"},
    P9MJ: {"key": "package-draft-open", "title": "Accounting handoffs awaiting submission"},
    P9MK: {"key": "package-in-review-open", "title": "Accounting handoffs awaiting acceptance"},
// BASELINE_BROWSER_CASES
  };
  const comparisonCases = {
    P9ML: "estimate-draft-to-in-review",
    P9MM: "estimate-in-review-to-approved",
    P9MN: "estimate-in-review-to-draft",
    P9MO: "estimate-in-review-open",
    P9MP: "estimate-draft-open",
    P9MQ: "proposal-draft-to-in-review",
    P9MR: "proposal-in-review-to-prepared",
    P9MS: "proposal-in-review-to-draft",
    P9MT: "proposal-prepared-to-draft",
    P9MU: "proposal-in-review-open",
    P9MV: "inspection-scheduled-to-in-progress",
    P9MW: "inspection-in-progress-to-completed",
    P9MX: "inspection-completed-to-in-progress",
    P9MY: "inspection-scheduled-to-cancelled",
    P9MZ: "inspection-in-progress-open",
    P9NA: "delivery-prepared-to-authorized",
    P9NB: "delivery-authorized-to-sent",
    P9NC: "delivery-sent-to-viewed",
    P9ND: "delivery-viewed-to-executed",
    P9NE: "delivery-viewed-to-declined",
    P9NF: "delivery-sent-open",
    P9NG: "delivery-viewed-open",
    P9NH: "contract-recorded-to-accepted",
    P9NI: "contract-accepted-to-converted",
    P9NJ: "contract-recorded-open",
    P9NK: "contract-accepted-open",
    P9NL: "takeoff-intake-to-review-ready",
    P9NM: "takeoff-review-ready-to-reviewed",
    P9NN: "takeoff-intake-to-failed",
    P9NO: "takeoff-review-ready-open",
    P9NP: "takeoff-failed-open",
    P9NQ: "order-draft-to-in-review",
    P9NR: "order-in-review-to-prepared",
    P9NS: "order-in-review-to-draft",
    P9NT: "order-in-review-open",
    P9NU: "issue-authorized-to-queued",
    P9NV: "issue-processing-to-sent",
    P9NW: "issue-processing-to-acknowledged",
    P9NX: "issue-uncertain-open",
    P9NY: "issue-sent-open",
    P9NZ: "receipt-draft-to-in-review",
    P9OA: "receipt-in-review-to-accepted",
    P9OB: "receipt-in-review-to-draft",
    P9OC: "receipt-draft-open",
    P9OD: "receipt-in-review-open",
    P9OE: "case-draft-to-in-review",
    P9OF: "case-in-review-to-accepted",
    P9OG: "case-accepted-to-resolved",
    P9OH: "case-accepted-open",
    P9OI: "case-in-review-open",
    P9OJ: "plan-draft-to-in-review",
    P9OK: "plan-in-review-to-approved",
    P9OL: "plan-in-review-to-draft",
    P9OM: "plan-in-review-open",
    P9ON: "field-draft-to-in-review",
    P9OO: "field-in-review-to-accepted",
    P9OP: "field-in-review-to-draft",
    P9OQ: "field-draft-open",
    P9OR: "field-in-review-open",
    P9OS: "progress-draft-to-in-review",
    P9OT: "progress-in-review-to-accepted",
    P9OU: "progress-in-review-to-draft",
    P9OV: "progress-in-review-open",
    P9OW: "punch-draft-to-in-review",
    P9OX: "punch-in-review-to-accepted",
    P9OY: "punch-in-review-to-draft",
    P9OZ: "punch-in-review-open",
    P9PA: "closeout-draft-to-in-review",
    P9PB: "closeout-in-review-to-accepted",
    P9PC: "closeout-in-review-to-draft",
    P9PD: "closeout-draft-open",
    P9PE: "closeout-in-review-open",
    P9PF: "source-draft-to-in-review",
    P9PG: "source-in-review-to-accepted",
    P9PH: "source-in-review-to-draft",
    P9PI: "source-in-review-open",
    P9PJ: "source-draft-open",
    P9PK: "allocation-draft-to-in-review",
    P9PL: "allocation-in-review-to-accepted",
    P9PM: "allocation-in-review-to-draft",
    P9PN: "allocation-in-review-open",
    P9PO: "change-draft-to-in-review",
    P9PP: "change-in-review-to-accepted",
    P9PQ: "change-in-review-to-draft",
    P9PR: "change-in-review-open",
    P9PS: "variance-draft-to-in-review",
    P9PT: "variance-in-review-to-accepted",
    P9PU: "variance-in-review-to-draft",
    P9PV: "variance-in-review-open",
    P9PW: "variance-draft-open",
    P9PX: "match-draft-to-in-review",
    P9PY: "match-in-review-to-accepted",
    P9PZ: "match-in-review-to-draft",
    P9QA: "match-in-review-open",
    P9QB: "package-draft-to-in-review",
    P9QC: "package-in-review-to-accepted",
    P9QD: "package-in-review-to-draft",
    P9QE: "package-draft-open",
    P9QF: "package-in-review-open",
// WEEK_COMPARISON_CASES
  };
  const timeTargetCases={
    P9QG: "estimate-draft-to-in-review",
    P9QH: "estimate-in-review-to-approved",
    P9QI: "estimate-in-review-to-draft",
    P9QJ: "estimate-in-review-open",
    P9QK: "estimate-draft-open",
    P9QL: "proposal-draft-to-in-review",
    P9QM: "proposal-in-review-to-prepared",
    P9QN: "proposal-in-review-to-draft",
    P9QO: "proposal-prepared-to-draft",
    P9QP: "proposal-in-review-open",
    P9QQ: "inspection-scheduled-to-in-progress",
    P9QR: "inspection-in-progress-to-completed",
    P9QS: "inspection-completed-to-in-progress",
    P9QT: "inspection-scheduled-to-cancelled",
    P9QU: "inspection-in-progress-open",
    P9QV: "delivery-prepared-to-authorized",
    P9QW: "delivery-authorized-to-sent",
    P9QX: "delivery-sent-to-viewed",
    P9QY: "delivery-viewed-to-executed",
    P9QZ: "delivery-viewed-to-declined",
    P9RA: "delivery-sent-open",
    P9RB: "delivery-viewed-open",
    P9RC: "contract-recorded-to-accepted",
    P9RD: "contract-accepted-to-converted",
    P9RE: "contract-recorded-open",
    P9RF: "contract-accepted-open",
    P9RG: "takeoff-intake-to-review-ready",
    P9RH: "takeoff-review-ready-to-reviewed",
    P9RI: "takeoff-intake-to-failed",
    P9RJ: "takeoff-review-ready-open",
    P9RK: "takeoff-failed-open",
    P9RL: "order-draft-to-in-review",
    P9RM: "order-in-review-to-prepared",
    P9RN: "order-in-review-to-draft",
    P9RO: "order-in-review-open",
    P9RP: "issue-authorized-to-queued",
    P9RQ: "issue-processing-to-sent",
    P9RR: "issue-processing-to-acknowledged",
    P9RS: "issue-uncertain-open",
    P9RT: "issue-sent-open",
    P9RU: "receipt-draft-to-in-review",
    P9RV: "receipt-in-review-to-accepted",
    P9RW: "receipt-in-review-to-draft",
    P9RX: "receipt-draft-open",
    P9RY: "receipt-in-review-open",
    P9RZ: "case-draft-to-in-review",
    P9SA: "case-in-review-to-accepted",
    P9SB: "case-accepted-to-resolved",
    P9SC: "case-accepted-open",
    P9SD: "case-in-review-open",
    P9SE: "plan-draft-to-in-review",
    P9SF: "plan-in-review-to-approved",
    P9SG: "plan-in-review-to-draft",
    P9SH: "plan-in-review-open",
    P9SI: "field-draft-to-in-review",
    P9SJ: "field-in-review-to-accepted",
    P9SK: "field-in-review-to-draft",
    P9SL: "field-draft-open",
    P9SM: "field-in-review-open",
    P9SN: "progress-draft-to-in-review",
    P9SO: "progress-in-review-to-accepted",
    P9SP: "progress-in-review-to-draft",
    P9SQ: "progress-in-review-open",
    P9SR: "punch-draft-to-in-review",
    P9SS: "punch-in-review-to-accepted",
    P9ST: "punch-in-review-to-draft",
    P9SU: "punch-in-review-open",
    P9SV: "closeout-draft-to-in-review",
    P9SW: "closeout-in-review-to-accepted",
    P9SX: "closeout-in-review-to-draft",
    P9SY: "closeout-draft-open",
    P9SZ: "closeout-in-review-open",
    P9TA: "source-draft-to-in-review",
    P9TB: "source-in-review-to-accepted",
    P9TC: "source-in-review-to-draft",
    P9TD: "source-in-review-open",
    P9TE: "source-draft-open",
    P9TF: "allocation-draft-to-in-review",
    P9TG: "allocation-in-review-to-accepted",
    P9TH: "allocation-in-review-to-draft",
    P9TI: "allocation-in-review-open",
    P9TJ: "change-draft-to-in-review",
    P9TK: "change-in-review-to-accepted",
    P9TL: "change-in-review-to-draft",
    P9TM: "change-in-review-open",
    P9TN: "variance-draft-to-in-review",
    P9TO: "variance-in-review-to-accepted",
    P9TP: "variance-in-review-to-draft",
    P9TQ: "variance-in-review-open",
    P9TR: "variance-draft-open",
    P9TS: "match-draft-to-in-review",
    P9TT: "match-in-review-to-accepted",
    P9TU: "match-in-review-to-draft",
    P9TV: "match-in-review-open",
    P9TW: "package-draft-to-in-review",
    P9TX: "package-in-review-to-accepted",
    P9TY: "package-in-review-to-draft",
    P9TZ: "package-draft-open",
    P9UA: "package-in-review-open",
// TIME_TARGET_CASES
  };
  const trendCases={
    P9UB: "estimate-draft-to-in-review",
    P9UC: "estimate-in-review-to-approved",
    P9UD: "estimate-in-review-to-draft",
    P9UE: "estimate-in-review-open",
    P9UF: "estimate-draft-open",
    P9UG: "proposal-draft-to-in-review",
    P9UH: "proposal-in-review-to-prepared",
    P9UI: "proposal-in-review-to-draft",
    P9UJ: "proposal-prepared-to-draft",
    P9UK: "proposal-in-review-open",
    P9UL: "inspection-scheduled-to-in-progress",
    P9UM: "inspection-in-progress-to-completed",
    P9UN: "inspection-completed-to-in-progress",
    P9UO: "inspection-scheduled-to-cancelled",
    P9UP: "inspection-in-progress-open",
    P9UQ: "delivery-prepared-to-authorized",
    P9UR: "delivery-authorized-to-sent",
    P9US: "delivery-sent-to-viewed",
    P9UT: "delivery-viewed-to-executed",
    P9UU: "delivery-viewed-to-declined",
    P9UV: "delivery-sent-open",
    P9UW: "delivery-viewed-open",
    P9UX: "contract-recorded-to-accepted",
    P9UY: "contract-accepted-to-converted",
    P9UZ: "contract-recorded-open",
    P9VA: "contract-accepted-open",
    P9VB: "takeoff-intake-to-review-ready",
    P9VC: "takeoff-review-ready-to-reviewed",
    P9VD: "takeoff-intake-to-failed",
    P9VE: "takeoff-review-ready-open",
    P9VF: "takeoff-failed-open",
    P9VG: "order-draft-to-in-review",
    P9VH: "order-in-review-to-prepared",
    P9VI: "order-in-review-to-draft",
    P9VJ: "order-in-review-open",
    P9VK: "issue-authorized-to-queued",
    P9VL: "issue-processing-to-sent",
    P9VM: "issue-processing-to-acknowledged",
    P9VN: "issue-uncertain-open",
    P9VO: "issue-sent-open",
    P9VP: "receipt-draft-to-in-review",
    P9VQ: "receipt-in-review-to-accepted",
    P9VR: "receipt-in-review-to-draft",
    P9VS: "receipt-draft-open",
    P9VT: "receipt-in-review-open",
    P9VU: "case-draft-to-in-review",
    P9VV: "case-in-review-to-accepted",
    P9VW: "case-accepted-to-resolved",
    P9VX: "case-accepted-open",
    P9VY: "case-in-review-open",
    P9VZ: "plan-draft-to-in-review",
    P9WA: "plan-in-review-to-approved",
    P9WB: "plan-in-review-to-draft",
    P9WC: "plan-in-review-open",
    P9WD: "field-draft-to-in-review",
    P9WE: "field-in-review-to-accepted",
    P9WF: "field-in-review-to-draft",
    P9WG: "field-draft-open",
    P9WH: "field-in-review-open",
    P9WI: "progress-draft-to-in-review",
    P9WJ: "progress-in-review-to-accepted",
    P9WK: "progress-in-review-to-draft",
    P9WL: "progress-in-review-open",
    P9WM: "punch-draft-to-in-review",
    P9WN: "punch-in-review-to-accepted",
    P9WO: "punch-in-review-to-draft",
    P9WP: "punch-in-review-open",
    P9WQ: "closeout-draft-to-in-review",
    P9WR: "closeout-in-review-to-accepted",
    P9WS: "closeout-in-review-to-draft",
    P9WT: "closeout-draft-open",
    P9WU: "closeout-in-review-open",
    P9WV: "source-draft-to-in-review",
    P9WW: "source-in-review-to-accepted",
    P9WX: "source-in-review-to-draft",
    P9WY: "source-in-review-open",
    P9WZ: "source-draft-open",
    P9XA: "allocation-draft-to-in-review",
    P9XB: "allocation-in-review-to-accepted",
    P9XC: "allocation-in-review-to-draft",
    P9XD: "allocation-in-review-open",
    P9XE: "change-draft-to-in-review",
    P9XF: "change-in-review-to-accepted",
    P9XG: "change-in-review-to-draft",
    P9XH: "change-in-review-open",
    P9XI: "variance-draft-to-in-review",
    P9XJ: "variance-in-review-to-accepted",
    P9XK: "variance-in-review-to-draft",
    P9XL: "variance-in-review-open",
    P9XM: "variance-draft-open",
    P9XN: "match-draft-to-in-review",
    P9XO: "match-in-review-to-accepted",
    P9XP: "match-in-review-to-draft",
    P9XQ: "match-in-review-open",
    P9XR: "package-draft-to-in-review",
    P9XS: "package-in-review-to-accepted",
    P9XT: "package-in-review-to-draft",
    P9XU: "package-draft-open",
    P9XV: "package-in-review-open",
// TREND_CASES
  };
  const periodRecordCases={
    P9XW: "estimate-draft-to-in-review",
    P9XX: "estimate-in-review-to-approved",
    P9XY: "estimate-in-review-to-draft",
    P9XZ: "estimate-in-review-open",
    P9YA: "estimate-draft-open",
    P9YB: "proposal-draft-to-in-review",
    P9YC: "proposal-in-review-to-prepared",
    P9YD: "proposal-in-review-to-draft",
    P9YE: "proposal-prepared-to-draft",
    P9YF: "proposal-in-review-open",
    P9YG: "inspection-scheduled-to-in-progress",
    P9YH: "inspection-in-progress-to-completed",
    P9YI: "inspection-completed-to-in-progress",
    P9YJ: "inspection-scheduled-to-cancelled",
    P9YK: "inspection-in-progress-open",
    P9YL: "delivery-prepared-to-authorized",
    P9YM: "delivery-authorized-to-sent",
    P9YN: "delivery-sent-to-viewed",
    P9YO: "delivery-viewed-to-executed",
    P9YP: "delivery-viewed-to-declined",
    P9YQ: "delivery-sent-open",
    P9YR: "delivery-viewed-open",
    P9YS: "contract-recorded-to-accepted",
    P9YT: "contract-accepted-to-converted",
    P9YU: "contract-recorded-open",
    P9YV: "contract-accepted-open",
    P9YW: "takeoff-intake-to-review-ready",
    P9YX: "takeoff-review-ready-to-reviewed",
    P9YY: "takeoff-intake-to-failed",
    P9YZ: "takeoff-review-ready-open",
    P9ZA: "takeoff-failed-open",
    P9ZB: "order-draft-to-in-review",
    P9ZC: "order-in-review-to-prepared",
    P9ZD: "order-in-review-to-draft",
    P9ZE: "order-in-review-open",
    P9ZF: "issue-authorized-to-queued",
    P9ZG: "issue-processing-to-sent",
    P9ZH: "issue-processing-to-acknowledged",
    P9ZI: "issue-uncertain-open",
    P9ZJ: "issue-sent-open",
    P9ZK: "receipt-draft-to-in-review",
    P9ZL: "receipt-in-review-to-accepted",
    P9ZM: "receipt-in-review-to-draft",
    P9ZN: "receipt-draft-open",
    P9ZO: "receipt-in-review-open",
    P9ZP: "case-draft-to-in-review",
    P9ZQ: "case-in-review-to-accepted",
    P9ZR: "case-accepted-to-resolved",
    P9ZS: "case-accepted-open",
    P9ZT: "case-in-review-open",
    P9ZU: "plan-draft-to-in-review",
    P9ZV: "plan-in-review-to-approved",
    P9ZW: "plan-in-review-to-draft",
    P9ZX: "plan-in-review-open",
    P9ZY: "field-draft-to-in-review",
    P9ZZ: "field-in-review-to-accepted",
    P9AAA: "field-in-review-to-draft",
    P9AAB: "field-draft-open",
    P9AAC: "field-in-review-open",
    P9AAD: "progress-draft-to-in-review",
    P9AAE: "progress-in-review-to-accepted",
    P9AAF: "progress-in-review-to-draft",
    P9AAG: "progress-in-review-open",
    P9AAH: "punch-draft-to-in-review",
    P9AAI: "punch-in-review-to-accepted",
    P9AAJ: "punch-in-review-to-draft",
    P9AAK: "punch-in-review-open",
    P9AAL: "closeout-draft-to-in-review",
    P9AAM: "closeout-in-review-to-accepted",
    P9AAN: "closeout-in-review-to-draft",
    P9AAO: "closeout-draft-open",
    P9AAP: "closeout-in-review-open",
    P9AAQ: "source-draft-to-in-review",
    P9AAR: "source-in-review-to-accepted",
    P9AAS: "source-in-review-to-draft",
    P9AAT: "source-in-review-open",
    P9AAU: "source-draft-open",
    P9AAV: "allocation-draft-to-in-review",
    P9AAW: "allocation-in-review-to-accepted",
    P9AAX: "allocation-in-review-to-draft",
    P9AAY: "allocation-in-review-open",
    P9AAZ: "change-draft-to-in-review",
    P9ABA: "change-in-review-to-accepted",
    P9ABB: "change-in-review-to-draft",
    P9ABC: "change-in-review-open",
    P9ABD: "variance-draft-to-in-review",
    P9ABE: "variance-in-review-to-accepted",
    P9ABF: "variance-in-review-to-draft",
    P9ABG: "variance-in-review-open",
    P9ABH: "variance-draft-open",
    P9ABI: "match-draft-to-in-review",
    P9ABJ: "match-in-review-to-accepted",
    P9ABK: "match-in-review-to-draft",
    P9ABL: "match-in-review-open",
    P9ABM: "package-draft-to-in-review",
    P9ABN: "package-in-review-to-accepted",
    P9ABO: "package-in-review-to-draft",
    P9ABP: "package-draft-open",
    P9ABQ: "package-in-review-open",
// PERIOD_RECORD_CASES
  };
  const stayCases={
    P9ABR: "estimate-draft-to-in-review",
    P9ABS: "estimate-in-review-to-approved",
    P9ABT: "estimate-in-review-to-draft",
    P9ABU: "estimate-in-review-open",
    P9ABV: "estimate-draft-open",
    P9ABW: "proposal-draft-to-in-review",
    P9ABX: "proposal-in-review-to-prepared",
    P9ABY: "proposal-in-review-to-draft",
    P9ABZ: "proposal-prepared-to-draft",
    P9ACA: "proposal-in-review-open",
    P9ACB: "inspection-scheduled-to-in-progress",
    P9ACC: "inspection-in-progress-to-completed",
    P9ACD: "inspection-completed-to-in-progress",
    P9ACE: "inspection-scheduled-to-cancelled",
    P9ACF: "inspection-in-progress-open",
    P9ACG: "delivery-prepared-to-authorized",
    P9ACH: "delivery-authorized-to-sent",
    P9ACI: "delivery-sent-to-viewed",
    P9ACJ: "delivery-viewed-to-executed",
    P9ACK: "delivery-viewed-to-declined",
    P9ACL: "delivery-sent-open",
    P9ACM: "delivery-viewed-open",
    P9ACN: "contract-recorded-to-accepted",
    P9ACO: "contract-accepted-to-converted",
    P9ACP: "contract-recorded-open",
    P9ACQ: "contract-accepted-open",
    P9ACR: "takeoff-intake-to-review-ready",
    P9ACS: "takeoff-review-ready-to-reviewed",
    P9ACT: "takeoff-intake-to-failed",
    P9ACU: "takeoff-review-ready-open",
    P9ACV: "takeoff-failed-open",
    P9ACW: "order-draft-to-in-review",
    P9ACX: "order-in-review-to-prepared",
    P9ACY: "order-in-review-to-draft",
    P9ACZ: "order-in-review-open",
    P9ADA: "issue-authorized-to-queued",
    P9ADB: "issue-processing-to-sent",
    P9ADC: "issue-processing-to-acknowledged",
    P9ADD: "issue-uncertain-open",
    P9ADE: "issue-sent-open",
    P9ADF: "receipt-draft-to-in-review",
    P9ADG: "receipt-in-review-to-accepted",
    P9ADH: "receipt-in-review-to-draft",
    P9ADI: "receipt-draft-open",
    P9ADJ: "receipt-in-review-open",
    P9ADK: "case-draft-to-in-review",
    P9ADL: "case-in-review-to-accepted",
    P9ADM: "case-accepted-to-resolved",
    P9ADN: "case-accepted-open",
    P9ADO: "case-in-review-open",
    P9ADP: "plan-draft-to-in-review",
    P9ADQ: "plan-in-review-to-approved",
    P9ADR: "plan-in-review-to-draft",
    P9ADS: "plan-in-review-open",
    P9ADT: "field-draft-to-in-review",
    P9ADU: "field-in-review-to-accepted",
    P9ADV: "field-in-review-to-draft",
    P9ADW: "field-draft-open",
    P9ADX: "field-in-review-open",
    P9ADY: "progress-draft-to-in-review",
    P9ADZ: "progress-in-review-to-accepted",
    P9AEA: "progress-in-review-to-draft",
    P9AEB: "progress-in-review-open",
    P9AEC: "punch-draft-to-in-review",
    P9AED: "punch-in-review-to-accepted",
    P9AEE: "punch-in-review-to-draft",
    P9AEF: "punch-in-review-open",
    P9AEG: "closeout-draft-to-in-review",
    P9AEH: "closeout-in-review-to-accepted",
    P9AEI: "closeout-in-review-to-draft",
    P9AEJ: "closeout-draft-open",
    P9AEK: "closeout-in-review-open",
    P9AEL: "source-draft-to-in-review",
    P9AEM: "source-in-review-to-accepted",
    P9AEN: "source-in-review-to-draft",
    P9AEO: "source-in-review-open",
    P9AEP: "source-draft-open",
    P9AEQ: "allocation-draft-to-in-review",
    P9AER: "allocation-in-review-to-accepted",
    P9AES: "allocation-in-review-to-draft",
    P9AET: "allocation-in-review-open",
    P9AEU: "change-draft-to-in-review",
    P9AEV: "change-in-review-to-accepted",
    P9AEW: "change-in-review-to-draft",
    P9AEX: "change-in-review-open",
    P9AEY: "variance-draft-to-in-review",
    P9AEZ: "variance-in-review-to-accepted",
    P9AFA: "variance-in-review-to-draft",
    P9AFB: "variance-in-review-open",
    P9AFC: "variance-draft-open",
    P9AFD: "match-draft-to-in-review",
    P9AFE: "match-in-review-to-accepted",
    P9AFF: "match-in-review-to-draft",
    P9AFG: "match-in-review-open",
    P9AFH: "package-draft-to-in-review",
    P9AFI: "package-in-review-to-accepted",
    P9AFJ: "package-in-review-to-draft",
    P9AFK: "package-draft-open",
    P9AFL: "package-in-review-open",
// WEEK_STAY_CASES
  };
  const outcomeCases={
    P9AFM: "estimate-draft-to-in-review",
    P9AFN: "estimate-in-review-to-approved",
    P9AFO: "estimate-in-review-to-draft",
    P9AFP: "estimate-in-review-open",
    P9AFQ: "estimate-draft-open",
    P9AFR: "proposal-draft-to-in-review",
    P9AFS: "proposal-in-review-to-prepared",
    P9AFT: "proposal-in-review-to-draft",
    P9AFU: "proposal-prepared-to-draft",
    P9AFV: "proposal-in-review-open",
    P9AFW: "inspection-scheduled-to-in-progress",
    P9AFX: "inspection-in-progress-to-completed",
    P9AFY: "inspection-completed-to-in-progress",
    P9AFZ: "inspection-scheduled-to-cancelled",
    P9AGA: "inspection-in-progress-open",
    P9AGB: "delivery-prepared-to-authorized",
    P9AGC: "delivery-authorized-to-sent",
    P9AGD: "delivery-sent-to-viewed",
    P9AGE: "delivery-viewed-to-executed",
    P9AGF: "delivery-viewed-to-declined",
    P9AGG: "delivery-sent-open",
    P9AGH: "delivery-viewed-open",
    P9AGI: "contract-recorded-to-accepted",
    P9AGJ: "contract-accepted-to-converted",
    P9AGK: "contract-recorded-open",
    P9AGL: "contract-accepted-open",
    P9AGM: "takeoff-intake-to-review-ready",
    P9AGN: "takeoff-review-ready-to-reviewed",
    P9AGO: "takeoff-intake-to-failed",
    P9AGP: "takeoff-review-ready-open",
    P9AGQ: "takeoff-failed-open",
    P9AGR: "order-draft-to-in-review",
    P9AGS: "order-in-review-to-prepared",
    P9AGT: "order-in-review-to-draft",
    P9AGU: "order-in-review-open",
    P9AGV: "issue-authorized-to-queued",
    P9AGW: "issue-processing-to-sent",
    P9AGX: "issue-processing-to-acknowledged",
    P9AGY: "issue-uncertain-open",
    P9AGZ: "issue-sent-open",
    P9AHA: "receipt-draft-to-in-review",
    P9AHB: "receipt-in-review-to-accepted",
    P9AHC: "receipt-in-review-to-draft",
    P9AHD: "receipt-draft-open",
    P9AHE: "receipt-in-review-open",
    P9AHF: "case-draft-to-in-review",
    P9AHG: "case-in-review-to-accepted",
    P9AHH: "case-accepted-to-resolved",
    P9AHI: "case-accepted-open",
    P9AHJ: "case-in-review-open",
    P9AHK: "plan-draft-to-in-review",
    P9AHL: "plan-in-review-to-approved",
    P9AHM: "plan-in-review-to-draft",
    P9AHN: "plan-in-review-open",
    P9AHO: "field-draft-to-in-review",
    P9AHP: "field-in-review-to-accepted",
    P9AHQ: "field-in-review-to-draft",
    P9AHR: "field-draft-open",
    P9AHS: "field-in-review-open",
    P9AHT: "progress-draft-to-in-review",
    P9AHU: "progress-in-review-to-accepted",
    P9AHV: "progress-in-review-to-draft",
    P9AHW: "progress-in-review-open",
    P9AHX: "punch-draft-to-in-review",
    P9AHY: "punch-in-review-to-accepted",
    P9AHZ: "punch-in-review-to-draft",
    P9AIA: "punch-in-review-open",
    P9AIB: "closeout-draft-to-in-review",
    P9AIC: "closeout-in-review-to-accepted",
    P9AID: "closeout-in-review-to-draft",
    P9AIE: "closeout-draft-open",
    P9AIF: "closeout-in-review-open",
    P9AIG: "source-draft-to-in-review",
    P9AIH: "source-in-review-to-accepted",
    P9AII: "source-in-review-to-draft",
    P9AIJ: "source-in-review-open",
    P9AIK: "source-draft-open",
    P9AIL: "allocation-draft-to-in-review",
    P9AIM: "allocation-in-review-to-accepted",
    P9AIN: "allocation-in-review-to-draft",
    P9AIO: "allocation-in-review-open",
    P9AIP: "change-draft-to-in-review",
    P9AIQ: "change-in-review-to-accepted",
    P9AIR: "change-in-review-to-draft",
    P9AIS: "change-in-review-open",
    P9AIT: "variance-draft-to-in-review",
    P9AIU: "variance-in-review-to-accepted",
    P9AIV: "variance-in-review-to-draft",
    P9AIW: "variance-in-review-open",
    P9AIX: "variance-draft-open",
    P9AIY: "match-draft-to-in-review",
    P9AIZ: "match-in-review-to-accepted",
    P9AJA: "match-in-review-to-draft",
    P9AJB: "match-in-review-open",
    P9AJC: "package-draft-to-in-review",
    P9AJD: "package-in-review-to-accepted",
    P9AJE: "package-in-review-to-draft",
    P9AJF: "package-draft-open",
    P9AJG: "package-in-review-open",
// OUTCOME_CASES
  };
  const summaryCases={
    P9AJH: "estimate-draft-to-in-review",
    P9AJI: "estimate-in-review-to-approved",
    P9AJJ: "estimate-in-review-to-draft",
    P9AJK: "estimate-in-review-open",
    P9AJL: "estimate-draft-open",
    P9AJM: "proposal-draft-to-in-review",
    P9AJN: "proposal-in-review-to-prepared",
    P9AJO: "proposal-in-review-to-draft",
    P9AJP: "proposal-prepared-to-draft",
    P9AJQ: "proposal-in-review-open",
    P9AJR: "inspection-scheduled-to-in-progress",
    P9AJS: "inspection-in-progress-to-completed",
    P9AJT: "inspection-completed-to-in-progress",
    P9AJU: "inspection-scheduled-to-cancelled",
    P9AJV: "inspection-in-progress-open",
    P9AJW: "delivery-prepared-to-authorized",
    P9AJX: "delivery-authorized-to-sent",
    P9AJY: "delivery-sent-to-viewed",
    P9AJZ: "delivery-viewed-to-executed",
    P9AKA: "delivery-viewed-to-declined",
    P9AKB: "delivery-sent-open",
    P9AKC: "delivery-viewed-open",
    P9AKD: "contract-recorded-to-accepted",
    P9AKE: "contract-accepted-to-converted",
    P9AKF: "contract-recorded-open",
    P9AKG: "contract-accepted-open",
    P9AKH: "takeoff-intake-to-review-ready",
    P9AKI: "takeoff-review-ready-to-reviewed",
    P9AKJ: "takeoff-intake-to-failed",
    P9AKK: "takeoff-review-ready-open",
    P9AKL: "takeoff-failed-open",
    P9AKM: "order-draft-to-in-review",
    P9AKN: "order-in-review-to-prepared",
    P9AKO: "order-in-review-to-draft",
    P9AKP: "order-in-review-open",
    P9AKQ: "issue-authorized-to-queued",
    P9AKR: "issue-processing-to-sent",
    P9AKS: "issue-processing-to-acknowledged",
    P9AKT: "issue-uncertain-open",
    P9AKU: "issue-sent-open",
    P9AKV: "receipt-draft-to-in-review",
    P9AKW: "receipt-in-review-to-accepted",
    P9AKX: "receipt-in-review-to-draft",
    P9AKY: "receipt-draft-open",
    P9AKZ: "receipt-in-review-open",
    P9ALA: "case-draft-to-in-review",
    P9ALB: "case-in-review-to-accepted",
    P9ALC: "case-accepted-to-resolved",
    P9ALD: "case-accepted-open",
    P9ALE: "case-in-review-open",
    P9ALF: "plan-draft-to-in-review",
    P9ALG: "plan-in-review-to-approved",
    P9ALH: "plan-in-review-to-draft",
    P9ALI: "plan-in-review-open",
    P9ALJ: "field-draft-to-in-review",
    P9ALK: "field-in-review-to-accepted",
    P9ALL: "field-in-review-to-draft",
    P9ALM: "field-draft-open",
    P9ALN: "field-in-review-open",
    P9ALO: "progress-draft-to-in-review",
    P9ALP: "progress-in-review-to-accepted",
    P9ALQ: "progress-in-review-to-draft",
    P9ALR: "progress-in-review-open",
    P9ALS: "punch-draft-to-in-review",
    P9ALT: "punch-in-review-to-accepted",
    P9ALU: "punch-in-review-to-draft",
    P9ALV: "punch-in-review-open",
    P9ALW: "closeout-draft-to-in-review",
    P9ALX: "closeout-in-review-to-accepted",
    P9ALY: "closeout-in-review-to-draft",
    P9ALZ: "closeout-draft-open",
    P9AMA: "closeout-in-review-open",
    P9AMB: "source-draft-to-in-review",
    P9AMC: "source-in-review-to-accepted",
    P9AMD: "source-in-review-to-draft",
    P9AME: "source-in-review-open",
    P9AMF: "source-draft-open",
    P9AMG: "allocation-draft-to-in-review",
    P9AMH: "allocation-in-review-to-accepted",
    P9AMI: "allocation-in-review-to-draft",
    P9AMJ: "allocation-in-review-open",
    P9AMK: "change-draft-to-in-review",
    P9AML: "change-in-review-to-accepted",
    P9AMM: "change-in-review-to-draft",
    P9AMN: "change-in-review-open",
    P9AMO: "variance-draft-to-in-review",
    P9AMP: "variance-in-review-to-accepted",
    P9AMQ: "variance-in-review-to-draft",
    P9AMR: "variance-in-review-open",
    P9AMS: "variance-draft-open",
    P9AMT: "match-draft-to-in-review",
    P9AMU: "match-in-review-to-accepted",
    P9AMV: "match-in-review-to-draft",
    P9AMW: "match-in-review-open",
    P9AMX: "package-draft-to-in-review",
    P9AMY: "package-in-review-to-accepted",
    P9AMZ: "package-in-review-to-draft",
    P9ANA: "package-draft-open",
    P9ANB: "package-in-review-open",
// RECORD_SUMMARY_CASES
  };
  const searchCases={
    P9ANC: "estimate-draft-to-in-review",
    P9AND: "estimate-in-review-to-approved",
    P9ANE: "estimate-in-review-to-draft",
    P9ANF: "estimate-in-review-open",
    P9ANG: "estimate-draft-open",
    P9ANH: "proposal-draft-to-in-review",
    P9ANI: "proposal-in-review-to-prepared",
    P9ANJ: "proposal-in-review-to-draft",
    P9ANK: "proposal-prepared-to-draft",
    P9ANL: "proposal-in-review-open",
    P9ANM: "inspection-scheduled-to-in-progress",
    P9ANN: "inspection-in-progress-to-completed",
    P9ANO: "inspection-completed-to-in-progress",
    P9ANP: "inspection-scheduled-to-cancelled",
    P9ANQ: "inspection-in-progress-open",
    P9ANR: "delivery-prepared-to-authorized",
    P9ANS: "delivery-authorized-to-sent",
    P9ANT: "delivery-sent-to-viewed",
    P9ANU: "delivery-viewed-to-executed",
    P9ANV: "delivery-viewed-to-declined",
    P9ANW: "delivery-sent-open",
    P9ANX: "delivery-viewed-open",
    P9ANY: "contract-recorded-to-accepted",
    P9ANZ: "contract-accepted-to-converted",
    P9AOA: "contract-recorded-open",
    P9AOB: "contract-accepted-open",
    P9AOC: "takeoff-intake-to-review-ready",
    P9AOD: "takeoff-review-ready-to-reviewed",
    P9AOE: "takeoff-intake-to-failed",
    P9AOF: "takeoff-review-ready-open",
    P9AOG: "takeoff-failed-open",
    P9AOH: "order-draft-to-in-review",
    P9AOI: "order-in-review-to-prepared",
    P9AOJ: "order-in-review-to-draft",
    P9AOK: "order-in-review-open",
    P9AOL: "issue-authorized-to-queued",
    P9AOM: "issue-processing-to-sent",
    P9AON: "issue-processing-to-acknowledged",
    P9AOO: "issue-uncertain-open",
    P9AOP: "issue-sent-open",
    P9AOQ: "receipt-draft-to-in-review",
    P9AOR: "receipt-in-review-to-accepted",
    P9AOS: "receipt-in-review-to-draft",
    P9AOT: "receipt-draft-open",
    P9AOU: "receipt-in-review-open",
    P9AOV: "case-draft-to-in-review",
    P9AOW: "case-in-review-to-accepted",
    P9AOX: "case-accepted-to-resolved",
    P9AOY: "case-accepted-open",
    P9AOZ: "case-in-review-open",
    P9APA: "plan-draft-to-in-review",
    P9APB: "plan-in-review-to-approved",
    P9APC: "plan-in-review-to-draft",
    P9APD: "plan-in-review-open",
    P9APE: "field-draft-to-in-review",
    P9APF: "field-in-review-to-accepted",
    P9APG: "field-in-review-to-draft",
    P9APH: "field-draft-open",
    P9API: "field-in-review-open",
    P9APJ: "progress-draft-to-in-review",
    P9APK: "progress-in-review-to-accepted",
    P9APL: "progress-in-review-to-draft",
    P9APM: "progress-in-review-open",
    P9APN: "punch-draft-to-in-review",
    P9APO: "punch-in-review-to-accepted",
    P9APP: "punch-in-review-to-draft",
    P9APQ: "punch-in-review-open",
    P9APR: "closeout-draft-to-in-review",
    P9APS: "closeout-in-review-to-accepted",
    P9APT: "closeout-in-review-to-draft",
    P9APU: "closeout-draft-open",
    P9APV: "closeout-in-review-open",
    P9APW: "source-draft-to-in-review",
    P9APX: "source-in-review-to-accepted",
    P9APY: "source-in-review-to-draft",
    P9APZ: "source-in-review-open",
    P9AQA: "source-draft-open",
    P9AQB: "allocation-draft-to-in-review",
    P9AQC: "allocation-in-review-to-accepted",
    P9AQD: "allocation-in-review-to-draft",
    P9AQE: "allocation-in-review-open",
    P9AQF: "change-draft-to-in-review",
    P9AQG: "change-in-review-to-accepted",
    P9AQH: "change-in-review-to-draft",
    P9AQI: "change-in-review-open",
    P9AQJ: "variance-draft-to-in-review",
    P9AQK: "variance-in-review-to-accepted",
    P9AQL: "variance-in-review-to-draft",
    P9AQM: "variance-in-review-open",
    P9AQN: "variance-draft-open",
    P9AQO: "match-draft-to-in-review",
    P9AQP: "match-in-review-to-accepted",
    P9AQQ: "match-in-review-to-draft",
    P9AQR: "match-in-review-open",
    P9AQS: "package-draft-to-in-review",
    P9AQT: "package-in-review-to-accepted",
    P9AQU: "package-in-review-to-draft",
    P9AQV: "package-draft-open",
    P9AQW: "package-in-review-open",
// RECORD_SEARCH_CASES
  };
  const recordWeekCases={
    P9AQX: "estimate-draft-to-in-review",
    P9AQY: "estimate-in-review-to-approved",
    P9AQZ: "estimate-in-review-to-draft",
    P9ARA: "estimate-in-review-open",
    P9ARB: "estimate-draft-open",
    P9ARC: "proposal-draft-to-in-review",
    P9ARD: "proposal-in-review-to-prepared",
    P9ARE: "proposal-in-review-to-draft",
    P9ARF: "proposal-prepared-to-draft",
    P9ARG: "proposal-in-review-open",
    P9ARH: "inspection-scheduled-to-in-progress",
    P9ARI: "inspection-in-progress-to-completed",
    P9ARJ: "inspection-completed-to-in-progress",
    P9ARK: "inspection-scheduled-to-cancelled",
    P9ARL: "inspection-in-progress-open",
    P9ARM: "delivery-prepared-to-authorized",
    P9ARN: "delivery-authorized-to-sent",
    P9ARO: "delivery-sent-to-viewed",
    P9ARP: "delivery-viewed-to-executed",
    P9ARQ: "delivery-viewed-to-declined",
    P9ARR: "delivery-sent-open",
    P9ARS: "delivery-viewed-open",
    P9ART: "contract-recorded-to-accepted",
    P9ARU: "contract-accepted-to-converted",
    P9ARV: "contract-recorded-open",
    P9ARW: "contract-accepted-open",
    P9ARX: "takeoff-intake-to-review-ready",
    P9ARY: "takeoff-review-ready-to-reviewed",
    P9ARZ: "takeoff-intake-to-failed",
    P9ASA: "takeoff-review-ready-open",
    P9ASB: "takeoff-failed-open",
    P9ASC: "order-draft-to-in-review",
    P9ASD: "order-in-review-to-prepared",
    P9ASE: "order-in-review-to-draft",
    P9ASF: "order-in-review-open",
    P9ASG: "issue-authorized-to-queued",
    P9ASH: "issue-processing-to-sent",
    P9ASI: "issue-processing-to-acknowledged",
    P9ASJ: "issue-uncertain-open",
    P9ASK: "issue-sent-open",
    P9ASL: "receipt-draft-to-in-review",
    P9ASM: "receipt-in-review-to-accepted",
    P9ASN: "receipt-in-review-to-draft",
    P9ASO: "receipt-draft-open",
    P9ASP: "receipt-in-review-open",
    P9ASQ: "case-draft-to-in-review",
    P9ASR: "case-in-review-to-accepted",
    P9ASS: "case-accepted-to-resolved",
    P9AST: "case-accepted-open",
    P9ASU: "case-in-review-open",
    P9ASV: "plan-draft-to-in-review",
    P9ASW: "plan-in-review-to-approved",
    P9ASX: "plan-in-review-to-draft",
    P9ASY: "plan-in-review-open",
    P9ASZ: "field-draft-to-in-review",
    P9ATA: "field-in-review-to-accepted",
    P9ATB: "field-in-review-to-draft",
    P9ATC: "field-draft-open",
    P9ATD: "field-in-review-open",
    P9ATE: "progress-draft-to-in-review",
    P9ATF: "progress-in-review-to-accepted",
    P9ATG: "progress-in-review-to-draft",
    P9ATH: "progress-in-review-open",
    P9ATI: "punch-draft-to-in-review",
    P9ATJ: "punch-in-review-to-accepted",
    P9ATK: "punch-in-review-to-draft",
    P9ATL: "punch-in-review-open",
    P9ATM: "closeout-draft-to-in-review",
    P9ATN: "closeout-in-review-to-accepted",
    P9ATO: "closeout-in-review-to-draft",
    P9ATP: "closeout-draft-open",
    P9ATQ: "closeout-in-review-open",
    P9ATR: "source-draft-to-in-review",
    P9ATS: "source-in-review-to-accepted",
    P9ATT: "source-in-review-to-draft",
    P9ATU: "source-in-review-open",
    P9ATV: "source-draft-open",
    P9ATW: "allocation-draft-to-in-review",
    P9ATX: "allocation-in-review-to-accepted",
    P9ATY: "allocation-in-review-to-draft",
    P9ATZ: "allocation-in-review-open",
    P9AUA: "change-draft-to-in-review",
    P9AUB: "change-in-review-to-accepted",
    P9AUC: "change-in-review-to-draft",
    P9AUD: "change-in-review-open",
    P9AUE: "variance-draft-to-in-review",
    P9AUF: "variance-in-review-to-accepted",
    P9AUG: "variance-in-review-to-draft",
    P9AUH: "variance-in-review-open",
    P9AUI: "variance-draft-open",
    P9AUJ: "match-draft-to-in-review",
    P9AUK: "match-in-review-to-accepted",
    P9AUL: "match-in-review-to-draft",
    P9AUM: "match-in-review-open",
    P9AUN: "package-draft-to-in-review",
    P9AUO: "package-in-review-to-accepted",
    P9AUP: "package-in-review-to-draft",
    P9AUQ: "package-draft-open",
    P9AUR: "package-in-review-open",
// RECORD_WEEKS_CASES
  };
  const movementCases={
    P9AUS: "estimate-draft-to-in-review",
    P9AUT: "estimate-in-review-to-approved",
    P9AUU: "estimate-in-review-to-draft",
    P9AUV: "estimate-in-review-open",
    P9AUW: "estimate-draft-open",
    P9AUX: "proposal-draft-to-in-review",
    P9AUY: "proposal-in-review-to-prepared",
    P9AUZ: "proposal-in-review-to-draft",
    P9AVA: "proposal-prepared-to-draft",
    P9AVB: "proposal-in-review-open",
    P9AVC: "inspection-scheduled-to-in-progress",
    P9AVD: "inspection-in-progress-to-completed",
    P9AVE: "inspection-completed-to-in-progress",
    P9AVF: "inspection-scheduled-to-cancelled",
    P9AVG: "inspection-in-progress-open",
    P9AVH: "delivery-prepared-to-authorized",
    P9AVI: "delivery-authorized-to-sent",
    P9AVJ: "delivery-sent-to-viewed",
    P9AVK: "delivery-viewed-to-executed",
    P9AVL: "delivery-viewed-to-declined",
    P9AVM: "delivery-sent-open",
    P9AVN: "delivery-viewed-open",
    P9AVO: "contract-recorded-to-accepted",
    P9AVP: "contract-accepted-to-converted",
    P9AVQ: "contract-recorded-open",
    P9AVR: "contract-accepted-open",
    P9AVS: "takeoff-intake-to-review-ready",
    P9AVT: "takeoff-review-ready-to-reviewed",
    P9AVU: "takeoff-intake-to-failed",
    P9AVV: "takeoff-review-ready-open",
    P9AVW: "takeoff-failed-open",
    P9AVX: "order-draft-to-in-review",
    P9AVY: "order-in-review-to-prepared",
    P9AVZ: "order-in-review-to-draft",
    P9AWA: "order-in-review-open",
    P9AWB: "issue-authorized-to-queued",
    P9AWC: "issue-processing-to-sent",
    P9AWD: "issue-processing-to-acknowledged",
    P9AWE: "issue-uncertain-open",
    P9AWF: "issue-sent-open",
    P9AWG: "receipt-draft-to-in-review",
    P9AWH: "receipt-in-review-to-accepted",
    P9AWI: "receipt-in-review-to-draft",
    P9AWJ: "receipt-draft-open",
    P9AWK: "receipt-in-review-open",
    P9AWL: "case-draft-to-in-review",
    P9AWM: "case-in-review-to-accepted",
    P9AWN: "case-accepted-to-resolved",
    P9AWO: "case-accepted-open",
    P9AWP: "case-in-review-open",
    P9AWQ: "plan-draft-to-in-review",
    P9AWR: "plan-in-review-to-approved",
    P9AWS: "plan-in-review-to-draft",
    P9AWT: "plan-in-review-open",
    P9AWU: "field-draft-to-in-review",
    P9AWV: "field-in-review-to-accepted",
    P9AWW: "field-in-review-to-draft",
    P9AWX: "field-draft-open",
    P9AWY: "field-in-review-open",
    P9AWZ: "progress-draft-to-in-review",
    P9AXA: "progress-in-review-to-accepted",
    P9AXB: "progress-in-review-to-draft",
    P9AXC: "progress-in-review-open",
    P9AXD: "punch-draft-to-in-review",
    P9AXE: "punch-in-review-to-accepted",
    P9AXF: "punch-in-review-to-draft",
    P9AXG: "punch-in-review-open",
    P9AXH: "closeout-draft-to-in-review",
    P9AXI: "closeout-in-review-to-accepted",
    P9AXJ: "closeout-in-review-to-draft",
    P9AXK: "closeout-draft-open",
    P9AXL: "closeout-in-review-open",
    P9AXM: "source-draft-to-in-review",
    P9AXN: "source-in-review-to-accepted",
    P9AXO: "source-in-review-to-draft",
    P9AXP: "source-in-review-open",
    P9AXQ: "source-draft-open",
    P9AXR: "allocation-draft-to-in-review",
    P9AXS: "allocation-in-review-to-accepted",
    P9AXT: "allocation-in-review-to-draft",
    P9AXU: "allocation-in-review-open",
    P9AXV: "change-draft-to-in-review",
    P9AXW: "change-in-review-to-accepted",
    P9AXX: "change-in-review-to-draft",
    P9AXY: "change-in-review-open",
    P9AXZ: "variance-draft-to-in-review",
    P9AYA: "variance-in-review-to-accepted",
    P9AYB: "variance-in-review-to-draft",
    P9AYC: "variance-in-review-open",
    P9AYD: "variance-draft-open",
    P9AYE: "match-draft-to-in-review",
    P9AYF: "match-in-review-to-accepted",
    P9AYG: "match-in-review-to-draft",
    P9AYH: "match-in-review-open",
    P9AYI: "package-draft-to-in-review",
    P9AYJ: "package-in-review-to-accepted",
    P9AYK: "package-in-review-to-draft",
    P9AYL: "package-draft-open",
    P9AYM: "package-in-review-open",
// RECORD_MOVEMENT_CASES
  };
  const movementTotalCases={
    P9AYN: "estimate-draft-to-in-review",
    P9AYO: "estimate-in-review-to-approved",
    P9AYP: "estimate-in-review-to-draft",
    P9AYQ: "estimate-in-review-open",
    P9AYR: "estimate-draft-open",
    P9AYS: "proposal-draft-to-in-review",
    P9AYT: "proposal-in-review-to-prepared",
    P9AYU: "proposal-in-review-to-draft",
    P9AYV: "proposal-prepared-to-draft",
    P9AYW: "proposal-in-review-open",
    P9AYX: "inspection-scheduled-to-in-progress",
    P9AYY: "inspection-in-progress-to-completed",
    P9AYZ: "inspection-completed-to-in-progress",
    P9AZA: "inspection-scheduled-to-cancelled",
    P9AZB: "inspection-in-progress-open",
    P9AZC: "delivery-prepared-to-authorized",
    P9AZD: "delivery-authorized-to-sent",
    P9AZE: "delivery-sent-to-viewed",
    P9AZF: "delivery-viewed-to-executed",
    P9AZG: "delivery-viewed-to-declined",
    P9AZH: "delivery-sent-open",
    P9AZI: "delivery-viewed-open",
    P9AZJ: "contract-recorded-to-accepted",
    P9AZK: "contract-accepted-to-converted",
    P9AZL: "contract-recorded-open",
    P9AZM: "contract-accepted-open",
    P9AZN: "takeoff-intake-to-review-ready",
    P9AZO: "takeoff-review-ready-to-reviewed",
    P9AZP: "takeoff-intake-to-failed",
    P9AZQ: "takeoff-review-ready-open",
    P9AZR: "takeoff-failed-open",
    P9AZS: "order-draft-to-in-review",
    P9AZT: "order-in-review-to-prepared",
    P9AZU: "order-in-review-to-draft",
    P9AZV: "order-in-review-open",
    P9AZW: "issue-authorized-to-queued",
    P9AZX: "issue-processing-to-sent",
    P9AZY: "issue-processing-to-acknowledged",
    P9AZZ: "issue-uncertain-open",
    P9BAA: "issue-sent-open",
    P9BAB: "receipt-draft-to-in-review",
    P9BAC: "receipt-in-review-to-accepted",
    P9BAD: "receipt-in-review-to-draft",
    P9BAE: "receipt-draft-open",
    P9BAF: "receipt-in-review-open",
    P9BAG: "case-draft-to-in-review",
    P9BAH: "case-in-review-to-accepted",
    P9BAI: "case-accepted-to-resolved",
    P9BAJ: "case-accepted-open",
    P9BAK: "case-in-review-open",
    P9BAL: "plan-draft-to-in-review",
    P9BAM: "plan-in-review-to-approved",
    P9BAN: "plan-in-review-to-draft",
    P9BAO: "plan-in-review-open",
    P9BAP: "field-draft-to-in-review",
    P9BAQ: "field-in-review-to-accepted",
    P9BAR: "field-in-review-to-draft",
    P9BAS: "field-draft-open",
    P9BAT: "field-in-review-open",
    P9BAU: "progress-draft-to-in-review",
    P9BAV: "progress-in-review-to-accepted",
    P9BAW: "progress-in-review-to-draft",
    P9BAX: "progress-in-review-open",
    P9BAY: "punch-draft-to-in-review",
    P9BAZ: "punch-in-review-to-accepted",
    P9BBA: "punch-in-review-to-draft",
    P9BBB: "punch-in-review-open",
    P9BBC: "closeout-draft-to-in-review",
    P9BBD: "closeout-in-review-to-accepted",
    P9BBE: "closeout-in-review-to-draft",
    P9BBF: "closeout-draft-open",
    P9BBG: "closeout-in-review-open",
    P9BBH: "source-draft-to-in-review",
    P9BBI: "source-in-review-to-accepted",
    P9BBJ: "source-in-review-to-draft",
    P9BBK: "source-in-review-open",
    P9BBL: "source-draft-open",
    P9BBM: "allocation-draft-to-in-review",
    P9BBN: "allocation-in-review-to-accepted",
    P9BBO: "allocation-in-review-to-draft",
    P9BBP: "allocation-in-review-open",
    P9BBQ: "change-draft-to-in-review",
    P9BBR: "change-in-review-to-accepted",
    P9BBS: "change-in-review-to-draft",
    P9BBT: "change-in-review-open",
    P9BBU: "variance-draft-to-in-review",
    P9BBV: "variance-in-review-to-accepted",
    P9BBW: "variance-in-review-to-draft",
    P9BBX: "variance-in-review-open",
    P9BBY: "variance-draft-open",
    P9BBZ: "match-draft-to-in-review",
    P9BCA: "match-in-review-to-accepted",
    P9BCB: "match-in-review-to-draft",
    P9BCC: "match-in-review-open",
    P9BCD: "package-draft-to-in-review",
    P9BCE: "package-in-review-to-accepted",
    P9BCF: "package-in-review-to-draft",
    P9BCG: "package-draft-open",
    P9BCH: "package-in-review-open",
// MOVEMENT_TOTAL_CASES
  };
  const worksheetCases={
    P9BCI: "estimate-draft-to-in-review",
    P9BCJ: "estimate-in-review-to-approved",
    P9BCK: "estimate-in-review-to-draft",
    P9BCL: "estimate-in-review-open",
    P9BCM: "estimate-draft-open",
    P9BCN: "proposal-draft-to-in-review",
    P9BCO: "proposal-in-review-to-prepared",
    P9BCP: "proposal-in-review-to-draft",
    P9BCQ: "proposal-prepared-to-draft",
    P9BCR: "proposal-in-review-open",
    P9BCS: "inspection-scheduled-to-in-progress",
    P9BCT: "inspection-in-progress-to-completed",
    P9BCU: "inspection-completed-to-in-progress",
    P9BCV: "inspection-scheduled-to-cancelled",
    P9BCW: "inspection-in-progress-open",
    P9BCX: "delivery-prepared-to-authorized",
    P9BCY: "delivery-authorized-to-sent",
    P9BCZ: "delivery-sent-to-viewed",
    P9BDA: "delivery-viewed-to-executed",
    P9BDB: "delivery-viewed-to-declined",
    P9BDC: "delivery-sent-open",
    P9BDD: "delivery-viewed-open",
    P9BDE: "contract-recorded-to-accepted",
    P9BDF: "contract-accepted-to-converted",
    P9BDG: "contract-recorded-open",
    P9BDH: "contract-accepted-open",
    P9BDI: "takeoff-intake-to-review-ready",
    P9BDJ: "takeoff-review-ready-to-reviewed",
    P9BDK: "takeoff-intake-to-failed",
    P9BDL: "takeoff-review-ready-open",
    P9BDM: "takeoff-failed-open",
    P9BDN: "order-draft-to-in-review",
    P9BDO: "order-in-review-to-prepared",
    P9BDP: "order-in-review-to-draft",
    P9BDQ: "order-in-review-open",
    P9BDR: "issue-authorized-to-queued",
    P9BDS: "issue-processing-to-sent",
    P9BDT: "issue-processing-to-acknowledged",
    P9BDU: "issue-uncertain-open",
    P9BDV: "issue-sent-open",
    P9BDW: "receipt-draft-to-in-review",
    P9BDX: "receipt-in-review-to-accepted",
    P9BDY: "receipt-in-review-to-draft",
    P9BDZ: "receipt-draft-open",
    P9BEA: "receipt-in-review-open",
    P9BEB: "case-draft-to-in-review",
    P9BEC: "case-in-review-to-accepted",
    P9BED: "case-accepted-to-resolved",
    P9BEE: "case-accepted-open",
    P9BEF: "case-in-review-open",
    P9BEG: "plan-draft-to-in-review",
    P9BEH: "plan-in-review-to-approved",
    P9BEI: "plan-in-review-to-draft",
    P9BEJ: "plan-in-review-open",
    P9BEK: "field-draft-to-in-review",
    P9BEL: "field-in-review-to-accepted",
    P9BEM: "field-in-review-to-draft",
    P9BEN: "field-draft-open",
    P9BEO: "field-in-review-open",
    P9BEP: "progress-draft-to-in-review",
    P9BEQ: "progress-in-review-to-accepted",
    P9BER: "progress-in-review-to-draft",
    P9BES: "progress-in-review-open",
    P9BET: "punch-draft-to-in-review",
    P9BEU: "punch-in-review-to-accepted",
    P9BEV: "punch-in-review-to-draft",
    P9BEW: "punch-in-review-open",
    P9BEX: "closeout-draft-to-in-review",
    P9BEY: "closeout-in-review-to-accepted",
    P9BEZ: "closeout-in-review-to-draft",
    P9BFA: "closeout-draft-open",
    P9BFB: "closeout-in-review-open",
    P9BFC: "source-draft-to-in-review",
    P9BFD: "source-in-review-to-accepted",
    P9BFE: "source-in-review-to-draft",
    P9BFF: "source-in-review-open",
    P9BFG: "source-draft-open",
    P9BFH: "allocation-draft-to-in-review",
    P9BFI: "allocation-in-review-to-accepted",
    P9BFJ: "allocation-in-review-to-draft",
    P9BFK: "allocation-in-review-open",
    P9BFL: "change-draft-to-in-review",
    P9BFM: "change-in-review-to-accepted",
    P9BFN: "change-in-review-to-draft",
    P9BFO: "change-in-review-open",
    P9BFP: "variance-draft-to-in-review",
    P9BFQ: "variance-in-review-to-accepted",
    P9BFR: "variance-in-review-to-draft",
    P9BFS: "variance-in-review-open",
    P9BFT: "variance-draft-open",
    P9BFU: "match-draft-to-in-review",
    P9BFV: "match-in-review-to-accepted",
    P9BFW: "match-in-review-to-draft",
    P9BFX: "match-in-review-open",
    P9BFY: "package-draft-to-in-review",
    P9BFZ: "package-in-review-to-accepted",
    P9BGA: "package-in-review-to-draft",
    P9BGB: "package-draft-open",
    P9BGC: "package-in-review-open",
// WORKSHEET_CASES
  };
  const savedWorksheetCases={
    P9BGD: "estimate-draft-to-in-review",
    P9BGE: "estimate-in-review-to-approved",
    P9BGF: "estimate-in-review-to-draft",
    P9BGG: "estimate-in-review-open",
    P9BGH: "estimate-draft-open",
    P9BGI: "proposal-draft-to-in-review",
    P9BGJ: "proposal-in-review-to-prepared",
    P9BGK: "proposal-in-review-to-draft",
    P9BGL: "proposal-prepared-to-draft",
    P9BGM: "proposal-in-review-open",
    P9BGN: "inspection-scheduled-to-in-progress",
    P9BGO: "inspection-in-progress-to-completed",
    P9BGP: "inspection-completed-to-in-progress",
    P9BGQ: "inspection-scheduled-to-cancelled",
    P9BGR: "inspection-in-progress-open",
    P9BGS: "delivery-prepared-to-authorized",
    P9BGT: "delivery-authorized-to-sent",
    P9BGU: "delivery-sent-to-viewed",
    P9BGV: "delivery-viewed-to-executed",
    P9BGW: "delivery-viewed-to-declined",
    P9BGX: "delivery-sent-open",
    P9BGY: "delivery-viewed-open",
    P9BGZ: "contract-recorded-to-accepted",
    P9BHA: "contract-accepted-to-converted",
    P9BHB: "contract-recorded-open",
    P9BHC: "contract-accepted-open",
    P9BHD: "takeoff-intake-to-review-ready",
    P9BHE: "takeoff-review-ready-to-reviewed",
    P9BHF: "takeoff-intake-to-failed",
    P9BHG: "takeoff-review-ready-open",
    P9BHH: "takeoff-failed-open",
    P9BHI: "order-draft-to-in-review",
    P9BHJ: "order-in-review-to-prepared",
    P9BHK: "order-in-review-to-draft",
    P9BHL: "order-in-review-open",
    P9BHM: "issue-authorized-to-queued",
    P9BHN: "issue-processing-to-sent",
    P9BHO: "issue-processing-to-acknowledged",
    P9BHP: "issue-uncertain-open",
    P9BHQ: "issue-sent-open",
    P9BHR: "receipt-draft-to-in-review",
    P9BHS: "receipt-in-review-to-accepted",
    P9BHT: "receipt-in-review-to-draft",
    P9BHU: "receipt-draft-open",
    P9BHV: "receipt-in-review-open",
    P9BHW: "case-draft-to-in-review",
    P9BHX: "case-in-review-to-accepted",
    P9BHY: "case-accepted-to-resolved",
    P9BHZ: "case-accepted-open",
    P9BIA: "case-in-review-open",
    P9BIB: "plan-draft-to-in-review",
    P9BIC: "plan-in-review-to-approved",
    P9BID: "plan-in-review-to-draft",
    P9BIE: "plan-in-review-open",
    P9BIF: "field-draft-to-in-review",
    P9BIG: "field-in-review-to-accepted",
    P9BIH: "field-in-review-to-draft",
    P9BII: "field-draft-open",
    P9BIJ: "field-in-review-open",
    P9BIK: "progress-draft-to-in-review",
    P9BIL: "progress-in-review-to-accepted",
    P9BIM: "progress-in-review-to-draft",
    P9BIN: "progress-in-review-open",
    P9BIO: "punch-draft-to-in-review",
    P9BIP: "punch-in-review-to-accepted",
    P9BIQ: "punch-in-review-to-draft",
    P9BIR: "punch-in-review-open",
    P9BIS: "closeout-draft-to-in-review",
    P9BIT: "closeout-in-review-to-accepted",
    P9BIU: "closeout-in-review-to-draft",
    P9BIV: "closeout-draft-open",
    P9BIW: "closeout-in-review-open",
    P9BIX: "source-draft-to-in-review",
    P9BIY: "source-in-review-to-accepted",
    P9BIZ: "source-in-review-to-draft",
    P9BJA: "source-in-review-open",
    P9BJB: "source-draft-open",
    P9BJC: "allocation-draft-to-in-review",
    P9BJD: "allocation-in-review-to-accepted",
    P9BJE: "allocation-in-review-to-draft",
    P9BJF: "allocation-in-review-open",
    P9BJG: "change-draft-to-in-review",
    P9BJH: "change-in-review-to-accepted",
    P9BJI: "change-in-review-to-draft",
    P9BJJ: "change-in-review-open",
    P9BJK: "variance-draft-to-in-review",
    P9BJL: "variance-in-review-to-accepted",
    P9BJM: "variance-in-review-to-draft",
    P9BJN: "variance-in-review-open",
    P9BJO: "variance-draft-open",
    P9BJP: "match-draft-to-in-review",
    P9BJQ: "match-in-review-to-accepted",
    P9BJR: "match-in-review-to-draft",
    P9BJS: "match-in-review-open",
    P9BJT: "package-draft-to-in-review",
    P9BJU: "package-in-review-to-accepted",
    P9BJV: "package-in-review-to-draft",
    P9BJW: "package-draft-open",
    P9BJX: "package-in-review-open",
// SAVED_WORKSHEET_CASES
  };
  const traceWorksheetCases={
    P9BJY: "estimate-draft-to-in-review",
    P9BJZ: "estimate-in-review-to-approved",
    P9BKA: "estimate-in-review-to-draft",
    P9BKB: "estimate-in-review-open",
    P9BKC: "estimate-draft-open",
    P9BKD: "proposal-draft-to-in-review",
    P9BKE: "proposal-in-review-to-prepared",
    P9BKF: "proposal-in-review-to-draft",
    P9BKG: "proposal-prepared-to-draft",
    P9BKH: "proposal-in-review-open",
    P9BKI: "inspection-scheduled-to-in-progress",
    P9BKJ: "inspection-in-progress-to-completed",
    P9BKK: "inspection-completed-to-in-progress",
    P9BKL: "inspection-scheduled-to-cancelled",
    P9BKM: "inspection-in-progress-open",
    P9BKN: "delivery-prepared-to-authorized",
    P9BKO: "delivery-authorized-to-sent",
    P9BKP: "delivery-sent-to-viewed",
    P9BKQ: "delivery-viewed-to-executed",
    P9BKR: "delivery-viewed-to-declined",
    P9BKS: "delivery-sent-open",
    P9BKT: "delivery-viewed-open",
    P9BKU: "contract-recorded-to-accepted",
    P9BKV: "contract-accepted-to-converted",
    P9BKW: "contract-recorded-open",
    P9BKX: "contract-accepted-open",
    P9BKY: "takeoff-intake-to-review-ready",
    P9BKZ: "takeoff-review-ready-to-reviewed",
    P9BLA: "takeoff-intake-to-failed",
    P9BLB: "takeoff-review-ready-open",
    P9BLC: "takeoff-failed-open",
    P9BLD: "order-draft-to-in-review",
    P9BLE: "order-in-review-to-prepared",
    P9BLF: "order-in-review-to-draft",
    P9BLG: "order-in-review-open",
    P9BLH: "issue-authorized-to-queued",
    P9BLI: "issue-processing-to-sent",
    P9BLJ: "issue-processing-to-acknowledged",
    P9BLK: "issue-uncertain-open",
    P9BLL: "issue-sent-open",
    P9BLM: "receipt-draft-to-in-review",
    P9BLN: "receipt-in-review-to-accepted",
    P9BLO: "receipt-in-review-to-draft",
    P9BLP: "receipt-draft-open",
    P9BLQ: "receipt-in-review-open",
    P9BLR: "case-draft-to-in-review",
    P9BLS: "case-in-review-to-accepted",
    P9BLT: "case-accepted-to-resolved",
    P9BLU: "case-accepted-open",
    P9BLV: "case-in-review-open",
    P9BLW: "plan-draft-to-in-review",
    P9BLX: "plan-in-review-to-approved",
    P9BLY: "plan-in-review-to-draft",
    P9BLZ: "plan-in-review-open",
    P9BMA: "field-draft-to-in-review",
    P9BMB: "field-in-review-to-accepted",
    P9BMC: "field-in-review-to-draft",
    P9BMD: "field-draft-open",
    P9BME: "field-in-review-open",
    P9BMF: "progress-draft-to-in-review",
    P9BMG: "progress-in-review-to-accepted",
    P9BMH: "progress-in-review-to-draft",
    P9BMI: "progress-in-review-open",
    P9BMJ: "punch-draft-to-in-review",
    P9BMK: "punch-in-review-to-accepted",
    P9BML: "punch-in-review-to-draft",
    P9BMM: "punch-in-review-open",
    P9BMN: "closeout-draft-to-in-review",
    P9BMO: "closeout-in-review-to-accepted",
    P9BMP: "closeout-in-review-to-draft",
    P9BMQ: "closeout-draft-open",
    P9BMR: "closeout-in-review-open",
    P9BMS: "source-draft-to-in-review",
    P9BMT: "source-in-review-to-accepted",
    P9BMU: "source-in-review-to-draft",
    P9BMV: "source-in-review-open",
    P9BMW: "source-draft-open",
    P9BMX: "allocation-draft-to-in-review",
    P9BMY: "allocation-in-review-to-accepted",
    P9BMZ: "allocation-in-review-to-draft",
    P9BNA: "allocation-in-review-open",
    P9BNB: "change-draft-to-in-review",
    P9BNC: "change-in-review-to-accepted",
    P9BND: "change-in-review-to-draft",
    P9BNE: "change-in-review-open",
    P9BNF: "variance-draft-to-in-review",
    P9BNG: "variance-in-review-to-accepted",
    P9BNH: "variance-in-review-to-draft",
    P9BNI: "variance-in-review-open",
    P9BNJ: "variance-draft-open",
    P9BNK: "match-draft-to-in-review",
    P9BNL: "match-in-review-to-accepted",
    P9BNM: "match-in-review-to-draft",
    P9BNN: "match-in-review-open",
    P9BNO: "package-draft-to-in-review",
    P9BNP: "package-in-review-to-accepted",
    P9BNQ: "package-in-review-to-draft",
    P9BNR: "package-draft-open",
    P9BNS: "package-in-review-open",
// TRACE_WORKSHEET_CASES
  };
  const contributorSearchCases={
    P9BNT: "estimate-draft-to-in-review",
    P9BNU: "estimate-in-review-to-approved",
    P9BNV: "estimate-in-review-to-draft",
    P9BNW: "estimate-in-review-open",
    P9BNX: "estimate-draft-open",
    P9BNY: "proposal-draft-to-in-review",
    P9BNZ: "proposal-in-review-to-prepared",
    P9BOA: "proposal-in-review-to-draft",
    P9BOB: "proposal-prepared-to-draft",
    P9BOC: "proposal-in-review-open",
    P9BOD: "inspection-scheduled-to-in-progress",
    P9BOE: "inspection-in-progress-to-completed",
    P9BOF: "inspection-completed-to-in-progress",
    P9BOG: "inspection-scheduled-to-cancelled",
    P9BOH: "inspection-in-progress-open",
    P9BOI: "delivery-prepared-to-authorized",
    P9BOJ: "delivery-authorized-to-sent",
    P9BOK: "delivery-sent-to-viewed",
    P9BOL: "delivery-viewed-to-executed",
    P9BOM: "delivery-viewed-to-declined",
    P9BON: "delivery-sent-open",
    P9BOO: "delivery-viewed-open",
    P9BOP: "contract-recorded-to-accepted",
    P9BOQ: "contract-accepted-to-converted",
    P9BOR: "contract-recorded-open",
    P9BOS: "contract-accepted-open",
    P9BOT: "takeoff-intake-to-review-ready",
    P9BOU: "takeoff-review-ready-to-reviewed",
    P9BOV: "takeoff-intake-to-failed",
    P9BOW: "takeoff-review-ready-open",
    P9BOX: "takeoff-failed-open",
    P9BOY: "order-draft-to-in-review",
    P9BOZ: "order-in-review-to-prepared",
    P9BPA: "order-in-review-to-draft",
    P9BPB: "order-in-review-open",
    P9BPC: "issue-authorized-to-queued",
    P9BPD: "issue-processing-to-sent",
    P9BPE: "issue-processing-to-acknowledged",
    P9BPF: "issue-uncertain-open",
    P9BPG: "issue-sent-open",
    P9BPH: "receipt-draft-to-in-review",
    P9BPI: "receipt-in-review-to-accepted",
    P9BPJ: "receipt-in-review-to-draft",
    P9BPK: "receipt-draft-open",
    P9BPL: "receipt-in-review-open",
    P9BPM: "case-draft-to-in-review",
    P9BPN: "case-in-review-to-accepted",
    P9BPO: "case-accepted-to-resolved",
    P9BPP: "case-accepted-open",
    P9BPQ: "case-in-review-open",
    P9BPR: "plan-draft-to-in-review",
    P9BPS: "plan-in-review-to-approved",
    P9BPT: "plan-in-review-to-draft",
    P9BPU: "plan-in-review-open",
    P9BPV: "field-draft-to-in-review",
    P9BPW: "field-in-review-to-accepted",
    P9BPX: "field-in-review-to-draft",
    P9BPY: "field-draft-open",
    P9BPZ: "field-in-review-open",
    P9BQA: "progress-draft-to-in-review",
    P9BQB: "progress-in-review-to-accepted",
    P9BQC: "progress-in-review-to-draft",
    P9BQD: "progress-in-review-open",
    P9BQE: "punch-draft-to-in-review",
    P9BQF: "punch-in-review-to-accepted",
    P9BQG: "punch-in-review-to-draft",
    P9BQH: "punch-in-review-open",
    P9BQI: "closeout-draft-to-in-review",
    P9BQJ: "closeout-in-review-to-accepted",
    P9BQK: "closeout-in-review-to-draft",
    P9BQL: "closeout-draft-open",
    P9BQM: "closeout-in-review-open",
    P9BQN: "source-draft-to-in-review",
    P9BQO: "source-in-review-to-accepted",
    P9BQP: "source-in-review-to-draft",
    P9BQQ: "source-in-review-open",
    P9BQR: "source-draft-open",
    P9BQS: "allocation-draft-to-in-review",
    P9BQT: "allocation-in-review-to-accepted",
    P9BQU: "allocation-in-review-to-draft",
    P9BQV: "allocation-in-review-open",
    P9BQW: "change-draft-to-in-review",
    P9BQX: "change-in-review-to-accepted",
    P9BQY: "change-in-review-to-draft",
    P9BQZ: "change-in-review-open",
    P9BRA: "variance-draft-to-in-review",
    P9BRB: "variance-in-review-to-accepted",
    P9BRC: "variance-in-review-to-draft",
    P9BRD: "variance-in-review-open",
    P9BRE: "variance-draft-open",
    P9BRF: "match-draft-to-in-review",
    P9BRG: "match-in-review-to-accepted",
    P9BRH: "match-in-review-to-draft",
    P9BRI: "match-in-review-open",
    P9BRJ: "package-draft-to-in-review",
    P9BRK: "package-in-review-to-accepted",
    P9BRL: "package-in-review-to-draft",
    P9BRM: "package-draft-open",
    P9BRN: "package-in-review-open",
// CONTRIBUTOR_SEARCH_CASES
  };
  const subtotalCases={
    P9BRO: "estimate-draft-to-in-review",
    P9BRP: "estimate-in-review-to-approved",
    P9BRQ: "estimate-in-review-to-draft",
    P9BRR: "estimate-in-review-open",
    P9BRS: "estimate-draft-open",
    P9BRT: "proposal-draft-to-in-review",
    P9BRU: "proposal-in-review-to-prepared",
    P9BRV: "proposal-in-review-to-draft",
    P9BRW: "proposal-prepared-to-draft",
    P9BRX: "proposal-in-review-open",
    P9BRY: "inspection-scheduled-to-in-progress",
    P9BRZ: "inspection-in-progress-to-completed",
    P9BSA: "inspection-completed-to-in-progress",
    P9BSB: "inspection-scheduled-to-cancelled",
    P9BSC: "inspection-in-progress-open",
    P9BSD: "delivery-prepared-to-authorized",
    P9BSE: "delivery-authorized-to-sent",
    P9BSF: "delivery-sent-to-viewed",
    P9BSG: "delivery-viewed-to-executed",
    P9BSH: "delivery-viewed-to-declined",
    P9BSI: "delivery-sent-open",
    P9BSJ: "delivery-viewed-open",
    P9BSK: "contract-recorded-to-accepted",
    P9BSL: "contract-accepted-to-converted",
    P9BSM: "contract-recorded-open",
    P9BSN: "contract-accepted-open",
    P9BSO: "takeoff-intake-to-review-ready",
    P9BSP: "takeoff-review-ready-to-reviewed",
    P9BSQ: "takeoff-intake-to-failed",
    P9BSR: "takeoff-review-ready-open",
    P9BSS: "takeoff-failed-open",
    P9BST: "order-draft-to-in-review",
    P9BSU: "order-in-review-to-prepared",
    P9BSV: "order-in-review-to-draft",
    P9BSW: "order-in-review-open",
    P9BSX: "issue-authorized-to-queued",
    P9BSY: "issue-processing-to-sent",
    P9BSZ: "issue-processing-to-acknowledged",
    P9BTA: "issue-uncertain-open",
    P9BTB: "issue-sent-open",
    P9BTC: "receipt-draft-to-in-review",
    P9BTD: "receipt-in-review-to-accepted",
    P9BTE: "receipt-in-review-to-draft",
    P9BTF: "receipt-draft-open",
    P9BTG: "receipt-in-review-open",
    P9BTH: "case-draft-to-in-review",
    P9BTI: "case-in-review-to-accepted",
    P9BTJ: "case-accepted-to-resolved",
    P9BTK: "case-accepted-open",
    P9BTL: "case-in-review-open",
    P9BTM: "plan-draft-to-in-review",
    P9BTN: "plan-in-review-to-approved",
    P9BTO: "plan-in-review-to-draft",
    P9BTP: "plan-in-review-open",
    P9BTQ: "field-draft-to-in-review",
    P9BTR: "field-in-review-to-accepted",
    P9BTS: "field-in-review-to-draft",
    P9BTT: "field-draft-open",
    P9BTU: "field-in-review-open",
    P9BTV: "progress-draft-to-in-review",
    P9BTW: "progress-in-review-to-accepted",
    P9BTX: "progress-in-review-to-draft",
    P9BTY: "progress-in-review-open",
    P9BTZ: "punch-draft-to-in-review",
    P9BUA: "punch-in-review-to-accepted",
    P9BUB: "punch-in-review-to-draft",
    P9BUC: "punch-in-review-open",
    P9BUD: "closeout-draft-to-in-review",
    P9BUE: "closeout-in-review-to-accepted",
    P9BUF: "closeout-in-review-to-draft",
    P9BUG: "closeout-draft-open",
    P9BUH: "closeout-in-review-open",
    P9BUI: "source-draft-to-in-review",
    P9BUJ: "source-in-review-to-accepted",
    P9BUK: "source-in-review-to-draft",
    P9BUL: "source-in-review-open",
    P9BUM: "source-draft-open",
    P9BUN: "allocation-draft-to-in-review",
    P9BUO: "allocation-in-review-to-accepted",
    P9BUP: "allocation-in-review-to-draft",
    P9BUQ: "allocation-in-review-open",
    P9BUR: "change-draft-to-in-review",
    P9BUS: "change-in-review-to-accepted",
    P9BUT: "change-in-review-to-draft",
    P9BUU: "change-in-review-open",
    P9BUV: "variance-draft-to-in-review",
    P9BUW: "variance-in-review-to-accepted",
    P9BUX: "variance-in-review-to-draft",
    P9BUY: "variance-in-review-open",
    P9BUZ: "variance-draft-open",
    P9BVA: "match-draft-to-in-review",
    P9BVB: "match-in-review-to-accepted",
    P9BVC: "match-in-review-to-draft",
    P9BVD: "match-in-review-open",
    P9BVE: "package-draft-to-in-review",
    P9BVF: "package-in-review-to-accepted",
    P9BVG: "package-in-review-to-draft",
    P9BVH: "package-draft-open",
    P9BVI: "package-in-review-open",
// SUBTOTAL_CASES
  };
  const remainderCases={
    P9BVJ: "estimate-draft-to-in-review",
    P9BVK: "estimate-in-review-to-approved",
    P9BVL: "estimate-in-review-to-draft",
    P9BVM: "estimate-in-review-open",
    P9BVN: "estimate-draft-open",
    P9BVO: "proposal-draft-to-in-review",
    P9BVP: "proposal-in-review-to-prepared",
    P9BVQ: "proposal-in-review-to-draft",
    P9BVR: "proposal-prepared-to-draft",
    P9BVS: "proposal-in-review-open",
    P9BVT: "inspection-scheduled-to-in-progress",
    P9BVU: "inspection-in-progress-to-completed",
    P9BVV: "inspection-completed-to-in-progress",
    P9BVW: "inspection-scheduled-to-cancelled",
    P9BVX: "inspection-in-progress-open",
    P9BVY: "delivery-prepared-to-authorized",
    P9BVZ: "delivery-authorized-to-sent",
    P9BWA: "delivery-sent-to-viewed",
    P9BWB: "delivery-viewed-to-executed",
    P9BWC: "delivery-viewed-to-declined",
    P9BWD: "delivery-sent-open",
    P9BWE: "delivery-viewed-open",
    P9BWF: "contract-recorded-to-accepted",
    P9BWG: "contract-accepted-to-converted",
    P9BWH: "contract-recorded-open",
    P9BWI: "contract-accepted-open",
    P9BWJ: "takeoff-intake-to-review-ready",
    P9BWK: "takeoff-review-ready-to-reviewed",
    P9BWL: "takeoff-intake-to-failed",
    P9BWM: "takeoff-review-ready-open",
    P9BWN: "takeoff-failed-open",
    P9BWO: "order-draft-to-in-review",
    P9BWP: "order-in-review-to-prepared",
    P9BWQ: "order-in-review-to-draft",
    P9BWR: "order-in-review-open",
    P9BWS: "issue-authorized-to-queued",
    P9BWT: "issue-processing-to-sent",
    P9BWU: "issue-processing-to-acknowledged",
    P9BWV: "issue-uncertain-open",
    P9BWW: "issue-sent-open",
    P9BWX: "receipt-draft-to-in-review",
    P9BWY: "receipt-in-review-to-accepted",
    P9BWZ: "receipt-in-review-to-draft",
    P9BXA: "receipt-draft-open",
    P9BXB: "receipt-in-review-open",
    P9BXC: "case-draft-to-in-review",
    P9BXD: "case-in-review-to-accepted",
    P9BXE: "case-accepted-to-resolved",
    P9BXF: "case-accepted-open",
    P9BXG: "case-in-review-open",
    P9BXH: "plan-draft-to-in-review",
    P9BXI: "plan-in-review-to-approved",
    P9BXJ: "plan-in-review-to-draft",
    P9BXK: "plan-in-review-open",
    P9BXL: "field-draft-to-in-review",
    P9BXM: "field-in-review-to-accepted",
    P9BXN: "field-in-review-to-draft",
    P9BXO: "field-draft-open",
    P9BXP: "field-in-review-open",
    P9BXQ: "progress-draft-to-in-review",
    P9BXR: "progress-in-review-to-accepted",
    P9BXS: "progress-in-review-to-draft",
    P9BXT: "progress-in-review-open",
    P9BXU: "punch-draft-to-in-review",
    P9BXV: "punch-in-review-to-accepted",
    P9BXW: "punch-in-review-to-draft",
    P9BXX: "punch-in-review-open",
    P9BXY: "closeout-draft-to-in-review",
    P9BXZ: "closeout-in-review-to-accepted",
    P9BYA: "closeout-in-review-to-draft",
    P9BYB: "closeout-draft-open",
    P9BYC: "closeout-in-review-open",
    P9BYD: "source-draft-to-in-review",
    P9BYE: "source-in-review-to-accepted",
    P9BYF: "source-in-review-to-draft",
    P9BYG: "source-in-review-open",
    P9BYH: "source-draft-open",
    P9BYI: "allocation-draft-to-in-review",
    P9BYJ: "allocation-in-review-to-accepted",
    P9BYK: "allocation-in-review-to-draft",
    P9BYL: "allocation-in-review-open",
    P9BYM: "change-draft-to-in-review",
    P9BYN: "change-in-review-to-accepted",
    P9BYO: "change-in-review-to-draft",
    P9BYP: "change-in-review-open",
    P9BYQ: "variance-draft-to-in-review",
    P9BYR: "variance-in-review-to-accepted",
    P9BYS: "variance-in-review-to-draft",
    P9BYT: "variance-in-review-open",
    P9BYU: "variance-draft-open",
    P9BYV: "match-draft-to-in-review",
    P9BYW: "match-in-review-to-accepted",
    P9BYX: "match-in-review-to-draft",
    P9BYY: "match-in-review-open",
    P9BYZ: "package-draft-to-in-review",
    P9BZA: "package-in-review-to-accepted",
    P9BZB: "package-in-review-to-draft",
    P9BZC: "package-draft-open",
    P9BZD: "package-in-review-open",
// REMAINDER_CASES
  };
  const reviewPriorityCases={
    P10B: "estimate-draft-to-in-review",
    P10C: "estimate-in-review-to-approved",
    P10D: "estimate-in-review-to-draft",
    P10E: "estimate-in-review-open",
    P10F: "estimate-draft-open",
    P10G: "proposal-draft-to-in-review",
    P10H: "proposal-in-review-to-prepared",
    P10I: "proposal-in-review-to-draft",
    P10J: "proposal-prepared-to-draft",
    P10K: "proposal-in-review-open",
    P10L: "inspection-scheduled-to-in-progress",
    P10M: "inspection-in-progress-to-completed",
    P10N: "inspection-completed-to-in-progress",
    P10O: "inspection-scheduled-to-cancelled",
    P10P: "inspection-in-progress-open",
    P10Q: "delivery-prepared-to-authorized",
    P10R: "delivery-authorized-to-sent",
    P10S: "delivery-sent-to-viewed",
    P10T: "delivery-viewed-to-executed",
    P10U: "delivery-viewed-to-declined",
    P10V: "delivery-sent-open",
    P10W: "delivery-viewed-open",
    P10X: "contract-recorded-to-accepted",
    P10Y: "contract-accepted-to-converted",
    P10Z: "contract-recorded-open",
    P10AA: "contract-accepted-open",
    P10AB: "takeoff-intake-to-review-ready",
    P10AC: "takeoff-review-ready-to-reviewed",
    P10AD: "takeoff-intake-to-failed",
    P10AE: "takeoff-review-ready-open",
    P10AF: "takeoff-failed-open",
    P10AG: "order-draft-to-in-review",
    P10AH: "order-in-review-to-prepared",
    P10AI: "order-in-review-to-draft",
    P10AJ: "order-in-review-open",
    P10AK: "issue-authorized-to-queued",
    P10AL: "issue-processing-to-sent",
    P10AM: "issue-processing-to-acknowledged",
    P10AN: "issue-uncertain-open",
    P10AO: "issue-sent-open",
    P10AP: "receipt-draft-to-in-review",
    P10AQ: "receipt-in-review-to-accepted",
    P10AR: "receipt-in-review-to-draft",
    P10AS: "receipt-draft-open",
    P10AT: "receipt-in-review-open",
    P10AU: "case-draft-to-in-review",
    P10AV: "case-in-review-to-accepted",
    P10AW: "case-accepted-to-resolved",
    P10AX: "case-accepted-open",
    P10AY: "case-in-review-open",
    P10AZ: "plan-draft-to-in-review",
    P10BA: "plan-in-review-to-approved",
    P10BB: "plan-in-review-to-draft",
    P10BC: "plan-in-review-open",
    P10BD: "field-draft-to-in-review",
    P10BE: "field-in-review-to-accepted",
    P10BF: "field-in-review-to-draft",
    P10BG: "field-draft-open",
    P10BH: "field-in-review-open",
    P10BI: "progress-draft-to-in-review",
    P10BJ: "progress-in-review-to-accepted",
    P10BK: "progress-in-review-to-draft",
    P10BL: "progress-in-review-open",
    P10BM: "punch-draft-to-in-review",
    P10BN: "punch-in-review-to-accepted",
    P10BO: "punch-in-review-to-draft",
    P10BP: "punch-in-review-open",
    P10BQ: "closeout-draft-to-in-review",
    P10BR: "closeout-in-review-to-accepted",
    P10BS: "closeout-in-review-to-draft",
    P10BT: "closeout-draft-open",
    P10BU: "closeout-in-review-open",
    P10BV: "source-draft-to-in-review",
    P10BW: "source-in-review-to-accepted",
    P10BX: "source-in-review-to-draft",
    P10BY: "source-in-review-open",
    P10BZ: "source-draft-open",
    P10CA: "allocation-draft-to-in-review",
    P10CB: "allocation-in-review-to-accepted",
    P10CC: "allocation-in-review-to-draft",
    P10CD: "allocation-in-review-open",
    P10CE: "change-draft-to-in-review",
    P10CF: "change-in-review-to-accepted",
    P10CG: "change-in-review-to-draft",
    P10CH: "change-in-review-open",
    P10CI: "variance-draft-to-in-review",
    P10CJ: "variance-in-review-to-accepted",
    P10CK: "variance-in-review-to-draft",
    P10CL: "variance-in-review-open",
    P10CM: "variance-draft-open",
    P10CN: "match-draft-to-in-review",
    P10CO: "match-in-review-to-accepted",
    P10CP: "match-in-review-to-draft",
    P10CQ: "match-in-review-open",
    P10CR: "package-draft-to-in-review",
    P10CS: "package-in-review-to-accepted",
    P10CT: "package-in-review-to-draft",
    P10CU: "package-draft-open",
    P10CV: "package-in-review-open",
// REVIEW_PRIORITY_CASES
  };
  if(Object.hasOwn(reviewPriorityCases,phase)){
    const {checkContributorSearchBrowser}=await import('./check-contributor-search.mjs');
    await checkContributorSearchBrowser({phase,key:reviewPriorityCases[phase],db,login,errors,priority:true});
  }else if(phase==='P10A'){
    const {checkContributorSearchBrowser}=await import('./check-contributor-search.mjs');
    await checkContributorSearchBrowser({phase,key:'package-in-review-open',db,login,errors});
  }else if(Object.hasOwn(remainderCases,phase)){
    const {checkContributorSearchBrowser}=await import('./check-contributor-search.mjs');
    await checkContributorSearchBrowser({phase,key:remainderCases[phase],db,login,errors,subtotal:true,remainder:true});
  }else if(Object.hasOwn(subtotalCases,phase)){
    const {checkContributorSearchBrowser}=await import('./check-contributor-search.mjs');
    await checkContributorSearchBrowser({phase,key:subtotalCases[phase],db,login,errors,subtotal:true});
  }else if(Object.hasOwn(contributorSearchCases,phase)){
    const {checkContributorSearchBrowser}=await import('./check-contributor-search.mjs');
    await checkContributorSearchBrowser({phase,key:contributorSearchCases[phase],db,login,errors});
  }else if(Object.hasOwn(traceWorksheetCases,phase)){
    const {checkTraceWorksheetBrowser}=await import('./check-trace-worksheet.mjs');
    await checkTraceWorksheetBrowser({phase,key:traceWorksheetCases[phase],db,login,errors});
  }else if(Object.hasOwn(savedWorksheetCases,phase)){
    const {checkSavedWorksheetBrowser}=await import('./check-saved-worksheet.mjs');
    await checkSavedWorksheetBrowser({phase,key:savedWorksheetCases[phase],db,login,errors});
  }else if(Object.hasOwn(worksheetCases,phase)){
    const {checkWeeklyWorksheetBrowser}=await import('./check-weekly-worksheet.mjs');
    await checkWeeklyWorksheetBrowser({phase,key:worksheetCases[phase],db,login,errors});
  }else if(Object.hasOwn(movementTotalCases,phase)){
    const {checkMovementTotalsBrowser}=await import('./check-movement-totals.mjs');
    await checkMovementTotalsBrowser({phase,key:movementTotalCases[phase],db,login,errors});
  }else if(Object.hasOwn(movementCases,phase)){
    const {checkRecordMovementBrowser}=await import('./check-record-movement.mjs');
    await checkRecordMovementBrowser({phase,key:movementCases[phase],db,login,errors});
  }else if(Object.hasOwn(recordWeekCases,phase)){
    const {checkRecordWeeksBrowser}=await import('./check-record-weeks.mjs');
    await checkRecordWeeksBrowser({phase,key:recordWeekCases[phase],db,login,errors});
  }else if(Object.hasOwn(searchCases,phase)){
    const {checkWeeklyRecordSearchBrowser}=await import('./check-weekly-record-search.mjs');
    await checkWeeklyRecordSearchBrowser({phase,key:searchCases[phase],db,login,errors});
  }else if(Object.hasOwn(summaryCases,phase)){
    const {checkWeeklyRecordSummaryBrowser}=await import('./check-weekly-record-summary.mjs');
    await checkWeeklyRecordSummaryBrowser({phase,key:summaryCases[phase],db,login,errors});
  }else if(Object.hasOwn(outcomeCases,phase)){
    const {checkWeekOutcomesBrowser}=await import('./check-week-outcomes.mjs');
    await checkWeekOutcomesBrowser({phase,key:outcomeCases[phase],db,login,errors});
  }else if(Object.hasOwn(stayCases,phase)){
    const {checkWeekStaysBrowser}=await import('./check-week-stays.mjs');
    await checkWeekStaysBrowser({phase,key:stayCases[phase],db,login,errors});
  }else if(Object.hasOwn(periodRecordCases,phase)){
    const {checkPeriodRecordsBrowser}=await import('./check-period-records.mjs');
    await checkPeriodRecordsBrowser({phase,key:periodRecordCases[phase],db,login,errors});
  }else if(Object.hasOwn(trendCases,phase)){
    const {checkTargetHistoryBrowser}=await import('./check-target-history.mjs');
    await checkTargetHistoryBrowser({phase,key:trendCases[phase],db,login,errors});
  }else if(Object.hasOwn(timeTargetCases,phase)){
    const {checkTimeTargetBrowser}=await import('./check-time-target.mjs');
    await checkTimeTargetBrowser({phase,key:timeTargetCases[phase],db,login,errors});
  }else if(Object.hasOwn(comparisonCases,phase)){
    const key=comparisonCases[phase];
    const {measures}=await import('../../dist/src/operating-baselines/definitions.js');
    const {baselineExample}=await import('../../dist/tests/helpers/baseline-example.js');
    const m=measures.find(item=>item.key===key);
    const fixture=await baselineExample(db,m,true);
    const {page}=await login('weekly-reviewer');
    await page.getByText('Operating baselines',{exact:true}).click();
    await page.getByLabel('Operating branch').selectOption(branchAId);
    await page.getByLabel('Operating measure',{exact:true}).selectOption(key);
    await page.getByLabel('Operating cutoff date').fill('2025-02-07');
    await page.getByText('Compare operating weeks',{exact:true}).click();
    const panel=page.getByRole('region',{name:'Weekly comparison',exact:true});
    await panel.getByRole('columnheader',{name:'2025-01-31'}).waitFor();
    if(phase==='P9MS'){
      assert.ok(await panel.evaluate(region=>{
        const box=region.querySelector('table').getBoundingClientRect();
        return region.scrollWidth<=region.clientWidth+1&&box.left>=0&&box.right<=document.documentElement.clientWidth+1;
      }),'Weekly comparison must fit the mobile viewport');
    }
    await panel.getByText('Volume change '+(m.to?'-50%':'0%'),{exact:true}).waitFor();
    if(m.to){
      const repeats=panel.getByRole('row').filter({has:page.getByRole('rowheader',{name:'Repeat completions',exact:true})});
      assert.deepEqual(await repeats.getByRole('cell').allTextContents(),['1','0','-1']);
    }else{
      const movement=panel.getByRole('region',{name:'Queue movement'});
      assert.deepEqual(await movement.locator('dd').allTextContents(),['0','1','1']);
    }
    await panel.getByRole('button',{name:'Previous week records'}).click();
    await panel.getByText('Median '+(m.to?'6 hours · Longest 9':'42 hours · Longest 42')+' hours').waitFor();
    await panel.getByText(new RegExp('Record '+fixture.id)).first().waitFor();
    await panel.getByRole('button',{name:'Selected week records'}).click();
    await panel.getByText('Median '+fixture.hours+' hours · Longest '+fixture.hours+' hours').waitFor();
    await page.getByLabel('Operating branch').selectOption(branchA2Id);
    await page.getByLabel('Operating measure',{exact:true}).selectOption(key);
    await page.getByLabel('Operating cutoff date').fill('2025-02-07');
    await page.getByText('Compare operating weeks',{exact:true}).click();
    await panel.getByText('No prior volume for a percentage comparison.').waitFor();
    assert.equal(await page.getByText(new RegExp(fixture.id)).count(),0);
    assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium compared '+m.title+', opened both weeks of source records and verified an empty branch.');
  }else if(Object.hasOwn(baselineCases,phase)){
    const {key,title}=baselineCases[phase];
    const {measures}=await import('../../dist/src/operating-baselines/definitions.js');
    const {baselineExample}=await import('../../dist/tests/helpers/baseline-example.js');
    const measure=measures.find(m=>m.key===key);
    const fixture=await baselineExample(db,measure);
    const {page}=await login('baseline-reviewer');
    await page.getByText('Operating baselines',{exact:true}).click();
    await page.getByLabel('Operating branch').selectOption(branchAId);
    await page.getByLabel('Operating measure',{exact:true}).selectOption(key).catch(async e=>{console.error(await page.locator('details').filter({has:page.getByText('Operating baselines',{exact:true})}).first().innerText());throw e;});
    await page.getByLabel('Operating cutoff date').fill('2025-02-07');
    const card=page.getByRole('region',{name:'Operating measure result'});
    await card.getByRole('heading',{name:title,exact:true}).waitFor();
    await card.getByText(new RegExp('Record '+fixture.id)).waitFor();
    if(['purchase_record','purchase_issue','material_receipt','delivery_case'].includes(measure.source.record))
      await card.getByText(/^PO-\d{6,} · /).waitFor();
    await card.getByText('Source revisions',{exact:true}).click();
    const editions=card.getByRole('list',{name:'Retained source revisions'});
    await editions.waitFor();
    assert.equal(await editions.getByRole('listitem').count(),measure.to?3:2);
    await card.getByText('Median '+fixture.hours+' hours · Longest '+fixture.hours+' hours').waitFor();
    await page.getByLabel('Operating branch').selectOption(branchA2Id);
    await page.getByLabel('Operating measure',{exact:true}).selectOption(key).catch(async e=>{console.error(await page.locator('details').filter({has:page.getByText('Operating baselines',{exact:true})}).first().innerText());throw e;});
    await page.getByLabel('Operating cutoff date').fill('2025-02-07');
    await card.getByText('No matching records for this measure and cutoff.').waitFor();
    assert.equal(await page.getByText(new RegExp(fixture.id)).count(),0);
    assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium verified '+title+' against a dated native record, checked its edition and elapsed hours, and switched to an empty branch.');
  }else if(phase==='P9IP'){
    const {approvedPilot}=await import('../../dist/tests/helpers/approved-pilot.js');const f=await approvedPilot(db);try{
    const {page}=await login('start-controller');await page.getByText('First operating week',{exact:true}).click();await page.getByLabel('Setup branch').selectOption(branchAId);    await page.getByText('Pilot acceptance packet',{exact:true}).click();await page.getByText('Five business areas independently approved.').waitFor();await page.getByRole('button',{name:'Seal approved pilot packet'}).click();
 const download=page.waitForEvent('download');await page.getByRole('button',{name:'Download verified pilot packet'}).click();const file=await download;assert.match(file.suggestedFilename(),/RoofUs-pilot-1-/);await page.getByText(/Verified packet edition 1/).waitFor();
 await page.getByRole('button',{name:'Check running release'}).click();await page.getByText(/Running release P|Running local build/).waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium sealed and downloaded a checksum-verified five-area rehearsal packet and rechecked the running release.');}finally{await f.close();}
  }else if(phase==='P9IO'){
    const {page}=await login('start-controller');await page.getByText('First operating week',{exact:true}).click();await page.getByLabel('Setup branch').selectOption(branchAId);    await page.getByText('Business area pilot decisions',{exact:true}).click();await page.getByLabel('Business area',{exact:true}).selectOption('field');await page.getByLabel('Evidence type').selectOption('rehearsal');await page.getByLabel('Pilot evidence reference').fill('Synthetic field run 42');await page.getByLabel('Pilot note').fill('Verified fixture records');await page.getByRole('button',{name:'Prepare pilot evidence'}).click();await page.getByText(/Decision · prepared · rehearsal evidence/).waitFor();
 const other=await login('independent-pilot-reviewer');const r=other.page;await r.getByText('First operating week',{exact:true}).click();await r.getByLabel('Setup branch').selectOption(branchAId);await r.getByText('Business area pilot decisions',{exact:true}).click();await r.getByLabel('Business area',{exact:true}).selectOption('field');await r.getByLabel('Independent decision').selectOption('deferred');await r.getByLabel('Pilot note').fill('Field team still needs a company trial.');await r.getByRole('button',{name:'Record independent decision'}).click();await r.getByText(/Decision · deferred · rehearsal evidence/).waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium used two distinct people to prepare field evidence and defer the pilot pending a company trial.');
  }else if(phase==='P9IN'){
    const {operatingExceptions}=await import('../../dist/tests/helpers/operating-exceptions.js');const f=await operatingExceptions(db);
    const {page}=await login('start-controller');await page.getByText('First operating week',{exact:true}).click();await page.getByLabel('Setup branch').selectOption(branchAId);
 await page.getByText('Weekly operator exceptions',{exact:true}).click();await page.getByText(/collections · Measurement under review/).waitFor();await page.getByText(/Review measurement · Collections desk/).waitFor();await page.getByText(new RegExp(f.dispute.id)).waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium opened a branch weekly exception packet and traced a payer dispute to its owner, next action and retained source.');
  }else if(phase==='P9IM'){
    const {settlementStartup}=await import('../../dist/tests/helpers/settlement-startup.js');const f=await settlementStartup(db);const {page,nav}=await login('supplier-rehearsal');await nav.getByRole('button',{name:'Jobs',exact:true}).click();await page.getByRole('button',{name:'Open job',exact:true}).first().click();
 await page.getByText('Purchase to supplier settlement',{exact:true}).click();await page.getByText(/Bill \$54.50 · Payments applied \$50.00 · Credits applied \$3.00 · Remaining \$1.50/).waitFor();await page.getByText(new RegExp(f.physical.id)).waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium traced a numbered PO and material receipt through a $54.50 bill, $50 payment allocation and $3 vendor credit, leaving $1.50.');
  }else if(phase==='P9IL'){
    const {receiptReviewFixture}=await import('../../dist/tests/helpers/forecast-receipt-review.js');const f=await receiptReviewFixture(db);try{const {page,nav}=await login('sales-rehearsal');await nav.getByRole('button',{name:'Jobs',exact:true}).click();await page.getByRole('button',{name:'Open job',exact:true}).first().click();
 await page.getByText('Lead to collection evidence',{exact:true}).click();await page.getByText('Contract source · synthetic execution').waitFor();await page.getByText(/Allocated \$120.00/).waitFor();await page.getByText(/CARRIER-PAID/).waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium traced an executed proposal through job conversion, an accepted invoice and its $120 carrier allocation.');}finally{await f.close();}
  }else if(phase==='P9IK'){
    const {certifiedStartup}=await import('../../dist/tests/helpers/certified-startup.js');const f=await certifiedStartup(db);try{
    const {page,nav}=await login('opening-controller');await nav.getByRole('button',{name:'Group reporting',exact:true}).click();await page.getByLabel('Workbooks',{exact:true}).selectOption(f.cert.workbookId);
    await page.getByLabel('Group action').selectOption('reconcile_opening_bank');await page.getByLabel('Certified opening balance').selectOption(f.cert.sha256);await page.getByLabel('Cash account code').fill('OPERATING');await page.getByLabel('Bank account nickname or masked reference').fill('Operations 0021');await page.getByLabel('Bank statement or signed zero reference').fill('Signed opening declaration');await page.getByLabel('Statement closing balance in dollars').fill('0.00');await page.getByLabel('Reporting note',{exact:true}).fill('Verified account opening.');
 await page.getByRole('button',{name:'Reconcile an opening bank account',exact:true}).click();await page.getByText('Saved reporting edition 5.').waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium reconciled a named operating account to its signed zero opening.');}finally{await f.close();}
  }else if(phase==='P9IJ'){
    const {certifiedStartup}=await import('../../dist/tests/helpers/certified-startup.js');const f=await certifiedStartup(db);try{
    const {page,nav}=await login('opening-controller');await nav.getByRole('button',{name:'Group reporting',exact:true}).click();await page.getByLabel('Workbooks',{exact:true}).selectOption(f.cert.workbookId);
    await page.getByLabel('Group action').selectOption('prepare_opening_payables');await page.getByLabel('Certified opening balance').selectOption(f.cert.sha256);await page.getByLabel('Reporting note',{exact:true}).fill('Checked signed zero declaration for payables.');
    await page.getByRole('button',{name:'Prepare opening payables control',exact:true}).click();await page.getByText('Saved reporting edition 5.').waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium traced the zero payables control to an independently certified company declaration.');}finally{await f.close();}
  }else if(phase==='P9II'){
    const {certifiedStartup}=await import('../../dist/tests/helpers/certified-startup.js');const f=await certifiedStartup(db);try{
    const {page,nav}=await login('opening-controller');await nav.getByRole('button',{name:'Group reporting',exact:true}).click();await page.getByLabel('Workbooks',{exact:true}).selectOption(f.cert.workbookId);
    await page.getByLabel('Group action').selectOption('prepare_opening_receivables');await page.getByLabel('Certified opening balance').selectOption(f.cert.sha256);await page.getByLabel('Reporting note',{exact:true}).fill('Checked signed zero declaration for receivables.');
    await page.getByRole('button',{name:'Prepare opening receivables control',exact:true}).click();await page.getByText('Saved reporting edition 5.').waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium traced the zero receivables control to an independently certified company declaration.');}finally{await f.close();}
  }else if(phase==='P9IH'){
    const {intakeCandidates}=await import('../../dist/tests/helpers/intake-candidates.js');const f=await intakeCandidates(db);try{
    const {page,nav}=await login('intake-review');await nav.getByRole('button',{name:'Jobs',exact:true}).click();await page.getByRole('button',{name:/New job|Add job/i}).first().click();
    await page.getByLabel('Intake candidate category').selectOption('property');await page.getByText('Review intake duplicates',{exact:true}).click();await page.getByLabel('Candidate search text').fill('101 Cypress St');await page.getByRole('button',{name:'Find possible matches'}).click();
    await page.getByText(new RegExp(f.one.id)).waitFor();await page.getByText(new RegExp(f.two.id)).waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium compared two similar street addresses in different Texas cities without combining customer or property records.');}finally{await f.close();}
  }else if(phase==='P9IG'){
    const {startupVendors}=await import('../../dist/tests/helpers/startup-vendors.js');const f=await startupVendors(db);try{
    const {page}=await login('start-controller');await page.getByText('First operating week',{exact:true}).click();await page.getByLabel('Setup branch').selectOption(branchAId);
    await page.getByText('Review similar suppliers',{exact:true}).click();await page.getByLabel('Candidate search text').fill('Tarrant Roofing Supply LLC');await page.getByRole('button',{name:'Find possible matches'}).click();await page.getByText(new RegExp(f.a.id)).waitFor();await page.getByText(new RegExp(f.b.id)).waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium compared two similarly named suppliers with distinct addresses and vendor identifiers.');}finally{await f.close();}
  }else if(phase==='P9IF'){
    const {productionFixture}=await import('../../dist/tests/helpers/production-fixture.js');await productionFixture(db);
    const {page}=await login('start-controller');await page.getByText('First operating week',{exact:true}).click();await page.getByLabel('Setup branch').selectOption(branchAId);await page.getByText('First-week crew availability',{exact:true}).click();await page.getByLabel('First operating Monday').fill('2026-10-26');await page.getByRole('button',{name:'Check crew coverage'}).click();
    await page.getByText(/2026-10-26.*available capacity-minutes/).waitFor();await page.getByText(/2026-11-01.*No available crew capacity/).waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium checked an available Monday and a Sunday without crew coverage without making a booking.');
  }else if(phase==='P9IE'){
    const {page}=await login('start-controller');await page.getByText('First operating week',{exact:true}).click();await page.getByLabel('Setup branch').selectOption(branchAId);
    await page.getByText('Local business date · 2025-12-31').waitFor();await page.getByRole('button',{name:'Confirm branch timezone'}).click();await page.getByText('Confirmed timezone · America/Chicago').waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium verified a Texas late-evening date across the UTC year boundary and saved its branch timezone.');
  }else if(phase==='P9ID'){
    const {page}=await login('start-controller');await page.getByText('First operating week',{exact:true}).click();await page.getByLabel('Setup branch').selectOption(branchAId);
    await page.getByRole('button',{name:'Create the first job'}).waitFor();const {fieldFixture}=await import('../../dist/tests/helpers/field-fixture.js');await fieldFixture(db);
    await page.reload();await page.getByText('First operating week',{exact:true}).click();await page.getByLabel('Setup branch').selectOption(branchAId);await page.getByText('Create the first job · Recorded').waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium resumed first-week setup from actual branch records after reopening the workspace.');
  }else if(phase==='P9IC'){
    const {documentReviewFixture}=await import('../../dist/tests/helpers/document-review.js');const f=await documentReviewFixture(db);
    await f.createField({...f.fieldData,documents:[{documentId:f.clean.document.id,versionId:f.clean.version.id}]});const {page,nav}=await login('document-reviewer');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
    await page.getByRole('button',{name:'Open job',exact:true}).click();const docs=page.locator('section.protected-documents');await docs.getByRole('heading',{name:'Private documents'}).waitFor();
    await docs.getByText('Company document recovery check',{exact:true}).click();await docs.getByRole('button',{name:'Verify recovery basis'}).click();await docs.getByText(/retained review references.*quarantined.*Verification/).waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium verified the combined document, scan verdict and review-reference inventory.');
  }else if(phase==='P9IB'){
    const {assignedEvidenceFixture}=await import('../../dist/tests/helpers/assigned-evidence.js');await assignedEvidenceFixture(db);const {page,nav}=await login('assignment-owner');await nav.getByRole('button',{name:'Insurance claims'}).click();await page.getByRole('button',{name:'Evidence follow-up',exact:true}).click();
    await page.getByRole('button',{name:'Take this follow-up'}).click();await page.getByText(/Assigned to you.*days overdue/).waitFor();await page.getByLabel('My open evidence assignments').check();await page.getByRole('button',{name:'Release my assignment'}).click();await page.getByText(/No evidence items found/).waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium claimed an overdue evidence request and removed it from the personal queue on release.');
  }else if(phase==='P9IA'){
    const {documentReviewFixture}=await import('../../dist/tests/helpers/document-review.js');const f=await documentReviewFixture(db);
    const data={...f.fieldData,documents:[{documentId:f.clean.document.id,versionId:f.clean.version.id}]};await f.createField({...data,title:'First roof review'},'usage-one');await f.createField({...data,title:'Second roof review',fieldDate:'2026-01-04',actualIntervals:[]},'usage-two'); const {page,nav}=await login('document-reviewer');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
    await page.getByRole('button',{name:'Open job',exact:true}).click();const docs=page.locator('section.protected-documents');await docs.getByRole('heading',{name:'Private documents'}).waitFor();
    const card=docs.locator('article').filter({hasText:'approved-roof-photo.png'});await card.getByRole('button',{name:'Reviews using this edition'}).click();
    await card.getByText(/First roof review/).waitFor();await card.getByText(/Second roof review/).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium traced two daily field reviews to the same exact job attachment.');
  }else if(phase==='P9HZ'){
    const {documentReviewFixture}=await import('../../dist/tests/helpers/document-review.js');const f=await documentReviewFixture(db);
    const rejected=await f.put('rejected-field.png',{scanner:{name:'fixture',scan:async()=>'rejected'}});const draft=(await f.createField({...f.fieldData,documents:[{documentId:rejected.document.id,versionId:rejected.version.id}]})).result.record;
    const {page,nav}=await login('field-proof');await nav.getByRole('button',{name:'Field records',exact:true}).click();await page.getByRole('button',{name:'Open daily field record'}).click();await page.getByRole('button',{name:'Edit daily field draft'}).click();
    await page.getByText(/Selected edition.*rejected-field.png.*rejected/).waitFor();await page.getByRole('searchbox',{name:'Find approved evidence for Daily private evidence 1'}).fill('approved-roof-photo');
    await page.getByLabel('Daily private evidence 1',{exact:true}).selectOption(f.clean.version.id);await page.getByRole('button',{name:'Save daily field draft'}).click();await page.getByRole('heading',{name:f.fieldData.title}).waitFor();
    assert.equal((await f.getField(draft.id)).data.documents[0].versionId,f.clean.version.id);assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium replaced rejected evidence in the original daily review with a clean job-specific edition.');
  }else if(phase==='P9HY'){
    const {documentReviewFixture}=await import('../../dist/tests/helpers/document-review.js');const f=await documentReviewFixture(db);
    await f.put('new-roof-photo.png',{}, {documentId:f.clean.document.id,expectedRevision:1});const {page,nav}=await login('document-reviewer');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
    await page.getByRole('button',{name:'Open job',exact:true}).click();const docs=page.locator('section.protected-documents');await docs.getByRole('heading',{name:'Private documents'}).waitFor();
    const row=docs.locator('article').filter({hasText:'new-roof-photo.png'});await row.getByText('Superseded clean evidence · Reviewed edition 1 · Current edition 2').waitFor();
    assert.ok(await row.getByRole('button',{name:'Download'}).first().isDisabled());assert.ok(await row.getByRole('button',{name:'Download'}).last().isEnabled());assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium distinguished the historical clean edition from a pending replacement.');
  }else if(phase==='P9HX'){
    const {documentReviewFixture}=await import('../../dist/tests/helpers/document-review.js');const f=await documentReviewFixture(db);
    for(const n of [1,2,3])await f.put('queued-'+n+'.png');const {page,nav}=await login('document-reviewer');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
    await page.getByRole('button',{name:'Open job',exact:true}).click();const docs=page.locator('section.protected-documents');await docs.getByRole('heading',{name:'Private documents'}).waitFor();
    await docs.getByText(/Available for file checks/).waitFor();await docs.getByLabel(/Show only uploads awaiting scanning/).check();await docs.getByRole('button',{name:'Resume up to three queued scans'}).click();
    await docs.getByText(/3 of 3 queued scans completed/).waitFor();await docs.getByLabel(/Show only uploads awaiting scanning \(1\)/).waitFor();await docs.getByLabel(/Show only uploads awaiting scanning/).uncheck();
    assert.equal(await docs.getByText(/^Version 2 · /).count(),3);assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium resumed three of four quarantined uploads and retained their original editions.');
  }else if(phase==='P9HW'){
    const {documentReviewFixture}=await import('../../dist/tests/helpers/document-review.js');const f=await documentReviewFixture(db);
    const {page,nav}=await login('document-reviewer');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
    await page.getByRole('button',{name:'Open job',exact:true}).click();const docs=page.locator('section.protected-documents');await docs.getByRole('heading',{name:'Private documents'}).waitFor();
    const {receiptPng}=await import('../../dist/tests/helpers/material-receipt-fixture.js');const url='**/v1/jobs/'+f.job.id+'/documents';
    let dropped;const lostResponse=new Promise(resolve=>{dropped=resolve;});await page.route(url,async route=>{if(route.request().method()==='POST'){const response=await route.fetch();assert.ok(response.ok());await route.abort('failed');dropped();}else await route.continue();});
    await docs.locator('input[type=file]').setInputFiles({name:'retry-photo.png',mimeType:'image/png',buffer:receiptPng});await docs.getByRole('button',{name:'Upload document',exact:true}).click();
    await docs.getByText(/Recover interrupted upload/).waitFor();await lostResponse;await page.unroute(url);await page.reload();await nav.getByRole('button',{name:'Jobs',exact:true}).click();await page.getByRole('button',{name:'Open job',exact:true}).click();
    await docs.getByText(/Recover interrupted upload/).waitFor();await docs.locator('input[type=file]').setInputFiles({name:'retry-photo.png',mimeType:'image/png',buffer:Buffer.concat([receiptPng,Buffer.from('different')])});
    await docs.getByRole('button',{name:'Upload document',exact:true}).click();await docs.getByText(/Choose the original file/).waitFor();
    await docs.locator('input[type=file]').setInputFiles({name:'retry-photo.png',mimeType:'image/png',buffer:receiptPng});await docs.getByRole('button',{name:'Upload document',exact:true}).click();
    await docs.getByText('Document saved. It is not approved for download.').waitFor();await docs.getByText('Version 1 · retry-photo.png').waitFor();assert.equal(await docs.getByText('Version 1 · retry-photo.png').count(),1);assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium recovered a committed upload after a lost response and rejected a different file before retrying.');
  }else if(phase==='P9HV'){
    const {documentReviewFixture}=await import('../../dist/tests/helpers/document-review.js');const f=await documentReviewFixture(db);
    const {page,nav}=await login('document-reviewer');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
    await page.getByRole('button',{name:'Open job',exact:true}).click();const docs=page.locator('section.protected-documents');await docs.getByRole('heading',{name:'Private documents'}).waitFor();
    await docs.getByLabel(/Show only uploads awaiting scanning/).check();await docs.getByText('Version 1 · pending-roof-photo.png').waitFor();assert.equal(await docs.getByText('Version 1 · approved-roof-photo.png').count(),0);assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium found the current quarantined upload on the selected job and excluded clean editions.');
  }else if(phase==='P9HU'){
    const {documentReviewFixture}=await import('../../dist/tests/helpers/document-review.js');const f=await documentReviewFixture(db);
    await f.put('rejected-roof-photo.png',{scanner:{name:'fixture-reject',scan:async()=>'rejected'}});const {page,nav}=await login('document-reviewer');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
    await page.getByRole('button',{name:'Open job',exact:true}).click();const docs=page.locator('section.protected-documents');await docs.getByRole('heading',{name:'Private documents'}).waitFor();
    const rejected=docs.locator('article').filter({hasText:'rejected-roof-photo.png'});await rejected.getByText(/Rejected by scanning/).waitFor();assert.equal(await rejected.getByRole('button',{name:'Download'}).isDisabled(),true);
    await rejected.getByRole('button',{name:'Choose a replacement file'}).click();assert.match(await docs.getByLabel('Document version').locator('option:checked').innerText(),/rejected-roof-photo/);assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium explained a rejected document and selected it for replacement without enabling its download.');
  }else if(phase==='P9HT'){
    const {documentReviewFixture}=await import('../../dist/tests/helpers/document-review.js');const f=await documentReviewFixture(db);
    const {page,nav}=await login('document-reviewer');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
    await page.getByRole('button',{name:'Open job',exact:true}).click();const docs=page.locator('section.protected-documents');await docs.getByRole('heading',{name:'Private documents'}).waitFor();
    await docs.getByText(/Scanner has not been configured/).waitFor();await docs.getByRole('button',{name:'Check scanner'}).click();await docs.getByText(/Scanner has not been configured/).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium checked scanner availability on the job before evidence upload.');
  }else if(phase==='P9HS'){
    const {receiptReviewFixture}=await import('../../dist/tests/helpers/forecast-receipt-review.js');
    const f=await receiptReviewFixture(db);try{
    const {page,nav}=await login('forecast-controller');await nav.getByRole('button',{name:'Cash forecast',exact:true}).click();
    await page.getByRole('combobox',{name:'Forecast plans',exact:true}).selectOption(f.head.planId);
    const row=page.getByRole('table',{name:'Forecast cash items'}).getByRole('row').filter({hasText:'2026-01-08'});await row.getByRole('button').click();
    const area=page.getByRole('region',{name:'Invoice receipt trace'});
    await page.getByText('Job and unassigned cash control',{exact:true}).click();const w=page.getByRole('table',{name:'Weekly cash assignment control'}).getByRole('row').filter({hasText:'2026-01-05'}).filter({hasText:'inflow'});
    assert.match(await w.innerText(),/300.00/);assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium reconciled assigned and unassigned cash to the company forecast.');}finally{await f.close();}
  }else if(phase==='P9HR'){
    const {receiptReviewFixture}=await import('../../dist/tests/helpers/forecast-receipt-review.js');
    const f=await receiptReviewFixture(db);try{
    const {page,nav}=await login('forecast-controller');await nav.getByRole('button',{name:'Cash forecast',exact:true}).click();
    await page.getByRole('combobox',{name:'Forecast plans',exact:true}).selectOption(f.head.planId);
    const row=page.getByRole('table',{name:'Forecast cash items'}).getByRole('row').filter({hasText:'2026-01-08'});await row.getByRole('button').click();
    const area=page.getByRole('region',{name:'Invoice receipt trace'});
    await area.getByLabel('Approved forecast for this job').selectOption(f.head.sha256);
    const week=area.getByRole('table',{name:'Job forecast and actual receipt weeks'}).getByRole('row').filter({hasText:'2026-01-05'});
    await week.getByText('Explain receipt difference').click();await week.getByText(/unmatched forecast.*180.00/).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium explained the outstanding forecast separately from a shift in the receipt date.');}finally{await f.close();}
  }else if(phase==='P9HQ'){
    const {receiptReviewFixture}=await import('../../dist/tests/helpers/forecast-receipt-review.js');
    const f=await receiptReviewFixture(db);try{
    const {page,nav}=await login('forecast-controller');await nav.getByRole('button',{name:'Cash forecast',exact:true}).click();
    await page.getByRole('combobox',{name:'Forecast plans',exact:true}).selectOption(f.head.planId);
    const row=page.getByRole('table',{name:'Forecast cash items'}).getByRole('row').filter({hasText:'2026-01-08'});await row.getByRole('button').click();
    const area=page.getByRole('region',{name:'Invoice receipt trace'});
    await area.getByLabel('Approved forecast for this job').selectOption(f.head.sha256);
    const week=area.getByRole('table',{name:'Job forecast and actual receipt weeks'}).getByRole('row').filter({hasText:'2026-01-05'});
    assert.match(await week.innerText(),/300.00/);assert.match(await week.innerText(),/120.00/);assert.match(await week.innerText(),/retrospective/);assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium compared the frozen job forecast with dated receipts and identified its retrospective approval.');}finally{await f.close();}
  }else if(phase==='P9HP'){
    const {receiptReviewFixture}=await import('../../dist/tests/helpers/forecast-receipt-review.js');
    const f=await receiptReviewFixture(db);try{
    const {page,nav}=await login('forecast-controller');await nav.getByRole('button',{name:'Cash forecast',exact:true}).click();
    await page.getByRole('combobox',{name:'Forecast plans',exact:true}).selectOption(f.head.planId);
    const row=page.getByRole('table',{name:'Forecast cash items'}).getByRole('row').filter({hasText:'2026-01-08'});await row.getByRole('button').click();
    const area=page.getByRole('region',{name:'Invoice receipt trace'});
    await area.getByText(/Applied since planning.*120.00.*Still expected.*180.00/).waitFor();await area.getByText(/CARRIER-PAID/).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium matched a partial carrier receipt once and showed the remaining expected payment.');}finally{await f.close();}
  }else if(phase==='P9HO'){
    const {receiptReviewFixture}=await import('../../dist/tests/helpers/forecast-receipt-review.js');
    const f=await receiptReviewFixture(db);try{
    const {page,nav}=await login('forecast-controller');await nav.getByRole('button',{name:'Cash forecast',exact:true}).click();
    await page.getByRole('combobox',{name:'Forecast plans',exact:true}).selectOption(f.head.planId);
    const row=page.getByRole('table',{name:'Forecast cash items'}).getByRole('row').filter({hasText:'2026-01-08'});await row.getByRole('button').click();
    const area=page.getByRole('region',{name:'Invoice receipt trace'});
    await area.getByText(/carrier · Expected.*300.00/).waitFor();await area.getByText(/Current invoice balance.*420.00/).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium traced the carrier forecast to the exact invoice and its balance after a partial receipt.');}finally{await f.close();}
  }else if(phase==='P9HN'){
    const {analysisFixture}=await import('../../dist/tests/helpers/job-analysis.js');
    const f=await analysisFixture(db);
    const {page,nav}=await login('cost-analyst');
    await nav.getByRole('button',{name:'Cash forecast',exact:true}).click();
    await page.getByRole('tab',{name:'Job budget vs. actuals'}).click();
    await page.getByLabel('Job reporting cutoff').fill(f.day);
    await page.getByRole('button',{name:'Show job costs'}).click();
    await page.getByRole('row').filter({has:page.getByRole('rowheader').filter({hasText:f.job.name})}).getByRole('button',{name:'Trace job costs'}).click();
    const report=page.getByRole('region',{name:'Supporting job cost records'});
    await report.getByRole('heading',{name:'Costs before the next collection'}).waitFor();await report.getByText('No future promise supported at this cutoff').waitFor(); assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium checked job cash timing against dated collection promises and separately identified incurred costs.');
  }else if(phase==='P9HM'){
    const {analysisFixture}=await import('../../dist/tests/helpers/job-analysis.js');
    const f=await analysisFixture(db);
    const {page,nav}=await login('cost-analyst');
    await nav.getByRole('button',{name:'Cash forecast',exact:true}).click();
    await page.getByRole('tab',{name:'Job budget vs. actuals'}).click();
    await page.getByLabel('Job reporting cutoff').fill(f.day);
    await page.getByRole('button',{name:'Show job costs'}).click();
    await page.getByRole('row').filter({has:page.getByRole('rowheader').filter({hasText:f.job.name})}).getByRole('button',{name:'Trace job costs'}).click();
    const report=page.getByRole('region',{name:'Supporting job cost records'});
    await report.getByRole('heading',{name:'Supplement effect on estimated margin'}).waitFor();await report.getByText(/A signed price review and cost forecast/).waitFor(); assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium showed the missing signed price and cost sources before calculating a supplement margin.');
  }else if(phase==='P9HL'){
    const {analysisFixture}=await import('../../dist/tests/helpers/job-analysis.js');
    const f=await analysisFixture(db);
    const {page,nav}=await login('cost-analyst');
    await nav.getByRole('button',{name:'Cash forecast',exact:true}).click();
    await page.getByRole('tab',{name:'Job budget vs. actuals'}).click();
    await page.getByLabel('Job reporting cutoff').fill(f.day);
    await page.getByRole('button',{name:'Show job costs'}).click();
    await page.getByRole('row').filter({has:page.getByRole('rowheader').filter({hasText:f.job.name})}).getByRole('button',{name:'Trace job costs'}).click();
    const report=page.getByRole('region',{name:'Supporting job cost records'});
    await report.getByRole('heading',{name:'Estimated and reviewed labor hours'}).waitFor();await report.getByText(/Reviewed labor allocation hours unavailable/).waitFor(); assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium kept crew attendance and non-hour estimate quantities out of reviewed labor hours.');
  }else if(phase==='P9HK'){
    const {analysisFixture}=await import('../../dist/tests/helpers/job-analysis.js');
    const f=await analysisFixture(db);
    const {page,nav}=await login('cost-analyst');
    await nav.getByRole('button',{name:'Cash forecast',exact:true}).click();
    await page.getByRole('tab',{name:'Job budget vs. actuals'}).click();
    await page.getByLabel('Job reporting cutoff').fill(f.day);
    await page.getByRole('button',{name:'Show job costs'}).click();
    await page.getByRole('row').filter({has:page.getByRole('rowheader').filter({hasText:f.job.name})}).getByRole('button',{name:'Trace job costs'}).click();
    const report=page.getByRole('region',{name:'Supporting job cost records'});
    await report.getByRole('heading',{name:'Uncommitted material allowances'}).waitFor();await report.getByText(/Ordered.*Remaining/).waitFor(); assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium compared an accepted material allowance with the retained purchase order.');
  }else if(phase==='P9HJ'){
    const {analysisFixture}=await import('../../dist/tests/helpers/job-analysis.js');
    const f=await analysisFixture(db);
    const {page,nav}=await login('cost-analyst');
    await nav.getByRole('button',{name:'Cash forecast',exact:true}).click();
    await page.getByRole('tab',{name:'Job budget vs. actuals'}).click();
    await page.getByLabel('Job reporting cutoff').fill(f.day);
    await page.getByRole('button',{name:'Show job costs'}).click();
    await page.getByRole('row').filter({has:page.getByRole('rowheader').filter({hasText:f.job.name})}).getByRole('button',{name:'Trace job costs'}).click();
    const report=page.getByRole('region',{name:'Supporting job cost records'});
    await report.getByText(/Approved internal budget change/).waitFor();await report.getByText('Recognized cost Awaiting supporting records').waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium traced an accepted budget change and preserved the missing actual cost.');
  }else if(phase==='P9HI'){
    const {serviceTicketFixture}=await import('../../dist/tests/helpers/service-ticket-fixture.js');const f=await serviceTicketFixture();try{
      const one=await login('saved-operator'),search=one.page.getByRole('textbox',{name:'Search jobs and customers'});
      await search.fill(f.job.number);await search.press('Enter');await one.page.getByRole('button',{name:'My business lists'}).click();
      await one.page.getByLabel('List name',{exact:true}).fill('Service calls');await one.page.getByRole('button',{name:'Save personal list'}).click();await one.page.getByText('Service calls',{exact:true}).waitFor();
      await one.context.close();await db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'jobs:read') WHERE issuer=$1 AND provider_subject=$2",[issuer.url,'workflow-review-saved-operator']);const two=await login('saved-operator',undefined,true);
      const field=two.page.getByRole('textbox',{name:'Search jobs and customers'});await field.fill(f.property.city);await field.press('Enter');
      await two.page.getByRole('button',{name:'My business lists'}).click();await two.page.getByText('Saved filters need review').waitFor();
      assert.equal(await two.page.getByRole('button',{name:'Restore Service calls'}).count(),0);
      await two.page.getByLabel('List category').selectOption('properties');await two.page.getByRole('button',{name:'Choose new filters for Service calls'}).click();
      await two.page.getByRole('button',{name:'Replace with current filters'}).click();await two.page.getByRole('button',{name:'Restore Service calls'}).click();
      await two.page.getByRole('region',{name:'Restored personal list'}).getByRole('button',{name:f.property.addressLine1}).waitFor();assert.deepEqual(errors,[]);
      console.log(phase+' signed-in Chromium recovered a saved list after job access was removed and showed only the newly chosen permitted properties.');
    }finally{await f.close();}
  }else if(phase==='P9HH'){
    const {serviceTicketFixture}=await import('../../dist/tests/helpers/service-ticket-fixture.js');const f=await serviceTicketFixture();try{
      const one=await login('saved-operator'),search=one.page.getByRole('textbox',{name:'Search jobs and customers'});
      await search.fill(f.job.number);await search.press('Enter');await one.page.getByRole('button',{name:'My business lists'}).click();
      await one.page.getByLabel('List name',{exact:true}).fill('Service calls');await one.page.getByRole('button',{name:'Save personal list'}).click();await one.page.getByText('Service calls',{exact:true}).waitFor();
      await one.page.getByRole('button',{name:'Edit Service calls'}).click();await one.page.getByRole('button',{name:'Remove this list'}).click();await one.page.getByRole('button',{name:'Confirm list removal'}).click();
      await one.page.getByRole('button',{name:'Restore Service calls'}).waitFor({state:'detached'});await one.page.getByRole('region',{name:'Jobs results'}).getByRole('button',{name:'Open job'}).click();
      await one.page.getByRole('heading',{name:'Job details',exact:true}).waitFor();assert.deepEqual(errors,[]);
      console.log(phase+' signed-in Chromium removed a personal list and reopened its original job from workspace search.');
    }finally{await f.close();}
  }else if(phase==='P9HG'){
    const {serviceTicketFixture}=await import('../../dist/tests/helpers/service-ticket-fixture.js');const f=await serviceTicketFixture();try{
      const one=await login('saved-operator'),search=one.page.getByRole('textbox',{name:'Search jobs and customers'});
      await search.fill(f.job.number);await search.press('Enter');await one.page.getByRole('button',{name:'My business lists'}).click();
      await one.page.getByLabel('List name',{exact:true}).fill('Service calls');await one.page.getByRole('button',{name:'Save personal list'}).click();await one.page.getByText('Service calls',{exact:true}).waitFor();
      await one.page.getByRole('button',{name:'Edit Service calls'}).click();await one.page.getByLabel('Updated list name').fill('Service visits');
      await one.page.getByRole('button',{name:'Save list name'}).click();await one.page.getByRole('button',{name:'Restore Service visits'}).click();
      await one.page.getByRole('region',{name:'Restored personal list'}).getByRole('button',{name:f.job.name}).waitFor();assert.deepEqual(errors,[]);
      console.log(phase+' signed-in Chromium renamed a personal list and verified that its saved job filter still returned the original job.');
    }finally{await f.close();}
  }else if(phase==='P9HF'){
    const {serviceTicketFixture}=await import('../../dist/tests/helpers/service-ticket-fixture.js');const f=await serviceTicketFixture();try{
      const one=await login('saved-operator'),search=one.page.getByRole('textbox',{name:'Search jobs and customers'});
      await search.fill(f.job.number);await search.press('Enter');await one.page.getByRole('button',{name:'My business lists'}).click();
      await one.page.getByLabel('List name',{exact:true}).fill('Service calls');await one.page.getByRole('button',{name:'Save personal list'}).click();await one.page.getByText('Service calls',{exact:true}).waitFor();await one.context.close();
      const two=await login('saved-operator',undefined,true);const field=two.page.getByRole('textbox',{name:'Search jobs and customers'});await field.fill('unrelated');await field.press('Enter');
      await two.page.getByRole('button',{name:'My business lists'}).click();await two.page.getByRole('button',{name:'Restore Service calls'}).click();
      await two.page.getByRole('region',{name:'Restored personal list'}).getByRole('button',{name:f.job.name}).waitFor();assert.deepEqual(errors,[]);
      console.log(phase+' signed-in Chromium opened a fresh session and restored the personal list against the current permitted job records.');
    }finally{await f.close();}
  }else if(phase==='P9HE'){
    const {page}=await login('personal-list');const search=page.getByRole('textbox',{name:'Search jobs and customers'});await search.fill('North ridge');await search.press('Enter');
    await page.getByRole('button',{name:'My business lists'}).click();await page.getByLabel('List name',{exact:true}).fill('North ridge jobs');
    await page.getByRole('button',{name:'Save personal list'}).click();await page.getByText('North ridge jobs',{exact:true}).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium saved a named personal jobs list and verified the saved name in its owner’s list register.');
  }else if(phase==='P9HD'){
    const {billingFixture}=await import('../../dist/tests/helpers/billing-fixture.js');const f=await billingFixture(db);
    const {page}=await login('business-contracts');const field=page.getByRole('textbox',{name:'Search jobs and customers'});await field.fill(f.execution.providerReference);await field.press('Enter');
    const group=page.getByRole('region',{name:"Contract references results"});await group.getByRole('button',{name:"Open retained contract"}).first().click();const detail=page.getByRole('region',{name:'Opened search record'});
    await detail.getByText('Practice signature',{exact:true}).waitFor();await detail.getByText(f.job.number,{exact:true}).waitFor();await detail.getByText('Payment terms',{exact:true}).waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium reopened the retained terms by the signing reference after job conversion and identified the practice signature.');
  }else if(phase==='P9HC'){
    const {billingFixture}=await import('../../dist/tests/helpers/billing-fixture.js');const f=await billingFixture(db);
    const {page}=await login('business-estimates');const field=page.getByRole('textbox',{name:'Search jobs and customers'});await field.fill(f.job.number);await field.press('Enter');
    const group=page.getByRole('region',{name:"Approved estimates results"});await group.getByRole('button',{name:"Open approved estimate"}).first().click();const detail=page.getByRole('region',{name:'Opened search record'});
    await detail.getByText('Approved edition',{exact:true}).waitFor();await detail.getByText(f.job.number,{exact:true}).waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium found the approved estimate from the job number and displayed its approved edition and original or alternative designation.');
  }else if(phase==='P9HB'){
    const {invoiceHistoryFixture}=await import('../../dist/tests/helpers/invoice-collection-history.js');await invoiceHistoryFixture(db);
    const {page}=await login('business-invoices');const field=page.getByRole('textbox',{name:'Search jobs and customers'});await field.fill('INV-HISTORY-02');await field.press('Enter');
    const group=page.getByRole('region',{name:"Accepted invoices results"});await group.getByRole('button',{name:"Open matching invoice"}).first().click();const detail=page.getByRole('region',{name:'Opened search record'});
    await detail.getByRole('heading',{name:'INV-HISTORY-02'}).waitFor();await detail.getByText('126.00',{exact:true}).waitFor();assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium reopened the exact accepted invoice by its public number and verified the retained invoice total.');
  }else if(phase==='P9HA'){
    const {duplicateSupplierReferences}=await import('../../dist/tests/helpers/supplier-reference.js');const {f}=await duplicateSupplierReferences(db);
    const {purchaseOrderNumbers}=await import('../../dist/src/purchasing/po-numbers.js'),{withScope}=await import('../../dist/src/db/scope.js');
    const number=await withScope(db.pool,f.ctx,async c=>(await purchaseOrderNumbers(c,[f.prepared.id])).get(f.prepared.id));
    const {page}=await login('global-po');const search=page.getByRole('textbox',{name:'Search jobs and customers'});await search.fill(number);await search.press('Enter');
    await page.getByRole('button',{name:'Open issued purchase order'}).click();const detail=page.getByRole('region',{name:'Opened search record'});
    await detail.getByRole('heading',{name:number}).waitFor();await detail.getByText('acknowledged',{exact:true}).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium searched the assigned purchase order number and reopened its exact acknowledged edition.');
  }else if(phase==='P9GZ'){
    const {serviceTicketFixture}=await import('../../dist/tests/helpers/service-ticket-fixture.js');const f=await serviceTicketFixture();try{
      const {page}=await login('property-search');const search=page.getByRole('textbox',{name:'Search jobs and customers'});await search.fill(f.property.addressLine1);await search.press('Enter');
      await page.getByRole('button',{name:'Open property'}).click();const detail=page.getByRole('region',{name:'Opened search record'});
      await detail.getByRole('heading',{name:f.property.addressLine1}).waitFor();await detail.getByText(f.property.postalCode,{exact:true}).waitFor();assert.deepEqual(errors,[]);
      console.log(phase+' signed-in Chromium searched the street address and opened the matching property with its city and postal code.');
    }finally{await f.close();}
  }else if(phase==='P9GY'){
    const {scenario}=await import('../../dist/tests/helpers/section-recurring.js');const f=await scenario();try{
      const {page,nav}=await login('section-review');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
      await page.getByRole('button',{name:'Open job',exact:true}).click();await page.locator('summary').filter({hasText:'Roof sections'}).click();
      await page.getByRole('button',{name:'Open roof section'}).click();

      await page.getByLabel('Section report',{exact:true}).selectOption('recurring');await page.getByLabel('Section review date').fill('2025-12-01');await page.getByRole('button',{name:'Review section activity'}).click();const view=page.getByRole('region',{name:'Section activity report'});
      await view.getByText('Booked visit · Drain service',{exact:true}).waitFor();assert.equal(await view.getByText('Missing booking · Drain service',{exact:true}).count(),2);
      assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium reconciled three recurring inspection obligations to one booked visit and two missing calendar entries.');
    }finally{await f.close();}
  }else if(phase==='P9GX'){
    const {scenario}=await import('../../dist/tests/helpers/section-firstvisit.js');const f=await scenario();try{
      const {page,nav}=await login('section-review');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
      await page.getByRole('button',{name:'Open job',exact:true}).click();await page.locator('summary').filter({hasText:'Roof sections'}).click();
      await page.getByRole('button',{name:'Open roof section'}).click();

      await page.getByLabel('Section report',{exact:true}).selectOption('firstvisit');await page.getByLabel('Section review date').fill('2025-12-01');await page.getByRole('button',{name:'Review section activity'}).click();const view=page.getByRole('region',{name:'Section activity report'});
      await view.getByText('1 of 2 first visits resolved',{exact:true}).waitFor();await view.getByText(/30-day callback window/).waitFor();
      assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium verified one first-visit resolution among two mature visits after a thirty-day callback observation window.');
    }finally{await f.close();}
  }else if(phase==='P9GW'){
    const {scenario}=await import('../../dist/tests/helpers/section-uncoveredquotes.js');const f=await scenario();try{
      const {page,nav}=await login('section-review');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
      await page.getByRole('button',{name:'Open job',exact:true}).click();await page.locator('summary').filter({hasText:'Roof sections'}).click();
      await page.getByRole('button',{name:'Open roof section'}).click();

      await page.getByLabel('Section report',{exact:true}).selectOption('uncoveredquotes');await page.getByLabel('Section review date').fill('2025-12-01');await page.getByRole('button',{name:'Review section activity'}).click();const view=page.getByRole('region',{name:'Section activity report'});
      await view.getByText('SRV-019 · Accepted · Coverage Denied',{exact:true}).waitFor();await view.getByText(/Provider decision 70.*Signed service quote 019/).waitFor();
      assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium traced the accepted service quote back to the original denial and retained customer signature reference.');
    }finally{await f.close();}
  }else if(phase==='P9GV'){
    const {scenario}=await import('../../dist/tests/helpers/section-renewalcalls.js');const f=await scenario();try{
      const {page,nav}=await login('section-review');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
      await page.getByRole('button',{name:'Open job',exact:true}).click();await page.locator('summary').filter({hasText:'Roof sections'}).click();
      await page.getByRole('button',{name:'Open roof section'}).click();

      await page.getByLabel('Section report',{exact:true}).selectOption('renewalcalls');await page.getByLabel('Section review date').fill('2025-12-01');await page.getByRole('button',{name:'Review section activity'}).click();const view=page.getByRole('region',{name:'Section activity report'});
      await view.getByText('Call after facilities budget meeting',{exact:true}).waitFor();await view.getByText('2025-12-03',{exact:true}).waitFor();
      assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium verified the assigned renewal owner, next call date and reason for follow-up.');
    }finally{await f.close();}
  }else if(phase==='P9GU'){
    const {scenario}=await import('../../dist/tests/helpers/section-conversations.js');const f=await scenario();try{
      const {page,nav}=await login('section-review');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
      await page.getByRole('button',{name:'Open job',exact:true}).click();await page.locator('summary').filter({hasText:'Roof sections'}).click();
      await page.getByRole('button',{name:'Open roof section'}).click();

      await page.getByLabel('Section report',{exact:true}).selectOption('conversations');await page.getByLabel('Section review date').fill('2025-12-01');await page.getByRole('button',{name:'Review section activity'}).click();const view=page.getByRole('region',{name:'Section activity report'});
      await view.getByText('Facilities lead · Customer reviewing the maintenance scope',{exact:true}).waitFor();
      assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium verified the recorded conversation while the agreement still awaited a renewal decision.');
    }finally{await f.close();}
  }else if(phase==='P9GT'){
    const {scenario}=await import('../../dist/tests/helpers/section-expirations.js');const f=await scenario();try{
      const {page,nav}=await login('section-review');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
      await page.getByRole('button',{name:'Open job',exact:true}).click();await page.locator('summary').filter({hasText:'Roof sections'}).click();
      await page.getByRole('button',{name:'Open roof section'}).click();

      await page.getByLabel('Section report',{exact:true}).selectOption('expirations');await page.getByLabel('Section review date').fill('2025-12-01');await page.getByRole('button',{name:'Review section activity'}).click();const view=page.getByRole('region',{name:'Section activity report'});
      await view.getByText('Service coordinator · TEST-SA-14',{exact:true}).waitFor();await view.getByText('2025-12-31',{exact:true}).waitFor();
      assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium verified the owner and expiration date for the open section agreement.');
    }finally{await f.close();}
  }else if(phase==='P9GS'){
    const {scenario}=await import('../../dist/tests/helpers/section-inspectionvisits.js');const f=await scenario();try{
      const {page,nav}=await login('section-review');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
      await page.getByRole('button',{name:'Open job',exact:true}).click();await page.locator('summary').filter({hasText:'Roof sections'}).click();
      await page.getByRole('button',{name:'Open roof section'}).click();

      await page.getByLabel('Section report',{exact:true}).selectOption('inspectionvisits');await page.getByLabel('Section review date').fill('2025-12-01');await page.getByRole('button',{name:'Review section activity'}).click();const view=page.getByRole('region',{name:'Section activity report'});
      await view.getByText('TEST-W17 · Photograph drain and flashing',{exact:true}).waitFor();await view.getByText(/Return service.*Jordan.*Warranty appendix C/i).waitFor();
      assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium verified the service visit carried the reviewed warranty reference, required photos and named inspection lead.');
    }finally{await f.close();}
  }else if(phase==='P9GR'){
    const {scenario}=await import('../../dist/tests/helpers/section-inspections.js');const f=await scenario();try{
      const {page,nav}=await login('section-review');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
      await page.getByRole('button',{name:'Open job',exact:true}).click();await page.locator('summary').filter({hasText:'Roof sections'}).click();
      await page.getByRole('button',{name:'Open roof section'}).click();

      await page.getByLabel('Section report',{exact:true}).selectOption('inspections');await page.getByLabel('Section review date').fill('2025-12-01');await page.getByRole('button',{name:'Review section activity'}).click();const view=page.getByRole('region',{name:'Section activity report'});
      await view.getByText('Inspection due · TEST-W17',{exact:true}).waitFor();await view.getByText('2025-10-31',{exact:true}).waitFor();
      assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium verified the due date calculated from the retained warranty and its sixty-day inspection interval.');
    }finally{await f.close();}
  }else if(phase==='P9GQ'){
    const {scenario}=await import('../../dist/tests/helpers/section-classification.js');const f=await scenario();try{
      const {page,nav}=await login('section-review');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
      await page.getByRole('button',{name:'Open job',exact:true}).click();await page.locator('summary').filter({hasText:'Roof sections'}).click();
      await page.getByRole('button',{name:'Open roof section'}).click();

      await page.getByLabel('Section report',{exact:true}).selectOption('classification');await page.getByLabel('Section review date').fill('2025-12-01');await page.getByRole('button',{name:'Review section activity'}).click();const view=page.getByRole('region',{name:'Section activity report'});
      await view.getByText('Signed service authorization 41',{exact:true}).waitFor();await view.getByText('Supervisor linked the recurring dormer leak',{exact:true}).waitFor();
      assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium verified separate callback and paid-service decisions and their supporting authorizations.');
    }finally{await f.close();}
  }else if(phase==='P9GP'){
    const {sectionWorkflow}=await import('../../dist/tests/helpers/operating-section.js');const f=await sectionWorkflow();try{
      const {page,nav}=await login('section-review');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
      await page.getByRole('button',{name:'Open job',exact:true}).click();await page.locator('summary').filter({hasText:'Roof sections'}).click();
      await page.getByRole('button',{name:'Open roof section'}).click();
      await page.getByRole('button',{name:'Review section activity'}).click();const view=page.getByRole('region',{name:'Section activity report'});
      await view.getByText('Dispatch notes connect the leak visits',{exact:true}).waitFor();
      await view.getByText(/Return service.*follows.*rear dormer/i).waitFor();assert.deepEqual(errors,[]);
      console.log(phase+' signed-in Chromium traced a repeated roof leak to the earlier service ticket and its dispatch evidence.');
    }finally{await f.close();}
  }else if(phase==='P9GO'){
    const {overdueFixture}=await import('../../dist/tests/helpers/overdue-installments.js');const f=await overdueFixture();try{
      const {page,nav}=await login('weekly-collections');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
      await page.getByRole('button',{name:'Collection follow-up queue',exact:true}).click();
      await page.getByRole('button',{name:'Review collection week'}).click();const report=page.getByRole('region',{name:'Weekly collection activity'});
      await report.getByText('Closing promises $30.00 · 1 open',{exact:true}).waitFor();await report.getByText('Disputes · 1 opened or reopened · 0 closed · 1 still open',{exact:true}).waitFor();
      assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium reconciled $60 of new promises and $30 of applied receipts to $30 still outstanding, alongside one open dispute.');
    }finally{await f.close();}
  }else if(phase==='P9GN'){
    const {invoiceHistoryFixture}=await import('../../dist/tests/helpers/invoice-collection-history.js');
    const data=await invoiceHistoryFixture(db);const {holdInvoice}=await import('../../dist/tests/helpers/hold-invoice.js');await holdInvoice(db.pool,data);const {page,nav}=await login('invoice-promise');
    await nav.getByRole('button',{name:'Customer billing',exact:true}).click();
    await page.locator('article').filter({hasText:'INV-HISTORY-01'}).getByRole('button',{name:'Open billing record'}).click();

    await page.getByRole('button',{name:'Email',exact:true}).click();await page.getByLabel('Email template').selectOption('final-approved-invoice');
    await page.getByText('Routine collection reminder on hold.',{exact:true}).waitFor();await page.getByText('Measurement under review · Next review '+data.f.day,{exact:true}).waitFor();
    assert.ok(await page.getByRole('button',{name:'Open in email app'}).isDisabled());
    await page.getByLabel('Email template').selectOption('supplement-submitted');assert.ok(await page.getByRole('button',{name:'Open in email app'}).isEnabled());assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium held the routine invoice reminder, displayed the dispute reason and next review, and kept supplement updates available.');
  }else if(phase==='P9GM'){
    const {invoiceHistoryFixture}=await import('../../dist/tests/helpers/invoice-collection-history.js');
    const data=await invoiceHistoryFixture(db);const {secondEmailJob}=await import('../../dist/tests/helpers/second-email-job.js');const other=await secondEmailJob(db,data);const {page,nav}=await login('invoice-promise');
    await nav.getByRole('button',{name:'Customer billing',exact:true}).click();
    await page.locator('article').filter({hasText:'INV-HISTORY-01'}).getByRole('button',{name:'Open billing record'}).click();
    await page.getByRole('button',{name:'Email',exact:true}).click();await page.getByLabel('Email template').selectOption('supplement-possible');
    await page.getByRole('button',{name:'Edit my template'}).click();await page.getByLabel('Template subject').fill('Follow-up for {{job}}');
    await page.getByLabel('Template message').fill('Hello {{customer}}, following up on {{invoice}}.');await page.getByRole('button',{name:'Save my wording'}).click();
    await page.getByRole('button',{name:'Compare saved wording on another job'}).click();await page.getByLabel('Comparison job').selectOption(other.job.id);
    const second=page.getByRole('region',{name:'Second job email preview'});await second.getByText('Hello Casey Preview, following up on your invoice.',{exact:true}).waitFor();
    await second.getByText('Follow-up for South Ridge repair',{exact:true}).waitFor();
    assert.match(await page.getByRole('region',{name:'Email draft'}).locator('textarea').inputValue(),/INV-HISTORY-01/);assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium saved personal wording, previewed it for another customer and job, and kept the original invoice draft separate.');
  }else if(phase==='P9GL'){
    const {invoiceHistoryFixture}=await import('../../dist/tests/helpers/invoice-collection-history.js');
    const data=await invoiceHistoryFixture(db),{page,nav}=await login('invoice-promise');
    await nav.getByRole('button',{name:'Customer billing',exact:true}).click();
    await page.locator('article').filter({hasText:'INV-HISTORY-01'}).getByRole('button',{name:'Open billing record'}).click();
    await page.getByRole('button',{name:'Email',exact:true}).click();await page.getByLabel('Email template').selectOption('final-approved-invoice');
    await page.getByText('Check invoice before emailing').click();
    await page.getByText('Invoice total · $126.00',{exact:true}).waitFor();await page.getByText('Enter a recipient before opening your email app.').waitFor();
    assert.match(await page.getByLabel('Subject',{exact:true}).inputValue(),/^Invoice follow-up INV-HISTORY-01$/);
    assert.doesNotMatch(await page.getByRole('region',{name:'Email draft'}).locator('textarea').inputValue(),/final approved|126\.00/i);assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium checked the source invoice total and missing recipient while keeping unverified final approval out of the email.');
  }else if(phase==='P9GK'){
    const {payerBalanceFixture}=await import('../../dist/tests/helpers/named-invoice-payers.js');const f=await payerBalanceFixture(db);
    const {page,nav}=await login('payer-responsibility');await nav.getByRole('button',{name:'Customer billing',exact:true}).click();
    await page.locator('article').filter({hasText:f.invoiceReference}).filter({has:page.getByRole('button',{name:'Open billing record'})}).first().getByRole('button',{name:'Open billing record'}).click();
    await page.getByRole('button',{name:'Open invoice collection history'}).click();await page.getByRole('button',{name:'Compare carrier and homeowner balances'}).click();
    await page.getByText('Synthetic carrier · $210.00 remaining',{exact:true}).waitFor();
    await page.getByText('Homeowner · $100.00 remaining',{exact:true}).waitFor();await page.getByText(f.applicationReference,{exact:true}).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium verified $210 of carrier responsibility after a $90 receipt, $100 outstanding from the homeowner, and the supporting application.');
  }else if(phase==='P9GJ'){
    const {overdueFixture}=await import('../../dist/tests/helpers/overdue-installments.js');const f=await overdueFixture();try{
      const {page,nav}=await login('overdue-installments');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
      await page.getByRole('button',{name:'Collection follow-up queue',exact:true}).click();
      await page.getByRole('button',{name:'Find overdue payment promises'}).click();
      await page.getByText('Partially settled · $20.00 applied of $50.00 promised · $30.00 remaining',{exact:true}).waitFor();
      assert.equal(await page.getByRole('article',{name:'Collection follow-up Fully paid installment'}).count(),0);
      assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium found the overdue $30 remainder and excluded a separately settled installment.');
    }finally{await f.close();}
  }else if(phase==='P9GI'){
    const {invoiceHistoryFixture}=await import('../../dist/tests/helpers/invoice-collection-history.js');
    const data=await invoiceHistoryFixture(db);const {nativePromise}=await import('../../dist/tests/helpers/native-invoice-promise.js');await nativePromise(db.pool,data);const {page,nav}=await login('invoice-promise');
    await nav.getByRole('button',{name:'Customer billing',exact:true}).click();
    await page.locator('article').filter({hasText:'INV-HISTORY-01'}).getByRole('button',{name:'Open billing record'}).click();
    await page.getByRole('button',{name:'Open invoice collection history'}).click();
    await page.getByRole('button',{name:'Review invoice promise terms'}).click();
    await page.getByRole('button',{name:'Revise payment promise'}).click();
    await page.getByLabel('Revised promise amount').fill('35.00');await page.getByLabel('Renegotiation date').fill(data.f.day);
    await page.getByLabel('Revised promise source reference').fill('Customer call two');await page.getByLabel('Renegotiation reason').fill('Customer changed the first installment.');
    await page.getByRole('button',{name:'Save revised promise'}).click();
    await page.getByText('Original $40.00 · Current $35.00',{exact:true}).waitFor();
    await page.getByText('Customer changed the first installment.',{exact:true}).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium revised a $40 invoice promise to $35 and displayed the original commitment and renegotiation reason.');
  }else if(phase==='P9GH'){
    const {invoiceHistoryFixture}=await import('../../dist/tests/helpers/invoice-collection-history.js');
    const data=await invoiceHistoryFixture(db),{page,nav}=await login('invoice-promise');
    await nav.getByRole('button',{name:'Customer billing',exact:true}).click();
    await page.locator('article').filter({hasText:'INV-HISTORY-01'}).getByRole('button',{name:'Open billing record'}).click();
    await page.getByRole('button',{name:'Open invoice collection history'}).click();
    await page.getByRole('button',{name:'Review invoice payers for a promise'}).click();
    await page.getByRole('button',{name:'Record promise for Homeowner'}).click();
    await page.getByLabel('Promised by').fill('Morgan');await page.getByLabel('Promise amount').fill('40.00');
    await page.getByLabel('Promise date',{exact:true}).fill(data.f.day);await page.getByLabel('Expected payment date').fill(data.f.day);
    await page.getByLabel('Promise source reference').fill('Confirmed with customer by phone');await page.getByRole('button',{name:'Save payment promise'}).click();
    await page.getByText('promise · record',{exact:true}).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium saved a $40 customer promise from the verified invoice and reopened the collection history.');
  }else if(phase==='P9GG'){
    const {installmentFixture}=await import('../../dist/tests/helpers/collection-installment-workflow.js');
    const f=await installmentFixture();try{
      const {page,nav}=await login('installments');await nav.getByRole('button',{name:'Jobs',exact:true}).click();
      await page.getByRole('button',{name:'Collection follow-up queue',exact:true}).click();
      await page.getByRole('button',{name:'Open installment balance'}).click();
      await page.getByRole('region',{name:'Installment balance'}).getByText('Agreed $50.00 · Applied to installment $20.00 · Still due $30.00',{exact:true}).waitFor();
      assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium opened the selected installment and showed $30 due after $20 was applied to a $50 promise.');
    }finally{await f.close();}
  }else if(phase==='P9GF'){
    const {invoiceHistoryFixture}=await import('../../dist/tests/helpers/invoice-collection-history.js');await invoiceHistoryFixture(db);
    const {page,nav}=await login('invoice-history');await nav.getByRole('button',{name:'Customer billing',exact:true}).click();
    const first=page.locator('article').filter({hasText:'INV-HISTORY-01'});await first.getByRole('button',{name:'Open billing record'}).click();
    await page.getByRole('button',{name:'Open invoice collection history'}).click();
    const history=page.getByRole('region',{name:'Invoice collection history'});await history.getByRole('heading',{name:'Collections for INV-HISTORY-01'}).waitFor();
    await history.getByText('payer · verify',{exact:true}).waitFor();assert.equal(await history.getByRole('listitem').count(),2);assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium opened collection history for the selected unpaid invoice and displayed only its two payer events.');
  }else if(phase==='P9GE'){
    const {installedFieldReports}=await import('../../dist/tests/helpers/installed-field-reports.js');const {correct}=await installedFieldReports(db);await correct();
    const {page,nav}=await login('installed-trace');await nav.getByRole('button',{name:'Field records',exact:true}).click();
    await page.locator('article').filter({hasText:'Second installation'}).getByRole('button',{name:'Open daily field record'}).click();
    await page.getByRole('button',{name:'Trace installed job quantities'}).click();
    const region=page.getByRole('region',{name:'Installed field quantities'});await region.getByText('1 accepted observations have no work classification.').waitFor();
    assert.equal(await region.getByRole('table').getByRole('cell',{name:'3.5',exact:true}).count(),1);
    await region.getByRole('button',{name:/First installation corrected/}).click();await page.getByRole('heading',{name:'First installation corrected'}).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium traced 3.5 installed squares across two accepted daily records and counted the corrected installation only once.');
  }else if(phase==='P9GD'){
    const {nightCrew}=await import('../../dist/tests/helpers/night-crew.js');await nightCrew(db);
    const {page,nav}=await login('plan-reliability');await nav.getByRole('button',{name:'Production',exact:true}).click();await page.getByText('Crew assignments by work date',{exact:true}).click();
    await page.getByLabel('Work date',{exact:true}).fill('2026-10-19');await page.getByRole('button',{name:'Review seven-day crew reliability'}).click();
    const report=page.getByRole('region',{name:'Crew reliability'});await report.getByText('0% attended · 0 attended / 1 eligible').waitFor();assert.equal(await report.getByRole('row',{name:'No attendance reported 1'}).count(),1);
    await page.getByLabel('Work date',{exact:true}).fill('2026-10-26');await page.getByRole('button',{name:'Review seven-day crew reliability'}).click();await report.getByText('No elapsed eligible visits · 0 attended / 0 eligible').waitFor();
    assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium distinguished a zero attendance rate from a week with no eligible visits and displayed the denominator.');
  }else if(phase==='P9GC'){
    const {nightCrew}=await import('../../dist/tests/helpers/night-crew.js');await nightCrew(db);
    const {page,nav}=await login('missed-visit');await nav.getByRole('button',{name:'Production',exact:true}).click();await page.getByText('Crew assignments by work date',{exact:true}).click();
    await page.getByLabel('Work date',{exact:true}).fill('2026-10-20');await page.getByRole('button',{name:'Show crew assignments'}).click();
    await page.getByRole('button',{name:'Record missed visit'}).click();await page.getByLabel('Missed visit reason').selectOption('access');await page.getByLabel('Visit explanation').fill('Access gate locked');
    await page.getByRole('button',{name:'Save visit outcome'}).click();await page.getByText('Missed visit · access · Access gate locked').waitFor();
    await page.getByRole('button',{name:'Withdraw missed visit'}).click();await page.getByLabel('Visit explanation').fill('Corrected by site lead');await page.getByRole('button',{name:'Save visit outcome'}).click();
    await page.getByRole('button',{name:'Record missed visit'}).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium recorded an access-related missed visit and withdrew it while retaining the reviewed history.');
  }else if(phase==='P9GB'){
    const {fieldFixture}=await import('../../dist/tests/helpers/field-fixture.js');const f=await fieldFixture(db);
    const previous=(await f.createField({...f.fieldData,blockers:f.fieldData.blockers.map(b=>({...b,responsibleParty:'Crew supervisor'}))})).result.record;await f.acceptField(previous.id);
    const next=new Date(Date.parse(f.fieldData.fieldDate)+86400000).toISOString().slice(0,10);
    const {page,nav}=await login('carried-blocker');await nav.getByRole('button',{name:'Field records',exact:true}).click();
    await page.getByRole('button',{name:'New daily field record'}).click();await page.getByLabel('Approved field work package').selectOption(f.planVersion.id);
    await page.getByLabel('Actual field date').fill(next);await page.getByRole('button',{name:'Review earlier site blockers'}).click();
    const region=page.getByRole('region',{name:'Earlier site blockers'});await region.getByText(f.fieldData.fieldDate+' · access · Crew supervisor').waitFor();
    page.once('dialog',d=>d.accept());await region.getByRole('button',{name:'Open source field report'}).click();
    await page.getByRole('heading',{name:f.fieldData.title}).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium traced an open prior-day access blocker to its responsible supervisor and accepted source report.');
  }else if(phase==='P9GA'){
    const {fieldFixture}=await import('../../dist/tests/helpers/field-fixture.js'),{fieldCommand}=await import('../../dist/src/field/service.js');
    const f=await fieldFixture(db),draft=(await f.createField()).result.record,{page,nav}=await login('field-conflict');
    await nav.getByRole('button',{name:'Field records',exact:true}).click();await page.getByRole('button',{name:'Open daily field record'}).click();
    await page.getByRole('button',{name:'Edit daily field draft'}).click();await page.getByLabel('Daily record title',{exact:true}).fill('My updated title');
    await fieldCommand(db.pool,f.writer,'update',{data:{...draft.data,title:'Teammate updated title',weather:'Teammate confirmed rain'}},'second-editor',draft.id,draft.revision);
    await page.getByRole('button',{name:'Save daily field draft'}).click();const conflict=page.getByRole('region',{name:'Field draft conflict'});
    await conflict.getByText('Teammate updated title',{exact:true}).waitFor();await conflict.getByText('My updated title',{exact:true}).waitFor();
    await conflict.getByRole('radio',{name:/My unsaved entry/}).check();await conflict.getByRole('button',{name:'Use reviewed changes in draft'}).click();
    assert.equal((await f.getField(draft.id)).revision,2);await page.getByRole('button',{name:'Save daily field draft'}).click();
    await page.getByRole('heading',{name:'My updated title'}).waitFor();const saved=await f.getField(draft.id);
    assert.equal(saved.data.weather,'Teammate confirmed rain');assert.equal(saved.revision,3);assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium compared competing titles, kept the chosen title and preserved the teammate’s separate weather edit in the next revision.');
  }else if(phase==='P9FZ'){
    const {fieldFixture}=await import('../../dist/tests/helpers/field-fixture.js');const f=await fieldFixture(db),draft=(await f.createField()).result.record;
    const {page,nav}=await login('reconnect-field');await nav.getByRole('button',{name:'Field records',exact:true}).click();
    await page.getByRole('button',{name:'Open daily field record'}).click();await page.getByRole('button',{name:'Edit daily field draft'}).click();
    await page.getByLabel('Daily record title',{exact:true}).fill('Recovered roof report');
    const keys=[];await page.route('**/v1/field/'+draft.id,async route=>{
      if(route.request().method()!=='PATCH')return route.continue();
      keys.push(route.request().headers()['idempotency-key']);
      if(keys.length===1){const saved=await route.fetch();assert.equal(saved.status(),200);await saved.dispose();return route.abort('failed');}
      return route.continue();
    });
    await page.getByRole('button',{name:'Save daily field draft'}).click();await page.getByText(/Your draft is waiting for confirmation/).waitFor();
    assert.equal(await page.getByLabel('Daily record title',{exact:true}).inputValue(),'Recovered roof report');
    await page.evaluate(()=>window.dispatchEvent(new Event('online')));
    await page.getByRole('heading',{name:'Recovered roof report'}).waitFor();assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);
    assert.equal((await f.getField(draft.id)).revision,2);assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium recovered from a lost save response by retrying the original request on reconnect and verified only one new revision.');
  }else if(phase==='P9FY'){
    const {fieldFixture}=await import('../../dist/tests/helpers/field-fixture.js');const f=await fieldFixture(db),draft=(await f.createField()).result.record;
    const {page,nav}=await login('field-save-status');await nav.getByRole('button',{name:'Field records',exact:true}).click();
    await page.getByRole('button',{name:'Open daily field record'}).click();await page.getByRole('button',{name:'Edit daily field draft'}).click();
    await page.getByText('Saved to RoofUs',{exact:true}).waitFor();const time=page.locator('time[datetime]').first();
    assert.equal(await time.getAttribute('datetime'),draft.updatedAt);
    await page.getByLabel('Daily record title',{exact:true}).fill('Updated crew note');await page.getByText('Unsaved field changes',{exact:true}).waitFor();
    assert.equal(await time.getAttribute('datetime'),draft.updatedAt);
    await page.getByRole('button',{name:'Save daily field draft'}).click();await page.getByRole('heading',{name:'Updated crew note'}).waitFor();
    const updated=await f.getField(draft.id);assert.equal(updated.revision,2);assert.equal(await page.locator('time[datetime]').first().getAttribute('datetime'),updated.updatedAt);
    await nav.getByRole('button',{name:'Jobs',exact:true}).click();await page.locator('article').filter({hasText:f.job.number}).getByRole('button',{name:'Open job',exact:true}).click();
    await page.getByRole('heading',{name:'Job details',exact:true}).waitFor();await page.getByText('Roof sections',{exact:true}).waitFor();
    assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium kept the last confirmed timestamp unchanged while editing and verified the saved revision against the server.');
  }else if(phase==='P9FX'){
    const {fieldFixture}=await import('../../dist/tests/helpers/field-fixture.js');const f=await fieldFixture(db);
    const {page,nav}=await login('resume-daily');
    const draft=await f.createField({...f.fieldData,fieldDate:'2026-10-20',actualIntervals:[]},'crew-draft');
    await nav.getByRole('button',{name:'Production',exact:true}).click();await page.getByText('Crew assignments by work date',{exact:true}).click();
    await page.getByLabel('Work date',{exact:true}).fill('2026-10-20');await page.getByRole('button',{name:'Show crew assignments'}).click();
    await page.getByRole('button',{name:'Resume daily report'}).click();await page.getByRole('heading',{name:'Edit daily field draft'}).waitFor();
    assert.equal(await page.getByLabel('Actual field date').inputValue(),'2026-10-20');assert.equal((await (await import('../../dist/src/field/service.js')).fieldRead(db.pool,f.writer,'list')).records.length,1);
    assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium resumed the previously saved crew draft directly from the schedule without creating a second daily record.');
  }else if(phase==='P9FW'){
    const {nightCrew}=await import('../../dist/tests/helpers/night-crew.js');
    const {f}=await nightCrew(db),{page,nav}=await login('crew-field-handoff');
    await nav.getByRole('button',{name:'Production',exact:true}).click();await page.getByText('Crew assignments by work date',{exact:true}).click();
    await page.getByLabel('Work date',{exact:true}).fill('2026-10-20');await page.getByRole('button',{name:'Show crew assignments'}).click();
    await page.getByRole('button',{name:'Start daily report · Shingle installation'}).click();
    await page.getByRole('heading',{name:'New daily field record'}).waitFor();
    assert.equal(await page.getByLabel('Actual field date').inputValue(),'2026-10-20');assert.equal(await page.getByLabel('Actual field date').isDisabled(),true);
    assert.equal(await page.getByLabel('Work observation 1 package').inputValue(),'roof');assert.equal(await page.getByLabel('Approved field work package').isDisabled(),true);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();assert.equal((await (await import('../../dist/src/field/service.js')).fieldRead(db.pool,f.writer,'list')).records.length,0);
    assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium opened the exact crew package and work date in the daily report and canceled without creating a record.');
  }else if(phase==='P9FV'){
    const {nightCrew}=await import('../../dist/tests/helpers/night-crew.js');
    const {f}=await nightCrew(db),{page,nav}=await login('night-crew');
    await nav.getByRole('button',{name:'Production',exact:true}).click();await page.getByText('Crew assignments by work date',{exact:true}).click();
    const day=page.getByLabel('Work date',{exact:true});await day.fill('2026-10-20');await page.getByRole('button',{name:'Show crew assignments'}).click();
    await page.getByText(f.crewData.name+' · '+f.job.number,{exact:true}).waitFor();await page.getByText(/10:00:00 PM.*2:00:00 AM/).waitFor();
    await day.fill('2026-10-22');await page.getByRole('button',{name:'Show crew assignments'}).click();await page.getByText('No approved crew assignments for this work date.').waitFor();
    assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium placed the Texas overnight crew on its local operating date and excluded the neighboring day.');
  }else if(phase==='P9FU'){
    const {dispatchedReturn}=await import('../../dist/tests/helpers/dispatched-return.js');
    const f=await dispatchedReturn(db,true),{page,nav}=await login('material-return-trace');
    await nav.getByRole('button',{name:'Purchasing',exact:true}).click();await page.getByRole('button',{name:'Open purchase draft'}).click();
    await page.getByRole('button',{name:'Review order line balances'}).click();await page.getByText('Trace materials from PO to job',{exact:true}).click();
    await page.getByText(f.receipt.purchaseOrderNumber+' · issued edition 3 · job '+f.job.number,{exact:true}).waitFor();
    await page.getByText(/SLIP-1 .* accepted receipt v3/).waitFor();const row=page.getByRole('table',{name:'Material return trace'}).getByRole('row').last();
    assert.deepEqual(await row.locator('td').allTextContents(),['5','1','1','4']);assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium traced the PO, job and accepted packing slip and counted the supplier-confirmed return exactly once.');
  }else if(phase==='P9FT'){
    const {correctedBookingMaterial}=await import('../../dist/tests/helpers/corrected-booking-material.js');
    const {correct}=await correctedBookingMaterial(db),{page,nav}=await login('crew-material-coverage');
    await nav.getByRole('button',{name:'Purchasing',exact:true}).click();await page.getByRole('button',{name:'Open purchase draft'}).click();
    const check=page.getByRole('button',{name:'Check affected crew bookings'});await check.click();await page.getByText('No approved booking depends on a corrected shortage for this order.').waitFor();
    await correct();await check.click();await page.getByText(/4 squares required · 2 usable after correction · 4 at approval/).waitFor();
    assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium traced the corrected receipt to the affected crew booking and its two-unit material shortfall.');
  }else if(phase==='P9FS'){
    const {returnCreditFixture}=await import('../../dist/tests/helpers/return-credit-fixture.js');
    await returnCreditFixture(db);const {page,nav}=await login('return-credit-review');
    await nav.getByRole('button',{name:'Delivery resolution',exact:true}).click();await page.getByRole('button',{name:'Open delivery case'}).click();
    const panel=page.getByRole('region',{name:'Return credit matching'});
    await panel.getByRole('button',{name:'Find matching vendor credits'}).click();
    await panel.getByRole('button',{name:'Match this credit'}).click();await panel.getByText(/Matched credit CREDIT-PAYABLE-1/).waitFor();
    await panel.getByText('Credit already matched',{exact:false}).waitFor();assert.equal(await panel.getByRole('button',{name:'Match this credit'}).count(),0);
    assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium matched the exact accepted supplier credit to its acknowledged return and verified the credit was marked as used.');
  }else if(phase==='P9FR'){
    const {dispatchedReturn}=await import('../../dist/tests/helpers/dispatched-return.js');
    const f=await dispatchedReturn(db),{page,nav}=await login('supplier-returns');
    await nav.getByRole('button',{name:'Delivery resolution',exact:true}).click();
    await page.getByLabel('Case state').selectOption('awaiting_supplier_receipt');
    const row=page.locator('.protected-records article').filter({hasText:f.caseData.title});
    await row.getByText('Awaiting supplier receipt: 1 squares',{exact:true}).waitFor();
    await row.getByRole('button',{name:'Open delivery case'}).click();await page.getByRole('button',{name:'Back to delivery cases'}).click();
    await f.acknowledge();await page.getByRole('button',{name:'Refresh delivery cases'}).click();
    await page.getByLabel('Case state').selectOption('awaiting_supplier_receipt');await page.getByRole('heading',{name:'No matching delivery cases'}).waitFor();
    assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium opened the dispatched return and verified the accepted supplier receipt cleared its outstanding quantity.');
  }else if(phase==='P9FQ'){
    const {reviewedShortage}=await import('../../dist/tests/helpers/reviewed-shortage.js');
    await reviewedShortage(db);const {page,nav}=await login('split-balance');
    await nav.getByRole('button',{name:'Purchasing',exact:true}).click();await page.getByRole('button',{name:'Open purchase draft'}).click();
    await page.getByRole('button',{name:'Review order line balances'}).click();
    const row=page.getByRole('table',{name:'Material balance by issued line'}).getByRole('row').last();
    await row.getByText(/Confirmed short shipment/).waitFor();
    assert.deepEqual((await row.locator('td').allTextContents()).slice(0,3),['11','5','6']);assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium kept a two-unit shortage decision separate from the six ordered units still unreceived.');
  }else if(phase==='P9FP'){
    const {materialReceiptFixture}=await import('../../dist/tests/helpers/material-receipt-fixture.js');
    const {recordPromise}=await import('../../dist/src/purchasing/promises.js');
    const f=await materialReceiptFixture(db),{page,nav}=await login('overdue-deliveries');
    await recordPromise(db.pool,f.writer,f.ack.id,{purchaseRevision:f.ack.purchaseRevision,shipmentRef:'Supplier truck',lineKey:'roof',quantity:'7',windowStart:'2026-11-26',windowEnd:'2026-11-27',confirmationSource:'Supplier confirmation'},'original-window');
    const receipt=await f.create();await f.accept(receipt.result.record.id);
    await nav.getByRole('button',{name:'Purchasing',exact:true}).click();await page.getByText('Overdue deliveries by job',{exact:true}).click();
    await page.getByLabel('Delivery review job').selectOption(f.job.id);await page.getByLabel('Windows ended before').fill('2026-11-28');
    await page.getByRole('button',{name:'Review overdue deliveries',exact:true}).click();
    const row=page.getByRole('table',{name:'Overdue purchase deliveries'}).getByRole('row').last();
    await row.getByRole('button',{name:f.prepared.purchaseOrderNumber}).waitFor();
    assert.deepEqual((await row.locator('td').allTextContents()).slice(-3),['7','5','2']);
    await row.getByRole('button').click();await page.getByRole('heading',{name:f.prepared.purchaseOrderNumber+' · Synthetic roof materials',exact:true}).waitFor();
    assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium traced two overdue units to the purchase order after five of seven due units had been received.');
  }else if(phase==='P9FO'){
    const {duplicateSupplierReferences}=await import('../../dist/tests/helpers/supplier-reference.js');
    const {f}=await duplicateSupplierReferences(db,true),{page,nav}=await login('supplier-acknowledgment');
    await nav.getByRole('button',{name:'Purchasing',exact:true}).click();
    const filter=page.getByLabel('Awaiting supplier acknowledgment',{exact:true});await filter.check();
    const rows=page.locator('.protected-records article');await rows.getByText(f.prepared.purchaseOrderNumber+' · Synthetic roof materials',{exact:true}).waitFor();
    assert.equal(await rows.count(),1);await filter.uncheck();await rows.nth(1).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium isolated the sent order awaiting acknowledgment and restored the confirmed order when the queue filter was cleared.');
  }else if(phase==='P9FN'){
    const {materialReceiptFixture}=await import('../../dist/tests/helpers/material-receipt-fixture.js');
    const {recordPromise}=await import('../../dist/src/purchasing/promises.js');
    const f=await materialReceiptFixture(db),{page,nav}=await login('revised-delivery');
    await recordPromise(db.pool,f.writer,f.ack.id,{purchaseRevision:f.ack.purchaseRevision,shipmentRef:'Truck A',lineKey:'roof',quantity:'4',windowStart:'2026-11-26',windowEnd:'2026-11-27',confirmationSource:'Original supplier call'},'original-window');
    await nav.getByRole('button',{name:'Purchasing',exact:true}).click();await page.getByRole('button',{name:'Open purchase draft'}).click();
    const panel=page.getByRole('region',{name:'Supplier delivery windows'});
    await panel.getByRole('button',{name:'Revise delivery window'}).click();await panel.getByLabel('Delivery through').fill('2026-11-28');
    await panel.getByLabel('Confirmation source').fill('Dispatch correction');await panel.getByRole('button',{name:'Save revised window'}).click();
    await panel.getByText('Delivery promise history',{exact:true}).click();await panel.getByText(/Revision 1 .*Original supplier call/).waitFor();
    await panel.getByText(/Revision 2 .*Dispatch correction/).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium revised the supplier date and traced both the prior and current confirmation on the same shipment.');
  }else if(phase==='P9FM'){
    const {materialReceiptFixture}=await import('../../dist/tests/helpers/material-receipt-fixture.js');
    const f=await materialReceiptFixture(db),{page,nav}=await login('split-delivery');
    await nav.getByRole('button',{name:'Purchasing',exact:true}).click();
    await page.getByRole('button',{name:'Open purchase draft'}).click();
    const panel=page.getByRole('region',{name:'Supplier delivery windows'});
    await panel.getByLabel('Shipment reference').fill('Truck A');await panel.getByLabel('Promised quantity').fill('4');
    await panel.getByLabel('Delivery from').fill('2026-11-26');await panel.getByLabel('Delivery through').fill('2026-11-27');
    await panel.getByLabel('Confirmation source').fill('Vendor dispatch phone call');
    await panel.getByRole('button',{name:'Save delivery window'}).click();
    await panel.getByText('2026-11-26 through 2026-11-27 · Vendor dispatch phone call').waitFor();
    await panel.getByLabel('Shipment reference').fill('Truck B');await panel.getByLabel('Promised quantity').fill('7');
    await panel.getByLabel('Delivery from').fill('2026-11-28');await panel.getByLabel('Delivery through').fill('2026-11-28');
    await panel.getByLabel('Confirmation source').fill('Second supplier callback');
    await panel.getByRole('button',{name:'Save delivery window'}).click();await panel.getByText('Truck B',{exact:true}).waitFor();
    assert.equal(await panel.getByRole('listitem').count(),2);assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium retained two separate shipment windows against one issued material line.');
  }else if(phase==='P9FL'){
    const {duplicateSupplierReferences}=await import('../../dist/tests/helpers/supplier-reference.js');
    const {f,vendor,reference}=await duplicateSupplierReferences(db),{page,nav}=await login('purchasing-reference');
    await nav.getByRole('button',{name:'Purchasing',exact:true}).click();
    await page.getByLabel('Search by PO number, supplier reference, title, job or vendor').fill(reference.toLowerCase());
    const rows=page.locator('.protected-records article');await rows.nth(1).waitFor();assert.equal(await rows.count(),2);
    await page.getByLabel('Filter by supplier').selectOption(vendor.id);
    await rows.getByText('Second roofing supplier · '+reference,{exact:true}).waitFor();assert.equal(await rows.count(),1);
    await page.getByLabel('Filter by supplier').selectOption(f.vendor.id);
    await rows.getByRole('button',{name:'Open purchase draft'}).click();
    await page.getByRole('heading',{name:f.prepared.purchaseOrderNumber+' · Synthetic roof materials',exact:true}).waitFor();
    assert.deepEqual(errors,[]);console.log(phase+' signed-in Chromium matched one supplier reference to two separate orders and opened the correct PO by vendor.');
  }else if(phase==='P9FK'){
    const {completedEstimateSource}=await import('../../dist/tests/helpers/estimate-data.js');
    const f=await completedEstimateSource(db),{page,nav}=await login('cutoff-report');
    await nav.getByRole('button',{name:'Leads',exact:true}).click();
    await page.getByText('First-response report',{exact:true}).click();
    await page.getByRole('button',{name:'Run cutoff report'}).click();
    const row=page.getByRole('table',{name:'Lead response by retained stage'}).getByRole('row',{name:/qualified/});
    await row.waitFor();assert.deepEqual(await row.locator('td').allTextContents(),['1','0','1','0']);
    await page.getByRole('button',{name:f.lead.title,exact:true}).click();
    await page.getByRole('heading',{name:'Activity history',exact:true}).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium reconciled the qualified lead counts at a dated cutoff and opened the source lead from the report.');
  }else if(phase==='P9FJ'){
    const {completedEstimateSource}=await import('../../dist/tests/helpers/estimate-data.js');
    const f=await completedEstimateSource(db),{page,nav}=await login('coverage-manager');
    await db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=clock_timestamp() WHERE id=$1',[f.lead.ownerId]);
    await nav.getByRole('button',{name:'Leads',exact:true}).click();
    const filter=page.getByLabel('Follow-ups',{exact:true});await filter.selectOption('coverage');
    const lead=page.locator('article').filter({hasText:f.lead.title});
    await lead.getByText('Choose an active owner in this branch.',{exact:true}).waitFor();
    await lead.getByRole('button',{name:'Open lead'}).click();
    await page.getByLabel('Lead owner',{exact:true}).selectOption({label:'workflow-review-coverage-manager'});
    await page.getByRole('button',{name:'Save lead',exact:true}).click();
    await page.getByText(/Owner: .*workflow-review-coverage-manager/).waitFor();
    await page.getByRole('button',{name:'Back to leads'}).click();await filter.selectOption('coverage');
    await page.getByRole('heading',{name:'No matching leads'}).waitFor();assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium found a lead whose owner had become inactive, reassigned that lead in its editor and verified it left the coverage queue.');
  }else if(phase==='P9FI'){
    const {completedEstimateSource}=await import('../../dist/tests/helpers/estimate-data.js');
    const {crmCommand,crmRead}=await import('../../dist/src/crm/service.js');
    const f=await completedEstimateSource(db),lead=await crmRead(db.pool,f.ctx,'lead',{id:f.lead.id});
    await crmCommand(db.pool,f.ctx,'update',{nextAction:'Contact owner',dueDate:'2001-01-02'},'old-callback',lead.id,lead.revision);
    const {page,nav}=await login('reschedule');
    await nav.getByRole('button',{name:'Leads',exact:true}).click();
    await page.locator('article').filter({hasText:lead.title}).getByRole('button',{name:'Open lead'}).click();
    await page.getByText('Reschedule callback',{exact:true}).click();
    await page.getByLabel('New callback date',{exact:true}).fill('2099-02-03');
    await page.getByLabel('Reason for moving callback',{exact:true}).fill('Customer requested a different day');
    await page.getByRole('button',{name:'Save new callback date'}).click();
    await page.getByText('Customer requested a different day',{exact:true}).waitFor();
    await page.getByText('Follow-up date: 2001-01-02 → 2099-02-03',{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium moved a missed callback to a later date and verified the previous date, new date and reason in the activity history.');
  }else if(phase==='P9FH'){
    const {completedEstimateSource}=await import('../../dist/tests/helpers/estimate-data.js');
    const {crmCommand,crmRead}=await import('../../dist/src/crm/service.js');
    const f=await completedEstimateSource(db),lead=await crmRead(db.pool,f.ctx,'lead',{id:f.lead.id});
    const receiver=await login('personal-callback'),peer=await login('peer-callback');
    const {rows:[member]}=await db.owner.query('SELECT id FROM roof_ops.identity_member WHERE tenant_id=$1 AND entity_id=$2 AND issuer=$3 AND provider_subject=$4',[f.ctx.tenantId,f.ctx.entityId,issuer.url,'workflow-review-personal-callback']);
    const task=await crmCommand(db.pool,f.ctx,'update',{nextAction:'Due synthetic callback',dueDate:'2000-01-02'},'due-task',lead.id,lead.revision);
    await crmCommand(db.pool,f.ctx,'callback.offer',{recipientId:member.id},'offer-call',lead.id,task.result.record.revision);
    await receiver.nav.getByRole('button',{name:'Leads',exact:true}).click();
    const filter=receiver.page.getByLabel('Follow-ups',{exact:true});
    await filter.selectOption('mine');await receiver.page.getByRole('heading',{name:'No matching leads'}).waitFor();
    await filter.selectOption('offered');
    await receiver.page.locator('article').filter({hasText:lead.title}).getByRole('button',{name:'Open lead'}).click();
    await receiver.page.getByRole('button',{name:'Accept callback'}).click();
    await receiver.page.getByText('Callback handoff accepted',{exact:true}).waitFor();
    await receiver.page.getByRole('button',{name:'Back to leads'}).click();
    await filter.selectOption('mine');await receiver.page.locator('article').getByText(lead.title,{exact:true}).waitFor();
    await peer.nav.getByRole('button',{name:'Leads',exact:true}).click();
    await peer.page.getByLabel('Follow-ups',{exact:true}).selectOption('mine');
    await peer.page.getByRole('heading',{name:'No matching leads'}).waitFor();
    assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium distinguished a pending offer from an owned due callback, opened it for acceptance and confirmed the other teammate had an empty personal queue.');
  }else if(phase==='P9FG'){
    const {completedEstimateSource}=await import('../../dist/tests/helpers/estimate-data.js');
    const {crmCommand,crmRead}=await import('../../dist/src/crm/service.js');
    const f=await completedEstimateSource(db),lead=await crmRead(db.pool,f.ctx,'lead',{id:f.lead.id});
    await crmCommand(db.pool,f.ctx,'update',{nextAction:'Confirm inspection'},'handoff-task',lead.id,lead.revision);
    const receiver=await login('callback-recipient'),sender=await login('callback-sender');
    async function open(person){
      await person.nav.getByRole('button',{name:'Leads',exact:true}).click();
      await person.page.locator('article').filter({hasText:lead.title}).getByRole('button',{name:'Open lead'}).click();
    }
    await open(sender);
    await sender.page.getByLabel('Callback recipient',{exact:true}).selectOption({label:'workflow-review-callback-recipient'});
    await sender.page.getByRole('button',{name:'Request callback handoff'}).click();
    await sender.page.getByText('Awaiting workflow-review-callback-recipient',{exact:true}).waitFor();
    assert.equal(await sender.page.getByRole('button',{name:'Accept callback'}).count(),0);
    await open(receiver);await receiver.page.getByRole('button',{name:'Accept callback'}).click();
    await receiver.page.getByText('Callback handoff accepted',{exact:true}).waitFor();
    const saved=await crmRead(db.pool,f.ctx,'lead',{id:lead.id});
    assert.notEqual(saved.ownerId,lead.ownerId);assert.equal(saved.pendingCallbackOwnerId,null);assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium handed an open callback between two teammates and verified the assignment changed only after recipient acceptance.');
  }else if(phase==='P9FF'){
    const {completedEstimateSource}=await import('../../dist/tests/helpers/estimate-data.js');
    const f=await completedEstimateSource(db);
    const {page,nav}=await login('lead-response-report');
    await nav.getByRole('button',{name:'Leads',exact:true}).click();
    await page.getByText('First-response report',{exact:true}).click();
    await page.getByText('No measured leads',{exact:true}).waitFor();
    const report=page.locator('details').filter({has:page.getByText('First-response report',{exact:true})});
    await report.getByText('0 / 1',{exact:true}).waitFor();
    await page.locator('article').filter({hasText:f.lead.title}).getByRole('button',{name:'Open lead'}).click();
    await page.getByLabel('Activity type',{exact:true}).selectOption('connected');
    await page.getByRole('button',{name:'Record conversation',exact:true}).click();
    await page.getByText('Conversation by Phone',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Back to leads',exact:true}).click();
    await page.getByText('First-response report',{exact:true}).click();
    await report.getByText('1 / 1',{exact:true}).waitFor();
    await page.getByLabel('Follow-ups',{exact:true}).selectOption('uncontacted');
    await report.getByText('0 / 0',{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium verified a lead counted as unmeasured until a contact was logged and that filtering to an empty queue produced an empty denominator.');
  }else if(phase==='P9FE'){
    const {completedEstimateSource}=await import('../../dist/tests/helpers/estimate-data.js');
    const f=await completedEstimateSource(db);
    const {page,nav}=await login('first-contact-queue');
    await nav.getByRole('button',{name:'Leads',exact:true}).click();
    const filter=page.getByLabel('Follow-ups',{exact:true});
    await filter.selectOption('uncontacted');
    await page.locator('article').filter({hasText:f.lead.title}).getByRole('button',{name:'Open lead'}).click();
    await page.getByLabel('Activity type',{exact:true}).selectOption('attempted');
    await page.getByRole('button',{name:'Record contact attempt',exact:true}).click();
    await page.getByText('Contact attempted by Phone',{exact:true}).waitFor();
    await page.getByRole('button',{name:'Back to leads',exact:true}).click();
    await filter.selectOption('uncontacted');
    await page.getByRole('heading',{name:'No matching leads',exact:true}).waitFor();
    await filter.selectOption('');await page.locator('article').getByText(f.lead.title,{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium opened an inquiry with no logged contact, recorded an attempted call and verified it left the work queue while remaining in the full pipeline.');
  }else if(['P9FB','P9FC','P9FD'].includes(phase)){
    const {completedEstimateSource}=await import('../../dist/tests/helpers/estimate-data.js');
    const f=await completedEstimateSource(db);
    const {page,nav}=await login('lead-contact');
    await nav.getByRole('button',{name:'Leads',exact:true}).click();
    await page.locator('article').filter({hasText:f.lead.title}).getByRole('button',{name:'Open lead'}).click();
    await page.getByLabel('Activity type',{exact:true}).selectOption('attempted');
    await page.getByLabel('Contact channel',{exact:true}).selectOption('phone');
    await page.getByLabel('Activity note',{exact:true}).fill('Left callback number');
    await page.getByRole('button',{name:'Record contact attempt',exact:true}).click();
    await page.getByText('Contact attempted by Phone',{exact:true}).waitFor();
    await page.getByText('Left callback number',{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    if(phase==='P9FD'){
      await page.getByLabel('Activity type',{exact:true}).selectOption('correction');
      await page.getByLabel('Contact to correct',{exact:true}).selectOption({index:1});
      await page.getByLabel('Correction reason',{exact:true}).fill('Called the wrong contact');
      await page.getByRole('button',{name:'Save contact correction',exact:true}).click();
      await page.getByText('Contact attempted by Phone (corrected)',{exact:true}).waitFor();
      await page.getByText('Called the wrong contact',{exact:true}).waitFor();
      assert.deepEqual(errors,[]);
      console.log(phase+' signed-in Chromium corrected the logged phone call and verified both the original and its correction reason remained in the lead history.');
    }else if(phase==='P9FC'){
      await page.getByLabel('Activity type',{exact:true}).selectOption('connected');
      await page.getByLabel('Contact channel',{exact:true}).selectOption('text');
      await page.getByRole('button',{name:'Record conversation',exact:true}).click();
      await page.getByText('Conversation by Text message',{exact:true}).waitFor();
      await page.getByText('Contact attempted by Phone',{exact:true}).waitFor();
      assert.deepEqual(errors,[]);
      console.log(phase+' signed-in Chromium distinguished a customer reply by text from the earlier unanswered phone call.');
    }else console.log(phase+' signed-in Chromium logged a phone attempt and verified the lead history retained the channel and callback note.');
  }else if(phase==='P9FA'){
    const {completedEstimateSource}=await import('../../dist/tests/helpers/estimate-data.js');
    const {withScope}=await import('../../dist/src/db/scope.js');
    const f=await completedEstimateSource(db);
    await withScope(db.owner,f.ctx,async client=>{
      for(const [title,stage] of [['Open callback','new'],['Closed sale','won'],['Closed loss','lost']]){
        await client.query(`INSERT INTO roof_ops.lead(tenant_id,entity_id,id,branch_id,customer_id,property_id,owner_id,title,source,stage_code,qualification_note,loss_reason,next_action,due_date)
          SELECT tenant_id,entity_id,gen_random_uuid(),branch_id,customer_id,property_id,owner_id,$2,source,$3,'Qualified',CASE WHEN $3='lost' THEN 'Customer declined' ELSE '' END,'',NULL FROM roof_ops.lead WHERE id=$1`,[f.lead.id,title,stage]);
      }
    });
    const {page,nav}=await login('lead-review');
    await nav.getByRole('button',{name:'Leads',exact:true}).click();
    const followups=page.getByLabel('Follow-ups',{exact:true});
    await followups.selectOption('missing');
    await page.locator('article').getByText('Open callback',{exact:true}).waitFor();
    for(const name of ['Closed sale','Closed loss'])assert.equal(await page.locator('article').getByText(name,{exact:true}).count(),0);
    await followups.selectOption('');
    for(const name of ['Closed sale','Closed loss'])await page.locator('article').getByText(name,{exact:true}).waitFor();
    assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium kept won and lost business out of the missing-action queue while retaining both records in the full sales pipeline.');
  }else if(phase==='P9EZ'){
    const {page}=await login('release-check');
    await page.getByText('Installed RoofUs release',{exact:false}).filter({hasText:phase}).waitFor();
    const health=await (await page.request.get(origin+'/health')).json();
    assert.equal(health.phase,phase);assert.equal(health.realDataReady,false);assert.equal(health.scannerConfigured,false);
    assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium verified the installed release on Overview against the service build stamp and checked that pilot and scanner readiness remained separate.');
  }else if(phase==='P9EY'){
    const {shadowFixture}=await import('../../dist/tests/helpers/shadow-fixture.js');
    const f=await shadowFixture(db);
    const {page,nav}=await login('payables');
    await nav.getByRole('button',{name:'Bills & credits',exact:true}).click();
    await page.locator('article').filter({hasText:f.bill.data.title}).getByRole('button',{name:'Open payable record'}).click();
    await page.getByRole('button',{name:'Prepare practice posting for this payable',exact:true}).click();
    const source=page.getByLabel('Accepted payable version',{exact:true});await source.waitFor();
    assert.equal(await source.inputValue(),f.entryData.payableVersionId);assert.equal(await source.isDisabled(),true);
    assert.equal(await page.getByLabel('Shadow accounting date',{exact:true}).inputValue(),f.entryData.accountingDate);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    await page.getByRole('button',{name:'New posting requests',exact:true}).click();
    assert.equal(await source.isDisabled(),false);assert.equal(await source.inputValue(),'');
    const {shadowRead}=await import('../../dist/src/shadow/service.js');
    assert.equal((await shadowRead(db.pool,f.writer,'report')).journalCount,0);
    assert.equal((await shadowRead(db.pool,f.writer,'list')).records.filter(r=>r.kind==='entry').length,0);
    assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium carried the accepted supplier edition and accounting date into a practice posting, then verified cancellation left no request or journal and manual preparation remained available.');
  }else if(phase==='P9EX'){
    const {page,nav}=await login('controller');
    const requests=[];
    page.on('request',req=>{const path=new URL(req.url()).pathname;if(path.startsWith('/v1/workspace-catalog/'))requests.push(path);});
    for(const [slug,title] of [['management-statements','Management statements'],['comparative-statements','Comparative statements'],['operating-budgets','Operating budgets']]){
      await page.goto(origin+'/workspace?view='+slug);
      await page.getByRole('heading',{level:1,name:title,exact:true}).waitFor();
      assert.deepEqual(requests,[]);
    }
    await nav.getByRole('button',{name:'Jobs',exact:true}).click();
    await page.getByRole('heading',{level:1,name:'Jobs',exact:true}).waitFor();
    assert.deepEqual(new Set(requests),new Set(['customers','properties','jobs','check'].map(name=>'/v1/workspace-catalog/'+name)));
    assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium opened three bookmarked financial reports with zero master-list requests and verified all three lists and the access check on entering Jobs.');
  }else if(phase==='P9EW'){
    const {page,nav}=await login('sender');
    async function showProposal(){
      await nav.getByRole('button',{name:'Proposals',exact:true}).click();
      await page.locator('article').filter({hasText:'Frozen roof proposal'}).getByRole('button',{name:'Open proposal'}).click();
      await page.getByRole('button',{name:'Prepare delivery from this proposal',exact:true}).click();
    }
    await showProposal();
    const source=page.getByLabel('Prepared proposal source',{exact:true});
    await source.waitFor();assert.equal(await source.inputValue(),deliveryFixture.proposal.id);
    await page.getByRole('button',{name:'Cancel',exact:true}).click();
    const {deliveryRead}=await import('../../dist/src/deliveries/service.js');
    const deliveries=async()=>(await deliveryRead(db.pool,deliveryFixture.ctx,'list',{},deliveryFixture.options)).records;
    assert.equal((await deliveries()).length,0);
    await showProposal();
    for(const [label,value] of [['Sender name','Office'],['Sender test email','office@roofus.invalid'],['Recipient name','Customer'],['Recipient test email','customer@roofus.invalid'],['Access expiry (UTC)','2026-10-18T16:00'],['Delivery plan reason','Prepare the reviewed edition']]){
      await page.getByLabel(label,{exact:true}).fill(value);
    }
    await page.getByRole('button',{name:'Create delivery plan',exact:true}).click();
    await page.getByRole('button',{name:'Back to deliveries',exact:true}).waitFor();
    const [saved]=await deliveries();assert.equal(saved.proposalId,deliveryFixture.proposal.id);assert.equal(saved.sourceRevision,4);assert.equal(saved.state,'prepared');
    assert.deepEqual(errors,[]);
    console.log(phase+' signed-in Chromium carried the exact prepared proposal into a delivery plan, canceled without saving, and verified the selected edition on the saved plan before authorization.');
  }else{
  assert.equal(phase,'P9EV');
  const {completedEstimateSource}=await import('../../dist/tests/helpers/estimate-data.js');
  const {estimateCommand}=await import('../../dist/src/estimates/service.js');
  const {proposalRead}=await import('../../dist/src/proposals/service.js');
  const fixture=await completedEstimateSource(db);
  const ctx=fixture.ctx;
  async function approve(title,key){
    const draft=(await estimateCommand(db.pool,ctx,'create',{title,inspectionId:fixture.inspection.id,sourceRevision:3,commercial:fixture.commercial},key+'-create')).result.record;
    await estimateCommand(db.pool,ctx,'submit',{reason:'Review for proposal'},key+'-submit',draft.id,1);
    await estimateCommand(db.pool,{...ctx,subject:'independent-estimator'},'approve',{notes:'Verified quantities and price',acknowledgeLoss:false},key+'-approve',draft.id,2);
    return draft.id;
  }
  await approve('Alternate scope','alternate-source');
  const title='Selected roofing scope',id=await approve(title,'chosen-source');
  const {page,nav}=await login('estimator');
  async function showEstimate(){
    await nav.getByRole('button',{name:'Estimates',exact:true}).click();
    await page.locator('article').filter({hasText:title}).getByRole('button',{name:'Open estimate'}).click();
    await page.getByRole('button',{name:'Prepare proposal from this estimate',exact:true}).waitFor();
  }
  const prepare=page.getByRole('button',{name:'Prepare proposal from this estimate',exact:true});
  await showEstimate();await prepare.click();
  const picker=page.getByLabel('Approved estimate source',{exact:true});
  await picker.waitFor();assert.equal(await picker.inputValue(),id);
  assert.equal(await picker.locator('option').count(),1);
  await page.getByRole('button',{name:'Cancel',exact:true}).click();
  assert.equal((await proposalRead(db.pool,ctx,'list',{})).records.length,0);
  await showEstimate();await prepare.click();
  await page.getByLabel('Proposal title',{exact:true}).fill('Customer roof proposal');
  await page.getByRole('button',{name:'Create proposal',exact:true}).click();
  await page.getByRole('article',{name:'Customer-facing proposal preview'}).getByRole('heading',{name:'Customer roof proposal',exact:true}).waitFor();
  const {records:saved}=await proposalRead(db.pool,ctx,'list',{});
  assert.equal(saved.length,1);assert.equal(saved[0].estimateId,id);assert.equal(saved[0].sourceRevision,3);
  await showEstimate();
  await estimateCommand(db.pool,ctx,'revise',{reason:'New price under review'},'revised-estimate',id,3);
  await prepare.click();await page.getByText('The selected estimate version is no longer available for proposal preparation.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Create proposal',exact:true}).count(),0);
  assert.deepEqual(errors,[]);
  console.log(phase+' signed-in Chromium prepared a draft from the chosen approved version, checked cancellation and refused a superseded version even with another eligible estimate.');
  }
}finally{
  if(listener?.listening)await new Promise(resolve=>listener.close(resolve));
  await browser?.close();await app?.close();await issuer?.close();await db.close();await rm(web,{recursive:true,force:true});
}
