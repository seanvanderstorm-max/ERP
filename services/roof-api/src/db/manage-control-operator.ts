import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Pool} from 'pg';
import {databaseEnvironment} from '../config.js';
import {approveControlOperatorKeyRotation,enrollControlOperator,requestControlOperatorKeyRotation,revokeControlOperator} from './control-operator-auth.js';

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  let pool:Pool|undefined;
  try{
    if(process.argv.length!==3)throw new Error('Explicit control operator request JSON path required');
    pool=new Pool({connectionString:databaseEnvironment().migrationUrl});
    const request=JSON.parse(await readFile(resolve(process.argv[2]!),{encoding:'utf8'}));
    if(request?.action==='revoke')console.log(JSON.stringify(await revokeControlOperator(pool,request)));
    else if(request?.action==='rotate-request'||request?.action==='recover-request')
      console.log(JSON.stringify(await requestControlOperatorKeyRotation(pool,request)));
    else if(request?.action==='approve-rotation')console.log(JSON.stringify(await approveControlOperatorKeyRotation(pool,request)));
    else if(request?.action==='enroll'&&Object.keys(request).sort().join(',')===['action','approvalOperatorId','approvalSignature','enrolledBy','identityMemberId','operatorId','proofSignature','publicKeyPath','reason','requestId'].sort().join(',')){
      const publicKeyPem=await readFile(resolve(request.publicKeyPath),{encoding:'utf8'});
      console.log(JSON.stringify(await enrollControlOperator(pool,{operatorId:request.operatorId,identityMemberId:request.identityMemberId,publicKeyPem,enrolledBy:request.enrolledBy,reason:request.reason,requestId:request.requestId,proofSignature:request.proofSignature,approvalOperatorId:request.approvalOperatorId,approvalSignature:request.approvalSignature})));
    }else throw new Error('Invalid control operator request');
  }catch{console.error('Control operator change refused. Check the explicit request, signing authority and key files.');process.exitCode=1;}
  finally{await pool?.end();}
}
