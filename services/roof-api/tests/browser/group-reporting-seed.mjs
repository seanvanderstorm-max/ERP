import {groupReportingFixture} from '../../dist/tests/helpers/group-reporting-fixture.js';
import {groupSeed} from '../../dist/tests/helpers/fixture-group-reporting.js';
import {choose,sourceScope} from './group-reporting-driver.mjs';

export async function withGroups({db,login},through,run,{entity='group',prepare}={}){
  const f=await groupReportingFixture(db);
  try{
    const state=await groupSeed(f,through),extra=prepare?await prepare(f,state):{};
    const user=await login('controller',entity==='source'?{scope:sourceScope}:{});
    await choose(user,state[entity].workbookId);
    return await run({f,state,user,extra,db,login});
  }finally{await f.close();}
}
