const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);

export function validMeasurementEvidence(pin){
  return Boolean(pin&&uuid(pin.takeoffId)&&uuid(pin.versionId)&&Number.isSafeInteger(pin.revision)&&pin.revision>0&&
    typeof pin.sha256==='string'&&/^[a-f0-9]{64}$/.test(pin.sha256));
}

export function measurementPin(source){
  if(!validMeasurementEvidence(source))throw Error('The reviewed measurement reference could not be verified.');
  const {takeoffId,versionId,revision,sha256}=source;
  return {takeoffId,versionId,revision,sha256};
}

export function validMeasurementPage(page){
  return Boolean(page&&Array.isArray(page.records)&&page.records.length<=50&&
    page.records.every(record=>validMeasurementEvidence(record)&&typeof record.title==='string'&&record.title.trim())&&
    new Set(page.records.map(record=>record.versionId)).size===page.records.length&&
    (page.nextCursor===null||(page.records.length>0&&uuid(page.nextCursor))));
}

export function matchesMeasurementDetail(detail,pin){
  const amount=value=>typeof value==='string'&&/^(0|[1-9]\d*)(?:\.\d{1,6})?$/.test(value);
  return Boolean(validMeasurementEvidence(detail)&&['takeoffId','versionId','revision','sha256'].every(key=>detail[key]===pin[key])&&
    typeof detail.title==='string'&&detail.title.trim()&&Array.isArray(detail.quantities)&&detail.quantities.length>0&&
    detail.quantities.every(q=>q&&typeof q.key==='string'&&q.key&&typeof q.label==='string'&&q.label&&
      amount(q.baseQuantity)&&amount(q.quantityWithWaste)&&typeof q.unit==='string'&&q.unit)&&
    new Set(detail.quantities.map(q=>q.key)).size===detail.quantities.length);
}
