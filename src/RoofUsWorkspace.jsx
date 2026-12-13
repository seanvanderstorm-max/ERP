import React, {useEffect, useRef, useState} from 'react';
import {LayoutDashboard, HardHat, Ruler, ChartNoAxesCombined, FileText, ShoppingCart, Landmark, Users, Receipt, CalendarCheck, Settings, Search, Bell, ChevronDown, ChevronRight, X, Menu, ArrowUpRight, ArrowRight, Building2, CircleHelp, ShieldCheck, Link2, Package, Layers, BookOpen, TrendingUp, Calculator} from 'lucide-react';

export function RoofUsHeader({search, onSearch, searchOpen, onToggleSearch, onAccount, onNotifications, notifications, onHome, mobileOpen, onToggleMenu,profileName='Sean Harris',profileRole='Sample administrator',avatar='SH',showNotifications=true,searchDisabled=false}) {
  const input = useRef(null);
  useEffect(()=>{if(searchOpen)input.current?.focus();},[searchOpen]);
  useEffect(()=>{
    const shortcut=event=>{
      if(event.defaultPrevented||document.querySelector('[role="dialog"][aria-modal="true"]'))return;
      if(event.key==='/'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!(event.target instanceof Element&&event.target.closest('input,textarea,select,[contenteditable="true"]'))){event.preventDefault();onToggleSearch(true);input.current?.focus();}
      if(event.key==='Escape'&&!mobileOpen)onToggleSearch(false);
    };
    document.addEventListener('keydown',shortcut);return()=>document.removeEventListener('keydown',shortcut);
  },[onToggleSearch,mobileOpen]);
  return <header className="roofus-header">
    <div className="roofus-header-left">
      <button className="roofus-mobile-menu" aria-label={mobileOpen?'Close navigation':'Open navigation'} aria-expanded={mobileOpen} aria-controls="roofus-navigation" onClick={onToggleMenu}>{mobileOpen?<X size={20}/>:<Menu size={20}/>}</button>
      <button className="roofus-profile" onClick={onAccount} aria-label={`Account — ${profileName}, ${profileRole}`}><span className="roofus-avatar">{avatar}</span><span className="roofus-profile-copy"><strong>{profileName}</strong><small>{profileRole}</small></span><ChevronDown size={14}/></button>
      {showNotifications&&<button className={`roofus-notifications ${notifications?'is-open':''}`} aria-label="Show notifications" aria-expanded={notifications} onClick={onNotifications}><Bell size={19}/><i/></button>}
    </div>
    <button className="roofus-wordmark" onClick={onHome} aria-label="RoofUs dashboard"><svg width="29" height="29" viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M3 15.5 16 5l13 10.5M7 13v14h18V13" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"/><path d="M13 27v-9h6v9M11 11l5-4 5 4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg><span>Roof<span className="roofus-wordmark-us">Us</span></span></button>
    <div className={`roofus-search ${searchOpen?'is-open':''}`}><Search size={18}/><input ref={input} disabled={searchDisabled} aria-label="Search jobs and customers" placeholder="Search jobs, clients, or job numbers…" value={search} onChange={e=>onSearch(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')onToggleSearch(false);}}/>{search?<button aria-label="Clear search" onClick={()=>onSearch('')}><X size={15}/></button>:<kbd>/</kbd>}<button className="roofus-search-close" aria-label="Close search" onClick={()=>onToggleSearch(false)}><X size={18}/></button></div>
    <button className="roofus-mobile-search" aria-label="Search jobs and customers" aria-expanded={searchOpen} onClick={()=>onToggleSearch(!searchOpen)}><Search size={20}/></button>
  </header>;
}

const primary = [['Dashboard','Overview',LayoutDashboard],['Jobs','Jobs',HardHat],['Estimating','Sales',Ruler],['Financials','Reports',ChartNoAxesCombined],['Invoices','Invoices',FileText],['Purchase orders','Purchasing',ShoppingCart]];
const additional = [['General ledger','Ledger',BookOpen],['Forecasting','Forecasting',TrendingUp],['Bills','Bills',Receipt],['Banking','Banking',Landmark],['Workforce','Workforce',Users],['Period close','Close',CalendarCheck],['Integration evidence','Integrations',Layers]];
const workspaceGroups = [
  ['Workspace', [
    ['Workspace', 'Overview', LayoutDashboard]
  ]],
  ['Sales and contracts', [
    ['Leads', 'Leads', TrendingUp],
    ['Customers', 'Customers', Users],
    ['Properties', 'Properties', Building2],
    ['Inspections', 'Inspections', CalendarCheck],
    ['Takeoffs', 'Takeoffs', Calculator],
    ['Estimates', 'Estimates', Calculator],
    ['Proposals', 'Proposals', FileText],
    ['Deliveries', 'Deliveries', ShieldCheck],
    ['Contracts', 'Contracts', FileText],
    ['Insurance claims', 'Insurance claims', ShieldCheck]
  ]],
  ['Jobs and field work', [
    ['Jobs', 'Jobs', HardHat],
    ['Production', 'Production', HardHat],
    ['Field records', 'Field records', FileText],
    ['Progress & closeout', 'Progress & closeout', ShieldCheck],
    ['Job costs', 'Job costs', Calculator]
  ]],
  ['Purchasing and inventory', [
    ['Purchasing', 'Purchasing', FileText],
    ['Material receipts', 'Material receipts', FileText],
    ['Delivery resolution', 'Delivery resolution', FileText],
    ['Inventory & stock counts', 'Physical stock counts', Layers, 'inventory'],
    ['My recounts', 'My recounts', Layers]
  ]],
  ['Customers and suppliers', [
    ['Customer billing', 'Customer billing', FileText],
    ['Customer AR ledger', 'Customer AR ledger', Calculator],
    ['Customer statements', 'Customer statements', FileText],
    ['Bills & credits', 'Bills & credits', FileText],
    ['Shadow ledger', 'Shadow ledger', Calculator],
    ['Supplier payments', 'Supplier payments', FileText],
    ['Supplier payment ledger', 'Supplier payment ledger', Calculator],
    ['Supplier statements', 'Supplier statements', FileText]
  ]],
  ['Cash and banking', [
    ['Cash forecast', 'Cash forecast', ChartNoAxesCombined, 'cash'],
    ['Cash shadow ledger', 'Cash shadow ledger', Calculator],
    ['Bank preparation', 'Bank preparation', Landmark],
    ['Bank review', 'Bank review', Landmark],
    ['Bank adjustments', 'Bank adjustments', Landmark],
    ['Bank adjustment ledger', 'Bank adjustment ledger', Landmark]
  ]],
  ['Planning and reporting', [
    ['Group reporting', 'Group reporting', Layers, 'reporting'],
    ['Operating budgets', 'Operating budgets', ChartNoAxesCombined, 'reporting'],
    ['Comparative statements', 'Comparative statements', FileText, 'reporting'],
    ['Management statements', 'Management statements', ChartNoAxesCombined, 'reporting']
  ]],
  ['Setup and transfers', [
    ['Accounting handoff', 'Accounting handoff', ShieldCheck],
    ['Financial foundation', 'Financial foundation', Calculator],
    ['Opening balances', 'Opening balances', Landmark],
    ['Import & export', 'Bulk transfer', FileText]
  ]]
];
// Only stable workspace destinations may be bookmarked. Record IDs and search text stay in memory.
const otherPages=['Settings','Service dispatch','Maintenance visits','Service billing queue','Warranty work queue',
  'Agreement work queue','Collection follow-up queue','Controller collection exceptions','WIP recognition policies',
  'Forecast loss queue','Controller workpaper exceptions','Controller handoff'];
const routes=new Map([...workspaceGroups.flatMap(([,entries])=>entries.map(([,target])=>target)),...otherPages]
  .map(target=>[target==='Physical stock counts'?'inventory':target.toLowerCase().replaceAll(' & ','-and-').replaceAll(' ','-'),target]));

export function workspacePageFromLocation(){
  return routes.get(new URL(window.location.href).searchParams.get('view'))??'Overview';
}
export function rememberWorkspacePage(target,replace=false){
  const url=new URL(window.location.href);
  const route=[...routes].find(([,page])=>page===target);
  if (!route) return;
  if(target==='Overview')url.searchParams.delete('view');
  else url.searchParams.set('view',route[0]);
  url.hash='';
  if(url.href!==window.location.href)window.history[replace?'replaceState':'pushState'](null,'',url);
}
// Minimum read access for entering each page. Individual records and actions still use their own authorization.
const pageReadGrant={
  Customers:'customers',Properties:'properties',Leads:'leads',Inspections:'inspections',Takeoffs:'takeoffs',
  Estimates:'estimates',Proposals:'proposals',Deliveries:'deliveries',Jobs:'jobs','Insurance claims':'claims',
  Purchasing:'purchasing','Material receipts':'material-receipts','Delivery resolution':'delivery-resolution',
  Production:'production','Field records':'field','Progress & closeout':'completion','Job costs':'cost',
  'Accounting handoff':'handoff','Financial foundation':'finance','Bills & credits':'payables','Shadow ledger':'shadow',
  'Customer billing':'billing','Customer AR ledger':'ar-shadow','Cash shadow ledger':'cash-shadow',
  'Supplier payments':'disbursements','Supplier payment ledger':'disbursement-shadow','Supplier statements':'supplier-statements',
  'Bank preparation':'bank-preparation','Bank review':'bank-reviews','Bank adjustments':'bank-adjustments',
  'Bank adjustment ledger':'bank-adjustment-shadow','Customer statements':'statements','Opening balances':'openings'
};
export function workspacePageVisible(target,gates,grants){
  const entry=workspaceGroups.flatMap(([,entries])=>entries).find(([,page])=>page===target);
  if(entry?.[3]&&!gates[entry[3]])return false;
  if(!grants)return true;
  if(target==='Contracts')return grants.includes('jobs:read')&&(grants.includes('contracts:read')||
    grants.includes('claims:read')&&grants.includes('supplements:read'));
  return !pageReadGrant[target]||grants.includes(pageReadGrant[target]+':read');
}

export function RoofUsNavigation({page, navigate, mobileOpen, onClose, onCompany, onHelp,protectedMode=false,grants,showInventory=false,showCashForecast=false,showCash=false,workspaceName='Ridgeline Roofing'}) {
  const [expanded,setExpanded]=useState(false);
  const [compact,setCompact]=useState(()=>window.matchMedia('(max-width:900px)').matches);
  const gates={inventory:showInventory,cash:showCash,reporting:showCashForecast};
  const drawer=useRef(null);
  useEffect(()=>{
    const active=drawer.current?.querySelector('button[aria-current="page"]')?.closest('details');
    if(active)active.open=true;
  },[page]);
  const additionalActive=additional.some(([,target])=>target===page);
  useEffect(()=>{
    const media=window.matchMedia('(max-width:900px)');const update=()=>setCompact(media.matches);
    media.addEventListener('change',update);return()=>media.removeEventListener('change',update);
  },[]);
  useEffect(()=>{if(additionalActive)setExpanded(true);},[page]);
  useEffect(()=>{
    if(!compact||!mobileOpen)return;
    drawer.current?.querySelector('button')?.focus();
    const key=event=>{
      if(event.key==='Escape'){event.preventDefault();onClose();requestAnimationFrame(()=>document.querySelector('.roofus-mobile-menu')?.focus());}
      if(event.key==='Tab'){
        const buttons=[...drawer.current.querySelectorAll('button,a[href],summary')].filter(el=>el.getClientRects().length&&!el.disabled);
        const first=buttons[0],last=buttons.at(-1);
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
      }
    };
    document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key);
  },[compact,mobileOpen,onClose]);
  const link=([label,target,Icon])=><button key={target} className={`roofus-nav-link ${page===target||(target==='Jobs'&&page==='Job workspace')?'active':''}`} aria-current={page===target||(target==='Jobs'&&page==='Job workspace')?'page':undefined} onClick={()=>{navigate(target);onClose();}}><Icon size={18}/><span>{label}</span>{(page===target||(target==='Jobs'&&page==='Job workspace'))&&<span className="roofus-nav-current"/>}</button>;
  return <>{mobileOpen&&<button className="roofus-nav-scrim" onClick={onClose} aria-label="Close navigation"/>}<aside ref={drawer} id="roofus-navigation" inert={compact&&!mobileOpen} aria-hidden={compact&&!mobileOpen?true:undefined} className={`roofus-navigation ${mobileOpen?'is-open':''}`} aria-label="Workspace navigation">
    <button className="roofus-workspace" onClick={onCompany}><span className="roofus-company-icon"><Building2 size={20}/></span><span><strong>{workspaceName}</strong><small>{protectedMode?'Protected workspace':'Sample workspace'}</small></span><ChevronDown size={14}/></button>
    <div className="roofus-nav-scroll">
      {protectedMode ? <nav aria-label="Main navigation">{workspaceGroups.map(([title,entries])=>{
        const visible=entries.filter(([,target])=>workspacePageVisible(target,gates,grants));
        if (!visible.length) return null;
        return <details className="roofus-nav-group" key={title} open>
          <summary><h2 className="roofus-nav-caption">{title}</h2><ChevronDown size={13} aria-hidden="true"/></summary>
          {visible.map(link)}
        </details>;
      })}</nav> : <><div className="roofus-nav-caption">WORKSPACE</div><nav aria-label="Main navigation">{primary.map(link)}</nav></>}
      {!protectedMode&&<><button className="roofus-more" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}><Layers size={16}/><span>More tools</span><ChevronDown size={14} className={expanded?'rotated':''}/></button>
      {expanded&&<nav aria-label="Additional tools" className="roofus-extra-tools">{additional.map(link)}</nav>}
      <div className="roofus-nav-caption">CONNECTIONS</div><nav aria-label="Connections">{link(['QuickBooks','QuickBooks',Link2])}{link(['Beacon','Beacon',Package])}</nav></>}
      <div className="roofus-nav-divider"/><nav aria-label="Administration">{link([protectedMode?'Access & session':'Settings','Settings',Settings])}</nav>
      {protectedMode&&<a className="roofus-nav-link" href="/demo"><BookOpen size={18}/><span>Sample accounting</span><ArrowUpRight size={14}/></a>}
    </div>
    <div className="roofus-nav-footer"><div><span className="roofus-status-dot"/>{protectedMode?'Server-owned records':'Synthetic workspace'}<ShieldCheck size={14}/></div>{!protectedMode&&<a className="roofus-nav-link" href="/workspace"><ShieldCheck size={16}/><span>Protected workspace</span></a>}<button onClick={onHelp}><CircleHelp size={16}/><span>Help &amp; information</span><ArrowUpRight size={14}/></button></div>
  </aside></>;
}

