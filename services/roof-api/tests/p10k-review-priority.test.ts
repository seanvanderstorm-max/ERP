import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10K explainable review priority Proposals awaiting a reviewer", async () => {
  await checkWeeklyWorksheet("proposal-in-review-open", "in_review", null);
});
