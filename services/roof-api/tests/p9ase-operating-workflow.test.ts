import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ASE Record week comparison \u00b7 Purchase orders returned for correction", async () => {
  await checkRecordWeeks("order-in-review-to-draft", "in_review", "draft");
});
