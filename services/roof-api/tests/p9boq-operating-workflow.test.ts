import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BOQ Worksheet contributor search \u00b7 Time to convert an accepted contract to a job", async () => {
  await checkWeeklyWorksheet("contract-accepted-to-converted", "accepted", "converted", true, true, true);
});