const connections={
  QuickBooks:{initials:'qb',eyebrow:'ACCOUNTING',title:'Your books, connected.',description:'Bring job costs, invoices, and payments together with a controlled accounting connection.',color:'green',purpose:'Accounting system',rows:[['Customers & jobs','Stable customer and job references','Not configured'],['Invoices & payments','Approved documents and settlement references','Not configured'],['Job costs','Mapped accounts, cost codes, and source evidence','Not configured']],setup:['Confirm your QuickBooks edition','Choose the accounting entity','Review account and cost-code mappings','Validate a reconciled sample exchange'],note:'QuickBooks is optional. If your company chooses this connection, confirm the edition and access before exchanging records.'},
  Beacon:{initials:'B',eyebrow:'MATERIALS & SUPPLY',title:'From material list to jobsite.',description:'Keep supplier pricing, purchase orders, and delivery updates close to the work they support.',color:'blue',purpose:'Supplier connection',rows:[['Branch catalog & pricing','Approved supplier catalog and account pricing','Not configured'],['Purchase orders','Reviewed orders and supplier acknowledgments','Not configured'],['Deliveries & returns','Receipt evidence, shortages, and credit references','Not configured']],setup:['Confirm your supplier account and branch','Validate available integration access','Map products and purchase units','Test ordering and delivery reconciliation'],note:'The supplier connection requires verified account access and a supported integration agreement. Prices and availability are not live in this workspace.'}
};
export function ConnectionWorkspace({name,navigate}) {
  const c=connections[name];
  return <div className="roofus-connection"><div className="roofus-connection-hero"><div><div className="eyebrow">{c.eyebrow}</div><h1>{name}</h1><p>{c.description}</p></div><span className="roofus-connection-status"><span/>Not connected</span></div>
    <section className="card padded roofus-connection-banner"><span className={`roofus-provider-logo ${c.color}`}>{c.initials}</span><div><div className="roofus-provider-type">{c.purpose}</div><h2>{c.title}</h2><p>{c.note}</p></div><div className="roofus-connection-action"><button className="button secondary" disabled>Connect {name}</button><small>Connection setup is not available in this sample.</small></div></section>
    <div className="two-column"><section className="card padded"><div className="section-head"><div><h2>Connection scope</h2><p>What the verified connection will support</p></div><Link2 size={19}/></div><div className="roofus-connection-rows">{c.rows.map(([title,description,status])=><div key={title}><span className="roofus-connection-row-icon"><FileText size={17}/></span><div><strong>{title}</strong><p>{description}</p></div><span className="roofus-config-status">{status}</span></div>)}</div></section>
    <section className="card padded"><div className="section-head"><div><h2>Setup checklist</h2><p>Establish a dependable data connection</p></div><ShieldCheck size={19}/></div><ol className="roofus-setup-list">{c.setup.map((step,i)=><li key={step}><span>{i+1}</span>{step}</li>)}</ol><button className="text-button" onClick={()=>navigate('Settings')}>Workspace settings <ArrowRight size={14}/></button></section></div>
    <section className="card padded"><div className="section-head"><div><h2>Connection activity</h2><p>Verified requests and outcomes will appear here.</p></div><span className="roofus-config-status">No activity</span></div><div className="roofus-connection-empty"><span><Link2 size={24}/></span><h3>No connection has been established</h3><p>This workspace has not sent supplier orders or exchanged accounting records.</p></div></section>
  </div>;
}



