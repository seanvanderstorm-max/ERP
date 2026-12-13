import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CK explainable review priority Variance explanations returned to the preparer", async () => {
  await checkWeeklyWorksheet("variance-in-review-to-draft", "in_review", "draft");
});
