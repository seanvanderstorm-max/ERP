import Fastify from 'fastify';
import {generateKeyPair, exportJWK, SignJWT, calculateJwkThumbprint} from 'jose';
import {createHash,randomUUID} from 'node:crypto';

// Controlled protocol peer, exclusively in tests. No real user or provider credentials.
export async function testIssuer({interactiveLogin=false}:{interactiveLogin?:boolean}={}){
  const app=Fastify({logger:false});
  let keys=await generateKeyPair('RS256');
  let kid=await calculateJwkThumbprint(await exportJWK(keys.publicKey));
  let next=await generateKeyPair('RS256');
  let nextKid=await calculateJwkThumbprint(await exportJWK(next.publicKey));
  let base='';
  const codes=new Map<string,URLSearchParams>();
  const control={subject:'test-user-a',fault:'',pkceChecked:false,async rotate(){keys=next;kid=nextKid;next=await generateKeyPair('RS256');nextKid=await calculateJwkThumbprint(await exportJWK(next.publicKey));}};
  app.get('/.well-known/openid-configuration',async()=>({issuer:base,authorization_endpoint:base+'/authorize',token_endpoint:base+'/token',jwks_uri:base+'/jwks',response_types_supported:['code'],subject_types_supported:['public'],id_token_signing_alg_values_supported:['RS256'],token_endpoint_auth_methods_supported:['none'],code_challenge_methods_supported:['S256']}));
  app.get('/jwks',async()=>({keys:[{...await exportJWK(keys.publicKey),kid,alg:'RS256',use:'sig'},{...await exportJWK(next.publicKey),kid:nextKid,alg:'RS256',use:'sig'}]}));
  function authorize(params:URLSearchParams){
    const code=randomUUID();codes.set(code,params);
    const destination=new URL(params.get('redirect_uri')!);destination.searchParams.set('code',code);destination.searchParams.set('state',params.get('state')!);
    return destination.href;
  }
  const escape=(value:string)=>value.replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]!));
  function loginForm(action:string,failed=false){return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in — RoofUs</title><style>body{margin:0;background:#08111a;color:#e6edf5;font:15px system-ui,sans-serif}header{text-align:center;padding:27px;border-bottom:1px solid #243b49;font-size:28px;font-weight:800}header span{color:#22c58b}main{max-width:370px;margin:9vh auto;padding:32px;border:1px solid #243b49;border-radius:14px;background:#0e1b25}h1{font-size:25px}p{font-size:13px;color:#94a3b8;line-height:1.7}label{display:block;margin:22px 0 8px;font-size:13px}input{box-sizing:border-box;width:100%;padding:13px;background:#08111a;border:1px solid #345262;border-radius:8px;color:#fff;font:inherit}button{margin-top:26px;width:100%;padding:13px;border:0;border-radius:8px;background:#22c58b;color:#07251a;font-weight:700;cursor:pointer}.error{color:#ffc4c4}a{color:#94a3b8}</style></head><body><header>Roof<span>Us</span></header><main><h1>Sign in to RoofUs</h1><p>Local synthetic preview · Username: admin · Password: admin</p>${failed?'<p class="error" role="alert">Incorrect username or password. Try again.</p>':''}<form method="post" action="${escape(action)}"><label for="username">Username</label><input id="username" name="username" autocomplete="username" required autofocus><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required><button type="submit">Sign in</button></form></main></body></html>`;}
  app.addHook('onSend',async(_request,reply,payload)=>{reply.header('cache-control','no-store').header('referrer-policy','no-referrer').header('content-security-policy',"default-src 'none'; style-src 'unsafe-inline'; form-action 'self' http://127.0.0.1:8787; base-uri 'none'; frame-ancestors 'none'");return payload;});
  app.get('/authorize',async(request,reply)=>{
    if(interactiveLogin)return reply.type('text/html').send(loginForm(request.url));
    return reply.redirect(authorize(new URL(base+request.url).searchParams));
  });
  app.addContentTypeParser('application/x-www-form-urlencoded',{parseAs:'string'},(_request,body,done)=>done(null,new URLSearchParams(String(body))));
  app.post('/authorize',async(request,reply)=>{
    if(!interactiveLogin)return reply.code(404).send({error:'not_found'});
    const body=request.body as URLSearchParams;
    if(!(body instanceof URLSearchParams)||body.get('username')!=='admin'||body.get('password')!=='admin')return reply.code(401).type('text/html').send(loginForm(request.url,true));
    return reply.redirect(authorize(new URL(base+request.url).searchParams));
  });
  app.post('/token',async(request,reply)=>{
    const body=request.body as URLSearchParams,params=codes.get(body.get('code')!);codes.delete(body.get('code')!);
    if(!params||body.get('grant_type')!=='authorization_code'||body.get('redirect_uri')!==params.get('redirect_uri')||body.get('client_id')!=='roof-test'||createHash('sha256').update(body.get('code_verifier')??'').digest('base64url')!==params.get('code_challenge'))return reply.code(400).send({error:'invalid_grant'});
    control.pkceChecked=true;
    const signing=control.fault==='signature'?(await generateKeyPair('RS256')).privateKey:keys.privateKey;
    const token=await new SignJWT({nonce:control.fault==='nonce'?'wrong':params.get('nonce')})
      .setProtectedHeader({alg:'RS256',kid}).setIssuer(control.fault==='issuer'?'https://wrong.invalid':base)
      .setAudience(control.fault==='audience'?'wrong-client':'roof-test').setSubject(control.subject)
      .setIssuedAt().setExpirationTime(control.fault==='expired'?Math.floor(Date.now()/1000)-3600:'5m').sign(signing);
    return {access_token:'discard-this-test-token',token_type:'Bearer',expires_in:300,id_token:token};
  });
  base=await app.listen({host:'127.0.0.1',port:0});
  return {url:base,control,close:()=>app.close()};
}
