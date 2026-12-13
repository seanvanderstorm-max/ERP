import test from 'node:test';
import {checkWeeklyRecordSummary} from './helpers/check-weekly-record-summary.js';

test("P9AJM Weekly record summary \u00b7 Time to prepare a proposal for review", async () => {
  await checkWeeklyRecordSummary("proposal-draft-to-in-review", "draft", "in_review");
});
