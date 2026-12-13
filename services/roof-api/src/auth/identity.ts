import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import type {FastifyInstance,FastifyRequest} from 'fastify';
import rateLimit from '@fastify/rate-limit';
import * as oidc from 'openid-client';
import {ApiError} from '../domain/errors.js';
import type {RequestContext} from './context.js';
import {withScope} from '../db/scope.js';

type IdentityConfig=Readonly<{origin:string;issuer:string;clientId:string;clientSecret?:string;insecureLoopback:boolean;afterLogin?:'/workspace'|'/auth/session'}>;
const loopback=(url:URL)=>['127.0.0.1','[::1]','localhost'].includes(url.hostname);
export function identityEnvironment(env:Record<string,string|undefined>=process.env):IdentityConfig{
  const origin=new URL(env.ROOF_AUTH_ORIGIN??''),issuer=new URL(env.ROOF_OIDC_ISSUER??'');
  const insecure=env.ROOF_AUTH_INSECURE_LOOPBACK==='true';
  if(insecure&&env.NODE_ENV==='production')throw Error('Loopback HTTP is development-only');
  for(const url of [origin,issuer]){
    if(url.username||url.password||url.hash||url.search||(url.protocol!=='https:'&&!(insecure&&loopback(url)&&url.protocol==='http:')))throw Error('Explicit HTTPS origin and issuer required');
  }
  if(origin.pathname!=='/'||!env.ROOF_OIDC_CLIENT_ID?.trim()||env.ROOF_OIDC_CLIENT_ID.length>200)throw Error('Origin and client ID required');
  if(env.ROOF_OIDC_CLIENT_SECRET!==undefined&&!env.ROOF_OIDC_CLIENT_SECRET.trim())throw Error('Empty client secret refused');
  // OIDC issuer identifiers are exact strings; a trailing slash changes identity.
  return Object.freeze({origin:origin.origin,issuer:env.ROOF_OIDC_ISSUER!,clientId:env.ROOF_OIDC_CLIENT_ID,clientSecret:env.ROOF_OIDC_CLIENT_SECRET,insecureLoopback:insecure});
}
const random=()=>randomBytes(32).toString('base64url');
const hash=(value:string)=>createHash('sha256').update(value).digest('base64url');
const unauthorized=()=>new ApiError('UNAUTHENTICATED',401,'Authentication required');
const csrf=(token:string)=>hash('roofus-csrf:'+token);
function cookieToken(request:FastifyRequest,name:string){
  const values=(request.headers.cookie??'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(name+'='));
  if(values.length!==1)return undefined;
  const token=values[0]!.slice(name.length+1);return /^[\w-]{43}$/.test(token)?token:undefined;
}
export type IdentityService=Awaited<ReturnType<typeof createIdentityService>>;
export async function createIdentityService(pool:Pool,config:IdentityConfig){
  const callback=config.origin+'/auth/callback';
  const client=await oidc.discovery(new URL(config.issuer),config.clientId,{id_token_signed_response_alg:'RS256'},
    config.clientSecret?oidc.ClientSecretBasic(config.clientSecret):oidc.None(),{
      timeout:10,
      execute:config.insecureLoopback?[oidc.allowInsecureRequests,oidc.enableNonRepudiationChecks]:[oidc.enableNonRepudiationChecks],
      [oidc.customFetch]:async(input,options)=>{
        const url=new URL(input);
        if(url.protocol!=='https:'&&!(config.insecureLoopback&&loopback(url)&&url.protocol==='http:'))throw Error('Insecure provider endpoint refused');
        return fetch(input,{...options,body:options.body as BodyInit,redirect:'error'});
      },
    });
  const secure=new URL(config.origin).protocol==='https:';
  const prefix=secure?'__Host-':'';
  const sessionName=prefix+'roof_session',loginName=prefix+'roof_login';
  const cookie=(name:string,token:string,seconds:number)=>`${name}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${secure?'; Secure':''}`;
  async function transaction<T>(fn:(client:PoolClient)=>Promise<T>){
    const c=await pool.connect();try{await c.query('BEGIN');const result=await fn(c);await c.query('COMMIT');return result;}
    catch(e){await c.query('ROLLBACK');throw e;}finally{c.release();}
  }
  async function authenticate(request:FastifyRequest):Promise<RequestContext>{
    if(request.headers.authorization)throw unauthorized();
    const token=cookieToken(request,sessionName);if(!token)throw unauthorized();
    if(!['GET','HEAD','OPTIONS'].includes(request.method)){
      const supplied=request.headers['x-csrf-token'],expected=csrf(token);
      if(request.headers.origin!==config.origin||typeof supplied!=='string'||!/^[-\w]{43}$/.test(supplied)||!timingSafeEqual(Buffer.from(supplied),Buffer.from(expected)))throw new ApiError('FORBIDDEN',403,'Request origin and CSRF token required');
    }
    const member=(await pool.query(`UPDATE roof_ops.identity_session s SET last_seen_at=clock_timestamp()
      FROM roof_ops.identity_member m WHERE s.token_hash=$1 AND s.member_id=m.id AND s.revoked_at IS NULL
      AND s.expires_at>clock_timestamp() AND s.last_seen_at>clock_timestamp()-interval '30 minutes'
      AND m.disabled_at IS NULL AND m.issuer=$2 RETURNING m.*`,[hash(token),config.issuer])).rows[0];
    if(!member)throw unauthorized();
    const context:RequestContext={subject:member.id,tenantId:member.tenant_id,entityId:member.entity_id,branchIds:member.branch_ids,grants:member.grants,requestId:request.id};
    // Tenant suspension and branch deactivation take effect without trusting a browser claim.
    const branches=await withScope(pool,context,async c=>{
      await c.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))',[JSON.stringify(['tenant-lifecycle',context.tenantId])]);
      const tenant=(await c.query('SELECT lifecycle_state FROM roof_ops.tenant WHERE id=$1',[context.tenantId])).rows[0];
      if(tenant?.lifecycle_state!=='active')throw unauthorized();
      return (await c.query('SELECT id FROM roof_ops.branch WHERE id=ANY($1::uuid[]) AND disabled_at IS NULL',[context.branchIds])).rows.map(r=>r.id as string);
    });
    if(!branches.length)throw unauthorized();
    return {...context,branchIds:branches};
  }
  function register(app:FastifyInstance){
    app.register(async auth=>{
      await auth.register(rateLimit,{max:120,timeWindow:'1 minute',global:true});
      auth.get('/auth/login',async(_request,reply)=>{
        const token=random(),state=random(),nonce=random(),verifier=oidc.randomPKCECodeVerifier();
        const destination=oidc.buildAuthorizationUrl(client,{redirect_uri:callback,scope:'openid',state,nonce,code_challenge:await oidc.calculatePKCECodeChallenge(verifier),code_challenge_method:'S256'});
        await transaction(async c=>{
          await c.query('DELETE FROM roof_ops.identity_login WHERE expires_at<=clock_timestamp()');
          await c.query("DELETE FROM roof_ops.identity_session WHERE expires_at<=clock_timestamp() OR revoked_at IS NOT NULL OR last_seen_at<=clock_timestamp()-interval '30 minutes'");
          await c.query('INSERT INTO roof_ops.identity_login(token_hash,state,nonce,verifier) VALUES($1,$2,$3,$4)',[hash(token),state,nonce,verifier]);
        });
        return reply.header('set-cookie',cookie(loginName,token,300)).redirect(destination.href);
      });
      auth.get('/auth/callback',async(request,reply)=>{
        reply.header('set-cookie',cookie(loginName,'',0));
        const token=cookieToken(request,loginName);if(!token)throw unauthorized();
        const attempt=(await pool.query('DELETE FROM roof_ops.identity_login WHERE token_hash=$1 AND expires_at>clock_timestamp() RETURNING state,nonce,verifier',[hash(token)])).rows[0];
        if(!attempt)throw unauthorized();
        let subject:string;
        try{
          const url=new URL(request.url,config.origin);
          const tokens=await oidc.authorizationCodeGrant(client,url,{expectedState:attempt.state,expectedNonce:attempt.nonce,pkceCodeVerifier:attempt.verifier,idTokenExpected:true});
          const claims=tokens.claims();if(!claims?.sub||claims.sub.length>200)throw unauthorized();subject=claims.sub;
        }catch{throw unauthorized();}
        const sessionToken=random(),previous=cookieToken(request,sessionName);
        await transaction(async c=>{
          const member=(await c.query('SELECT id,tenant_id,entity_id FROM roof_ops.identity_member WHERE issuer=$1 AND provider_subject=$2 AND disabled_at IS NULL',[config.issuer,subject])).rows[0];
          if(!member)throw new ApiError('FORBIDDEN',403,'Account has no active workspace assignment');
          await c.query("SELECT set_config('app.tenant_id',$1,true),set_config('app.entity_id',$2,true)",[member.tenant_id,member.entity_id]);
          await c.query('SELECT pg_advisory_xact_lock_shared(hashtextextended($1,0))',[JSON.stringify(['tenant-lifecycle',member.tenant_id])]);
          const tenant=(await c.query('SELECT lifecycle_state FROM roof_ops.tenant WHERE id=$1',[member.tenant_id])).rows[0];
          if(tenant?.lifecycle_state!=='active')throw new ApiError('FORBIDDEN',403,'The workspace is not active');
          if(previous)await c.query('UPDATE roof_ops.identity_session SET revoked_at=clock_timestamp() WHERE token_hash=$1',[hash(previous)]);
          await c.query('INSERT INTO roof_ops.identity_session(token_hash,member_id) VALUES($1,$2)',[hash(sessionToken),member.id]);
          await c.query("INSERT INTO roof_ops.identity_audit(id,member_id,action,actor,reason) VALUES($1,$2::uuid,'login',$2::text,'Validated OIDC authorization code')",[randomUUID(),member.id]);
        });
        return reply.header('set-cookie',[cookie(loginName,'',0),cookie(sessionName,sessionToken,8*60*60)]).redirect(config.afterLogin==='/workspace'?'/workspace':'/auth/session');
      });
      auth.get('/auth/session',async request=>{
        const context=await authenticate(request);return {context,csrfToken:csrf(cookieToken(request,sessionName)!)};
      });
      auth.post('/auth/logout',async(request,reply)=>{
        const context=await authenticate(request),token=cookieToken(request,sessionName)!;
        await transaction(async c=>{
          await c.query('UPDATE roof_ops.identity_session SET revoked_at=clock_timestamp() WHERE token_hash=$1',[hash(token)]);
          await c.query("INSERT INTO roof_ops.identity_audit(id,member_id,action,actor,reason) VALUES($1,$2::uuid,'logout',$2::text,'Session logout')",[randomUUID(),context.subject]);
        });
        return reply.header('set-cookie',cookie(sessionName,'',0)).code(204).send();
      });
    });
  }
  async function ready(){
    const row=(await pool.query(`SELECT
      (SELECT count(*)::int FROM pg_tables WHERE schemaname='roof_ops' AND tablename=ANY($1::text[]) AND tableowner<>current_user) AS auth_tables,
      has_table_privilege(current_user,'roof_ops.identity_member','INSERT,UPDATE,DELETE') AS can_assign,
      has_table_privilege(current_user,'roof_ops.identity_audit','UPDATE,DELETE') AS can_mutate_audit`,[['identity_member','identity_login','identity_session','identity_audit']])).rows[0];
    return row?.auth_tables===4&&!row.can_assign&&!row.can_mutate_audit;
  }
  return {authenticate,register,ready};
}
