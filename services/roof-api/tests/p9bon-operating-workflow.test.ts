import test from 'node:test';
import {checkWeeklyWorksheet} from './helpers/check-weekly-worksheet.js';

test("P9BON Worksheet contributor search \u00b7 Sent proposals awaiting a first response", async () => {
  await checkWeeklyWorksheet("delivery-sent-open", "sent", null, true, true, true);
});
