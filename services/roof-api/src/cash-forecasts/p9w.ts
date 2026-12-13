import {authorizeJob} from '../documents/service.js';
import {proposalHash} from '../proposals/presentation.js';
import {verifyPrivateEvidence} from '../claims/amendment-base.js';
import {cashLine} from './sources.js';
import {linePin,replaceLine,selectedLine} from './lines.js';
import {documentPin} from './p9a.js';
import {approvedActual,latestActual} from './weekly-actual.js';
import {bad,cents,conflict,date,edition,field,plus,table,wording,type Env,type Rule,type V} from './model.js';

function firstWeekActual(env:Env,raw:V){
  const actual=approvedActual(env,raw),plan=env.plan!;
  if(actual.approval.result.weekStart!==plan.startOn||latestActual(env,plan.startOn)?.sha256!==actual.approval.sha256)
    return conflict('Choose the latest approved actual for the first week of this plan.');
  return actual;
}
export const actions:Rule[]=[{
  phase:'P9W',action:'declare_roll_outstanding',title:'Confirm an unpaid item for roll-forward',
  fields:[field('actual','Actual cash for the elapsed week','cash-event',['approve_weekly_actual']),cashLine('line','Past-due planned item'),
    field('remainingCents','Confirmed outstanding amount','cents'),field('followUpOn','New cash date','date'),
    field('statement','Outstanding item evidence','document'),field('reason','Outstanding item basis','textarea')],
  async retained(env,e){
    const doc=e.data.statement;await authorizeJob(env.c,env.ctx,doc.jobId,'documents:read');
    await verifyPrivateEvidence(env.c,doc.jobId,{...doc,kind:'job_document'},false);
  },
  async execute(env,d){
    const actual=firstWeekActual(env,d.actual),nextStart=plus(env.plan!.startOn,7);
    const line=selectedLine(env.plan,d.line,item=>item.date<nextStart);
    const remainingCents=cents(d.remainingCents),followUpOn=date(d.followUpOn),statement=await documentPin(env,d.statement);
    if(remainingCents==='0'||BigInt(remainingCents)>BigInt(line.amountCents)||followUpOn<nextStart)
      return bad('Confirm a positive outstanding portion and choose a cash date within or after the new week.');
    const previous=env.history.filter(e=>e.action==='declare_roll_outstanding'&&e.data.actual.sha256===actual.approval.sha256&&e.data.line.sha256===line.sha256).at(-1);
    if(previous&&previous.data.remainingCents===remainingCents&&previous.data.followUpOn===followUpOn&&previous.data.statement.versionId===statement.versionId)
      return conflict('This outstanding declaration is already present.');
    return {data:{actual:edition(actual.approval),line:linePin(line),statement,remainingCents,followUpOn,reason:wording(d.reason,1500,'the unpaid item basis')},
      result:{label:line.label,originalCents:line.amountCents,remainingCents,followUpOn,priorDeclaration:previous?edition(previous):null}};
  }
},{
  phase:'P9W',action:'roll_forecast_week',title:'Roll forecast one week',forks:true,
  fields:[field('actual','Approved closing cash','cash-event',['approve_weekly_actual']),field('title','New plan name','text'),
    field('reason','Roll-forward note','textarea')],
  async execute(env,d){
    const plan=env.plan!,actual=firstWeekActual(env,d.actual),parent=edition(env.history.at(-1)!);
    const title=wording(d.title,160,'the new plan name'),reason=wording(d.reason,1500,'a roll-forward note');
    const existing=await env.c.query('SELECT 1 FROM '+table+" WHERE action='roll_forecast_week' AND event#>>'{data,actual,sha256}'=$1 LIMIT 1",[actual.approval.sha256]);
    if(existing.rowCount)return conflict('A successor plan already uses this approved weekly close.');
    const startOn=plus(plan.startOn,7),initialLines:V[]=[],futureCarried:V[]=[],outstandingCarried:V[]=[],unconfirmedElapsed:V[]=[];
    const declarations=new Map<string,V>();
    for(const e of env.history)if(e.action==='declare_roll_outstanding'&&e.data.actual.sha256===actual.approval.sha256)declarations.set(e.data.line.sha256,e);
    for(const line of plan.lines){
      const prior={...linePin(line),label:line.label,date:line.date,direction:line.direction,amountCents:line.amountCents};
      if(line.date>=startOn){initialLines.push(line);futureCarried.push(prior);continue;}
      const evidence=declarations.get(line.sha256);
      if(!evidence){unconfirmedElapsed.push(prior);continue;}
      await documentPin(env,evidence.data.statement);
      const carried={...replaceLine(line,{date:evidence.data.followUpOn,amountCents:evidence.data.remainingCents}),revision:line.revision+1};
      initialLines.push({...carried,sha256:proposalHash(carried)});
      outstandingCarried.push({...prior,remainingCents:evidence.data.remainingCents,followUpOn:evidence.data.followUpOn,declaration:edition(evidence)});
    }
    return {data:{actual:edition(actual.approval),title,reason},result:{parent,title,startOn,scenario:plan.scenario??false,
      openingCents:actual.amounts.closingCents,openingEvidence:{kind:'weekly_actual',observation:edition(actual.approval),source:actual.source},
      accountReference:actual.observed.result.accountReference,initialLines,futureCarried,outstandingCarried,unconfirmedElapsed,
      status:'active',initialFloorCents:plan.liquidity?.floorCents??null}};
  }
}];
