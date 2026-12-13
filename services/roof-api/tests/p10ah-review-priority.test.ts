import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AH explainable review priority Time to clear a purchase order for issuance", async () => {
  await checkWeeklyWorksheet("order-in-review-to-prepared", "in_review", "prepared");
});
