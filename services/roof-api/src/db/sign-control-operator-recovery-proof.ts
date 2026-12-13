import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {signControlOperatorRecoveryProof} from './control-operator-auth.js';

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    if(process.argv.length!==3)throw new Error('An explicit target recovery-proof request path is required');
    const request=JSON.parse(await readFile(resolve(process.argv[2]!),{encoding:'utf8'}));
    const expected=['action','identityMemberId','operatorId','privateKeyPath','publicKeyPath','reason','rotationId'];
    if(!request||request.action!=='recovery-proof'||Object.keys(request).sort().join(',')!==expected.sort().join(','))
      throw new Error('Invalid recovery-proof request');
    const [publicKeyPem,privateKeyPem]=await Promise.all([
      readFile(resolve(request.publicKeyPath),{encoding:'utf8'}),readFile(resolve(request.privateKeyPath),{encoding:'utf8'})
    ]);
    const targetProofSignature=signControlOperatorRecoveryProof({targetOperatorId:request.operatorId,identityMemberId:request.identityMemberId,
      publicKeyPem,rotationId:request.rotationId,reason:request.reason},privateKeyPem);
    console.log(JSON.stringify({targetOperatorId:request.operatorId,identityMemberId:request.identityMemberId,
      rotationId:request.rotationId,targetProofSignature}));
  }catch{
    console.error('Recovery proof was not created. Check the explicit request and replacement public/private key files.');
    process.exitCode=1;
  }
}
