import React from 'react';

export default function ManagementReportingContext({context}){
  if(!context)return null;
  return <details><summary>Reporting basis and source</summary><dl className="group-facts">
    <dt>Company identifier</dt><dd>{context.entityId}</dd><dt>Source workbook</dt><dd>{context.sourceBookTitle} · {context.sourceBookId}</dd>
    <dt>Basis and currency</dt><dd>{context.basis} · {context.currency}</dd><dt>Reporting period</dt><dd>{context.periodStart} – {context.cutoff}</dd>
    <dt>Source sealed at</dt><dd>{context.sourceSealedAt}</dd><dt>Report definition</dt><dd>{context.definitionVersion}</dd>
    {context.policy?.sha256&&<><dt>Attribution rules fingerprint</dt><dd><code>{context.policy.sha256}</code></dd></>}
  </dl></details>;
}
