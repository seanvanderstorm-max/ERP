export type SendPayload={tenantId:string;entityId:string;branchId:string;deliveryId:string;effectKey:string;artifactSha256:string;artifactHtml:string;recipient:{name:string;email:string};sender:{name:string;email:string};expiresAt:string};
export type ProviderReceipt={provider:string;mode:'synthetic';reference:string;effectKey:string;artifactSha256:string;signature:string};
export type ProviderEvent={eventId:string;tenantId:string;entityId:string;branchId:string;deliveryId:string;reference:string;artifactSha256:string;recipientEmail:string;kind:'viewed'|'declined'|'executed';occurredAt:string;signerName:string;consent:boolean};
// A future production adapter must implement authenticated receipt/event verification and stable effect deduplication.
// No production startup constructs an adapter in this phase.
export interface DeliveryAdapter {
 readonly provider:'synthetic-v1';readonly mode:'synthetic';
 send(payload:SendPayload):Promise<ProviderReceipt>;
 lookup(payload:SendPayload):Promise<ProviderReceipt|null>;
 verifyReceipt(payload:SendPayload,receipt:ProviderReceipt):boolean;
 verifyEvent(event:ProviderEvent,signature:string):boolean;
 attestLocal(event:ProviderEvent):string;
}
export type DeliveryOptions={adapter?:DeliveryAdapter;now?:()=>number};
