import {availableOverviewWorkspaces} from './workspace-overview.mjs';

export function availableCashSections(grants){
  const has=new Set(grants);
  const sections=[], destinations=new Set(availableOverviewWorkspaces(grants).map(row=>row.page));
  if(destinations.has('Financial foundation'))sections.push({id:'forecast',label:'13-week forecast'});
  if(destinations.has('Customer billing')&&has.has('cash:read')&&has.has('ar-shadow:read'))sections.push({id:'payments',label:'Payments received'});
  if(destinations.has('Job costs')&&has.has('finance:read'))sections.push({id:'costs',label:'Job budget vs. actuals'});
  return sections;
}
