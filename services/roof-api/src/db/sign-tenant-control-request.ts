import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {signControlOperatorRequest} from './control-operator-auth.js';

if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  try{
    if(process.argv.length!==4)throw new Error('Request JSON path and private key path required');
    const request=JSON.parse(await readFile(resolve(process.argv[2]!),{encoding:'utf8'}));
    const key=await readFile(resolve(process.argv[3]!),{encoding:'utf8'});
    console.log(JSON.stringify(signControlOperatorRequest(request,key)));
  }catch{console.error('Request signing refused. Check the request shape and private Ed25519 key file.');process.exitCode=1;}
}
