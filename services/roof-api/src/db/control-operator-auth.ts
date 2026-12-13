import {createHash,createPrivateKey,createPublicKey,randomUUID,sign,verify} from 'node:crypto';
import type {KeyObject} from 'node:crypto';
import type {Pool,PoolClient} from 'pg';
import {uuidPattern} from '../auth/context.js';
import {ApiError} from '../domain/errors.js';

export type JsonValue=null|boolean|number|string|JsonValue[]|{[key:string]:JsonValue};
export type SignedControlRequest={operatorId:string;signature:string;[key:string]:JsonValue};

function canonical(value:unknown):string{
  if(value===null||typeof value==='string'||typeof value==='boolean'||typeof value==='number')return JSON.stringify(value);
  if(Array.isArray(value))return '['+value.map(canonical).join(',')+']';
  if(!value||typeof value!=='object'||Object.getPrototypeOf(value)!==Object.prototype)
    throw new ApiError('INVALID_REQUEST',400,'Control request must contain only plain JSON values');
  const record=value as Record<string,unknown>;
  return '{'+Object.keys(record).sort().map(key=>JSON.stringify(key)+':'+canonical(record[key])).join(',')+'}';
}
function fingerprint(key:KeyObject){
  const der=key.export({type:'spki',format:'der'});
  return 'sha256:'+createHash('sha256').update(der).digest('base64url');
}
function publicOperatorKey(pem:unknown){
  if(typeof pem!=='string'||!pem.trim()||pem.length>8192)throw new ApiError('CONTROL_OPERATOR_KEY_INVALID',400,'A public Ed25519 key is required');
  let key:KeyObject;
  try{key=createPublicKey(pem);}catch{throw new ApiError('CONTROL_OPERATOR_KEY_INVALID',400,'The public operator key could not be read');}
  if(key.asymmetricKeyType!=='ed25519')throw new ApiError('CONTROL_OPERATOR_KEY_INVALID',400,'Control operators require an Ed25519 key');
  return {key,publicKeyPem:key.export({type:'spki',format:'pem'}).toString(),fingerprint:fingerprint(key)};
}
function exactRequest(request:Record<string,unknown>,keys:string[]){
  return Object.keys(request).sort().join(',')===[...keys].sort().join(',');
}
function signatureBytes(value:unknown){
  if(typeof value!=='string'||!/^[A-Za-z0-9_-]{86}$/.test(value))throw new ApiError('CONTROL_OPERATOR_SIGNATURE_INVALID',401,'A valid Ed25519 control-operator signature is required');
  const bytes=Buffer.from(value,'base64url');
  if(bytes.length!==64||bytes.toString('base64url')!==value)throw new ApiError('CONTROL_OPERATOR_SIGNATURE_INVALID',401,'A valid Ed25519 control-operator signature is required');
  return bytes;
}

function enrollmentPayload(input:{operatorId:string;identityMemberId:string;publicKeyPem:string;enrolledBy:string;reason:string;requestId:string},keyFingerprint:string){
  return {action:'enroll-control-operator',operatorId:input.operatorId,identityMemberId:input.identityMemberId,
    publicKeyFingerprint:keyFingerprint,enrolledBy:input.enrolledBy,reason:input.reason,requestId:input.requestId};
}

function replacementPayload(action:'recover-control-operator-key'|'rotate-control-operator-key',input:{targetOperatorId:string;identityMemberId:string;rotationId:string;reason:string},keyFingerprint:string){
  return {action,targetOperatorId:input.targetOperatorId,identityMemberId:input.identityMemberId,
    publicKeyFingerprint:keyFingerprint,rotationId:input.rotationId,reason:input.reason};
}

const recoveryPayload=(input:{targetOperatorId:string;identityMemberId:string;rotationId:string;reason:string},keyFingerprint:string)=>
  replacementPayload('recover-control-operator-key',input,keyFingerprint);
const rotationPayload=(input:{targetOperatorId:string;identityMemberId:string;rotationId:string;reason:string},keyFingerprint:string)=>
  replacementPayload('rotate-control-operator-key',input,keyFingerprint);

