import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AMK Weekly record summary \u00b7 Time to submit a cost change", async () => {
  await checkWeeklyRecordSummary("change-draft-to-in-review", "draft", "in_review");
});
