import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {signControlOperatorEnrollment} from './control-operator-auth.js';

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    if(process.argv.length!==3)throw new Error('An explicit operator enrollment request path is required');
    const request=JSON.parse(await readFile(resolve(process.argv[2]!),{encoding:'utf8'}));
    const expected=['action','enrolledBy','identityMemberId','operatorId','privateKeyPath','publicKeyPath','reason','requestId'];
    if(!request||request.action!=='enroll'||Object.keys(request).sort().join(',')!==expected.sort().join(','))
      throw new Error('Invalid enrollment request');
    const [publicKeyPem,privateKeyPem]=await Promise.all([
      readFile(resolve(request.publicKeyPath),{encoding:'utf8'}),readFile(resolve(request.privateKeyPath),{encoding:'utf8'})
    ]);
    const payload={operatorId:request.operatorId,identityMemberId:request.identityMemberId,publicKeyPem,
      enrolledBy:request.enrolledBy,reason:request.reason,requestId:request.requestId};
    const proofSignature=signControlOperatorEnrollment(payload,privateKeyPem);
    console.log(JSON.stringify({...request,privateKeyPath:undefined,proofSignature,approvalOperatorId:null,approvalSignature:null}));
  }catch{
    console.error('Enrollment proof was not created. Check the explicit request and private/public key files.');
    process.exitCode=1;
  }
}
