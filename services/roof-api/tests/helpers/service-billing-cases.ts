import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {provisionMembership} from '../../scripts/provision-identity.js';
import type {RequestContext} from '../../src/auth/context.js';
import {createApp} from '../../src/http/app.js';
import {sampleFields,serviceCases,type ServiceCaseFields} from './service-ticket-cases.js';
import {serviceTicketFixture} from './service-ticket-fixture.js';

type BillingCase={
  kind:string;values:ServiceCaseFields;invalid:ServiceCaseFields;requires?:string[];
  actor?:'writer'|'reviewer';seedValues?:Record<string,ServiceCaseFields>;
  successThenInvalid?:ServiceCaseFields;invalidStatus?:number;successThenInvalidStatus?:number;
  amountCents?:string;summary?:string;
};
export const billingCases:Record<string,BillingCase>={
  P7EN: {
    kind: "labor_cost",
    requires: ["P7EL"],
    values: {"labor": {"$ref": "P7EL"}, "rateCents": 4200, "source": "Approved service rate sheet 14"},
    invalid: {"rateCents": -1},
    amountCents: "6650",
    successThenInvalid: {},
  },
  P7EQ: {
    kind: "part_cost",
    requires: ["P7EO"],
    values: {"use": {"$ref": "P7EO"}, "rateCents": 4235, "source": "Vendor document 391, line 2"},
    invalid: {"rateCents": -1},
    amountCents: "4235",
    successThenInvalid: {},
  },
  P7ES: {
    kind: "travel_cost",
    requires: ["P7ER"],
    values: {"trip": {"$ref": "P7ER"}, "rateCents": 69, "source": "Internal fleet cost schedule 4"},
    invalid: {"rateCents": -1},
    amountCents: "828",
    successThenInvalid: {},
  },
  P7ET: {
    kind: "service_expense",
    requires: [],
    values: {"category": "Toll", "spentOn": "2025-05-02", "vendor": "Toll authority", "reference": "Stmt22 line 9", "costCents": 725, "purpose": "Service trip to job"},
    invalid: {"spentOn": "2020-05-02"},
    amountCents: "725",
    successThenInvalid: {},
  },
  P7EU: {
    kind: "trade_cost",
    requires: ["P7CQ"],
    values: {"partner": {"$ref": "P7CQ"}, "billedOn": "2025-05-03", "reference": "Sub 420 line 1", "costCents": 18000, "work": "Sealed counterflashing junction"},
    invalid: {"billedOn": "2020-05-02"},
    amountCents: "18000",
    successThenInvalid: {},
  },
  P7EW: {
    kind: "billing_terms",
    requires: ["P7CN"],
    values: {"authorization": {"$ref": "P7CN"}, "method": "Time and materials", "limitCents": 20000, "authorizedOn": "2025-05-02", "source": "Approved terms T-104", "authorizedBy": "Property manager"},
    invalid: {"authorizedOn": "2020-05-02"},
    successThenInvalid: {},
  },
  P7EX: {
    kind: "billing_amend",
    requires: ["P7EW"],
    values: {"authority": {"$ref": "P7EW"}, "previous": {"$ref": "P7EW"}, "authorization": {"$ref": "P7CN"}, "method": "Time and materials", "limitCents": 25000, "authorizedOn": "2025-05-04", "authorizedBy": "Site manager", "source": "Change T104-1", "reason": "Extended approved service allowance"},
    invalid: {"authorizedOn": "2020-05-02"},
    successThenInvalid: {},
  },
  P7EY: {
    kind: "labor_charge",
    requires: ["P7EW", "P7EN"],
    values: {"terms": {"$ref": "P7EW"}, "cost": {"$ref": "P7EN"}, "rateCents": 6000, "source": "Customer T&M schedule T-104"},
    invalid: {"rateCents": 1000000},
    amountCents: "9500",
    successThenInvalid: {},
  },
  P7EZ: {
    kind: "part_charge",
    requires: ["P7EW", "P7EQ"],
    values: {"terms": {"$ref": "P7EW"}, "cost": {"$ref": "P7EQ"}, "rateCents": 5650, "source": "Customer T&M schedule T-104"},
    invalid: {"rateCents": 1000000},
    amountCents: "5650",
    successThenInvalid: {},
  },
  P7FA: {
    kind: "travel_charge",
    requires: ["P7EW", "P7ES"],
    values: {"terms": {"$ref": "P7EW"}, "cost": {"$ref": "P7ES"}, "rateCents": 110, "source": "Customer T&M schedule T-104"},
    invalid: {"rateCents": 1000000},
    amountCents: "1320",
    successThenInvalid: {},
  },
  P7FB: {
    kind: "recovery_charge",
    requires: ["P7EW", "P7ET"],
    values: {"terms": {"$ref": "P7EW"}, "cost": {"$ref": "P7ET"}, "chargeCents": 600, "source": "Reimbursable tolls schedule"},
    invalid: {"chargeCents": 726},
    amountCents: "600",
    successThenInvalid: {},
  },
  P7FC: {
    kind: "fixed_charge",
    requires: ["P7EW", "P7EV"],
    values: {"terms": {"$ref": "P7EW"}, "ack": {"$ref": "P7EV"}, "chargeCents": 15000, "source": "Fixed repair quote 37"},
    invalid: {"chargeCents": 20001},
    amountCents: "15000",
    seedValues: {"P7EW": {"method": "Fixed repair"}},
    successThenInvalid: {},
  },
  P7FC_ALLOCATION: {
    kind: "fixed_cost_allocation",
    requires: ["P7FC", "P7EN"],
    values: {"terms": {"$ref": "P7EW"}, "fee": {"$ref": "P7FC"}, "cost": {"$ref": "P7EN"}, "source": "Fixed price costing sheet"},
    invalid: {"source": " "},
    amountCents: "0",
    seedValues: {"P7EW": {"method": "Fixed repair"}},
    successThenInvalid: {},
  },
  P7FD: {
    kind: "included_cost",
    requires: ["P7EW", "P7EN"],
    values: {"terms": {"$ref": "P7EW"}, "cost": {"$ref": "P7EN"}, "source": "Coverage decision 367", "reason": "Scope covered with no charge to owner"},
    invalid: {"source": " "},
    amountCents: "6650",
    seedValues: {"P7EW": {"method": "Service agreement included", "limitCents": 0}},
    successThenInvalid: {},
  },
  P7FE: {
    kind: "warranty_cost",
    requires: ["P7EW", "P7EN", "P7CX"],
    values: {"terms": {"$ref": "P7EW"}, "cost": {"$ref": "P7EN"}, "source": "Coverage decision 367", "reason": "Scope covered with no charge to owner", "warranty": {"$ref": "P7CX"}, "coveredOn": "2025-05-01"},
    invalid: {"coveredOn": "2024-05-01"},
    amountCents: "6650",
    seedValues: {"P7EW": {"method": "Warranty", "limitCents": 0}},
    successThenInvalid: {},
  },
  P7FF: {
    kind: "goodwill_cost",
    requires: ["P7EW", "P7EN"],
    values: {"terms": {"$ref": "P7EW"}, "cost": {"$ref": "P7EN"}, "source": "Coverage decision 367", "reason": "Scope covered with no charge to owner", "approvedOn": "2025-05-03"},
    invalid: {"approvedOn": "2024-01-01"},
    amountCents: "6650",
    actor: "reviewer",
    seedValues: {"P7EW": {"method": "Goodwill", "limitCents": 0}},
    successThenInvalid: {},
  },
  P7FG: {
    kind: "bill_line_void",
    requires: ["P7EY"],
    values: {"line": {"$ref": "P7EY"}, "source": "Controller adjustment 42", "reason": "Selling rate came from the earlier contract"},
    invalid: {"source": " "},
    amountCents: "-9500",
    actor: "reviewer",
    successThenInvalid: {},
  },
  P7FH: {
    kind: "billing_packet",
    requires: ["P7EY", "P7EV"],
    values: {"terms": {"$ref": "P7EW"}, "ack": {"$ref": "P7EV"}, "preparedOn": "2025-05-05", "confirmedCents": 9500, "reference": "Packet 301", "basis": "Verified one technician interval against authorization"},
    invalid: {"confirmedCents": 9499},
    amountCents: "9500",
    successThenInvalid: {},
  },
  P7FI: {
    kind: "packet_review",
    requires: ["P7FH"],
    values: {"packet": {"$ref": "P7FH"}, "decision": "Approved", "reviewedOn": "2025-05-06", "reason": "Source scope, rate and customer acknowledgment checked"},
    invalid: {"reviewedOn": "2025-05-03"},
    amountCents: "9500",
    actor: "reviewer",
    successThenInvalid: {},
  },
  P7FJ: {
    kind: "invoice_observed",
    requires: ["P7FI"],
    values: {"review": {"$ref": "P7FI"}, "system": "QuickBooks", "invoiceRef": "Invoice 381 line 3", "issuedOn": "2025-05-07", "invoiceCents": 9500},
    invalid: {"invoiceCents": 9499},
    amountCents: "9500",
    successThenInvalid: {},
  },
  P7FK: {
    kind: "credit_observed",
    requires: ["P7FJ"],
    values: {"invoice": {"$ref": "P7FJ"}, "creditRef": "CM 72 line 1", "creditedOn": "2025-05-08", "creditCents": 2500, "reason": "Documented customer allowance"},
    invalid: {"creditCents": 9600},
    amountCents: "2500",
    successThenInvalid: {},
  },
  P7FL: {
    kind: "invoice_reconcile",
    requires: ["P7FK"],
    values: {"invoice": {"$ref": "P7FJ"}, "comparedOn": "2025-05-09", "externalNetCents": 7000, "result": "Matched", "source": "QuickBooks comparison 51"},
    invalid: {"externalNetCents": 9500},
    amountCents: "7000",
    actor: "reviewer",
    successThenInvalid: {},
  },
  P7FM: {
    kind: "billing_hold",
    requires: [],
    values: {"category": "Missing evidence", "reference": "Hold 31", "openedOn": "2025-05-05", "followUpOn": "2025-05-07", "owner": "Billing desk", "detail": "Confirm homeowner signature"},
    invalid: {"followUpOn": "2025-05-04"},
    successThenInvalid: {},
  },
  P7FN: {
    kind: "hold_release",
    requires: ["P7FM"],
    values: {"hold": {"$ref": "P7FM"}, "resolvedOn": "2025-05-06", "resolution": "Found signed work ticket", "source": "Office file 522"},
    invalid: {"resolvedOn": "2025-05-03"},
    actor: "reviewer",
    successThenInvalid: {},
  },
  P7FO: {
    kind: "controller_handoff",
    requires: ["P7FL"],
    values: {"review": {"$ref": "P7FI"}, "reconciliation": {"$ref": "P7FL"}, "handedOn": "2025-05-10", "followUpOn": "2025-05-12", "desk": "Tarrant controller", "reference": "Handoff H-15"},
    invalid: {"followUpOn": "2025-04-29"},
    successThenInvalid: {},
  },
  P7FP: {
    kind: "handoff_receipt",
    requires: ["P7FO"],
    values: {"handoff": {"$ref": "P7FO"}, "receivedOn": "2025-05-11", "outcome": "Accepted", "reference": "Controller receipt H15", "notes": "Filed against approved packet"},
    invalid: {"outcome": "Returned for correction"},
    actor: "reviewer",
    successThenInvalid: {},
  },
  // Released billing scenarios below.
};

