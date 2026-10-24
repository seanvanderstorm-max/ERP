import {ApiError} from '../domain/errors.js';
import {exact,estimateText} from '../estimates/calculation.js';
import {normalizeRoofGeometry,calculateRoofGeometry} from './geometry.js';
type V=Record<string,any>;
const bad=(s:string):never=>{throw new ApiError('INVALID_TAKEOFF',400,s);};
const S=1000000n;
// Positive plain decimal strings, six places, at most one million. No binary float math.
function dec(v:any,zero=false){if(typeof v!=='string'||v.length>20||!/^(0|[1-9]\d*)(\.\d{1,6})?$/.test(v))bad('Use plain decimal strings with at most six decimal places');const [a,b='']=v.split('.');const n=BigInt(a)*S+BigInt(b.padEnd(6,'0'));if(n>1000000n*S||(!zero&&n===0n))bad('Quantity or scale is outside 0–1,000,000');return n;}
const text=(n:bigint)=>{const a=n/S,b=String(n%S).padStart(6,'0').replace(/0+$/,'');return String(a)+(b?'.'+b:'');};
const round=(n:bigint,d:bigint)=>(n+d/2n)/d;
export function normalizeTakeoff(v:V){
 exact(v,['locator','scale','scaleBasis','limitations','lines','geometry'],['locator','scale','scaleBasis','limitations','lines']);
 const locator=estimateText(v.locator,300,true),scale=text(dec(v.scale)),scaleBasis=estimateText(v.scaleBasis,2000,true),limitations=estimateText(v.limitations,4000,true);
 const geometry=Object.hasOwn(v,'geometry')?normalizeRoofGeometry(v.geometry):undefined;
 if(!Array.isArray(v.lines)||!v.lines.length&&!geometry||v.lines.length+(geometry?geometry.planes.length+geometry.features.length:0)>100)bad('Enter 1 to 100 total manual/geometry quantities');const keys=new Set(geometry?[...geometry.planes,...geometry.features].map((p:V)=>p.key):[]);
 const lines=v.lines.map((l:V)=>{exact(l,['key','label','method','unit','quantity','length','width','wastePercent','confidence','limitations']);
 if(typeof l.key!=='string'||!/^[-A-Za-z0-9_]{1,64}$/.test(l.key)||keys.has(l.key))bad('Unique stable quantity keys required');keys.add(l.key);
 if(!['manual','rectangle','triangle'].includes(l.method)||!['low','medium','high'].includes(l.confidence))bad('Explicit supported method and confidence required');
 const manual=l.method==='manual';if(!(manual?['ft','m','in','sqft','m2','square','count']:['ft','m','in']).includes(l.unit))bad('Unit does not match calculation method');
 if(manual?(l.length!==null||l.width!==null||l.quantity===null):(l.quantity!==null||l.length===null||l.width===null))bad('Choose either a manual quantity or two geometry dimensions');
 const waste=dec(l.wastePercent,true);if(waste>100n*S)bad('Waste must be 0 to 100 percent');
 return {key:l.key,label:estimateText(l.label,200,true),method:l.method,unit:l.unit,quantity:manual?text(dec(l.quantity)):null,length:manual?null:text(dec(l.length)),width:manual?null:text(dec(l.width)),wastePercent:text(waste),confidence:l.confidence,limitations:estimateText(l.limitations,2000,true)};
 });return {locator,scale,scaleBasis,limitations,lines,...(geometry?{geometry}:{})};
}
export function calculateTakeoff(input:V){
 const p=normalizeTakeoff(input),scale=dec(p.scale);
 const lines=p.lines.map((l:V)=>{
  // Exact international foot: 0.3048 m. Square and area factors are rational.
  const factor:Record<string,[bigint,bigint]>={ft:[1n,1n],in:[1n,12n],m:[1250n,381n],sqft:[1n,1n],m2:[1562500n,145161n],square:[100n,1n],count:[1n,1n]};
  const [f,d]=factor[l.unit]!;let n:bigint,den:bigint,unit:string;
  if(l.method==='manual'){n=dec(l.quantity)*f;den=d;unit=['sqft','m2','square'].includes(l.unit)?'sqft':l.unit==='count'?'count':'ft';}
  else{n=dec(l.length)*dec(l.width)*f*f*scale*scale;den=S*S*S*d*d*(l.method==='triangle'?2n:1n);unit='sqft';}
  const base=round(n,den),withWaste=round(n*(100n*S+dec(l.wastePercent,true)),den*100n*S);
  if(base<=0n||withWaste>1000000000n*S)bad('Calculated quantity is zero at six decimals or exceeds one billion');
  return {...l,canonicalUnit:unit,baseQuantity:text(base),quantityWithWaste:text(withWaste),basis:l.method==='manual'?'manual_source_referenced':'declared_geometry_calculation',fieldVerified:false};
 });if(p.geometry){const g=calculateRoofGeometry(p.geometry);return {engine:'takeoff-v2',rounding:'positive half-up to six decimals per line; irrational lengths/areas use exact squared-midpoint rounding; waste before rounding',scaleAppliesTo:'legacy dimension scale applies to rectangle/triangle rows only; roof geometry uses its own explicit drawing/real-distance calibration',locatorVerified:false,fieldVerified:false,geometry:g.summary,lines:[...lines,...g.lines]};}
 return {engine:'takeoff-v1',rounding:'positive half-up to six decimals per line; waste computed before rounding',scaleAppliesTo:'geometry dimensions only; manual quantities already use declared real-world units',locatorVerified:false,fieldVerified:false,lines};
}
