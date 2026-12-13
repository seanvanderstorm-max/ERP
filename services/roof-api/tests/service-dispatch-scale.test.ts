import assert from 'node:assert/strict';
import {test} from 'node:test';
import {openingValues, serviceTicketFixture} from './helpers/service-ticket-fixture.js';

test('dispatch traverses more than 2,000 real tickets and finds an urgent ticket entered after the first 2,000',async()=>{
  const f=await serviceTicketFixture();
  try {
    const reportingDate='2025-05-01';
    const expected=new Set<string>();
    for(let i=1;i<=2001;i++){
      const ticket=await f.open({...openingValues,subject:'Routine repair '+i,priority:'routine',followUpOn:reportingDate});
      expected.add(ticket.id);
    }
    const urgent=await f.open({...openingValues,subject:'Investigate active leak',priority:'urgent',followUpOn:'2025-05-02'});
    assert.equal(urgent.number,2002);
    expected.add(urgent.id);
    async function queue(query:URLSearchParams){
      const res=await f.app.inject({url:'/v1/service-dispatch?'+query,headers:{authorization:'reader'}});
      assert.equal(res.statusCode,200,res.body);
      return res.json() as {items:{ticketId:string}[];nextCursor:string|null};
    }
    const filtered=await queue(new URLSearchParams({asOf:reportingDate,priority:'urgent',limit:'1'}));
    assert.deepEqual(filtered.items.map(row=>row.ticketId),[urgent.id]);
    assert.equal(filtered.nextCursor,null);
    const lateSearch=await f.app.inject({method:'POST',url:'/v1/service-dispatch/search',headers:{authorization:'reader'},
      payload:{q:'active leak',asOf:reportingDate,limit:'1'}});
    assert.equal(lateSearch.statusCode,200,lateSearch.body);
    assert.deepEqual(lateSearch.json().items.map((row:{ticketId:string})=>row.ticketId),[urgent.id]);
    const metrics=await f.app.inject({url:'/v1/service-dispatch/metrics?asOf='+reportingDate,headers:{authorization:'reader'}});
    assert.equal(metrics.statusCode,200,metrics.body);
    assert.deepEqual(metrics.json().counts,{total:2002,open:2002,closed:0,urgent:1,overdue:0,dueToday:2001,onHold:0,undated:0});
    const urgentDrilldown=new URLSearchParams(metrics.json().drilldowns.urgent);
    assert.deepEqual((await queue(urgentDrilldown)).items.map(row=>row.ticketId),[urgent.id]);

    const seen=new Set<string>();
    let pages=0,cursor:string|null=null,lastId:string|undefined;
    do {
      const query=new URLSearchParams({asOf:reportingDate,limit:'100'});
      if(cursor)query.set('cursor',cursor);
      const page=await queue(query);
      for(const row of page.items){
        assert.ok(expected.has(row.ticketId) && !seen.has(row.ticketId),'A ticket was repeated or was outside the source set');
        seen.add(row.ticketId);
        lastId=row.ticketId;
      }
      pages++;
      assert.ok(pages<=21,'The cursor must advance');
      cursor=page.nextCursor;
    }while(cursor);
    assert.equal(lastId,urgent.id);
    assert.equal(pages,21);
    assert.equal(seen.size,2002);
  }finally{await f.close();}
});