export async function billingFixture(issuer='https://service-billing.example.test'){
  const f=await serviceTicketFixture(issuer);
  try{
    const read=['scope:read','properties:read','customers:read','jobs:read','cost:read','billing:read','finance:read','finance:entity'];
    const prepare=[...read,'cost:write','billing:write','billing:submit'];
    const review=[...read,'billing:review','cost:review'];
    const actors:Record<string,RequestContext>={field:f.writer,reader:f.reader};
    for(const [key,base,grants] of [
      ['writer',f.writer,prepare],['reviewer',f.writer,review],['view',f.writer,read],
      ['outside',f.offsite,prepare],['foreign',f.otherCompany,prepare]
    ] as const){
      const account=await provisionMembership(f.db.owner,{
        issuer,subject:'billing-'+key,tenantId:base.tenantId,entityId:base.entityId,
        branchIds:[...base.branchIds],grants,operator:'service-billing-test',reason:'Verify ticket billing scope'
      });
      actors[key]={...base,grants,subject:account.id};
    }
    const app=createApp({pool:f.db.pool,authenticate:async token=>actors[token??'view']??f.reader});
    return {f,app,actors,close:async()=>{await app.close();await f.close();}};
  }catch(error){await f.close();throw error;}
}

export async function billingSetup(fixture:{app:Awaited<ReturnType<typeof billingFixture>>['app'];f:Pick<Awaited<ReturnType<typeof serviceTicketFixture>>,'open'|'path'|'post'>},phase:string,fixtureOverrides:Record<string,ServiceCaseFields>={}){
  const {f,app}=fixture;
  const scenario=billingCases[phase];assert.ok(scenario,'Missing billing fixture '+phase);
  const overrides=scenario.seedValues;
  let ticket=await f.open();
  const ticketPath=f.path+'/'+ticket.id;
  const base=ticketPath+'/commercial';
  const get=(suffix='',actor='writer')=>app.inject({url:base+suffix,headers:{authorization:actor}});
  const post=(kind:string,payload:object,actor='writer',key:string=randomUUID())=>app.inject({
    method:'POST',url:base+'/observations/'+kind,headers:{authorization:actor,'idempotency-key':key},payload
  });
  const events=new Map<string,Record<string,string|number>>();
  const visiting=new Set<string>();
  async function command(values:object){
    const response=await get();assert.equal(response.statusCode,200,response.body);
    const state=response.json();
    return {expectedRevision:state.revision,expectedSha256:state.latestSha256,expectedTicketRevision:ticket.revision,
      expectedTicketSha256:ticket.latestSha256,values};
  }
  async function seed(key:string){
    if(events.has(key))return;
    assert.ok(!visiting.has(key),'Cyclic service fixture '+key);visiting.add(key);
    const privateCase=billingCases[key],item=privateCase??serviceCases[key];
    assert.ok(item,'Missing fixture '+key+' for '+phase);
    if(key==='P7CB'){events.set(key,ticket.intake);visiting.delete(key);return;}
    for(const dep of item.requires??[])await seed(dep);
    const values=sampleFields({...item.values,...overrides?.[key],...fixtureOverrides[key]},events);
    let result;
    if(privateCase){
      result=await post(item.kind,await command(values),privateCase.actor??'writer');
    }else{
      result=await f.post('/'+ticket.id+'/observations/'+item.kind,{
        expectedRevision:ticket.revision,expectedSha256:ticket.latestSha256,values
      });
    }
    assert.equal(result.statusCode,201,result.body);
    const saved=result.json();if(!privateCase)ticket=saved.ticket;
    events.set(key,saved.event);visiting.delete(key);
  }
  for(const dep of scenario.requires??[])await seed(dep);
  const values=sampleFields(scenario.values,events);
  return {ticket,base,ticketPath,events,scenario,values,get,post,command};
}
