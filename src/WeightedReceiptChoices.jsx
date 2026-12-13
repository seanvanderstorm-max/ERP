import React,{useState} from 'react';
import InventoryOperationSource from './InventoryOperationSource.jsx';

export default function WeightedReceiptChoices({api,branch,base,onFailure,field,value,onChange}){
  const [ids,setIds]=useState(()=>[crypto.randomUUID()]);
  const rows=value??ids.map(()=>({receipt:null,weight:''}));
  function edit(index,patch){
    onChange({[field.key]:rows.map((row,i)=>i===index?{...row,...patch}:row)});
  }
  function add(){
    setIds(old=>[...old,crypto.randomUUID()]);onChange({[field.key]:[...rows,{receipt:null,weight:''}]});
  }
  function remove(index){
    setIds(old=>old.filter((_,i)=>i!==index));onChange({[field.key]:rows.filter((_,i)=>i!==index)});
  }
  return <fieldset><legend>{field.label}</legend>{ids.map((id,index)=><div key={id}>
    <InventoryOperationSource {...{api,branch,base,onFailure}} field={{key:'receipt',label:'Provisional receipt '+(index+1),referenceActions:['value_provisional_receipt'],referenceStatuses:['provisional']}}
      value={rows[index]?.receipt} onChange={patch=>edit(index,patch)}/>
    <label>Allocation weight {index+1}<input required inputMode="decimal" value={rows[index]?.weight??''} onChange={e=>edit(index,{weight:e.target.value})}/></label>
    {rows.length>1&&<button className="text-button" type="button" onClick={()=>remove(index)}>Remove receipt {index+1}</button>}</div>)}
    <button className="text-button" type="button" onClick={add}>Add receipt line</button></fieldset>;
}
