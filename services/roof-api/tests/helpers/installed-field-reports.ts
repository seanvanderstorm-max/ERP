import type {Pool} from 'pg';
import {fieldFixture} from './field-fixture.js';
import {fieldCommand} from '../../src/field/service.js';
export async function installedFieldReports(db:{pool:Pool;owner:Pool}){
 const f=await fieldFixture(db);
 const day=(offset:number)=>new Date(Date.parse(f.fieldData.fieldDate)-offset*86400000).toISOString().slice(0,10);
 const data=(offset:number,title:string,amount:string,classification?:string)=>({...f.fieldData,title,fieldDate:day(offset),materials:[],
   actualIntervals:[{start:day(offset)+'T13:00:00.000Z',end:day(offset)+'T14:00:00.000Z'}],work:f.fieldData.work.map(w=>({...w,quantity:amount,...(classification?{classification}:{})}))});
 const first=(await f.createField(data(2,'First installation','3.5','installed'),'first-install')).result.record;
 await f.acceptField(first.id,1,'first-review');
 const second=(await f.createField(data(1,'Second installation','2','installed'),'second-install')).result.record;
 await f.acceptField(second.id,1,'second-review');
 const legacy=(await f.createField(data(0,'Earlier unclassified work','1'),'legacy')).result.record;await f.acceptField(legacy.id,1,'legacy-review');
 const correct=async()=>{
  await fieldCommand(db.pool,f.writer,'revise',{reason:'Correct measured installation'},'revise',first.id,3);
  await fieldCommand(db.pool,f.writer,'update',{data:data(2,'First installation corrected','1.5','installed')},'fix',first.id,4);
  await f.acceptField(first.id,5,'fix-review');
 };
 return {f,first,second,correct};
}
