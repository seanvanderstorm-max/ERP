import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openingValues,serviceTicketFixture} from './helpers/service-ticket-fixture.js';
import {addDispatchJob,dispatchTicket} from './helpers/service-dispatch-fixture.js';

const route='/v1/service-dispatch',asOf='2025-05-05';
const categories=['total','open','closed','urgent','overdue','dueToday','onHold','undated'] as const;
type Category=typeof categories[number];
type Membership=Record<Category,string[]>;
const empty:Membership={total:[],open:[],closed:[],urgent:[],overdue:[],dueToday:[],onHold:[],undated:[]};
const filters:Record<Category,Record<string,string>>={
  total:{status:'all'},open:{},closed:{status:'closed'},urgent:{priority:'urgent'},
  overdue:{due:'overdue'},dueToday:{due:'today'},onHold:{hold:'held'},undated:{due:'undated'}
};

test('service KPIs count distinct visible tickets and each drilldown reconciles to matching ticket IDs through current ticket changes',async()=>{
  const f=await serviceTicketFixture();
  try{
    const before=await f.effects();
    const req=(path:string,query:Record<string,string>,actor:string)=>f.app.inject({
      url:path+'?'+new URLSearchParams(query),headers:{authorization:actor}
    });
    async function reconcile(expected:Membership,date=asOf,actor='reader'){
      const response=await req(route+'/metrics',{asOf:date},actor);
      assert.equal(response.statusCode,200,response.body);
      const {counts,drilldowns,...metadata}=response.json();
      assert.deepEqual(metadata,{asOf:date});
      assert.deepEqual(Object.keys(drilldowns).sort(),[...categories].sort());
      assert.deepEqual(Object.keys(counts).sort(),[...categories].sort());
      assert.equal(counts.total,counts.open+counts.closed);
      for(const key of categories){
        assert.equal(counts[key],expected[key].length,key);
        assert.deepEqual(drilldowns[key],{status:'open',priority:'all',hold:'all',due:'all',asOf:date,...filters[key]},key);
        const ids:string[]=[];
        let cursor:string|null=null;
        do{
          const page=await req(route,{...drilldowns[key],limit:'1',...(cursor?{cursor}:{})},actor);
          assert.equal(page.statusCode,200,page.body);
          const data=page.json();
          ids.push(...data.items.map((row:{ticketId:string})=>row.ticketId));
          cursor=data.nextCursor;
          assert.ok(ids.length<=expected[key].length,'drilldown duplicated or exposed an unexpected ticket for '+key);
        }while(cursor);
        assert.deepEqual(ids.sort(),[...expected[key]].sort(),key);
      }
    }
    await reconcile(empty);
    const job=await addDispatchJob(f,'DG-SECOND');
    const a=await dispatchTicket(f,f.job,{...openingValues,priority:'routine',followUpOn:'2025-05-10'});
    const b=await dispatchTicket(f,job,{...openingValues,subject:'Due today',priority:'routine',followUpOn:asOf});
    const c=await dispatchTicket(f,job,{...openingValues,subject:'Undated open',priority:'urgent',followUpOn:null});
    const d=await dispatchTicket(f,f.job,{...openingValues,subject:'Private caller surname',priority:'urgent',followUpOn:'2025-04-29'});
    const off=await addDispatchJob(f,'DG-PRIVATE-BRANCH','offsite'),other=await addDispatchJob(f,'DG-PRIVATE-ENTITY','otherCompany');
    const offTicket=await dispatchTicket(f,off,{...openingValues,priority:'routine',followUpOn:null},'offsite');
    const otherTicket=await dispatchTicket(f,other,{...openingValues,priority:'urgent',followUpOn:asOf},'otherCompany');
    const closeValues={closedOn:asOf,disposition:'Referred to another provider',reviewedBy:'Office',summary:'Referral complete'};
    await d.record('close',closeValues);
    let expected:Membership={total:[a.id,b.id,c.id,d.id],open:[a.id,b.id,c.id],closed:[d.id],urgent:[c.id],
      overdue:[],dueToday:[b.id],onHold:[],undated:[c.id]};
    await reconcile(expected);
    await a.record('triage',{reviewedOn:'2025-05-01',assessment:'Dispatch priority changed',category:'Repair',priority:'Urgent'});
    const hold=await a.record('weather_hold',{reason:'Rain',startedOn:'2025-05-01',checkOn:'2025-05-04',impact:'Stop field work'});
    expected={...expected,urgent:[a.id,c.id],onHold:[a.id],overdue:[a.id]};
    await reconcile(expected);await reconcile({...expected,overdue:[],dueToday:[a.id]},'2025-05-04');
    await reconcile({...empty,total:[offTicket.id],open:[offTicket.id],undated:[offTicket.id]},asOf,'offsite');
    await reconcile({...empty,total:[otherTicket.id],open:[otherTicket.id],urgent:[otherTicket.id],dueToday:[otherTicket.id]},asOf,'otherCompany');
    await a.record('weather_release',{hold:hold.id,releasedOn:'2025-05-03',visitOn:'2025-05-08',confirmedBy:'Supervisor',reason:'Safe to work'});
    await b.record('callback',{calledOn:asOf,contact:'Owner',outcome:'Reached customer',note:'Follow-up completed'});
    expected={...expected,onHold:[],overdue:[],dueToday:[],undated:[b.id,c.id]};
    await reconcile(expected);
    await b.record('close',closeValues);
    expected={...expected,open:[a.id,c.id],closed:[b.id,d.id],undated:[c.id]};
    await reconcile(expected);
    await b.record('reopen',{reopenedOn:asOf,followUpOn:'2025-05-06',reportedBy:'Estimator',reason:'Owner scheduled a follow-up'});
    await reconcile({...expected,open:[a.id,b.id,c.id],closed:[d.id],dueToday:[b.id]},'2025-05-06');
    for(const invalid of [{asOf:'2025-02-30'},{status:'closed'},{limit:'1'}] as Record<string,string>[]){
      assert.equal((await req(route+'/metrics',invalid,'reader')).statusCode,400);
    }
    await f.db.owner.query("UPDATE roof_ops.identity_member SET grants=array_remove(grants,'jobs:read') WHERE id=$1",[f.reader.subject]);
    assert.equal((await req(route+'/metrics',{asOf},'reader')).statusCode,403);
    assert.deepEqual(await f.effects(),before);
  }finally{await f.close();}
});
