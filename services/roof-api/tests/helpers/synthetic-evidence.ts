import {randomUUID} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {basename,dirname,join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

/**
 * Tests must never overwrite checked-in or operator-owned rollout evidence.
 * Keep synthetic output in a private local directory and create a new file on
 * every run; a caller cannot provide a path or replace an earlier report.
 */
export async function writeSyntheticEvidence(name:string,content:string):Promise<string>{
 if(!/^[a-z0-9][a-z0-9-]{0,100}\.json$/.test(name)||typeof content!=='string')throw Error('Invalid synthetic evidence');
 const here=dirname(fileURLToPath(import.meta.url));
 // Compiled tests run from dist/tests/helpers; source runners use tests/helpers.
 const root=basename(resolve(here,'../..'))==='dist'?resolve(here,'../../..'):resolve(here,'../..');
 const outputDir=join(root,'.local','test-evidence');await mkdir(outputDir,{recursive:true});
 const target=join(outputDir,`${name.slice(0,-5)}-${randomUUID()}.json`);
 await writeFile(target,content,{flag:'wx',mode:0o600});return target;
}
