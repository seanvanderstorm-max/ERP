import React,{useState} from 'react';
import {firstJobSetup} from './lib/first-job-setup.mjs';

export default function FirstJobSetup({ctx,scope,data,api,onFailure,selection,setSelection,RecordForm,onRecord,onOpenJob}){
  const [form,setForm]=useState('');
  if(data.jobs?.length)return null;
  const guide=firstJobSetup({ctx,scope,data,selection});
  if(guide.hasActiveJob===null)return null;
  const customer=guide.customers.find(c=>c.id===selection.customerId),property=customer&&guide.properties.find(p=>p.id===selection.propertyId&&p.customerId===customer.id);
  const canCreate=type=>ctx.grants.includes(type+':create');
  const allowedForm=form==='customers'&&canCreate('customers')||form==='properties'&&customer&&canCreate('properties')||
    form==='jobs'&&property&&guide.branches.length&&canCreate('jobs');
  function saved(_,record){
    if(form==='jobs'){onOpenJob(record.id);return;}
    onRecord(form,record);
    setSelection(form==='customers'?{customerId:record.id}:{customerId:record.customerId,propertyId:record.id});
    setForm('');
  }
  return <section className="card padded protected-form" aria-label="First job setup">
    <h2>Set up your first job</h2>
    {form&&allowedForm?<RecordForm key={form} type={form} data={{...data,customers:customer?[customer]:[],properties:property?[property]:[]}}
      scope={{...scope,branches:guide.branches}} setup={{ctx,propertyId:property?.id}} {...{api,onFailure}} onSaved={saved} onCancel={()=>setForm('')}/>:
      <>
        <label>Customer for this job<select value={customer?.id??''} onChange={e=>setSelection({customerId:e.target.value})}>
          <option value="">Choose a customer</option>{guide.customers.map(c=><option key={c.id} value={c.id}>{c.displayName}</option>)}</select></label>
        {canCreate('customers')&&<button className="button secondary" onClick={()=>setForm('customers')}>Create customer</button>}
        {!customer&&!guide.customers.length&&<p>{canCreate('customers')?'Start with the customer’s name.':'A team member with customer creation access can add the first customer.'}</p>}
        {customer&&<>
          <label>Property for this job<select value={property?.id??''} onChange={e=>setSelection({customerId:customer.id,propertyId:e.target.value})}>
            <option value="">Choose a property</option>{guide.properties.filter(p=>p.customerId===customer.id).map(p=>
              <option key={p.id} value={p.id}>{p.addressLine1}, {p.city}, {p.stateCode} {p.postalCode}</option>)}</select></label>
          {canCreate('properties')&&<button className="button secondary" onClick={()=>setForm('properties')}>Create property</button>}
          {!property&&!guide.properties.length&&<p>{canCreate('properties')?'Add the property address for this customer.':'A team member with property creation access can add this customer’s property.'}</p>}
        </>}
        {property&&(guide.branches.length&&canCreate('jobs')?<button className="button primary" onClick={()=>setForm('jobs')}>Create first job</button>:
          <p>{!guide.branches.length?'An accessible branch is needed to create the job.':'A team member with job creation access can create the job.'}</p>)}
      </>}
  </section>;
}
