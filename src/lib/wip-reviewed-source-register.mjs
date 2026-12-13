import {eventPin,same} from './collection-applications.mjs';
export async function reviewedSourcePage(api,job,path,validate,after,signal){
  const q=new URLSearchParams({limit:'25'});if(after)q.set('afterId',after);
  const out=await api.request(path+'?'+q,{signal});let last=after;
  if(!Array.isArray(out?.items)||typeof out.canRecord!=='boolean')throw Error('Refresh the source register.');
  for(const e of out.items){if(!await validate(e,job)||last&&e.sourceId<=last)throw Error('A source edition could not be verified.');last=e.sourceId;}
  if(out.nextAfterId!==null&&(!out.items.length||out.nextAfterId!==last))throw Error('Refresh the source page.');return out;
}
export async function retainedSourceEdition(api,job,path,validate,target,signal){
  const v=await api.request(path+'/'+target.sourceId+'/revisions/'+target.revision,{signal}),e=v.event;
  if(!await validate(e,job)||e.sourceId!==target.sourceId||e.revision!==target.revision||target.sha256&&e.sha256!==target.sha256||
    target.id&&!same(eventPin(e),eventPin(target)))throw Error('The source evidence differs from its retained edition.');return e;
}
