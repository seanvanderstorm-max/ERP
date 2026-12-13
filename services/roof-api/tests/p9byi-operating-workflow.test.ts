import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BYI Records outside contributor search \u00b7 Time to submit a job-cost allocation", async () => {
  await checkWeeklyWorksheet("allocation-draft-to-in-review", "draft", "in_review", true, true, true, true, true);
});
