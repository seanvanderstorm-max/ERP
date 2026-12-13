import StartupDuplicates from './StartupDuplicates.jsx';
import FirstCrewWeek from './FirstCrewWeek.jsx';
import PilotPacket from './PilotPacket.jsx';
import PilotDecision from './PilotDecision.jsx';
import PilotAuthorization from './PilotAuthorization.jsx';
import {availableOverviewWorkspaces} from './lib/workspace-overview.mjs';
import WeeklyExceptions from './WeeklyExceptions.jsx';
import BranchClock from './BranchClock.jsx';
import React,{useState} from 'react';
import {useSingleResult} from './useSingleResult.mjs';
import {PageControls} from './InventoryChoices.jsx';
function BranchSetup({api,ctx,onFailure,branchId,navigate}){
 const path='/v1/company-start/'+branchId;
 const state=useSingleResult(api,path,r=>{if(r.branch?.id!==branchId||r.financialEffect!=='none'||!Array.isArray(r.tasks))throw Error('Branch setup could not be verified.');return [r];},onFailure);
 const report=state.items[0],next=report?.tasks.find(t=>!t.done);
 return <><PageControls page={state} label="More setup actions"/>{report&&<>
 {next?<p>Next for your account · <button type="button" className="text-button" onClick={()=>navigate(next.page)}>{next.label}</button></p>:<p>{report.tasks.length?'Your available first-week actions are complete.':'No setup actions are available for this account.'}</p>}
 {report.tasks.some(t=>t.key==='vendor')&&<StartupDuplicates {...{api,onFailure,branchId}}/>}
 {report.tasks.some(t=>t.key==='crew')&&<FirstCrewWeek {...{api,onFailure,branchId}}/>}
 {availableOverviewWorkspaces(ctx.grants).some(w=>w.page==='Financial foundation')&&<PilotDecision {...{api,ctx,onFailure,branchId}}/>}
 {ctx.grants.includes('finance:entity')&&<PilotAuthorization {...{api,ctx,onFailure,branchId}}/>}
 {availableOverviewWorkspaces(ctx.grants).some(w=>w.page==='Financial foundation')&&['finance:export','leads:read','billing:read','claim-collections:read'].every(g=>ctx.grants.includes(g))&&<PilotPacket {...{api,ctx,onFailure,branchId}}/>}
 <WeeklyExceptions {...{api,onFailure,branchId}}/>
 <BranchClock key={report.clock?.revision??0} {...{api,ctx,onFailure,branchId}} saved={report.clock} onSaved={state.retry}/>
 <ul>{report.tasks.map(t=><li key={t.key}>{t.label} · {t.done?'Recorded':'Open'}</li>)}</ul></>}</>;
}
export default function CompanyStart({api,ctx,scope,onFailure,navigate}){
 const branches=(scope.branches??[]).filter(b=>ctx.branchIds.includes(b.id)&&!b.disabledAt);const [selected,set]=useState('');
 if(!ctx.grants.includes('jobs:read')||!branches.length)return null;
 const branchId=branches.some(b=>b.id===selected)?selected:branches[0].id;
 return <details className="card padded"><summary>First operating week</summary><label>Setup branch<select value={branchId} onChange={e=>set(e.target.value)}>{branches.map(b=><option key={b.id} value={b.id}>{b.name}</option>)}</select></label><BranchSetup key={branchId} {...{api,ctx,onFailure,branchId,navigate}}/></details>;
}
