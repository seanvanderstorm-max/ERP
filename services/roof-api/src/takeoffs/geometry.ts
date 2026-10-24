import {ApiError} from '../domain/errors.js';
import {exact,estimateText} from '../estimates/calculation.js';
type V=Record<string,any>;
type Point={x:bigint;y:bigint};
const S=1000000n,MAX=1000000n*S;
const bad=(message:string):never=>{throw new ApiError('INVALID_ROOF_GEOMETRY',400,message);};
function decimal(v:any,signed=false,zero=true,maximum=MAX){if(typeof v!=='string'||v.length>24||!(signed?/^-?(0|[1-9]\d*)(\.\d{1,6})?$/:/^(0|[1-9]\d*)(\.\d{1,6})?$/).test(v))bad('Geometry uses plain decimal strings with at most six places');const negative=v.startsWith('-'),[a,b='']=(negative?v.slice(1):v).split('.');const n=BigInt(a)*S+BigInt(b.padEnd(6,'0'));if(n>maximum||!zero&&n===0n)bad('Geometry coordinate, dimension or calibration is outside supported bounds');return negative?-n:n;}
const abs=(n:bigint)=>n<0n?-n:n;
function text(n:bigint){const a=abs(n),f=String(a%S).padStart(6,'0').replace(/0+$/,'');return (n<0n?'-':'')+String(a/S)+(f?'.'+f:'');}
const round=(n:bigint,d:bigint)=>(n+d/2n)/d;
function point(v:V){exact(v,['x','y']);return {x:text(decimal(v.x,true)),y:text(decimal(v.y,true))};}
const numeric=(p:V):Point=>({x:decimal(p.x,true),y:decimal(p.y,true)});
const cross=(a:Point,b:Point,c:Point)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
const sign=(v:bigint)=>v<0n?-1:v>0n?1:0;
const between=(x:bigint,a:bigint,b:bigint)=>x>=(a<b?a:b)&&x<=(a>b?a:b);
const on=(p:Point,a:Point,b:Point)=>cross(a,b,p)===0n&&between(p.x,a.x,b.x)&&between(p.y,a.y,b.y);
function intersects(a:Point,b:Point,c:Point,d:Point){const ab=sign(cross(a,b,c)),ad=sign(cross(a,b,d)),ca=sign(cross(c,d,a)),cb=sign(cross(c,d,b));return ab*ad<0&&ca*cb<0||ab===0&&on(c,a,b)||ad===0&&on(d,a,b)||ca===0&&on(a,c,d)||cb===0&&on(b,c,d);}
function validatePolygon(points:Point[]){
 if(new Set(points.map(p=>p.x+','+p.y)).size!==points.length)bad('Plane vertices must be unique; do not repeat the closing point');let direction=0;
 for(let i=0;i<points.length;i++){const a=points[i]!,b=points[(i+1)%points.length]!,c=points[(i+2)%points.length]!,s=sign(cross(a,b,c));if(!s)bad('Plane has a degenerate or redundant collinear corner');if(direction&&s!==direction)bad('Only convex roof planes are supported; split concave outlines into adjacent convex planes');direction=s;
  for(let j=i+1;j<points.length;j++){if(j===i+1||i===0&&j===points.length-1)continue;if(intersects(a,b,points[j]!,points[(j+1)%points.length]!))bad('Plane outline self-intersects');}
 }
}
function interiorsOverlap(a:Point[],b:Point[]){
 for(const polygon of [a,b])for(let i=0;i<polygon.length;i++){const p=polygon[i]!,q=polygon[(i+1)%polygon.length]!,x=-(q.y-p.y),y=q.x-p.x;const pa=a.map(v=>v.x*x+v.y*y),pb=b.map(v=>v.x*x+v.y*y),min=(v:bigint[])=>v.reduce((n,x)=>x<n?x:n),max=(v:bigint[])=>v.reduce((n,x)=>x>n?x:n);if(max(pa)<=min(pb)||max(pb)<=min(pa))return false;}
 return true;
}
function collinearOverlap(a:Point,b:Point,c:Point,d:Point){if(cross(a,b,c)!==0n||cross(a,b,d)!==0n)return false;const axis=a.x!==b.x?'x':'y',lo=(x:bigint,y:bigint)=>x<y?x:y,hi=(x:bigint,y:bigint)=>x>y?x:y;return hi(lo(a[axis],b[axis]),lo(c[axis],d[axis]))<lo(hi(a[axis],b[axis]),hi(c[axis],d[axis]));}
function pitch(rise:any,run:any){const r=decimal(rise),d=decimal(run,false,false);if(r>4n*d)bad('Supported rise/run is 0 to 4; no pitch is inferred');return {pitchRise:text(r),pitchRun:text(d)};}
const key=(value:any,keys:Set<string>)=>{if(typeof value!=='string'||!/^[-A-Za-z0-9_]{1,64}$/.test(value)||keys.has(value))bad('Geometry and quantity keys must be unique stable identifiers');keys.add(value);return value as string;};
function common(v:V,keys:Set<string>){const waste=decimal(v.wastePercent);if(waste>100n*S)bad('Waste must be 0–100 percent');if(!['low','medium','high'].includes(v.confidence))bad('Explicit geometry confidence required');return {key:key(v.key,keys),label:estimateText(v.label,200,true),wastePercent:text(waste),confidence:v.confidence,limitations:estimateText(v.limitations,2000,true)};}
export function normalizeRoofGeometry(v:V){
 exact(v,['schema','unit','calibration','planes','features']);if(v.schema!=='roof-geometry-v1'||!['ft','in','m'].includes(v.unit))bad('Supported geometry schema and real-distance unit required');exact(v.calibration,['drawingDistance','realDistance','notes']);const calibration={drawingDistance:text(decimal(v.calibration.drawingDistance,false,false)),realDistance:text(decimal(v.calibration.realDistance,false,false)),notes:estimateText(v.calibration.notes,2000,true)};
 if(!Array.isArray(v.planes)||v.planes.length>20||!Array.isArray(v.features)||v.features.length>80||!v.planes.length&&!v.features.length)bad('Geometry requires 1–20 planes and/or up to 80 straight features');const keys=new Set<string>();
 const planes=v.planes.map((p:V)=>{exact(p,['key','label','vertices','pitchRise','pitchRun','wastePercent','confidence','limitations']);if(!Array.isArray(p.vertices)||p.vertices.length<3||p.vertices.length>12)bad('Each plane requires 3–12 convex vertices');const vertices=p.vertices.map(point);validatePolygon(vertices.map(numeric));return {...common(p,keys),vertices,...pitch(p.pitchRise,p.pitchRun)};});
 for(let i=0;i<planes.length;i++)for(let j=i+1;j<planes.length;j++)if(interiorsOverlap(planes[i].vertices.map(numeric),planes[j].vertices.map(numeric)))bad('Roof-plane interiors overlap or duplicate. Shared boundaries are allowed; multiple overlapping levels are unsupported');
 const features=v.features.map((f:V)=>{exact(f,['key','label','kind','start','end','lengthBasis','pitchRise','pitchRun','wastePercent','confidence','limitations']);if(!['eave','rake','ridge','hip','valley','wall_flashing','step_flashing','drip_edge','other'].includes(f.kind)||!['plan','slope'].includes(f.lengthBasis))bad('Explicit supported edge classification and length basis required');const start=point(f.start),end=point(f.end);if(start.x===end.x&&start.y===end.y)bad('Feature endpoints must differ');if(f.lengthBasis==='plan'&&(f.pitchRise!==null||f.pitchRun!==null))bad('Plan length must not include a slope adjustment');return {...common(f,keys),kind:f.kind,start,end,lengthBasis:f.lengthBasis,...(f.lengthBasis==='slope'?pitch(f.pitchRise,f.pitchRun):{pitchRise:null,pitchRun:null})};});
 for(let i=0;i<features.length;i++)for(let j=i+1;j<features.length;j++)if(collinearOverlap(numeric(features[i].start),numeric(features[i].end),numeric(features[j].start),numeric(features[j].end)))bad('Duplicate or overlapping collinear features would double-count length; classify each physical segment once');
 return {schema:'roof-geometry-v1',unit:v.unit,calibration,planes,features};
}
// Floor integer square root; no floating-point measurement arithmetic.
function sqrt(n:bigint){if(n<2n)return n;let x=1n<<BigInt(Math.ceil(n.toString(2).length/2));for(;;){const y=(x+n/x)/2n;if(y>=x)return x;x=y;}}
// Round sqrt(n)/d half-up using an exact squared-midpoint comparison.
function roundedRoot(n:bigint,d:bigint){const q=sqrt(n)/d;return 4n*n>=(2n*q+1n)**2n*d*d?q+1n:q;}
function output(n:bigint){if(n<=0n||n>1000000000n*S)bad('Geometry quantity rounds to zero or exceeds one billion');return text(n);}
export function calculateRoofGeometry(input:V){
 const g=normalizeRoofGeometry(input),drawing=decimal(g.calibration.drawingDistance),real=decimal(g.calibration.realDistance),factors:Record<string,[bigint,bigint]>={ft:[1n,1n],in:[1n,12n],m:[1250n,381n]},[f,d]=factors[g.unit]!,c=real*f,den=drawing*d;
 const planes=g.planes.map((p:V)=>{const points=p.vertices.map(numeric),area2=abs(points.reduce((sum:bigint,a:Point,i:number)=>{const b=points[(i+1)%points.length]!;return sum+a.x*b.y-a.y*b.x;},0n)),a=area2*c*c,b=2n*S*den*den,r=decimal(p.pitchRise),run=decimal(p.pitchRun),radicand=a*a*(run*run+r*r),divisor=b*run,waste=100n*S+decimal(p.wastePercent),planArea=output(round(a,b)),surfaceArea=output(roundedRoot(radicand,divisor)),withWaste=output(roundedRoot(radicand*waste*waste,divisor*100n*S));
  return {key:p.key,label:p.label,method:'roof_plane',unit:'sqft',quantity:null,length:null,width:null,wastePercent:p.wastePercent,confidence:p.confidence,limitations:p.limitations,canonicalUnit:'sqft',baseQuantity:surfaceArea,quantityWithWaste:withWaste,basis:'declared_geometry_calculation',fieldVerified:false,geometry:{schema:g.schema,kind:'plane',realUnit:g.unit,calibration:g.calibration,vertices:p.vertices,pitchRise:p.pitchRise,pitchRun:p.pitchRun,planArea,surfaceArea,quantityMeaning:'surface_area'}};
 });
 const features=g.features.map((p:V)=>{const a=numeric(p.start),b=numeric(p.end),distance=(b.x-a.x)**2n+(b.y-a.y)**2n,run=p.lengthBasis==='slope'?decimal(p.pitchRun):1n,rise=p.lengthBasis==='slope'?decimal(p.pitchRise):0n,radicand=distance*c*c*(run*run+rise*rise),divisor=den*run,waste=100n*S+decimal(p.wastePercent),planLength=output(roundedRoot(distance*c*c,den)),length=output(roundedRoot(radicand,divisor)),withWaste=output(roundedRoot(radicand*waste*waste,divisor*100n*S));return {key:p.key,label:p.label,method:'roof_feature',unit:'ft',quantity:null,length:null,width:null,wastePercent:p.wastePercent,confidence:p.confidence,limitations:p.limitations,canonicalUnit:'ft',baseQuantity:length,quantityWithWaste:withWaste,basis:'declared_geometry_calculation',fieldVerified:false,geometry:{schema:g.schema,kind:p.kind,realUnit:g.unit,calibration:g.calibration,start:p.start,end:p.end,lengthBasis:p.lengthBasis,pitchRise:p.pitchRise,pitchRun:p.pitchRun,planLength,quantityMeaning:p.lengthBasis+'_length'}};});
 const sum=(rows:V[],value:(r:V)=>string)=>text(rows.reduce((n,r)=>n+decimal(value(r),false,true,1000000000n*S),0n));
 // Sum is over already rounded, individually bounded canonical quantities.
 const lines=[...planes,...features];return {lines,summary:{schema:g.schema,planeCount:planes.length,featureCount:features.length,planArea:sum(planes,p=>p.geometry.planArea),surfaceArea:sum(planes,p=>p.baseQuantity),surfaceAreaWithWaste:sum(planes,p=>p.quantityWithWaste),featureLength:sum(features,p=>p.baseQuantity),featureLengthWithWaste:sum(features,p=>p.quantityWithWaste),totalsPolicy:'sum of rounded canonical plane/feature results; totals are not separate bindable quantities',fieldVerified:false}};
}