export function signControlOperatorRecoveryProof(input:{targetOperatorId:string;identityMemberId:string;publicKeyPem:string;rotationId:string;reason:string},privateKeyPem:string){
  if(!input||!exactRequest(input,['targetOperatorId','identityMemberId','publicKeyPem','rotationId','reason'])||
    typeof input.targetOperatorId!=='string'||!input.targetOperatorId.trim()||input.targetOperatorId.length>200||input.targetOperatorId.trim()!==input.targetOperatorId||
    typeof input.identityMemberId!=='string'||!uuidPattern.test(input.identityMemberId)||typeof input.rotationId!=='string'||!uuidPattern.test(input.rotationId)||
    typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>500||input.reason.trim()!==input.reason)
    throw new ApiError('INVALID_REQUEST',400,'A recovery proof must bind the target operator, active membership, proposed key, request ID and reason');
  const {fingerprint:keyFingerprint}=publicOperatorKey(input.publicKeyPem);
  let privateKey:KeyObject;
  try{privateKey=createPrivateKey(privateKeyPem);}catch{throw new ApiError('CONTROL_OPERATOR_KEY_INVALID',400,'The recovery private key could not be read');}
  if(privateKey.asymmetricKeyType!=='ed25519')throw new ApiError('CONTROL_OPERATOR_KEY_INVALID',400,'Control operators require an Ed25519 key');
  return sign(null,Buffer.from(canonical(recoveryPayload({targetOperatorId:input.targetOperatorId,identityMemberId:input.identityMemberId,
    rotationId:input.rotationId,reason:input.reason},keyFingerprint)),'utf8'),privateKey).toString('base64url');
}

export function signControlOperatorRotationProof(input:{targetOperatorId:string;identityMemberId:string;publicKeyPem:string;rotationId:string;reason:string},privateKeyPem:string){
  if(!input||!exactRequest(input,['targetOperatorId','identityMemberId','publicKeyPem','rotationId','reason'])||
    typeof input.targetOperatorId!=='string'||!input.targetOperatorId.trim()||input.targetOperatorId.length>200||input.targetOperatorId.trim()!==input.targetOperatorId||
    typeof input.identityMemberId!=='string'||!uuidPattern.test(input.identityMemberId)||typeof input.rotationId!=='string'||!uuidPattern.test(input.rotationId)||
    typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>500||input.reason.trim()!==input.reason)
    throw new ApiError('INVALID_REQUEST',400,'A rotation proof must bind the target operator, active membership, proposed key, request ID and reason');
  const {fingerprint:keyFingerprint}=publicOperatorKey(input.publicKeyPem);
  let privateKey:KeyObject;
  try{privateKey=createPrivateKey(privateKeyPem);}catch{throw new ApiError('CONTROL_OPERATOR_KEY_INVALID',400,'The replacement private key could not be read');}
  if(privateKey.asymmetricKeyType!=='ed25519')throw new ApiError('CONTROL_OPERATOR_KEY_INVALID',400,'Control operators require an Ed25519 key');
  return sign(null,Buffer.from(canonical(rotationPayload({targetOperatorId:input.targetOperatorId,identityMemberId:input.identityMemberId,
    rotationId:input.rotationId,reason:input.reason},keyFingerprint)),'utf8'),privateKey).toString('base64url');
}

export function signControlOperatorEnrollment(input:{operatorId:string;identityMemberId:string;publicKeyPem:string;enrolledBy:string;reason:string;requestId:string},privateKeyPem:string){
  if(!input||!exactRequest(input,['operatorId','identityMemberId','publicKeyPem','enrolledBy','reason','requestId'])||
    typeof input.operatorId!=='string'||!input.operatorId.trim()||input.operatorId.length>200||input.operatorId.trim()!==input.operatorId||
    typeof input.identityMemberId!=='string'||!uuidPattern.test(input.identityMemberId)||
    typeof input.enrolledBy!=='string'||!input.enrolledBy.trim()||input.enrolledBy.length>200||input.enrolledBy.trim()!==input.enrolledBy||
    typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>500||input.reason.trim()!==input.reason||
    typeof input.requestId!=='string'||!uuidPattern.test(input.requestId))
    throw new ApiError('INVALID_REQUEST',400,'A key enrollment proof must bind an operator, active RoofUs member, administrator, reason and unique request ID');
  const {fingerprint:keyFingerprint}=publicOperatorKey(input.publicKeyPem);
  let key:KeyObject;
  try{key=createPrivateKey(privateKeyPem);}catch{throw new ApiError('CONTROL_OPERATOR_KEY_INVALID',400,'The private operator key could not be read');}
  if(key.asymmetricKeyType!=='ed25519')throw new ApiError('CONTROL_OPERATOR_KEY_INVALID',400,'Control operators require an Ed25519 key');
  return sign(null,Buffer.from(canonical(enrollmentPayload(input,keyFingerprint)),'utf8'),key).toString('base64url');
}

