import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BXF Records outside contributor search \u00b7 Approved supplier remedies awaiting resolution", async () => {
  await checkWeeklyWorksheet("case-accepted-open", "accepted", null, true, true, true, true, true);
});
