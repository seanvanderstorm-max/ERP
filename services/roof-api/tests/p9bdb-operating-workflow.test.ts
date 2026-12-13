import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BDB Reconciliation worksheet \u00b7 Viewed proposals declined", async () => {
  await checkWeeklyWorksheet("delivery-viewed-to-declined", "viewed", "declined");
});
