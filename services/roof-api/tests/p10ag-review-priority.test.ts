import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AG explainable review priority Time to submit a purchase order", async () => {
  await checkWeeklyWorksheet("order-draft-to-in-review", "draft", "in_review");
});
