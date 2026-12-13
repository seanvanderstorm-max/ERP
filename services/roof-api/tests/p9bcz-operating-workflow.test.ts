import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BCZ Reconciliation worksheet \u00b7 Time to first recorded proposal view", async () => {
  await checkWeeklyWorksheet("delivery-sent-to-viewed", "sent", "viewed");
});
