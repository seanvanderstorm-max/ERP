import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BDD Reconciliation worksheet \u00b7 Viewed proposals awaiting a decision", async () => {
  await checkWeeklyWorksheet("delivery-viewed-open", "viewed", null);
});
