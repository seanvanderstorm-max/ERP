import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CS explainable review priority Time to accept an accounting handoff", async () => {
  await checkWeeklyWorksheet("package-in-review-to-accepted", "in_review", "accepted");
});
