import React from 'react';
import GroupSealedReport from './GroupSealedReport.jsx';
import GroupReportExport from './GroupReportExport.jsx';
import GroupCloseReview from './GroupCloseReview.jsx';
import GroupSourceTrace from './GroupSourceTrace.jsx';
import GroupIncomeStatement from './GroupIncomeStatement.jsx';
import GroupBalanceSheet from './GroupBalanceSheet.jsx';
import GroupAdjustedTrial from './GroupAdjustedTrial.jsx';
import GroupAdjustmentReview from './GroupAdjustmentReview.jsx';
import GroupAdjustments from './GroupAdjustments.jsx';
import GroupSettlements from './GroupSettlements.jsx';
import GroupActivityEliminations from './GroupActivityEliminations.jsx';
import GroupBalanceEliminations from './GroupBalanceEliminations.jsx';
import GroupMismatchReview from './GroupMismatchReview.jsx';
import GroupMatchedActivity from './GroupMatchedActivity.jsx';
import GroupReciprocals from './GroupReciprocals.jsx';
import GroupAggregate from './GroupAggregate.jsx';
import {ReadinessReport} from './GroupReviewPanel.jsx';
import {SharedBalances} from './GroupShare.jsx';
import {MappingReport} from './GroupMapping.jsx';
import {GroupChart} from './GroupTables.jsx';
import {GroupValue,human} from './GroupReportingFields.jsx';

export function RecordFacts({facts}){
  const visible=Object.entries(facts).filter(([,v])=>v!=null&&v!=='');
  return <dl className="group-facts">{visible.map(([label,value])=><React.Fragment key={label}><dt>{human(label).replace(/ cents$/i,'')}</dt><dd><GroupValue name={label} value={value}/></dd></React.Fragment>)}</dl>;
}
export function GroupReports({detail,api,forms,onFailure}){
  const saved=detail.history.findLast(e=>e.action==='set_reporting_calendar');
  return <>
    <SharedBalances detail={detail}/>
    <ReadinessReport detail={detail}/>
    <GroupAggregate {...{detail,api,forms,onFailure}}/>
    <GroupReciprocals {...{detail,api,forms,onFailure}}/>
    <GroupMatchedActivity {...{detail,api,forms,onFailure}}/>
    <GroupMismatchReview {...{detail,api,forms,onFailure}}/>
    <GroupBalanceEliminations {...{detail,api,forms,onFailure}}/>
    <GroupActivityEliminations {...{detail,api,forms,onFailure}}/>
    <GroupSettlements {...{detail,api,forms,onFailure}}/>
    <GroupAdjustments {...{detail,api,forms,onFailure}}/>
    <GroupAdjustmentReview {...{detail,api,forms,onFailure}}/>
    <GroupAdjustedTrial {...{detail,api,forms,onFailure}}/>
    <GroupBalanceSheet {...{detail,api,forms,onFailure}}/>
    <GroupIncomeStatement {...{detail,api,forms,onFailure}}/>
    <GroupSourceTrace {...{detail,api,forms,onFailure}}/>
    <GroupCloseReview {...{detail,api,forms,onFailure}}/>
    <GroupReportExport {...{detail,api,forms,onFailure}}/>
    <GroupSealedReport {...{detail,api,forms,onFailure}}/>
    <GroupChart detail={detail}/>
    <MappingReport detail={detail}/>
    {saved&&<section aria-label="Reporting calendar"><h3>Reporting calendar</h3>
      <RecordFacts facts={{period:saved.data.periodLabel,basis:saved.data.basis,from:detail.workbook.periodStart,through:detail.workbook.periodEnd,currency:detail.workbook.currency}}/></section>}
  </>;
}
