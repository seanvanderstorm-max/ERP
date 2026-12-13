import {uuidPattern} from '../auth/context.js';
import {bad} from '../claims/amendment-base.js';
import {sourceDay} from './mortgage-endorsements.js';

export function collectionCursor(value:unknown,scope:string,kinds:string[]):string[]|null{
  if(value===undefined)return null;
  if(typeof value==='string'&&value.length<=600&&/^[A-Za-z0-9_-]+$/.test(value)){
    try{
      const [hash,day,kind,job,record,action,...extra]=JSON.parse(Buffer.from(value,'base64url').toString('utf8'));
      if(hash===scope&&!extra.length&&sourceDay(day)&&kinds.includes(kind)&&[job,record,action].every(i=>typeof i==='string'&&uuidPattern.test(i)))
        return [day,kind,job,record,action];
    }catch{/* Each saved position belongs to one authorized branch and filter set. */}
  }
  return bad('Open the first page after changing the queue filters.');
}
export function encodeCollectionCursor(scope:string,keys:string[]){return Buffer.from(JSON.stringify([scope,...keys])).toString('base64url');}