export function signControlOperatorEnrollmentApproval(input:{operatorId:string;identityMemberId:string;publicKeyPem:string;enrolledBy:string;reason:string;requestId:string},approverOperatorId:string,privateKeyPem:string){
  const {fingerprint:keyFingerprint}=publicOperatorKey(input.publicKeyPem);
  return signControlOperatorRequest({operatorId:approverOperatorId,action:'approve-control-operator-enrollment',targetOperatorId:input.operatorId,
    identityMemberId:input.identityMemberId,publicKeyFingerprint:keyFingerprint,enrolledBy:input.enrolledBy,reason:input.reason,requestId:input.requestId},privateKeyPem);
}

export function signControlOperatorRequest(request:Record<string,unknown>,privateKeyPem:string){
  if(!request||typeof request.operatorId!=='string'||!request.operatorId.trim()||'signature'in request)
    throw new ApiError('INVALID_REQUEST',400,'An unsigned request with an operator ID is required');
  let key:KeyObject;
  try{key=createPrivateKey(privateKeyPem);}catch{throw new ApiError('CONTROL_OPERATOR_KEY_INVALID',400,'The private operator key could not be read');}
  if(key.asymmetricKeyType!=='ed25519')throw new ApiError('CONTROL_OPERATOR_KEY_INVALID',400,'Control operators require an Ed25519 key');
  const signature=sign(null,Buffer.from(canonical(request),'utf8'),key).toString('base64url');
  return {...request,signature};
}

export async function verifyControlOperatorRequest(db:Pool|PoolClient,request:unknown,lock=false):Promise<string>{
  if(!request||typeof request!=='object'||Array.isArray(request)||typeof (request as Record<string,unknown>).operatorId!=='string')
    throw new ApiError('CONTROL_OPERATOR_SIGNATURE_INVALID',401,'A signed control request is required');
  const record=request as Record<string,unknown>,operatorId=record.operatorId as string;
  if(!operatorId.trim()||operatorId.length>200||operatorId.trim()!==operatorId)
    throw new ApiError('CONTROL_OPERATOR_SIGNATURE_INVALID',401,'A signed control request is required');
  const signature=signatureBytes(record.signature),{signature:_,...payload}=record;
  const row=(await db.query(`SELECT k.public_key_pem,k.fingerprint
    FROM roof_ops.control_operator_key k
    JOIN roof_ops.identity_member m ON m.id=k.identity_member_id AND m.disabled_at IS NULL
    WHERE k.operator_id=$1 AND k.status='active'`+(lock?' FOR SHARE OF k,m':''),[operatorId])).rows[0];
  if(!row)throw new ApiError('CONTROL_OPERATOR_NOT_ENROLLED',401,'The signing operator is not enrolled or their key is revoked');
  try{
    const key=createPublicKey(row.public_key_pem);
    if(key.asymmetricKeyType!=='ed25519'||fingerprint(key)!==row.fingerprint||!verify(null,Buffer.from(canonical(payload),'utf8'),key,signature))
      throw new Error('invalid signature');
  }catch{throw new ApiError('CONTROL_OPERATOR_SIGNATURE_INVALID',401,'The control request signature is invalid');}
  return operatorId;
}

export async function withVerifiedControlOperator<T>(pool:Pool,request:unknown,action:(operatorId:string,identityMemberId:string)=>Promise<T>):Promise<T>{
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const operatorId=await verifyControlOperatorRequest(client,request,true);
    const identityMemberId=(await client.query(`SELECT k.identity_member_id FROM roof_ops.control_operator_key k
      JOIN roof_ops.identity_member m ON m.id=k.identity_member_id AND m.disabled_at IS NULL
      WHERE k.operator_id=$1 AND k.status='active'`,[operatorId])).rows[0]?.identity_member_id;
    if(!identityMemberId)throw new ApiError('CONTROL_OPERATOR_NOT_ENROLLED',401,'The signing operator is not linked to an active RoofUs membership');
    const result=await action(operatorId,identityMemberId);
    await client.query('COMMIT');
    return result;
  }catch(error){try{await client.query('ROLLBACK');}catch{/* Preserve the original signed-action failure. */}throw error;}
  finally{client.release();}
}

