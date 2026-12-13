import {test} from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync,randomBytes,randomUUID} from 'node:crypto';
import {approveControlOperatorKeyRotation,enrollControlOperator,revokeControlOperator,requestControlOperatorKeyRotation,
  signControlOperatorEnrollment,signControlOperatorEnrollmentApproval,signControlOperatorRecoveryProof,signControlOperatorRotationProof,
  signControlOperatorRequest,verifyControlOperatorRequest} from '../src/db/control-operator-auth.js';
import {setupDatabase} from './helpers/database.js';
import {tenantAWriter,tenantAId,entityAId,branchAId} from './helpers/principals.js';
import {withScope} from '../src/db/scope.js';

test('privileged control requests require registered Ed25519 operator signatures and audited key revocation',async()=>{
  const db=await setupDatabase();
  try{
    const createMember=async(disabled=false)=>{
      const id=randomUUID();
      await db.owner.query(`INSERT INTO roof_ops.identity_member
        (id,issuer,provider_subject,tenant_id,entity_id,branch_ids,grants,disabled_at)
        VALUES($1,'https://control-operator.example.test',$2,$3,$4,$5,$6,$7)`,
      [id,'synthetic-'+id,tenantAId,entityAId,[branchAId],['scope:read'],disabled?new Date():null]);
      return id;
    };
    const first=generateKeyPairSync('ed25519'),second=generateKeyPairSync('ed25519'),third=generateKeyPairSync('ed25519'),fourth=generateKeyPairSync('ed25519');
    const replacement=generateKeyPairSync('ed25519'),recovery=generateKeyPairSync('ed25519'),staleRecoveryKey=generateKeyPairSync('ed25519');
    const operatorOne='synthetic-operator-one-'+randomBytes(6).toString('hex');
    const operatorTwo='synthetic-operator-two-'+randomBytes(6).toString('hex');
    const operatorThree='synthetic-operator-three-'+randomBytes(6).toString('hex');
    const operatorFour='synthetic-operator-four-'+randomBytes(6).toString('hex');
    const memberOne=await createMember(),memberTwo=await createMember(),memberThree=await createMember(),memberFour=await createMember();
    const firstPrivate=first.privateKey.export({type:'pkcs8',format:'pem'}).toString();
    const replacementPrivate=replacement.privateKey.export({type:'pkcs8',format:'pem'}).toString();
    const recoveryPrivate=recovery.privateKey.export({type:'pkcs8',format:'pem'}).toString();
    const secondPrivate=second.privateKey.export({type:'pkcs8',format:'pem'}).toString();
    const enrollment=(operatorId:string,identityMemberId:string,publicKeyPem:string,privateKeyPem:string,reason:string,requestId=randomUUID())=>{
      const request={operatorId,identityMemberId,publicKeyPem,enrolledBy:'synthetic-root',reason,requestId};
      return {...request,proofSignature:signControlOperatorEnrollment(request,privateKeyPem)};
    };
    const makeRecoveryRequest=(sponsorId:string,sponsorPrivate:string,pair:ReturnType<typeof generateKeyPairSync>,reason:string,proofPrivate=pair.privateKey.export({type:'pkcs8',format:'pem'}).toString())=>{
      const rotationId=randomUUID(),newPublicKeyPem=pair.publicKey.export({type:'spki',format:'pem'}).toString();
      const targetProofSignature=signControlOperatorRecoveryProof({targetOperatorId:operatorOne,identityMemberId:memberOne,
        publicKeyPem:newPublicKeyPem,rotationId,reason},proofPrivate);
      return {rotationId,targetProofSignature,signed:signControlOperatorRequest({operatorId:sponsorId,action:'recover-request',targetOperatorId:operatorOne,
        targetIdentityMemberId:memberOne,newPublicKeyPem,rotationId,targetProofSignature,reason},sponsorPrivate)};
    };
    const enroll=async(request:ReturnType<typeof enrollment>,approver?:{operatorId:string;privateKey:string})=>{
      const approvalSignature=approver?signControlOperatorEnrollmentApproval(request,approver.operatorId,approver.privateKey):null;
      return enrollControlOperator(db.owner,{...request,approvalOperatorId:approver?.operatorId??null,approvalSignature});
    };
    const firstEnrollment=enrollment(operatorOne,memberOne,first.publicKey.export({type:'spki',format:'pem'}).toString(),firstPrivate,'Synthetic test operator enrollment');
    await assert.rejects(enrollControlOperator(db.owner,{...firstEnrollment,approvalOperatorId:null,approvalSignature:null,proofSignature:signControlOperatorEnrollment({operatorId:operatorOne,identityMemberId:memberOne,
      publicKeyPem:first.publicKey.export({type:'spki',format:'pem'}).toString(),enrolledBy:'synthetic-root',reason:'Synthetic test operator enrollment',requestId:firstEnrollment.requestId},secondPrivate)}),
      {code:'CONTROL_OPERATOR_ENROLLMENT_PROOF_INVALID'});
    await enroll(firstEnrollment);
    const secondEnrollment=enrollment(operatorTwo,memberTwo,second.publicKey.export({type:'spki',format:'pem'}).toString(),secondPrivate,'Synthetic second operator enrollment');
    await assert.rejects(enroll(secondEnrollment),{code:'CONTROL_OPERATOR_ENROLLMENT_APPROVAL_REQUIRED'});
    await assert.rejects(enroll(enrollment(operatorTwo,memberTwo,second.publicKey.export({type:'spki',format:'pem'}).toString(),secondPrivate,
      'Synthetic duplicate request ID',firstEnrollment.requestId),{operatorId:operatorOne,privateKey:firstPrivate}),{code:'23505'});
    await enroll(secondEnrollment,{operatorId:operatorOne,privateKey:firstPrivate});
    await enroll(enrollment(operatorThree,memberThree,third.publicKey.export({type:'spki',format:'pem'}).toString(),
      third.privateKey.export({type:'pkcs8',format:'pem'}).toString(),'Synthetic recovery sponsor enrollment'),{operatorId:operatorOne,privateKey:firstPrivate});
    await enroll(enrollment(operatorFour,memberFour,fourth.publicKey.export({type:'spki',format:'pem'}).toString(),
      fourth.privateKey.export({type:'pkcs8',format:'pem'}).toString(),'Synthetic independent recovery reviewer enrollment'),{operatorId:operatorOne,privateKey:firstPrivate});
    const disabledMember=await createMember(true);
    await assert.rejects(enroll(enrollment('disabled-'+randomBytes(5).toString('hex'),disabledMember,
      first.publicKey.export({type:'spki',format:'pem'}).toString(),firstPrivate,'Disabled membership must not enroll'),{operatorId:operatorOne,privateKey:firstPrivate}),
      {code:'CONTROL_OPERATOR_IDENTITY_INACTIVE'});

    const unsigned={operatorId:operatorOne,action:'activate',tenantId:tenantAWriter.tenantId,reason:'Synthetic signed lifecycle request'};
    const signed=signControlOperatorRequest(unsigned,firstPrivate);
    assert.equal(await verifyControlOperatorRequest(db.owner,signed),operatorOne);
    assert.equal(await verifyControlOperatorRequest(db.owner,signed,true),operatorOne);
    await assert.rejects(verifyControlOperatorRequest(db.owner,{...signed,reason:'Tampered after signing'}),{code:'CONTROL_OPERATOR_SIGNATURE_INVALID'});
    await assert.rejects(verifyControlOperatorRequest(db.owner,{...signed,operatorId:'not-enrolled-'+randomBytes(6).toString('hex')}),{code:'CONTROL_OPERATOR_NOT_ENROLLED'});
    const wrongKey=signControlOperatorRequest({...unsigned,operatorId:operatorOne},secondPrivate);
    await assert.rejects(verifyControlOperatorRequest(db.owner,wrongKey),{code:'CONTROL_OPERATOR_SIGNATURE_INVALID'});

    const rotationId=randomUUID(),replacementPublicKeyPem=replacement.publicKey.export({type:'spki',format:'pem'}).toString();
    const replacementProof=signControlOperatorRotationProof({targetOperatorId:operatorOne,identityMemberId:memberOne,
      publicKeyPem:replacementPublicKeyPem,rotationId,reason:'Synthetic scheduled operator key rotation'},replacementPrivate);
    const invalidRotation=signControlOperatorRequest({operatorId:operatorOne,action:'rotate-request',targetOperatorId:operatorOne,
      targetIdentityMemberId:memberOne,newPublicKeyPem:replacementPublicKeyPem,rotationId,
      targetProofSignature:signControlOperatorRotationProof({targetOperatorId:operatorOne,identityMemberId:memberOne,
        publicKeyPem:replacementPublicKeyPem,rotationId,reason:'Synthetic scheduled operator key rotation'},recoveryPrivate),
      reason:'Synthetic scheduled operator key rotation'},firstPrivate);
    await assert.rejects(requestControlOperatorKeyRotation(db.owner,invalidRotation),{code:'CONTROL_OPERATOR_ROTATION_PROOF_INVALID'});
    const missingRotationProof=signControlOperatorRequest({operatorId:operatorOne,action:'rotate-request',targetOperatorId:operatorOne,
      targetIdentityMemberId:memberOne,newPublicKeyPem:replacementPublicKeyPem,rotationId,reason:'Synthetic rotation without target proof'},firstPrivate);
    await assert.rejects(requestControlOperatorKeyRotation(db.owner,missingRotationProof),{code:'INVALID_REQUEST'});
    const rotationRequest=signControlOperatorRequest({operatorId:operatorOne,action:'rotate-request',targetOperatorId:operatorOne,
      targetIdentityMemberId:memberOne,newPublicKeyPem:replacementPublicKeyPem,rotationId,targetProofSignature:replacementProof,
      reason:'Synthetic scheduled operator key rotation'},firstPrivate);
    const rotation=await requestControlOperatorKeyRotation(db.owner,rotationRequest);
    const storedRotationProof=await db.owner.query(`SELECT target_proof_signature FROM roof_ops.control_operator_key_rotation_event
      WHERE rotation_id=$1 AND action='rotate_request'`,[rotation.rotationId]);
    assert.equal(storedRotationProof.rows[0]?.target_proof_signature,replacementProof);
    const rotationApproval=signControlOperatorRequest({operatorId:operatorTwo,action:'approve-rotation',rotationId:rotation.rotationId,
      reason:'Independent synthetic key rotation review'},secondPrivate);
    const rotated=await approveControlOperatorKeyRotation(db.owner,rotationApproval);
    assert.equal(rotated.action,'rotate');
    await assert.rejects(verifyControlOperatorRequest(db.owner,signed),{code:'CONTROL_OPERATOR_SIGNATURE_INVALID'});
    const replacementSigned=signControlOperatorRequest({...unsigned,operatorId:operatorOne},replacementPrivate);
    assert.equal(await verifyControlOperatorRequest(db.owner,replacementSigned),operatorOne);
    const activeKeyRecovery=makeRecoveryRequest(operatorTwo,secondPrivate,recovery,'Recovery is blocked while the target key remains active');
    await assert.rejects(requestControlOperatorKeyRotation(db.owner,activeKeyRecovery.signed),{code:'CONTROL_OPERATOR_RECOVERY_NOT_REQUIRED'});
    await revokeControlOperator(db.owner,signControlOperatorRequest({operatorId:operatorTwo,action:'revoke',targetOperatorId:operatorOne,
      reason:'Synthetic target key reported lost before recovery'},secondPrivate));
    const invalidRecovery=makeRecoveryRequest(operatorThree,third.privateKey.export({type:'pkcs8',format:'pem'}).toString(),recovery,
      'Synthetic recovery proof from the wrong private key',replacementPrivate);
    await assert.rejects(requestControlOperatorKeyRotation(db.owner,invalidRecovery.signed),{code:'CONTROL_OPERATOR_RECOVERY_PROOF_INVALID'});
    const missingProof=signControlOperatorRequest({operatorId:operatorThree,action:'recover-request',targetOperatorId:operatorOne,
      targetIdentityMemberId:memberOne,newPublicKeyPem:recovery.publicKey.export({type:'spki',format:'pem'}).toString(),rotationId:randomUUID(),
      reason:'Synthetic recovery without target proof'},third.privateKey.export({type:'pkcs8',format:'pem'}).toString());
    await assert.rejects(requestControlOperatorKeyRotation(db.owner,missingProof),{code:'INVALID_REQUEST'});
    const staleRecovery=makeRecoveryRequest(operatorThree,third.privateKey.export({type:'pkcs8',format:'pem'}).toString(),staleRecoveryKey,
      'Synthetic lost-key recovery');
    const staleRecoveryResult=await requestControlOperatorKeyRotation(db.owner,staleRecovery.signed);
    const revokeSponsor=signControlOperatorRequest({operatorId:operatorTwo,action:'revoke',targetOperatorId:operatorThree,
      reason:'Synthetic recovery sponsor key revoked before approval'},secondPrivate);
    await revokeControlOperator(db.owner,revokeSponsor);
    const revokedSponsorApproval=signControlOperatorRequest({operatorId:operatorFour,action:'approve-rotation',rotationId:staleRecoveryResult.rotationId,
      reason:'A revoked recovery request must not proceed'},fourth.privateKey.export({type:'pkcs8',format:'pem'}).toString());
    await assert.rejects(approveControlOperatorKeyRotation(db.owner,revokedSponsorApproval),{code:'CONTROL_OPERATOR_ROTATION_REQUESTER_REVOKED'});

    const recoveryBySecond=makeRecoveryRequest(operatorTwo,secondPrivate,recovery,'Synthetic lost-key recovery with active sponsor');
    const recoveryPending=await requestControlOperatorKeyRotation(db.owner,recoveryBySecond.signed);
    const storedRecoveryProof=await db.owner.query(`SELECT target_proof_signature FROM roof_ops.control_operator_key_rotation_event
      WHERE rotation_id=$1 AND action='recovery_request'`,[recoveryPending.rotationId]);
    assert.equal(storedRecoveryProof.rows[0]?.target_proof_signature,recoveryBySecond.targetProofSignature);
    const selfReview=signControlOperatorRequest({operatorId:operatorTwo,action:'approve-rotation',rotationId:recoveryPending.rotationId,
      reason:'Recovery requester cannot be the reviewer'},secondPrivate);
    await assert.rejects(approveControlOperatorKeyRotation(db.owner,selfReview),{code:'CONTROL_OPERATOR_REVIEWER_MUST_DIFFER'});
    const recoveryApproval=signControlOperatorRequest({operatorId:operatorFour,action:'approve-rotation',rotationId:recoveryPending.rotationId,
      reason:'Independent synthetic recovery review'},fourth.privateKey.export({type:'pkcs8',format:'pem'}).toString());
    const recovered=await approveControlOperatorKeyRotation(db.owner,recoveryApproval);
    assert.equal(recovered.action,'recover');
    await assert.rejects(verifyControlOperatorRequest(db.owner,replacementSigned),{code:'CONTROL_OPERATOR_SIGNATURE_INVALID'});
    const recoveredSigned=signControlOperatorRequest({...unsigned,operatorId:operatorOne},recoveryPrivate);
    assert.equal(await verifyControlOperatorRequest(db.owner,recoveredSigned),operatorOne);

    const fourthSigned=signControlOperatorRequest({operatorId:operatorFour,action:'synthetic.membership-disable-check',
      tenantId:tenantAWriter.tenantId,reason:'Synthetic membership lifecycle revocation verification'},
      fourth.privateKey.export({type:'pkcs8',format:'pem'}).toString());
    assert.equal(await verifyControlOperatorRequest(db.owner,fourthSigned),operatorFour);
    await db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=clock_timestamp() WHERE id=$1',[memberFour]);
    assert.equal((await db.owner.query('SELECT status FROM roof_ops.control_operator_key WHERE operator_id=$1',[operatorFour])).rows[0].status,'revoked');
    await assert.rejects(verifyControlOperatorRequest(db.owner,fourthSigned),{code:'CONTROL_OPERATOR_NOT_ENROLLED'});
    await db.owner.query('UPDATE roof_ops.identity_member SET disabled_at=NULL WHERE id=$1',[memberFour]);
    await assert.rejects(verifyControlOperatorRequest(db.owner,fourthSigned),{code:'CONTROL_OPERATOR_NOT_ENROLLED'});
    const membershipDisableEvent=await db.owner.query(`SELECT action,actor,identity_member_id,actor_identity_member_id
      FROM roof_ops.control_operator_key_event WHERE operator_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1`,[operatorFour]);
    assert.deepEqual(membershipDisableEvent.rows[0],{action:'identity_disable',actor:'roofus-membership-lifecycle',
      identity_member_id:memberFour,actor_identity_member_id:null});

    const events=await db.owner.query('SELECT action,actor,identity_member_id,actor_identity_member_id,request_id FROM roof_ops.control_operator_key_event WHERE operator_id=$1 ORDER BY created_at,id',[operatorOne]);
    assert.deepEqual(events.rows.map(r=>[r.action,r.actor,r.identity_member_id,r.actor_identity_member_id,r.request_id]),[
      ['enroll','synthetic-root',memberOne,null,firstEnrollment.requestId],['rotate',operatorTwo,memberOne,memberTwo,null],
      ['revoke',operatorTwo,memberOne,memberTwo,null],['recover',operatorFour,memberOne,memberFour,null]]);
    const rotationEvents=await db.owner.query('SELECT action,actor,actor_identity_member_id,target_identity_member_id FROM roof_ops.control_operator_key_rotation_event WHERE target_operator_id=$1 ORDER BY created_at,id',[operatorOne]);
    assert.deepEqual(rotationEvents.rows.map(r=>[r.action,r.actor,r.actor_identity_member_id,r.target_identity_member_id]),[
      ['rotate_request',operatorOne,memberOne,memberOne],['approve',operatorTwo,memberTwo,memberOne],
      ['recovery_request',operatorThree,memberThree,memberOne],['recovery_request',operatorTwo,memberTwo,memberOne],['approve',operatorFour,memberFour,memberOne]]);
    await assert.rejects(db.owner.query('DELETE FROM roof_ops.control_operator_key_event'),/immutable/);
    await assert.rejects(db.owner.query(`UPDATE roof_ops.control_operator_key_rotation_event SET target_proof_signature=NULL WHERE rotation_id=$1`,
      [recoveryPending.rotationId]),/immutable/);
    const secondSigned=signControlOperatorRequest({operatorId:operatorTwo,action:'synthetic.identity-reassignment-check',
      tenantId:tenantAWriter.tenantId,reason:'Synthetic operator identity reassignment verification'},secondPrivate);
    assert.equal(await verifyControlOperatorRequest(db.owner,secondSigned),operatorTwo);
    await db.owner.query('UPDATE roof_ops.identity_member SET provider_subject=$2 WHERE id=$1',[memberTwo,'synthetic-reassigned-'+randomBytes(8).toString('hex')]);
    assert.equal((await db.owner.query('SELECT status FROM roof_ops.control_operator_key WHERE operator_id=$1',[operatorTwo])).rows[0].status,'revoked');
    await assert.rejects(verifyControlOperatorRequest(db.owner,secondSigned),{code:'CONTROL_OPERATOR_NOT_ENROLLED'});
    const identityChangeEvent=await db.owner.query(`SELECT action,actor,identity_member_id,actor_identity_member_id
      FROM roof_ops.control_operator_key_event WHERE operator_id=$1 ORDER BY created_at DESC,id DESC LIMIT 1`,[operatorTwo]);
    assert.deepEqual(identityChangeEvent.rows[0],{action:'identity_change',actor:'roofus-membership-lifecycle',
      identity_member_id:memberTwo,actor_identity_member_id:null});
    await assert.rejects(db.owner.query('DELETE FROM roof_ops.identity_member WHERE id=$1',[memberFour]),
      error=>['23001','23503'].includes(String((error as {code?:string})?.code)));
    const preservedIdentity=await db.owner.query('SELECT identity_member_id,status FROM roof_ops.control_operator_key WHERE operator_id=$1',[operatorFour]);
    assert.deepEqual(preservedIdentity.rows[0],{identity_member_id:memberFour,status:'revoked'});
    await assert.rejects(verifyControlOperatorRequest(db.owner,fourthSigned),{code:'CONTROL_OPERATOR_NOT_ENROLLED'});
    await assert.rejects(withScope(db.pool,tenantAWriter,c=>c.query('SELECT operator_id FROM roof_ops.control_operator_key')),/permission denied/i);
  }finally{await db.close();}
});
