import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BYV Records outside contributor search \u00b7 Time to submit an invoice match", async () => {
  await checkWeeklyWorksheet("match-draft-to-in-review", "draft", "in_review", true, true, true, true, true);
});
