import {existsSync,readFileSync} from 'node:fs';
export function activeBuildPhase(){
 const file=new URL('./build-phase.txt',import.meta.url),phase=existsSync(file)?readFileSync(file,'utf8').trim():process.env.ROOF_BUILD_PHASE;
 return phase&&/^P[0-9]{1,2}[A-Z]{0,3}[0-9]{0,2}$/.test(phase)?phase:null;
}