import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10AI explainable review priority Purchase orders returned for correction", async () => {
  await checkWeeklyWorksheet("order-in-review-to-draft", "in_review", "draft");
});