export async function enrollControlOperator(pool:Pool,input:{operatorId:string;identityMemberId:string;publicKeyPem:string;enrolledBy:string;reason:string;requestId:string;proofSignature:string;approvalOperatorId:string|null;approvalSignature:Record<string,unknown>|null}){
  if(!input||!exactRequest(input,['operatorId','identityMemberId','publicKeyPem','enrolledBy','reason','requestId','proofSignature','approvalOperatorId','approvalSignature'])||
    typeof input.operatorId!=='string'||!input.operatorId.trim()||input.operatorId.length>200||input.operatorId.trim()!==input.operatorId||
    typeof input.identityMemberId!=='string'||!uuidPattern.test(input.identityMemberId)||
    typeof input.enrolledBy!=='string'||!input.enrolledBy.trim()||input.enrolledBy.length>200||input.enrolledBy.trim()!==input.enrolledBy||
    typeof input.reason!=='string'||!input.reason.trim()||input.reason.length>500||input.reason.trim()!==input.reason||
    typeof input.requestId!=='string'||!uuidPattern.test(input.requestId)||
    (input.approvalOperatorId!==null&&(typeof input.approvalOperatorId!=='string'||!input.approvalOperatorId.trim()||input.approvalOperatorId.length>200||input.approvalOperatorId.trim()!==input.approvalOperatorId))||
    (input.approvalSignature!==null&&(!input.approvalSignature||typeof input.approvalSignature!=='object'||Array.isArray(input.approvalSignature)))||
    ((input.approvalOperatorId===null)!==(input.approvalSignature===null))||
    typeof input.publicKeyPem!=='string'||!input.publicKeyPem.trim()||input.publicKeyPem.length>8192)
    throw new ApiError('INVALID_REQUEST',400,'Operator ID, active RoofUs member ID, public Ed25519 key, enrollment request ID, proof, enrolling administrator and reason are required');
  const {publicKeyPem,fingerprint:keyFingerprint,key}=publicOperatorKey(input.publicKeyPem);
  if(!verify(null,Buffer.from(canonical(enrollmentPayload(input,keyFingerprint)),'utf8'),key,signatureBytes(input.proofSignature)))
    throw new ApiError('CONTROL_OPERATOR_ENROLLMENT_PROOF_INVALID',401,'The enrollment proof must be signed by the private key paired with the submitted public key');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('roofus-control-operator-bootstrap-enrollment',0))");
    const member=(await client.query('SELECT id FROM roof_ops.identity_member WHERE id=$1 AND disabled_at IS NULL FOR SHARE',[input.identityMemberId])).rows[0];
    if(!member)throw new ApiError('CONTROL_OPERATOR_IDENTITY_INACTIVE',409,'Control operators must be linked to an active RoofUs membership');
    let approvalMemberId:string|null=null,approver=input.enrolledBy;
    if(input.approvalOperatorId===null){
      const existing=(await client.query('SELECT EXISTS(SELECT 1 FROM roof_ops.control_operator_key) AS any_keys')).rows[0]?.any_keys;
      if(existing)throw new ApiError('CONTROL_OPERATOR_ENROLLMENT_APPROVAL_REQUIRED',409,'An existing independent control operator must approve every enrollment after the first bootstrap key');
    }else{
      if(input.approvalOperatorId===input.operatorId)throw new ApiError('CONTROL_OPERATOR_ENROLLMENT_SELF_APPROVAL',409,'An independent control operator must approve enrollment');
      const approval=await verifyControlOperatorRequest(client,input.approvalSignature,true);
      const signed=input.approvalSignature as Record<string,unknown>;
      if(approval!==input.approvalOperatorId||signed.action!=='approve-control-operator-enrollment'||signed.targetOperatorId!==input.operatorId||
        signed.identityMemberId!==input.identityMemberId||signed.publicKeyFingerprint!==keyFingerprint||signed.enrolledBy!==input.enrolledBy||
        signed.reason!==input.reason||signed.requestId!==input.requestId)
        throw new ApiError('CONTROL_OPERATOR_ENROLLMENT_APPROVAL_INVALID',401,'Enrollment approval must cover the exact target identity, key and request');
      approvalMemberId=(await client.query(`SELECT k.identity_member_id FROM roof_ops.control_operator_key k
        JOIN roof_ops.identity_member m ON m.id=k.identity_member_id AND m.disabled_at IS NULL
        WHERE k.operator_id=$1 AND k.status='active'`,[approval])).rows[0]?.identity_member_id??null;
      if(!approvalMemberId)throw new ApiError('CONTROL_OPERATOR_ENROLLMENT_APPROVAL_INVALID',401,'The approving operator must have an active RoofUs membership');
      approver=approval;
    }
    await client.query('INSERT INTO roof_ops.control_operator_key(operator_id,identity_member_id,public_key_pem,fingerprint,enrolled_by) VALUES($1,$2,$3,$4,$5)',
      [input.operatorId,input.identityMemberId,publicKeyPem,keyFingerprint,input.enrolledBy]);
    await client.query(`INSERT INTO roof_ops.control_operator_key_event(id,operator_id,action,actor,fingerprint,reason,identity_member_id,request_id,actor_identity_member_id)
      VALUES($1,$2,'enroll',$3,$4,$5,$6,$7,$8)`,[randomUUID(),input.operatorId,approver,keyFingerprint,input.reason,input.identityMemberId,input.requestId,approvalMemberId]);
    await client.query('COMMIT');
    return {operatorId:input.operatorId,fingerprint:keyFingerprint,status:'active'};
  }catch(error){try{await client.query('ROLLBACK');}catch{/* Preserve the original enrollment failure. */}throw error;}
  finally{client.release();}
}

