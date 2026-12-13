import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BGS Saved worksheet comparison \u00b7 Time to authorize a prepared delivery", async () => {
  await checkWeeklyWorksheet("delivery-prepared-to-authorized", "prepared", "authorized", true);
});
