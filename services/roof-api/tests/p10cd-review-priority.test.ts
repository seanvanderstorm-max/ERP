import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CD explainable review priority Cost allocations awaiting approval", async () => {
  await checkWeeklyWorksheet("allocation-in-review-open", "in_review", null);
});
