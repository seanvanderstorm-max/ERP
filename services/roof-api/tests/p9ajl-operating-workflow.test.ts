import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJL Weekly record summary \u00b7 Age of unsubmitted estimate drafts", async () => {
  await checkWeeklyRecordSummary("estimate-draft-open", "draft", null);
});
