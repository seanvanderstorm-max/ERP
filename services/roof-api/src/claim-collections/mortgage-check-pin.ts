import type {V} from '../claims/amendment-base.js';
export function heldCheckPin(c:V){
  return {checkId:c.checkId,id:c.id,revision:c.revision,sha256:c.sha256,kind:c.kind,checkReference:c.checkReference,holder:c.holder,
    checkDate:c.checkDate,sourceReference:c.checkSourceReference,faceCents:c.faceCents,releasedCents:c.releasedCents,remainingCents:c.remainingCents};
}
