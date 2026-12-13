import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import path from 'node:path';
import {createIdentityService,identityEnvironment} from '../../dist/src/auth/identity.js';
import {createApp} from '../../dist/src/http/app.js';
import {registerWeb} from '../../dist/src/http/web.js';
import {testIssuer} from '../../dist/tests/helpers/issuer.js';
import {serviceTicketFixture} from '../../dist/tests/helpers/service-ticket-fixture.js';
import {addDispatchJob} from '../../dist/tests/helpers/service-dispatch-fixture.js';
import {caseValues,registrationValues,sectionCases} from '../../dist/tests/helpers/roof-section-cases.js';

export const button=(page,name)=>page.getByRole('button',{name,exact:true});
export const field=(page,name)=>page.getByLabel(name,{exact:true});
export const ref=key=>({$ref:key});

export async function roofReportBrowser(run){
  assert.equal(process.env.ROOF_BROWSER_SYNTHETIC,'roof_phase2a_synthetic');
  for(const key of ['DATABASE_URL','MIGRATION_DATABASE_URL']){
    const url=new URL(process.env[key]);
    assert.equal(url.hostname,'127.0.0.1');assert.equal(url.pathname,'/roof_phase2a_test');
  }
  const {chromium}=await import(process.env.ROOF_PLAYWRIGHT??'playwright');
  const issuer=await testIssuer(),f=await serviceTicketFixture(issuer.url),origin='http://127.0.0.1:8897';
  let app,browser;
  try{
    const before=await f.effects();
    const identity=await createIdentityService(f.db.pool,{...identityEnvironment({NODE_ENV:'test',ROOF_AUTH_ORIGIN:origin,
      ROOF_OIDC_ISSUER:issuer.url,ROOF_OIDC_CLIENT_ID:'roof-test',ROOF_AUTH_INSECURE_LOOPBACK:'true'}),afterLogin:'/workspace'});
    app=createApp({pool:f.db.pool,identity});await registerWeb(app,path.resolve('../../dist'));
    await app.listen({host:'127.0.0.1',port:8897});
    browser=await chromium.launch({executablePath:process.env.ROOF_CHROME,headless:true});
    const page=await browser.newPage({timezoneId:'America/Chicago'}),errors=[],writes=[];
    page.on('pageerror',error=>errors.push(error.message));
    page.on('request',request=>{
      if(request.method()!=='GET'&&/\/v1\/jobs\/[^/]+\/roof-sections(?:\/|$)/.test(new URL(request.url()).pathname))writes.push(request.url());
    });
    page.setDefaultTimeout(15000);
    const post=(url,payload,actor='writer')=>f.app.inject({method:'POST',url,headers:{authorization:actor,'idempotency-key':randomUUID()},payload});
    async function section(name,job=f.job,actor='writer'){
      const base=j=>'/v1/jobs/'+j.id+'/roof-sections';
      const registration=await post(base(job),{jobRevision:job.revision,values:{...registrationValues,name}},actor);
      assert.equal(registration.statusCode,201,registration.body);
      let section=registration.json().section;
      const refs=new Map([['P7DI',registration.json().event.id]]);
      async function save(phase,changes={},sourceJob=job,alias=phase){
        const sample=sectionCases[phase];assert.ok(sample,'Released section case '+phase+' required');
        const values=caseValues({...sample.values,...changes},refs);
        const response=await post(base(sourceJob)+'/'+section.id+'/observations/'+sample.kind,
          {expectedRevision:section.revision,expectedSha256:section.latestSha256,values},actor);
        assert.equal(response.statusCode,201,response.body);
        const result=response.json();section=result.section;refs.set(alias,result.event.id);
        return result.event;
      }
      async function seed(...keys){
        for(const key of keys){if(refs.has(key))continue;await seed(...sectionCases[key].requires??[]);await save(key);}
      }
      return {id:section.id,name,save,seed};
    }
    async function login(){
      issuer.control.subject='observer';await page.goto(origin+'/workspace');
      await page.getByRole('link',{name:'Sign in to RoofUs',exact:true}).click();
      await button(page.getByRole('navigation',{name:'Main navigation'}),'Jobs').click();
    }
    async function jobAtSameSite(number){
      const response=await post('/v1/operating-records/jobs',{branchId:f.job.branchId,customerId:f.customer.id,propertyId:f.property.id,number,name:'Work order '+number});
      assert.equal(response.statusCode,201,response.body);return response.json().record;
    }
    async function detail(region,row,event,evidence,back){
      const [response]=await Promise.all([page.waitForResponse(r=>{
        const u=new URL(r.url());return r.request().method()==='GET'&&u.pathname.endsWith('/events/'+event.id)&&u.searchParams.get('expectedSha256')===event.sha256;
      }),button(row,'Open source entry').click()]);
      assert.equal(response.status(),200,await response.text());
      assert.equal((await response.json()).event.sha256,event.sha256);
      await page.getByText(evidence,{exact:true}).waitFor();
      assert.equal(await button(page,'Save section entry').count(),0);
      await button(page,back).click();await region.waitFor();
    }
    await run({f,page,post,section,login,jobAtSameSite,detail,offsite:()=>addDispatchJob(f,'REPORT-PRIVATE','offsite')});
    assert.deepEqual(await f.effects(),before);assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  }finally{await browser?.close();app?.server.closeAllConnections();await app?.close();await f.close();await issuer.close();}
}
