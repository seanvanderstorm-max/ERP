import {test} from 'node:test';
import assert from 'node:assert/strict';
import {testIssuer} from './helpers/issuer.js';

test('interactive synthetic preview requires admin/admin and rejects an incorrect password',async()=>{
  const issuer=await testIssuer({interactiveLogin:true});
  try{
    const url=new URL(issuer.url+'/authorize');
    for(const [key,value] of Object.entries({client_id:'roof-test',redirect_uri:'http://127.0.0.1:8787/auth/callback',state:'test-state',nonce:'test-nonce',code_challenge:'test-challenge',code_challenge_method:'S256'}))url.searchParams.set(key,value);
    const form=await fetch(url,{redirect:'manual'});assert.equal(form.status,200);assert.match(await form.text(),/name="username"/);
    const denied=await fetch(url,{method:'POST',body:new URLSearchParams({username:'admin',password:'incorrect'}),redirect:'manual'});assert.equal(denied.status,401);assert.equal(denied.headers.get('location'),null);
    const accepted=await fetch(url,{method:'POST',body:new URLSearchParams({username:'admin',password:'admin'}),redirect:'manual'});assert.equal(accepted.status,302);
    const location=new URL(accepted.headers.get('location')!);assert.equal(location.searchParams.get('state'),'test-state');assert.ok(location.searchParams.get('code'));
  }finally{await issuer.close();}
});
