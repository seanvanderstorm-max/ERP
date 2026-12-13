import test from 'node:test';
import {checkWeekOutcomes} from './helpers/check-week-outcomes.js';

test("P9AHC Weekly outcomes \u00b7 Material receipts returned for correction", async () => {
  await checkWeekOutcomes("receipt-in-review-to-draft", "in_review", "draft");
});
