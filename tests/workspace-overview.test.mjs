import test from 'node:test';
import assert from 'node:assert/strict';
import {overviewWorkspaces,availableOverviewWorkspaces,overviewHealth,localCalendarDay,delayUntilNextLocalDay} from '../src/lib/workspace-overview.mjs';

test('overview exposes only destinations with every required grant',()=>{
 const all=[...new Set(overviewWorkspaces.flatMap(w=>w.grants))];
 assert.equal(availableOverviewWorkspaces(all).length,overviewWorkspaces.length);
 assert.deepEqual(availableOverviewWorkspaces([]),[]);
 for(const workspace of overviewWorkspaces){
  assert.ok(availableOverviewWorkspaces(workspace.grants).some(w=>w.page===workspace.page));
  for(const denied of workspace.grants)assert.ok(!availableOverviewWorkspaces(workspace.grants.filter(g=>g!==denied)).some(w=>w.page===workspace.page),`${workspace.page} must require ${denied}`);
 }
 assert.ok(!availableOverviewWorkspaces(['finance:read','finance:entity','jobs:read']).some(w=>w.page==='Financial foundation'));
 assert.ok(!availableOverviewWorkspaces(['estimates:read']).some(w=>w.page==='Estimates'));
});

test('readiness never infers scanner or pilot availability from missing or malformed health',()=>{
 assert.deepEqual(overviewHealth(null),{scanner:'unknown',pilot:'unknown'});
 assert.deepEqual(overviewHealth({service:'roof-operational-api',scannerConfigured:false}),{scanner:'unknown',pilot:'unknown'});
 assert.deepEqual(overviewHealth({service:'other',scannerConfigured:true,realDataReady:true}),{scanner:'unknown',pilot:'unknown'});
 assert.deepEqual(overviewHealth({service:'roof-operational-api',scannerConfigured:false,realDataReady:false}),{scanner:'not-configured',pilot:'not-ready'});
 assert.deepEqual(overviewHealth({service:'roof-operational-api',scannerConfigured:true,realDataReady:true}),{scanner:'configured',pilot:'reported-ready'});
});
test('follow-up clock uses local calendar dates and schedules the next refresh after midnight',()=>{
 const late=new Date(2026,0,9,23,59,30);assert.equal(localCalendarDay(late),'2026-01-09');assert.equal(delayUntilNextLocalDay(late),31000);
 const early=new Date(2026,10,3,0,0,0);assert.equal(localCalendarDay(early),'2026-11-03');assert.ok(delayUntilNextLocalDay(early)>0&&delayUntilNextLocalDay(early)<=26*60*60*1000);
});
