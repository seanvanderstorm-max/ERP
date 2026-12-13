import React,{useEffect,useRef,useState} from 'react';

const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const empty={query:'',items:[],cursor:null,done:false,scanned:0,error:'',busy:false};

export function useCashSearch(api,path,onFailure){
  const [result,setResult]=useState(empty);
  const active=useRef(null);
  useEffect(()=>()=>active.current?.abort(),[api,path]);
  function clear(){active.current?.abort();active.current=null;setResult(empty);}
  function stop(){active.current?.abort();active.current=null;setResult(old=>({...old,busy:false}));}
  async function run(text,more=false){
    const query=text.trim().toLocaleLowerCase('en-US');
    if(!query){clear();return;}
    active.current?.abort();const ctrl=new AbortController();active.current=ctrl;
    let cursor=more?result.cursor:null,scanned=more?result.scanned:0;
    const items=more?[...result.items]:[],target=items.length+50;
    setResult({query,items:[...items],cursor,scanned,done:false,busy:true,error:''});
    try{
      do{
        const params=new URLSearchParams({limit:'50'});
        if(cursor)params.set('afterId',cursor);
        const r=await api.request(path+(path.includes('?')?'&':'?')+params,{signal:ctrl.signal});
        if(ctrl.signal.aborted)return;
        if(!Array.isArray(r.items)||r.items.some(row=>!uuid(row.id)||typeof (row.title??row.label)!=='string')||
          r.nextAfterId!==null&&(!uuid(r.nextAfterId)||cursor&&r.nextAfterId<=cursor))
          throw Error('The search could not verify the next page of cash records.');
        for(const row of r.items)if([row.title,row.label,row.startOn,row.status].filter(Boolean).join(' ').toLocaleLowerCase('en-US').includes(query))items.push(row);
        scanned+=r.items.length;cursor=r.nextAfterId;
        setResult({query,items:[...items],cursor,scanned,done:!cursor,busy:true,error:''});
      }while(cursor&&items.length<target);
    }catch(e){if(!ctrl.signal.aborted){setResult(old=>({...old,error:e.message}));if([401,403].includes(e.status))onFailure(e);}}
    finally{if(active.current===ctrl){active.current=null;setResult(old=>({...old,busy:false}));}}
  }
  return {...result,run,clear,stop};
}

export function CashSearchControls({search,draft,disabled=false,buttonLabel}){
  return <div className="protected-actions">
    <button type="button" className="text-button" disabled={disabled||search.busy||!draft.trim()} onClick={()=>search.run(draft)}>{buttonLabel}</button>
    {search.busy&&<button type="button" className="text-button" onClick={search.stop}>Stop search</button>}
    {search.query&&<span role="status">{search.items.length.toLocaleString()} matching · {search.scanned.toLocaleString()} checked{search.done?' · Search complete':''}</span>}
    {search.query&&!search.busy&&!search.done&&<button type="button" className="text-button" disabled={disabled}
      onClick={()=>search.run(draft,true)}>Continue search</button>}
    {search.error&&<p role="alert">{search.error}</p>}
  </div>;
}
