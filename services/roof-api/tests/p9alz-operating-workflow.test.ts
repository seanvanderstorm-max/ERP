import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALZ Weekly record summary \u00b7 Unsubmitted closeout packets", async () => {
  await checkWeeklyRecordSummary("closeout-draft-open", "draft", null);
});
