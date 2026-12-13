import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALS Weekly record summary \u00b7 Time to submit punch item evidence", async () => {
  await checkWeeklyRecordSummary("punch-draft-to-in-review", "draft", "in_review");
});
