import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BN explainable review priority Time to accept punch item evidence", async () => {
  await checkWeeklyWorksheet("punch-in-review-to-accepted", "in_review", "accepted");
});
