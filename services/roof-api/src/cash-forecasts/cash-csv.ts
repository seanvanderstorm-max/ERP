import {createHash} from 'node:crypto';
import {savedSnapshot} from './forecast-baseline.js';
import {type Env,type V} from './model.js';

function textCell(text:string){
  const neutralized=/^[\s\u0000-\u001f\u007f]*[=+\-@＝＋－＠]/u.test(text)?"'"+text:text;
  return '"'+neutralized.replaceAll('"','""')+'"';
}
export function cashCSV(env:Env,input:V){
  const snap=savedSnapshot(env,input),f=snap.facts;
  const header='plan_title,currency,week,start_on,end_on,opening_cents,receipts_cents,outlays_cents,closing_cents,baseline_sha256';
  const rows=f.weeks.map((w:V)=>[textCell(f.title),f.currency,String(w.week),w.startOn,w.endOn,w.openingCents,w.inflowCents,w.outflowCents,w.endingCents,snap.projectionSha256].join(','));
  const contents=[header,...rows,''].join('\r\n');
  return {contents,filename:'roofus-cash-forecast-'+f.startOn+'.csv',csvSha256:createHash('sha256').update(contents).digest('hex'),
    projectionSha256:snap.projectionSha256,rowCount:rows.length,closingCents:f.weeks.at(-1)!.endingCents};
}
