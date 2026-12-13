const cents=value=>typeof value==='string'&&/^-?\d+$/.test(value);
export function validateCostPage(raw,cutoff){
  if(!raw||raw.financialEffect!=='none'||!Array.isArray(raw.items)||raw.items.some(r=>{
    if(!r||typeof r.jobId!=='string'||typeof r.title!=='string'||r.cutoff!==cutoff)return true;
    if([r.budgetCents,r.actualCents,r.varianceCents].some(v=>v!==null&&!cents(v)))return true;
    return r.budgetCents===null||r.actualCents===null?r.varianceCents!==null:
      r.varianceCents===null||BigInt(r.varianceCents)!==BigInt(r.actualCents)-BigInt(r.budgetCents);
  }))throw Error('The job-cost figures could not be verified. Refresh to try again.');
  return raw.items;
}
export function summarySource(status,source){
  const labels={missing:'No review for this cutoff',conflicting_reviews:'Budget reviews disagree',incomplete:'Some job costs have not been reviewed',needs_refresh:'Update the cost review for this cutoff',restricted:'Source access required',documented:'Documented costs',reviewed:'Reviewed budget'};
  return [labels[status]??String(status??'').replaceAll('_',' '),source?.title??source?.reference].filter(Boolean).join(' · ');
}
