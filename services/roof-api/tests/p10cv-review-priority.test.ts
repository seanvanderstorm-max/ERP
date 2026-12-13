import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CV explainable review priority Accounting handoffs awaiting acceptance", async () => {
  await checkWeeklyWorksheet("package-in-review-open", "in_review", null);
});
