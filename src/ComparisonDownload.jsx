import React from 'react';
import VerifiedReportDownload from './VerifiedReportDownload.jsx';

const formats={
  archive_comparative_packet:{extension:'json',mime:'application/json',hash:'jsonSha256',label:'Download approved comparative JSON'},
  export_comparative_csv:{extension:'csv',mime:'text/csv',hash:'csvSha256',label:'Download approved comparative CSV'}
};
export default function ComparisonDownload(props){
  return <VerifiedReportDownload {...props} path="/v1/comparative-statements" prefix="comparative" formats={formats}/>;
}
