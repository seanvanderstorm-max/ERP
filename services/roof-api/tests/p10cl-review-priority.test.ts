import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CL explainable review priority Cost variances awaiting reviewer action", async () => {
  await checkWeeklyWorksheet("variance-in-review-open", "in_review", null);
});
