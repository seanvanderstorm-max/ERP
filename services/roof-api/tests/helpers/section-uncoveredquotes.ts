import {sectionWorkflow} from './operating-section.js';
export async function scenario(){const f=await sectionWorkflow();try{
 const claim=await f.seed('P7DS'),response=await f.save('coverage_response',{claim,respondedOn:'2025-06-01',decision:'Denied',source:'Provider decision 70',decisionDetail:'Deck repair excluded'});
 const quote=await f.save('uncovered_service_quote',{response:response.id,issuedOn:'2025-06-02',number:'SRV-019',scope:'Deck repair',source:'Issued quote 019'});
 const accepted=await f.save('uncovered_quote_acceptance',{quote:quote.id,acceptedOn:'2025-06-03',customer:'Property manager',source:'Signed service quote 019'});
 return {...f,response,quote,accepted};
}catch(e){await f.close();throw e;}}