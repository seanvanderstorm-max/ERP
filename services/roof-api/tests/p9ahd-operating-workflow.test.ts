import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHD Weekly outcomes \u00b7 Unsubmitted material receipts", async () => {
  await checkWeekOutcomes("receipt-draft-open", "draft", null);
});
