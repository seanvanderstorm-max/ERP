import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BPA Worksheet contributor search \u00b7 Purchase orders returned for correction", async () => {
  await checkWeeklyWorksheet("order-in-review-to-draft", "in_review", "draft", true, true, true);
});
