import type {Pool} from 'pg';
import {requireGrant,type RequestContext} from '../auth/context.js';
import {withScope} from '../db/scope.js';
import {startBranch} from './service.js';
import {purchasingAccess} from '../purchasing/service.js';
import {pageLimit} from '../claim-collections/collection-job-journal.js';
import {id,type V} from '../claims/amendment-base.js';
import {exact} from '../estimates/calculation.js';
import {ApiError} from '../domain/errors.js';
export async function startDuplicates(pool:Pool,ctx:RequestContext,branchId:string,q:V){
 exact(q,['kind','term','afterId','limit'],['kind','term']);
 const term=typeof q.term==='string'?q.term.trim():'';if(term.length<2||term.length>200)throw new ApiError('INVALID_REQUEST',400,'Enter 2 to 200 characters.');
 const after=q.afterId?id(q.afterId):null,limit=pageLimit(q.limit);
 return withScope(pool,ctx,async c=>{const {now}=await startBranch(c,ctx,branchId);let base:string;
 if(q.kind==='supplier'){purchasingAccess(now);base="SELECT r.id,r.data->>'name' AS label,r.data->>'address' AS detail,r.state AS status FROM roof_ops.purchase_record r WHERE r.branch_id=$1 AND r.kind='vendor'";}
 else if(q.kind==='customer'){requireGrant(now,'customers:read');base="SELECT id,display_name AS label,'Customer' AS detail,CASE WHEN disabled_at IS NULL THEN 'active' ELSE 'inactive' END AS status FROM roof_ops.customer WHERE $1::uuid IS NOT NULL";}
 else if(q.kind==='property'){requireGrant(now,'properties:read');requireGrant(now,'customers:read');base="SELECT p.id,p.address_line1 AS label,concat_ws(' · ',p.city,p.state_code,p.postal_code,c.display_name) AS detail,'recorded' AS status FROM roof_ops.property p JOIN roof_ops.customer c ON (c.tenant_id,c.entity_id,c.id)=(p.tenant_id,p.entity_id,p.customer_id) WHERE $1::uuid IS NOT NULL";}
 else throw new ApiError('INVALID_REQUEST',400,'Choose a supported record type.');
 const norm=(v:string)=>q.kind==='property'?v.replace(/\b(?:street|st)\b/g,'st').replace(/\b(?:road|rd)\b/g,'rd').replace(/\b(?:avenue|ave)\b/g,'ave'):v;
 const label=q.kind==='property'?"regexp_replace(regexp_replace(regexp_replace(lower(label),'\\m(street|st)\\M','st','g'),'\\m(road|rd)\\M','rd','g'),'\\m(avenue|ave)\\M','ave','g')":"lower(label)";
 const parts=(norm(term.toLowerCase()).match(/[\p{L}\p{N}]+/gu)??[]).filter(t=>!['inc','llc','incorporated','corp','corporation','the','and'].includes(t));if(!parts.length)return {items:[],nextAfterId:null};
 const sql="WITH candidates AS ("+base+"), folded AS (SELECT *,regexp_split_to_array("+label+",'[^[:alnum:]]+') AS tokens FROM candidates) SELECT id,label,detail,status FROM folded WHERE ($3::uuid IS NULL OR id>$3) AND $2::text[] <@ tokens ORDER BY id LIMIT $4";
 const rows=(await c.query(sql,[branchId,parts,after,limit+1])).rows,slice=rows.slice(0,limit);
 return {items:slice,nextAfterId:rows.length>limit?slice.at(-1)!.id:null};
 },true);
}