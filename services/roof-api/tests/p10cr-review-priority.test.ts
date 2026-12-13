import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P10CR explainable review priority Time to assemble an accounting handoff", async () => {
  await checkWeeklyWorksheet("package-draft-to-in-review", "draft", "in_review");
});