export async function requestControlOperatorKeyRotation(pool:Pool,request:Record<string,unknown>){
  const action=request?.action,recover=action==='recover-request';
  const expected=['operatorId','action','targetOperatorId','targetIdentityMemberId','newPublicKeyPem','rotationId','targetProofSignature','reason','signature'];
  if(!request||!exactRequest(request,expected)||!['rotate-request','recover-request'].includes(String(action))||
    typeof request.targetOperatorId!=='string'||!request.targetOperatorId.trim()||request.targetOperatorId.length>200||
    request.targetOperatorId.trim()!==request.targetOperatorId||typeof request.reason!=='string'||!request.reason.trim()||
    request.reason.length>500||request.reason.trim()!==request.reason||
    typeof request.targetIdentityMemberId!=='string'||!uuidPattern.test(request.targetIdentityMemberId)||
    typeof request.rotationId!=='string'||!uuidPattern.test(request.rotationId)||typeof request.targetProofSignature!=='string')
    throw new ApiError('INVALID_REQUEST',400,'A signed key rotation or recovery request, target, replacement key and reason are required');
  const next=publicOperatorKey(request.newPublicKeyPem);
  return withVerifiedControlOperator(pool,request,async (actor,actorMemberId)=>{
    const target=String(request.targetOperatorId);
    if((!recover&&actor!==target)||(recover&&actor===target))
      throw new ApiError('CONTROL_OPERATOR_ROTATION_AUTHORITY',403,recover?'Recovery must be initiated by a different enrolled operator':'Normal rotation must be requested by the key owner');
    const client=await pool.connect(),rotationId=String(request.rotationId);
    try{
      await client.query('BEGIN');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['operator-key-rotation',target])]);
      const current=(await client.query('SELECT fingerprint,status,identity_member_id FROM roof_ops.control_operator_key WHERE operator_id=$1'+(recover?' FOR UPDATE':''),[target])).rows[0];
      if(!current)throw new ApiError('CONTROL_OPERATOR_NOT_ENROLLED',404,'The target operator is not enrolled');
      if(!recover&&current.status!=='active')throw new ApiError('CONTROL_OPERATOR_NOT_ENROLLED',409,'A revoked key requires the dual-operator recovery process');
      if(recover&&current.status!=='revoked')throw new ApiError('CONTROL_OPERATOR_RECOVERY_NOT_REQUIRED',409,'A still-active key must use its owner-signed rotation request');
      if(!current.identity_member_id||!(await client.query('SELECT id FROM roof_ops.identity_member WHERE id=$1 AND disabled_at IS NULL FOR SHARE',[current.identity_member_id])).rowCount)
        throw new ApiError('CONTROL_OPERATOR_IDENTITY_INACTIVE',409,'The target operator must remain linked to an active RoofUs membership');
      if(current.fingerprint===next.fingerprint)throw new ApiError('CONTROL_OPERATOR_KEY_UNCHANGED',409,'The replacement key must differ from the current key');
      if(request.targetIdentityMemberId!==current.identity_member_id)
        throw new ApiError('CONTROL_OPERATOR_ROTATION_STALE',409,'The replacement proof must identify the target operator’s current RoofUs membership');
      let targetProofSignature:string;
      try{
        const proof=signatureBytes(request.targetProofSignature);
        const payload=recover
          ?recoveryPayload({targetOperatorId:target,identityMemberId:current.identity_member_id,rotationId,reason:String(request.reason)},next.fingerprint)
          :rotationPayload({targetOperatorId:target,identityMemberId:current.identity_member_id,rotationId,reason:String(request.reason)},next.fingerprint);
        if(!verify(null,Buffer.from(canonical(payload),'utf8'),next.key,proof))throw new Error('invalid replacement proof');
        targetProofSignature=String(request.targetProofSignature);
      }catch{throw new ApiError(recover?'CONTROL_OPERATOR_RECOVERY_PROOF_INVALID':'CONTROL_OPERATOR_ROTATION_PROOF_INVALID',401,'The proposed replacement key did not sign this exact operator request');}
      const eventId=randomUUID(),eventAction=recover?'recovery_request':'rotate_request';
      await client.query(`INSERT INTO roof_ops.control_operator_key_rotation_event
        (id,rotation_id,target_operator_id,action,actor,new_public_key_pem,new_fingerprint,reason,actor_identity_member_id,target_identity_member_id,target_proof_signature)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
      [eventId,rotationId,target,eventAction,actor,next.publicKeyPem,next.fingerprint,request.reason,actorMemberId,current.identity_member_id,targetProofSignature]);
      await client.query('COMMIT');
      return {id:eventId,rotationId,targetOperatorId:target,action:eventAction,requestedBy:actor,newFingerprint:next.fingerprint,
        approvalRequiredFrom:recover?'two other distinct operators':'a different enrolled operator'};
    }catch(error){try{await client.query('ROLLBACK');}catch{/* Preserve the original key-rotation failure. */}throw error;}
    finally{client.release();}
  });
}

export async function approveControlOperatorKeyRotation(pool:Pool,request:Record<string,unknown>){
  if(!request||!exactRequest(request,['operatorId','action','rotationId','reason','signature'])||request.action!=='approve-rotation'||
    typeof request.rotationId!=='string'||!uuidPattern.test(request.rotationId)||typeof request.reason!=='string'||
    !request.reason.trim()||request.reason.length>500||request.reason.trim()!==request.reason)
    throw new ApiError('INVALID_REQUEST',400,'A signed rotation approval ID and reason are required');
  return withVerifiedControlOperator(pool,request,async (reviewer,reviewerMemberId)=>{
    const client=await pool.connect();
    try{
      await client.query('BEGIN');
      const candidate=(await client.query(`SELECT id,rotation_id,target_operator_id,action,actor,new_public_key_pem,new_fingerprint,reason,target_identity_member_id,target_proof_signature
        FROM roof_ops.control_operator_key_rotation_event WHERE rotation_id=$1 AND action IN('rotate_request','recovery_request')`,[request.rotationId])).rows[0];
      if(!candidate)throw new ApiError('CONTROL_OPERATOR_ROTATION_NOT_FOUND',404,'The key rotation request was not found');
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[JSON.stringify(['operator-key-rotation',candidate.target_operator_id])]);
      const latest=(await client.query(`SELECT rotation_id FROM roof_ops.control_operator_key_rotation_event
        WHERE target_operator_id=$1 AND action IN('rotate_request','recovery_request') ORDER BY created_at DESC,id DESC LIMIT 1`,[candidate.target_operator_id])).rows[0];
      if(latest?.rotation_id!==candidate.rotation_id)throw new ApiError('CONTROL_OPERATOR_ROTATION_STALE',409,'Only the latest replacement-key request can be approved');
      const already=await client.query("SELECT id FROM roof_ops.control_operator_key_rotation_event WHERE rotation_id=$1 AND action='approve'",[candidate.rotation_id]);
      if(already.rowCount)throw new ApiError('CONTROL_OPERATOR_ROTATION_ALREADY_APPROVED',409,'This key rotation was already approved');
      if(reviewer===candidate.target_operator_id||reviewer===candidate.actor)
        throw new ApiError('CONTROL_OPERATOR_REVIEWER_MUST_DIFFER',409,'A distinct third operator must review this key change');
      if(candidate.action==='recovery_request'){
        const requester=(await client.query("SELECT status FROM roof_ops.control_operator_key WHERE operator_id=$1 FOR SHARE",[candidate.actor])).rows[0];
        if(!requester||requester.status!=='active')throw new ApiError('CONTROL_OPERATOR_ROTATION_REQUESTER_REVOKED',409,'A recovery request from a revoked sponsor cannot be approved');
      }
      const key=(await client.query('SELECT fingerprint,status,identity_member_id FROM roof_ops.control_operator_key WHERE operator_id=$1 FOR UPDATE',[candidate.target_operator_id])).rows[0];
      if(!key)throw new ApiError('CONTROL_OPERATOR_NOT_ENROLLED',404,'The target operator is not enrolled');
      if(!key.identity_member_id||candidate.target_identity_member_id!==key.identity_member_id)
        throw new ApiError('CONTROL_OPERATOR_ROTATION_STALE',409,'The target operator membership changed after the key request');
      if(!(await client.query('SELECT id FROM roof_ops.identity_member WHERE id=$1 AND disabled_at IS NULL FOR SHARE',[key.identity_member_id])).rowCount)
        throw new ApiError('CONTROL_OPERATOR_IDENTITY_INACTIVE',409,'The target operator must remain linked to an active RoofUs membership');
      const recovery=candidate.action==='recovery_request';
      if(!recovery&&key.status!=='active')throw new ApiError('CONTROL_OPERATOR_NOT_ENROLLED',409,'A revoked key requires the dual-operator recovery process');
      if(recovery&&key.status!=='revoked')throw new ApiError('CONTROL_OPERATOR_RECOVERY_NOT_REQUIRED',409,'Recovery approval is only valid for a revoked target key');
      if(key.fingerprint===candidate.new_fingerprint)throw new ApiError('CONTROL_OPERATOR_KEY_UNCHANGED',409,'The proposed key is already active');
      {
        try{
          if(!candidate.target_proof_signature)throw new Error('missing target proof');
          const proof=signatureBytes(candidate.target_proof_signature);
          const proposedKey=createPublicKey(candidate.new_public_key_pem);
          const payload=recovery
            ?recoveryPayload({targetOperatorId:candidate.target_operator_id,identityMemberId:candidate.target_identity_member_id,
              rotationId:candidate.rotation_id,reason:candidate.reason},candidate.new_fingerprint)
            :rotationPayload({targetOperatorId:candidate.target_operator_id,identityMemberId:candidate.target_identity_member_id,
              rotationId:candidate.rotation_id,reason:candidate.reason},candidate.new_fingerprint);
          if(proposedKey.asymmetricKeyType!=='ed25519'||fingerprint(proposedKey)!==candidate.new_fingerprint||
            !verify(null,Buffer.from(canonical(payload),'utf8'),proposedKey,proof))
            throw new Error('invalid target proof');
        }catch{throw new ApiError(recovery?'CONTROL_OPERATOR_RECOVERY_PROOF_INVALID':'CONTROL_OPERATOR_ROTATION_PROOF_INVALID',409,'The proposed replacement key proof is missing or no longer matches this request');}
      }
      const updated=await client.query(`UPDATE roof_ops.control_operator_key SET public_key_pem=$2,fingerprint=$3,status='active',
        revoked_by=NULL,revoked_at=NULL,revoke_reason=NULL WHERE operator_id=$1 AND fingerprint=$4 AND status=$5 RETURNING operator_id`,
        [candidate.target_operator_id,candidate.new_public_key_pem,candidate.new_fingerprint,key.fingerprint,key.status]);
      if(!updated.rowCount)throw new ApiError('CONTROL_OPERATOR_ROTATION_STALE',409,'The target key changed while approval was being recorded');
      const eventId=randomUUID(),action=recovery?'recover':'rotate';
      await client.query(`INSERT INTO roof_ops.control_operator_key_event
        (id,operator_id,action,actor,fingerprint,reason,previous_fingerprint,identity_member_id,actor_identity_member_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        [eventId,candidate.target_operator_id,action,reviewer,candidate.new_fingerprint,request.reason,key.fingerprint,key.identity_member_id,reviewerMemberId]);
      const approvalId=randomUUID();
      await client.query(`INSERT INTO roof_ops.control_operator_key_rotation_event
        (id,rotation_id,target_operator_id,action,actor,new_public_key_pem,new_fingerprint,reason,actor_identity_member_id,target_identity_member_id)
        VALUES($1,$2,$3,'approve',$4,$5,$6,$7,$8,$9)`,
        [approvalId,candidate.rotation_id,candidate.target_operator_id,reviewer,candidate.new_public_key_pem,candidate.new_fingerprint,request.reason,reviewerMemberId,key.identity_member_id]);
      await client.query('COMMIT');
      return {id:approvalId,rotationId:candidate.rotation_id,targetOperatorId:candidate.target_operator_id,
        action,replacedFingerprint:key.fingerprint,newFingerprint:candidate.new_fingerprint,approvedBy:reviewer};
    }catch(error){try{await client.query('ROLLBACK');}catch{/* Preserve the original key-rotation failure. */}throw error;}
    finally{client.release();}
  });
}

