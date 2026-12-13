import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASN Record week comparison \u00b7 Material receipts returned for correction", async () => {
  await checkRecordWeeks("receipt-in-review-to-draft", "in_review", "draft");
});
