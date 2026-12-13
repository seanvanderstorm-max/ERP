import {useCallback,useEffect,useRef,useState} from 'react';
export function useInvoiceReminderHold(api,context,active){
 const pin=context.reminderPin,job=context.reminderJob,allowed=context.canReadHolds;
 const key=active&&pin?[job,pin.invoiceId,pin.invoiceVersionId,pin.customerId].join('/'):null;
 const [state,setState]=useState(null),seq=useRef(0);
 const verify=useCallback(async()=>{
  if(!key)return true;
  const n=++seq.current;
  try{
   if(!allowed)throw Error('A collections team member must verify dispute status before this reminder.');
   const q=new URLSearchParams({version:pin.invoiceVersionId,customer:pin.customerId});
   const r=await api.request('/v1/jobs/'+job+'/collection-disputes/native/'+pin.invoiceId+'/reminder-holds?'+q);
   if(r.jobId!==job||r.invoiceId!==pin.invoiceId||r.version!==pin.invoiceVersionId||r.customer!==pin.customerId||!Array.isArray(r.holds))throw Error('Refresh dispute status before using this reminder.');
   if(seq.current!==n)return false;setState({key,holds:r.holds,message:r.holds.length?'Routine collection reminder on hold.':''});return !r.holds.length;
  }catch(e){if(seq.current===n)setState({key,holds:[],message:e.message||'Dispute review unavailable.'});return false;}
 },[api,key,allowed,job,pin?.invoiceId,pin?.invoiceVersionId,pin?.customerId]);
 useEffect(()=>{setState(null);if(key)void verify();return ()=>{seq.current++;};},[key,verify]);
 const message=key?(state?.key===key?state.message:'Checking dispute status…'):'';
 return {verify,blocked:!!message,message,holds:state?.key===key?state.holds:[]};
}