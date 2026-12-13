import type {Pool} from 'pg';

// Membership lookup must work before request scope is known. All other tables
// carrying tenant-owned data must enforce the request tenant through RLS.
const exemptions=['identity_member'];

type Policy={name:string;command:string;permissive:boolean;applies:boolean;expression:string};
type TenantTable={name:string;rls:boolean;forced:boolean;owned:boolean;policies:Policy[]};

function stripOuterParentheses(source:string){
  let value=source.trim();
  while(value.startsWith('(')&&value.endsWith(')')){
    let depth=0,quoted=false,wraps=true;
    for(let i=0;i<value.length;i++){
      const char=value[i];
      if(quoted){
        if(char==="'"&&value[i+1]==="'"){i++;continue;}
        if(char==="'")quoted=false;
        continue;
      }
      if(char==="'"){quoted=true;continue;}
      if(char==='(')depth++;
      if(char===')'){
        depth--;
        if(depth===0&&i<value.length-1){wraps=false;break;}
      }
    }
    if(!wraps||depth!==0)break;
    value=value.slice(1,-1).trim();
  }
  return value;
}

function splitTopLevel(source:string,operator:'AND'|'OR'){
  const parts:string[]=[];
  let depth=0,quoted=false,start=0;
  for(let i=0;i<source.length;i++){
    const char=source[i];
    if(quoted){
      if(char==="'"&&source[i+1]==="'"){i++;continue;}
      if(char==="'")quoted=false;
      continue;
    }
    if(char==="'"){quoted=true;continue;}
    if(char==='('){depth++;continue;}
    if(char===')'){depth--;continue;}
    if(depth!==0||source.slice(i,i+operator.length).toUpperCase()!==operator)continue;
    const left=source[i-1]??' ',right=source[i+operator.length]??' ';
    if(/[A-Z0-9_$]/i.test(left)||/[A-Z0-9_$]/i.test(right))continue;
    parts.push(source.slice(start,i).trim());
    i+=operator.length-1;
    start=i+1;
  }
  if(!parts.length)return [source.trim()];
  parts.push(source.slice(start).trim());
  return parts;
}

function expressionRequiresTenant(expression:string,capability=false):boolean{
  const source=stripOuterParentheses(expression);
  const disjunction=splitTopLevel(source,'OR');
  if(disjunction.length>1)return disjunction.every(part=>expressionRequiresTenant(part,capability));
  const conjunction=splitTopLevel(source,'AND');
  if(conjunction.length>1)return conjunction.some(part=>expressionRequiresTenant(part,capability));
  const equality=capability
    ? /^token_hash\s*=\s*\(*\s*nullif\s*\(\s*current_setting\s*\(\s*'app\.delivery_token_hash'(?:\s*::\s*text)?\s*,\s*true\s*\)\s*,\s*''(?:\s*::\s*text)?\s*\)\s*\)*\s*(?:::\s*text)?\s*\)*$/i
    : /^tenant_id\s*=\s*\(*\s*nullif\s*\(\s*current_setting\s*\(\s*'app\.tenant_id'(?:\s*::\s*text)?\s*,\s*true\s*\)\s*,\s*''(?:\s*::\s*text)?\s*\)\s*\)*\s*::\s*uuid\s*\)*$/i;
  return equality.test(source);
}

export async function tenantIsolationCoverage(pool:Pool){
  const result=await pool.query<TenantTable>(`
    SELECT c.relname::text AS name,c.relrowsecurity AS rls,c.relforcerowsecurity AS forced,
      c.relowner=current_user::regrole::oid AS owned,
      coalesce(jsonb_agg(jsonb_build_object(
        'name',p.polname,'command',p.polcmd,'permissive',p.polpermissive,
        'applies',(0::oid=ANY(p.polroles) OR EXISTS(
          SELECT 1 FROM unnest(p.polroles) AS assigned(role_oid)
          WHERE assigned.role_oid<>0 AND pg_has_role(current_user,assigned.role_oid,'USAGE'))),
        'expression',concat_ws(' AND ',pg_get_expr(p.polqual,p.polrelid),pg_get_expr(p.polwithcheck,p.polrelid))
      )) FILTER (WHERE p.oid IS NOT NULL),'[]'::jsonb) AS policies
    FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    LEFT JOIN pg_policy p ON p.polrelid=c.oid
    WHERE n.nspname='roof_ops' AND c.relkind IN('r','p') AND NOT c.relispartition
      AND EXISTS(SELECT 1 FROM pg_attribute a WHERE a.attrelid=c.oid AND a.attname='tenant_id' AND a.attnum>0 AND NOT a.attisdropped)
    GROUP BY c.oid,c.relname,c.relrowsecurity,c.relforcerowsecurity,c.relowner
  `);
  const tables=result.rows.filter(table=>!exemptions.includes(table.name));
  const uncovered=tables.filter(table=>{
    if(!table.rls||!table.forced||table.owned)return true;
    const applicable=table.policies.filter(policy=>policy.permissive&&policy.applies);
    const tenantScoped=(policy:Policy)=>expressionRequiresTenant(policy.expression);
    const capabilityLookup=(policy:Policy)=>table.name==='delivery_link'&&policy.name==='capability_lookup'&&policy.command==='r'
      &&expressionRequiresTenant(policy.expression,true);
    return !applicable.some(tenantScoped)||applicable.some(policy=>!tenantScoped(policy)&&!capabilityLookup(policy));
  }).map(table=>table.name).sort();
  return {tenantTableCount:tables.length,uncovered,ready:tables.length>0&&uncovered.length===0};
}
