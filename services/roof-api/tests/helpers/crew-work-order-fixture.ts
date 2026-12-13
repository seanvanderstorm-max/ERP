import {openingValues,type serviceTicketFixture} from './service-ticket-fixture.js';
import {dispatchTicket} from './service-dispatch-fixture.js';

type Fixture=Awaited<ReturnType<typeof serviceTicketFixture>>;
export const crewPrivate={
  caller:'PRIVATE caller phone 555-0137',notes:'PRIVATE intake description',contact:'PRIVATE service contact and gate code',
  instructions:'PRIVATE arrival instructions',triage:'PRIVATE office triage notes',brief:'PRIVATE assignment notes',
  authorization:'PRIVATE insurer authorization reference',preparer:'PRIVATE office preparer',
};

export async function crewTicket(f:Fixture){
  const ticket=await dispatchTicket(f,f.job,{...openingValues,subject:'Exterior flashing repair',reportedBy:crewPrivate.caller,description:crewPrivate.notes,priority:'routine'});
  const currentScope={area:'East dormer',work:'Replace step flashing',targetOn:'2025-06-12'};
  const authorize=(scopeId:string,decision:string)=>ticket.record('authorization',{scope:scopeId,decision,decidedOn:'2025-05-01',
    contact:crewPrivate.contact,source:crewPrivate.authorization});
  async function prepare(){
    await ticket.record('triage',{reviewedOn:'2025-05-01',category:'Repair',priority:'Urgent',assessment:crewPrivate.triage});
    await ticket.record('assignment',{assignedOn:'2025-05-01',technician:'Previous tech',trade:'Service crew',brief:crewPrivate.brief});
    await ticket.record('assignment',{assignedOn:'2025-05-02',technician:'Morgan',trade:'Roofing technician',brief:crewPrivate.brief});
    const visit=await ticket.record('appointment',{visitOn:'2025-06-01',window:'Morning',contact:crewPrivate.contact,instructions:crewPrivate.instructions});
    await ticket.record('rebook',{previousVisit:visit.id,visitOn:'2025-06-04',window:'Afternoon',contact:crewPrivate.contact,reason:crewPrivate.instructions});
    await ticket.record('access',{entry:'West gate',contact:crewPrivate.contact,parking:'Old parking',instructions:crewPrivate.instructions});
    await ticket.record('access',{entry:'East walkway',contact:crewPrivate.contact,parking:'North driveway',instructions:crewPrivate.instructions});
    await ticket.record('weather_hold',{reason:'Rain',startedOn:'2025-05-02',checkOn:'2025-05-05',impact:crewPrivate.notes});
    const retired=await ticket.record('scope',{area:'Superseded roof area',work:'Superseded private proposal',targetOn:'2025-06-01',preparedBy:crewPrivate.preparer});
    await authorize(retired.id,'Authorized');
    const scope=await ticket.record('scope',{...currentScope,preparedBy:crewPrivate.preparer});
    return {scope,retired};
  }
  return {ticket,currentScope,prepare,authorize};
}
