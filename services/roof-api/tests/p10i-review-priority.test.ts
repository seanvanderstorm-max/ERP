import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10I explainable review priority Proposals returned for rewriting", async () => {
  await checkWeeklyWorksheet("proposal-in-review-to-draft", "in_review", "draft");
});
