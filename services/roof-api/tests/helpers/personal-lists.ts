import {serviceTicketFixture} from './service-ticket-fixture.js';
export async function personalListFixture(){
 const f=await serviceTicketFixture(),path='/v1/me/business-lists';
 const call=(method:'GET'|'POST'|'PATCH'|'DELETE',suffix='',payload?:object,actor='writer')=>f.app.inject({method,url:path+suffix,headers:{authorization:actor},...(payload?{payload}:{})});
 return {...f,call};
}