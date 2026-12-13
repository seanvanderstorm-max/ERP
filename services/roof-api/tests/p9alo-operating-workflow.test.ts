import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9ALO Weekly record summary \u00b7 Time to submit an installed progress review", async () => {
  await checkWeeklyRecordSummary("progress-draft-to-in-review", "draft", "in_review");
});
