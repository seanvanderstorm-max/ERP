import React from 'react';
import VerifiedReportDownload from './VerifiedReportDownload.jsx';

const formats={
  archive_management_packet:{extension:'json',mime:'application/json',hash:'jsonSha256',label:'Download approved management JSON'},
  export_management_csv:{extension:'csv',mime:'text/csv',hash:'csvSha256',label:'Download approved management CSV'}
};
export default function ManagementDownload(props){
  return <VerifiedReportDownload {...props} path="/v1/management-statements" prefix="management" formats={formats}/>;
}