export async function revokeControlOperator(pool:Pool,request:Record<string,unknown>){
  if(!request||Object.keys(request).sort().join(',')!==['action','operatorId','reason','signature','targetOperatorId'].sort().join(',')||
    request.action!=='revoke'||typeof request.targetOperatorId!=='string'||!request.targetOperatorId.trim()||
    request.targetOperatorId.length>200||request.targetOperatorId.trim()!==request.targetOperatorId||
    typeof request.reason!=='string'||!request.reason.trim()||request.reason.length>500||request.reason.trim()!==request.reason)
    throw new ApiError('INVALID_REQUEST',400,'A signed operator revocation request, target and reason are required');
  const client=await pool.connect();
  try{
    await client.query('BEGIN');
    const actor=await verifyControlOperatorRequest(client,request,true);
    if(actor===request.targetOperatorId)throw new ApiError('CONTROL_OPERATOR_SELF_REVOCATION',409,'A different enrolled operator must revoke this key');
    const actorMemberId=(await client.query(`SELECT k.identity_member_id FROM roof_ops.control_operator_key k
      JOIN roof_ops.identity_member m ON m.id=k.identity_member_id AND m.disabled_at IS NULL
      WHERE k.operator_id=$1 AND k.status='active'`,[actor])).rows[0]?.identity_member_id;
    if(!actorMemberId)throw new ApiError('CONTROL_OPERATOR_NOT_ENROLLED',401,'The signing operator is not linked to an active RoofUs membership');
    const result=await client.query(`UPDATE roof_ops.control_operator_key
      SET status='revoked',revoked_by=$2,revoked_at=clock_timestamp(),revoke_reason=$3
      WHERE operator_id=$1 AND status='active' RETURNING fingerprint,identity_member_id`,[request.targetOperatorId,actor,request.reason]);
    if(!result.rowCount)throw new ApiError('CONTROL_OPERATOR_NOT_ENROLLED',404,'The target operator is not active');
    await client.query(`INSERT INTO roof_ops.control_operator_key_event(id,operator_id,action,actor,fingerprint,reason,identity_member_id,actor_identity_member_id)
      VALUES($1,$2,'revoke',$3,$4,$5,$6,$7)`,[randomUUID(),request.targetOperatorId,actor,result.rows[0].fingerprint,request.reason,result.rows[0].identity_member_id,actorMemberId]);
    await client.query('COMMIT');
    return {operatorId:request.targetOperatorId,fingerprint:result.rows[0].fingerprint,status:'revoked',revokedBy:actor};
  }catch(error){try{await client.query('ROLLBACK');}catch{/* Preserve the original revocation failure. */}throw error;}
  finally{client.release();}
}
