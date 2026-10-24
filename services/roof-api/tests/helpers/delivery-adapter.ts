import {createHmac,randomBytes,timingSafeEqual} from 'node:crypto';
import {stableJSON} from '../../src/estimates/service.js';
import type {DeliveryAdapter,ProviderReceipt,SendPayload} from '../../src/deliveries/adapter.js';
import type {Pool} from 'pg';
import {withScope} from '../../src/db/scope.js';
import {proposalHash} from '../../src/proposals/presentation.js';
// Test-only, deterministic effect receipt. There is no email, webhook or signing-provider network operation.
export function syntheticDeliveryAdapter(pool:Pool,secret=randomBytes(32).toString('hex')):DeliveryAdapter{
 const sign=(v:any)=>createHmac('sha256',secret).update(stableJSON(v)).digest('hex');
 const equal=(a:string,b:string)=>typeof b==='string'&&/^[a-f0-9]{64}$/.test(b)&&timingSafeEqual(Buffer.from(a,'hex'),Buffer.from(b,'hex'));
 const receipt=(p:SendPayload):ProviderReceipt=>{const data={provider:'synthetic-v1',mode:'synthetic' as const,reference:'syn-'+proposalHash({effectKey:p.effectKey}),effectKey:p.effectKey,artifactSha256:p.artifactSha256};return {...data,signature:sign(data)};};
 async function effect(p:SendPayload,create=false){return withScope(pool,{subject:'synthetic-provider',tenantId:p.tenantId,entityId:p.entityId,branchIds:[p.branchId],grants:[],requestId:'synthetic-provider'},async c=>{if(create)await c.query('INSERT INTO roof_ops.synthetic_delivery_effect(tenant_id,entity_id,branch_id,effect_key,payload_hash,response) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',[p.tenantId,p.entityId,p.branchId,p.effectKey,proposalHash(p),receipt(p)]);const row=(await c.query('SELECT * FROM roof_ops.synthetic_delivery_effect WHERE effect_key=$1',[p.effectKey])).rows[0];if(row&&row.payload_hash!==proposalHash(p))throw Error('Synthetic provider effect key mismatch');return row?.response as ProviderReceipt??null;});}
 return {provider:'synthetic-v1',mode:'synthetic',send:async p=>{if(![p.sender.email,p.recipient.email].every(e=>e.endsWith('.invalid')))throw Error('Synthetic adapter refuses real email addresses');return (await effect(p,true))!;},lookup:p=>effect(p),verifyReceipt:(p,r)=>equal(receipt(p).signature,r.signature)&&stableJSON(receipt(p))===stableJSON(r),verifyEvent:(e,s)=>equal(sign(e),s),attestLocal:sign};
}
