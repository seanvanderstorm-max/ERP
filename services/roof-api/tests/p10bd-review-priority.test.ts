import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10BD explainable review priority Time to submit daily field records", async () => {
  await checkWeeklyWorksheet("field-draft-to-in-review", "draft", "in_review");
});
