import {useEffect,useState} from 'react';
export function useSingleResult(api,path,decode,onFailure){
 const [version,retry]=useState(0),[state,set]=useState({path:null,items:[],error:'',busy:true});
 useEffect(()=>{
   const ctrl=new AbortController();set({path,items:[],error:'',busy:true});
   api.request(path,{signal:ctrl.signal}).then(raw=>decode(raw)).then(items=>{
     if(!ctrl.signal.aborted)set({path,items,error:'',busy:false});
   }).catch(e=>{if(ctrl.signal.aborted)return;set({path,items:[],error:e.message,busy:false});if(e.status===401||e.status===403)onFailure(e);});
   return ()=>ctrl.abort();
 },[api,path,onFailure,version]);
 return {...(state.path===path?state:{items:[],error:'',busy:true}),next:null,retry:()=>retry(n=>n+1)};
}
