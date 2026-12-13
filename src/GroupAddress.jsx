import React,{useState} from 'react';

export default function GroupAddress({entity}){
  const [state,notice]=useState('');
  async function copy(){
    try{await navigator.clipboard.writeText(entity);notice('Entity ID copied.');}
    catch{notice('Select the entity ID to copy it.');}
  }
  return <details><summary>Your reporting entity ID</summary><p>A parent company can address a reporting invitation to this ID.</p>
    <p><code>{entity}</code> <button className="text-button" type="button" onClick={copy}>Copy entity ID</button></p>
    {state&&<p role="status">{state}</p>}</details>;
}
