import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BB explainable review priority Crew plans returned for revision", async () => {
  await checkWeeklyWorksheet("plan-in-review-to-draft", "in_review", "draft");
});
