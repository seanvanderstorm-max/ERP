import React from 'react';
import {GroupReviewPanel,ResultFacts} from './GroupReviewPanel.jsx';
export default function GroupMatchedActivity({detail}){
  return <GroupReviewPanel detail={detail} action="match_reciprocal" title="Matched transactions">{e=>
    <><ResultFacts result={e.result}/><details><summary>Original seller and buyer declarations</summary>
      <ResultFacts result={{seller:e.data.seller,buyer:e.data.buyer}}/></details></>}</GroupReviewPanel>;
}
