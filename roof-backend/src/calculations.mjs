// Analyst implementation from static observations; not original vendor source.
export class ContractError extends Error {
  constructor(message, code = 'INVALID_INPUT') { super(message); this.code = code; }
}
const MAX_INT = 2147483647;
function number(value, name, min = -MAX_INT, max = MAX_INT) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max)
    throw new ContractError(`${name} must be a finite number from ${min} to ${max}`);
  return value;
}
function integer(value, name, min = 0, max = MAX_INT) {
  number(value, name, min, max);
  if (!Number.isInteger(value)) throw new ContractError(`${name} must be an integer`);
  return value;
}
function array(value, name, max = 10000) {
  if (!Array.isArray(value) || value.length > max) throw new ContractError(`${name} must be an array of at most ${max} items`);
  return value;
}
function object(value, name = 'input') {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new ContractError(`${name} must be an object`);
  return value;
}
export function roundQuantity({ value }) {
  number(value, 'value', -MAX_INT, MAX_INT - 1);
  const truncated = Math.trunc(value);
  return { quantity: truncated + (Math.abs(value - truncated) > 0.01 ? 1 : 0) };
}
export function rateBand({ quantity, thresholds, rates }) {
  number(quantity, 'quantity'); array(thresholds, 'thresholds', 10); array(rates, 'rates', 10);
  if (thresholds.length !== rates.length) throw new ContractError('thresholds and rates must have equal lengths');
  thresholds.forEach((x, i) => number(x, `thresholds[${i}]`));
  rates.forEach((x, i) => number(x, `rates[${i}]`, 0));
  if (!rates.length) return { band: null, rate: 0 };
  let band = rates.length - 1;
  if (rates.length > 1) for (let i = rates.length - 1; i >= 0; i--) if (quantity <= thresholds[i] + 0.001) band = i;
  return { band: band + 1, rate: rates[band] };
}
const OFFSETS = Object.freeze({0:'0x3a8',1:'0x358',2:'0x360',3:'0x398',4:'0x390',5:'0x368',6:'0x380',7:'0x378',8:'0x388',10:'0x370',11:'0x3b8',12:'0x3c8',13:'0x3d8',14:'0x3e8',15:'0x3f8',16:'0x408',17:'0x418',18:'0x428',19:'0x450',20:'0x510',21:'0x520',22:'0x530',23:'0x540',24:'0x580',25:'0x590',26:'0x5a0'});
export function categoryAllowance({ category, settings }) {
  integer(category, 'category'); object(settings, 'settings');
  const offset = OFFSETS[category];
  if (!offset) return { offset: null, allowance: 0 };
  if (!Object.hasOwn(settings, offset)) throw new ContractError(`settings is missing ${offset}`);
  return { offset, allowance: number(settings[offset], `settings.${offset}`) };
}
function dividedCount(length, stock) {
  const s = Math.trunc(stock), l = Math.trunc(length);
  return Math.trunc(l / s) + (l % s > 0.01 ? 1 : 0);
}
export function splitPieces({ mode, stockLength, allowance, runLength }) {
  integer(mode, 'mode', 0, 4);
  number(stockLength, 'stockLength', 0); number(allowance, 'allowance', 0); number(runLength, 'runLength', 0);
  if (stockLength < 0.1 || runLength < 0.1 || Math.trunc(stockLength) === 0)
    return { count: 1, pieceLength: runLength, fallback: true };
  let count = dividedCount(runLength, stockLength);
  if (count < 1) throw new ContractError('Truncated inputs produce zero pieces; native behavior is undefined for this supported API', 'UNSUPPORTED_DOMAIN');
  let pieceLength = runLength / count;
  if (mode === 0 && count > 1) {
    if (allowance >= stockLength) throw new ContractError('allowance must be less than stockLength when multiple pieces are required', 'NON_TERMINATING_DOMAIN');
    while (count * stockLength < (count - 1) * allowance + runLength) {
      if (++count > 1000000) throw new ContractError('Piece-count limit exceeded', 'RESOURCE_LIMIT');
    }
    pieceLength = ((count - 1) * allowance + runLength) / count;
  } else if (mode === 1) {
    const adjusted = number(count * allowance + runLength, 'adjusted run length', 0);
    count = dividedCount(adjusted, stockLength); pieceLength = stockLength;
  }
  if (count > 1000000) throw new ContractError('Piece-count limit exceeded', 'RESOURCE_LIMIT');
  return { count, pieceLength, fallback: false };
}
export function normalizeLengths({ lengths, increment, mode = 'non-imperial' }) {
  if (mode !== 'non-imperial') throw new ContractError('The imperial branch has unresolved call arguments', 'UNIMPLEMENTED_RULE');
  array(lengths, 'lengths'); number(increment, 'increment', 0);
  const result = lengths.map((value, i) => {
    number(value, `lengths[${i}]`, 0);
    if (increment === 0) return value;
    const rounded = Math.trunc((0.9 * increment + value) / increment) * increment;
    if (!Number.isFinite(rounded)) throw new ContractError('Increment is too small for a finite result');
    return rounded;
  });
  return { lengths: result };
}
export function convertMeasurement({ value, dimension, system }) {
  // This helper only divides a double; the splitting helper's integer bounds
  // do not apply to measurements such as a large area in square millimetres.
  number(value, 'value', 0, Number.MAX_VALUE);
  if (!['length', 'area'].includes(dimension) || !['metric', 'imperial'].includes(system)) throw new ContractError('Use length/area and metric/imperial');
  const divisor = dimension === 'length' ? (system === 'imperial' ? 304.8 : 1000) : (system === 'imperial' ? 92903.04 : 1000000);
  return { value: value / divisor, unit: dimension === 'length' ? (system === 'imperial' ? 'ft' : 'm') : (system === 'imperial' ? 'ft2' : 'm2'), sourceUnit: dimension === 'length' ? 'mm' : 'mm2', interpretation: 'Unit names inferred from recovered conversion constants' };
}
export function stockCandidateScore({ primaryCount, primaryLength, secondaryCount, secondaryLength }) {
  integer(primaryCount,'primaryCount',0,1000000); integer(secondaryCount,'secondaryCount',0,1000000);
  number(primaryLength,'primaryLength',0); number(secondaryLength,'secondaryLength',0);
  const count = primaryCount + secondaryCount;
  if (count <= 1) return {score:0};
  const difference = primaryLength - (primaryCount * primaryLength + secondaryCount * secondaryLength) / count;
  // Both terms use this same difference in the recovered expression. Do not substitute sample standard deviation.
  return {score:Math.sqrt((difference * secondaryCount * difference + difference * primaryCount * difference) / (count - 1))};
}
export function containsStockLength({ value, lengths }) {
  number(value,'value'); array(lengths,'lengths'); lengths.forEach((x,i)=>number(x,`lengths[${i}]`));
  for (const length of lengths) {
    if (Math.abs(length) < 0.001) break;
    if (Math.abs(value-length) < 0.001) return {found:true};
  }
  return {found:false};
}
export function stockCandidates({ runLength, stockLengths }) {
  number(runLength,'runLength',0); array(stockLengths,'stockLengths',25);
  stockLengths.forEach((x,i)=>number(x,`stockLengths[${i}]`,0));
  const lengths = [...stockLengths];
  const substituted = lengths.length === 1 && (lengths[0] < 0.01 || lengths[0] > 999999);
  if (substituted) lengths[0] = runLength;
  if (lengths.some(x=>x<=0)) throw new ContractError('Effective stock lengths must be positive');
  const candidates = lengths.map((primaryLength,index) => {
    let primaryCount = Math.trunc(runLength/primaryLength), secondaryCount = 0, secondaryLength = 0, score = 0;
    integer(primaryCount,'primaryCount',0,1000000);
    const remainder = runLength-primaryCount*primaryLength;
    if (remainder > 1) {
      let secondaryIndex = index;
      for (let i=lengths.length-1;i>=0;i--) if (remainder <= lengths[i]+0.001) secondaryIndex=i;
      secondaryLength=lengths[secondaryIndex]; secondaryCount=1;
      score=stockCandidateScore({primaryCount,primaryLength,secondaryCount,secondaryLength}).score;
      if (Math.abs(primaryLength-secondaryLength)<0.001) {primaryCount++;secondaryCount=0;secondaryLength=0;}
    }
    return {stockIndex:index,primaryCount,primaryLength,secondaryCount,secondaryLength,score,
      totalLength:primaryCount*primaryLength+secondaryCount*secondaryLength,
      excessLength:primaryCount*primaryLength+secondaryCount*secondaryLength-runLength};
  });
  return {effectiveStockLengths:lengths,substituted,candidates,selectedCandidate:null,selectionStatus:'Native ranking contract unresolved; candidates are not an optimized selection'};
}
export function accumulateLabourLine({ rows, description, quantity, alternateQuantity, rate, mode, skipMarker, nonMergeDescription }) {
  array(rows,'rows',500); integer(mode,'mode',0,1);
  number(quantity,'quantity',0); number(alternateQuantity,'alternateQuantity',0); number(rate,'rate',0);
  const label = (value,name) => {
    if (typeof value !== 'string' || value.length < 1 || value.length > 79 || !/^[\x20-\x7e]+$/.test(value))
      throw new ContractError(`${name} must contain 1 to 79 printable ASCII characters`);
    return value;
  };
  label(description,'description'); label(nonMergeDescription,'nonMergeDescription');
  if (typeof skipMarker !== 'string' || skipMarker.length > 100 || skipMarker.includes('\0')) throw new ContractError('skipMarker must be a string of at most 100 characters without embedded NULs');
  const output=rows.map((row,i)=>{
    object(row,`rows[${i}]`); label(row.description,`rows[${i}].description`);
    number(row.quantity,`rows[${i}].quantity`,0); number(row.rate,`rows[${i}].rate`,0); number(row.amount,`rows[${i}].amount`,0,Number.MAX_VALUE);
    return {...row};
  });
  const result=(action,matchedRows=[])=>({rows:output,action,matchedRows,nativeReturn:1,amountsRecalculated:false});
  if (skipMarker !== '') return result('skipped');
  const chosenQuantity=mode===0?quantity:alternateQuantity, matched=[];
  if (description.toLowerCase()!==nonMergeDescription.toLowerCase()) {
    output.forEach((row,i)=>{
      if (row.description.toLowerCase()===description.toLowerCase() && Math.abs(rate-row.rate)<0.001) {
        row.quantity=number(row.quantity+chosenQuantity,'merged quantity',0);
        matched.push(i); // The observed native merge updates quantity, not the stored amount.
      }
    });
  }
  if (matched.length) return result('merged',matched);
  if (output.length===500) return result('capacity-reached');
  output.push({description,quantity:chosenQuantity,rate,amount:chosenQuantity*rate});
  return result('appended');
}
export function findRateItem({ name, names }) {
  array(names,'names',100);
  if (names.length !== 100) throw new ContractError('names must contain the 100 native name slots, including unused empty slots');
  for (const [key,value] of [['name',name],...names.map((x,i)=>[`names[${i}]`,x])])
    if (typeof value !== 'string' || value.length > 79 || !/^[\x20-\x7e]*$/.test(value)) throw new ContractError(`${key} must be at most 79 printable ASCII characters`);
  const index=names.indexOf(name);
  return {found:index!==-1,index:index+1};
}
export function readDabDirectory({dataBase64,typeMask=15}) {
  integer(typeMask,'typeMask',0,255);
  if (typeof dataBase64!=='string') throw new ContractError('dataBase64 must be a string');
  if (dataBase64.length>11184812) throw new ContractError('dataBase64 must encode at most 8 MiB','RESOURCE_LIMIT');
  const bytes=Buffer.from(dataBase64,'base64');
  if (bytes.toString('base64')!==dataBase64) throw new ContractError('dataBase64 must be canonical padded base64');
  if (bytes.length<512||bytes.length>8388608||bytes.length%512!==0) throw new ContractError('DAB input must contain complete 512-byte blocks, at most 8 MiB');
  const tag=bytes.subarray(24,34).toString('latin1');
  const longNames=tag==='!!LFILE!!\0',shortNames=tag==='!!NFILE!!\0';
  if (!longNames&&!shortNames) throw new ContractError('Only recognized LFILE/NFILE directory layouts are implemented','UNIMPLEMENTED_RULE');
  const stride=longNames?54:32,slots=longNames?9:15,nameLength=longNames?33:11;
  const seen=new Set(),entries=[];
  let blockOffset=0;
  do {
    if (seen.has(blockOffset)) throw new ContractError('DAB directory contains a cycle');
    if (blockOffset%512||blockOffset+512>bytes.length) throw new ContractError('DAB directory link is unaligned or outside the supplied file');
    if (seen.size===4096) throw new ContractError('Directory exceeds 4096 blocks','RESOURCE_LIMIT');
    seen.add(blockOffset);
    for (let slot=0;slot<slots;slot++) {
      const offset=blockOffset+4+slot*stride,typeFlags=bytes[offset+stride-1];
      if (!(typeFlags&typeMask)) continue;
      const rawName=bytes.subarray(offset+20,offset+20+nameLength),terminator=rawName.indexOf(0);
      entries.push({blockOffset,slot,typeFlags,name:rawName.subarray(0,terminator<0?nameLength:terminator).toString('latin1'),
        value0:bytes.readUInt32LE(offset),value1:bytes.readUInt32LE(offset+4),
        dateBytesHex:bytes.subarray(offset+8,offset+14).toString('hex'),timeBytesHex:bytes.subarray(offset+14,offset+20).toString('hex')});
    }
    blockOffset=bytes.readUInt32LE(blockOffset);
  } while (blockOffset!==0);
  return {layout:longNames?'LFILE-54':'NFILE-32',blocksVisited:seen.size,entries,nameDecoding:'Latin-1 byte preservation; native code page unresolved',geometryDecoded:false};
}
// Bounded 2D loop arithmetic extracted from gr_area after native CAD projection.
// The caller supplies an already valid outer loop followed by non-overlapping holes.
export function measurePlanarLoops({loops}) {
  array(loops,'loops',100);
  if (!loops.length) throw new ContractError('At least one outer loop is required');
  let perimeter=0,area=0,weightedX=0,weightedY=0;
  loops.forEach((loop,loopIndex)=>{
    array(loop,`loops[${loopIndex}]`,1000);
    if (loop.length<3) throw new ContractError('Every loop needs at least three points');
    for (const point of loop) {
      if (!Array.isArray(point)||point.length!==2) throw new ContractError('Each point must be [x,y]');
      number(point[0],'x',-1e6,1e6); number(point[1],'y',-1e6,1e6);
    }
    let signedArea=0,integralX=0,integralY=0;
    loop.forEach(([x,y],i)=>{
      const [px,py]=loop[(i+loop.length-1)%loop.length],dx=x-px,dy=y-py;
      perimeter+=Math.sqrt(dx*dx+dy*dy);
      signedArea+=((y+py)*dx-(x+px)*dy)*0.25;
      if (Math.abs(dx)>1e-10) {
        const slope=dy/dx,intercept=py-slope*px;
        integralX+=x*x*x*slope/3+x*x*intercept*0.5-px*px*px*slope/3-px*px*intercept*0.5;
      }
      if (Math.abs(dy)>1e-10) {
        const slope=dx/dy,intercept=px-slope*py;
        integralY+=y*y*y*slope/3+y*y*intercept*0.5-py*py*py*slope/3-py*py*intercept*0.5;
      }
    });
    const magnitude=Math.abs(signedArea);
    if (magnitude<=1e-10) throw new ContractError('Degenerate loop is outside this bounded contract');
    const contribution=(loopIndex===0?1:-1)*magnitude;
    area+=contribution;weightedX+=(integralX/signedArea)*contribution;weightedY+=(integralY/-signedArea)*contribution;
  });
  if (area<=1e-10) throw new ContractError('Outer area must exceed total hole area');
  const centroid=[weightedX/area,weightedY/area];
  if (![area,perimeter,...centroid].every(Number.isFinite)) throw new ContractError('Non-finite geometry result');
  return {area,perimeter,centroid,coordinateSystem:'Caller-supplied planar coordinates',topologyValidated:false};
}
// New composition utility. This is NOT a recovered Roof Wizard quote-total rule.
export function quoteLines({ lines }) {
  array(lines, 'lines', 1000);
  const results = lines.map((line, i) => {
    object(line, `lines[${i}]`);
    const unitPriceCents = integer(line.unitPriceCents, 'unitPriceCents', 0, Number.MAX_SAFE_INTEGER);
    const quantityMilli = integer(line.quantityMilli, 'quantityMilli', 0, Number.MAX_SAFE_INTEGER);
    const cents = (BigInt(unitPriceCents) * BigInt(quantityMilli) + 500n) / 1000n;
    if (cents > BigInt(Number.MAX_SAFE_INTEGER)) throw new ContractError('Line total exceeds safe integer range');
    return { index: i, unitPriceCents, quantityMilli, totalCents: Number(cents) };
  });
  const total = results.reduce((sum, row) => sum + BigInt(row.totalCents), 0n);
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new ContractError('Quote total exceeds safe integer range');
  return { lines: results, subtotalCents: Number(total), policy: 'New API policy: each line rounded half up to cents; no waste, markup or tax added' };
}
// Explicit new rounding policy matching one historical tutorial screenshot.
// This does not recover the current native quotation aggregation implementation.
export function quoteSummary({materialSubtotalCents,labourSubtotalCents,materialMarkupBasisPoints,labourMarkupBasisPoints,taxBasisPoints}) {
  for (const [name,value] of Object.entries({materialSubtotalCents,labourSubtotalCents})) integer(value,name,0,Number.MAX_SAFE_INTEGER);
  for (const [name,value] of Object.entries({materialMarkupBasisPoints,labourMarkupBasisPoints,taxBasisPoints})) integer(value,name,0,100000);
  const safe = value => {
    if (value>BigInt(Number.MAX_SAFE_INTEGER)) throw new ContractError('Quote amount exceeds safe integer range');
    return Number(value);
  };
  const marked = (cents,bps) => (BigInt(cents)*(10000n+BigInt(bps))+5000n)/10000n;
  const material=marked(materialSubtotalCents,materialMarkupBasisPoints),labour=marked(labourSubtotalCents,labourMarkupBasisPoints);
  const beforeTax=material+labour,tax=(beforeTax*BigInt(taxBasisPoints)+5000n)/10000n;
  return {materialTotalCents:safe(material),labourTotalCents:safe(labour),beforeTaxCents:safe(beforeTax),taxCents:safe(tax),totalCents:safe(beforeTax+tax),
    policy:'New explicit policy consistent with one 1999 tutorial example: round marked category totals half up to cents, then tax their sum; current native parity unverified'};
}
export const OPERATIONS = Object.freeze({
  'round-quantity': { run: roundQuantity, address:'0x00899650', basis:'reconstructed-static-rule' },
  'rate-band': { run: rateBand, address:'0x00d5eac0', basis:'reconstructed-static-rule' },
  'category-allowance': { run: categoryAllowance, address:'0x008627a0', basis:'reconstructed-static-rule' },
  'split-pieces': { run: splitPieces, address:'0x0094add0', basis:'reconstructed-static-rule' },
  'normalize-lengths': { run: normalizeLengths, address:'0x0086c1b0', basis:'partial-reconstructed-static-rule' },
  'convert-measurement': { run: convertMeasurement, address:'0x00d3b350', basis:'inferred-unit-contract' },
  'stock-candidate-score': { run: stockCandidateScore, address:'0x00849870', basis:'reconstructed-static-rule' },
  'contains-stock-length': { run: containsStockLength, address:'0x00833c40', basis:'reconstructed-low-byte-predicate' },
  'stock-candidates': { run: stockCandidates, address:'0x00879320', basis:'partial-reconstructed-static-rule' },
  'accumulate-labour-line': { run: accumulateLabourLine, address:'0x00d63130', basis:'bounded-reconstructed-static-rule' },
  'find-rate-item': { run: findRateItem, address:'0x00be1260', basis:'bounded-reconstructed-static-rule' },
  'measure-planar-loops': {run:measurePlanarLoops,address:'0x004a70f0',basis:'partial-reconstructed-static-rule'},
  'read-dab-directory': {run:readDabDirectory,address:'0x00401940',basis:'bounded-reconstructed-static-rule',sourceModule:'Read_Database.exe',sourceSha256:'0eeff5c2cfb093fd735fdec6b48a699a2c715370f985f9832236682df3464bf2'},
  'quote-lines': { run: quoteLines, address:null, basis:'new-orchestration-policy' },
  'quote-summary': { run:quoteSummary,address:null,basis:'new-policy-with-historical-document-example',
    documentSha256:'add7f93475960a2810c0ae590269ebe253a7fea9fa00eed493d2c1df7bea1936',documentPage:11 }
});
const SOURCE_SHA256 = '4c5cb3b82743971c2b19692ffd1fa6b175f45e099d75efca369c9e5dcd2f06c7';
const EVIDENCE = Object.freeze({
  'round-quantity':'ev_15ace7e2dc6fe5d118e3389f3fcdd180aca4a6acff8559fd064dace3cf2961e6',
  'rate-band':'ev_181e8d03489c26137bf64012b670bbfdff39b5e52c6c0b31bfefb156841ca5c3',
  'category-allowance':'ev_7c322437a0e7f4122444f51672a49e1d24bd7f39668d8c9c1ed118689ab58dd3',
  'split-pieces':'ev_9cf5a452750fbb39b67f1a2095b1313dc7322b41f9af0000448a0c473aee5dc8',
  'normalize-lengths':'ev_7c322437a0e7f4122444f51672a49e1d24bd7f39668d8c9c1ed118689ab58dd3',
  'convert-measurement':'ev_2ed2bff62a5183407f7a85650e1f2e494aada6fce9c6959a809d0639cedfc6cb'
  ,'stock-candidate-score':'ev_7c322437a0e7f4122444f51672a49e1d24bd7f39668d8c9c1ed118689ab58dd3'
  ,'contains-stock-length':'ev_7c322437a0e7f4122444f51672a49e1d24bd7f39668d8c9c1ed118689ab58dd3'
  ,'stock-candidates':'ev_7c322437a0e7f4122444f51672a49e1d24bd7f39668d8c9c1ed118689ab58dd3'
  ,'accumulate-labour-line':'ev_5e4b1bc66f0f12b5be11a6620d096234efe587304aa416437d336dce8e03f4e3'
  ,'find-rate-item':'ev_e6356adfcd441aae5619b37ca2a4b3143929cff8c6bd8b5868931c833a8e89ac'
  ,'measure-planar-loops':'ev_29fc9787360e977c7163d1524d7b56863a1bf0f2037e5fa7ed25d0c044f4ea72'
  ,'read-dab-directory':'ev_eed7942e85df85f32224979ee8b2f1555f923abc47c288390191ed78a5ee44ad'
});
export function calculate(operation, input) {
  object(input);
  if (!Object.hasOwn(OPERATIONS, operation)) throw new ContractError(`Operation ${operation} is not implemented`, 'UNIMPLEMENTED_RULE');
  const {run, ...provenance} = OPERATIONS[operation];
  return { operation, result: run(input), provenance: {...provenance,
    sourceSha256: provenance.sourceSha256 ?? (provenance.address ? SOURCE_SHA256 : null),
    evidenceId:EVIDENCE[operation] ?? null, originalSource:false, runtimeParityVerified:false} };
}
