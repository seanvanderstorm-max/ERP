function csvCell(value) {
  let text=String(value??'');
  if (/^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(text)) text="'"+text;
  return '"'+text.replaceAll('"','""')+'"';
}

export function reconciliationCsv(pack) {
  const rows=[['Cutoff','Job','Contract','Direction','Bill or contract','Vendor ID','Source reference','Source ID','Source SHA-256','Held since','Age in days','Age bucket','Outstanding USD','Report SHA-256']];
  for (const [side, report] of [['Customer receivable',pack.customer],['Subcontractor payable',pack.subcontractor]]) {
    for (const position of report.positions) {
      for (const lot of position.items) {
        const cents=BigInt(lot.remainingCents);
        const dollars=String(cents/100n)+'.'+String(cents%100n).padStart(2,'0');
        rows.push([pack.asOf,pack.jobId,pack.contractId,side,position.reference,position.vendorId,
          lot.sourceReference,lot.sourceId,lot.sourceSha256,lot.heldSince,lot.ageDays,lot.bucket,dollars,pack.sha256]);
      }
    }
  }
  return '\uFEFF'+rows.map(row=>row.map(csvCell).join(',')).join('\r\n')+'\r\n';
}
