import React from 'react';

export default function ManagementChoice({field,items,value,onChange}){
  const choices=items.map(item=>({id:item.id??item.code,label:item.code?item.code+' · '+(item.label??item.code):item.label??item.name??item.id}));
  return <label>{field.label}<select aria-label={field.label} required={!field.optional} value={value??''} onChange={e=>onChange(e.target.value)}>
    <option value="">{field.optional?'Unspecified':'Choose an option'}</option>
    {choices.map(item=><option key={item.id} value={item.id}>{item.label}</option>)}</select></label>;
}
