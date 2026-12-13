import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BOI Worksheet contributor search \u00b7 Time to authorize a prepared delivery", async () => {
  await checkWeeklyWorksheet("delivery-prepared-to-authorized", "prepared", "authorized", true, true, true);
});
