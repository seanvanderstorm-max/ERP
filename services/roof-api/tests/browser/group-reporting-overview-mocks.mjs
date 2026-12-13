import {mockCatalogPage,mockCatalogCheck} from './catalog-fixture.mjs';

// Earlier releases use the retained operating-records mock. Current releases
// fetch the same 105 synthetic customers through the scoped catalog instead.
export async function handleCurrentOverviewRead(route,url,scope,lists,requested){
  const path=url.pathname,kind=path.match(/^\/v1\/workspace-catalog\/(customers|properties|jobs)$/)?.[1];
  let payload;
  if(kind){
    requested.push(kind);
    const page=new URL(url);page.searchParams.set('limit','100');
    payload=mockCatalogPage(page,lists[kind],scope);
  }else if(path==='/v1/workspace-catalog/check'){
    payload=mockCatalogCheck(route.request().postDataJSON().kinds,scope);
  }else if(path==='/v1/lead-followups'){
    payload={scope,asOf:url.searchParams.get('through'),counts:{overdue:0,dueToday:0},records:[],hasMore:false};
  }else return false;
  await route.fulfill({status:200,json:payload});return true;
}
