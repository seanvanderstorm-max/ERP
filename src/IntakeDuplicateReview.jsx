import React,{useState} from 'react';
import StartupDuplicates from './StartupDuplicates.jsx';
export default function IntakeDuplicateReview({api,onFailure,branchId,type}){
 const [kind,set]=useState(type==='properties'?'property':'customer');
 return <div><label>Intake candidate category<select value={kind} onChange={e=>set(e.target.value)}><option value="customer">Customers</option><option value="property">Properties</option></select></label><StartupDuplicates key={kind} {...{api,onFailure,branchId,kind}}/></div>;
}