import React from 'react';
export default function CashDelayPreview({line,weeks,plan}){
  const n=Number(weeks);
  if(!line||!Number.isInteger(n)||n<1||n>13)return null;
  const next=new Date(Date.parse(line.date+'T00:00:00Z')+n*7*86400000).toISOString().slice(0,10);
  return <p aria-live="polite">Rescheduled cash date · {line.date} → {next}
    {next>plan.weeks.at(-1).endOn?' · Outside this forecast horizon':''}</p>;
}
