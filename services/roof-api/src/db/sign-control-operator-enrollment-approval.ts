import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {signControlOperatorEnrollmentApproval} from './control-operator-auth.js';

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    if(process.argv.length!==3)throw new Error('An explicit enrollment approval request path is required');
    const request=JSON.parse(await readFile(resolve(process.argv[2]!),{encoding:'utf8'}));
    const expected=['action','approvalOperatorId','enrolledBy','identityMemberId','operatorId','privateKeyPath','publicKeyPath','reason','requestId'];
    if(!request||request.action!=='approve-enrollment'||Object.keys(request).sort().join(',')!==expected.sort().join(','))
      throw new Error('Invalid enrollment approval request');
    const [publicKeyPem,privateKeyPem]=await Promise.all([
      readFile(resolve(request.publicKeyPath),{encoding:'utf8'}),readFile(resolve(request.privateKeyPath),{encoding:'utf8'})
    ]);
    const payload={operatorId:request.operatorId,identityMemberId:request.identityMemberId,publicKeyPem,
      enrolledBy:request.enrolledBy,reason:request.reason,requestId:request.requestId};
    const approvalSignature=signControlOperatorEnrollmentApproval(payload,request.approvalOperatorId,privateKeyPem);
    console.log(JSON.stringify({approvalOperatorId:request.approvalOperatorId,approvalSignature}));
  }catch{
    console.error('Enrollment approval was not created. Check the explicit request and approver key files.');
    process.exitCode=1;
  }
}
