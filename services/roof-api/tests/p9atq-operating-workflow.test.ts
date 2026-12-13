import test from 'node:test';
import {checkRecordWeeks} from './helpers/check-record-weeks.js';

test("P9ATQ Record week comparison \u00b7 Closeouts awaiting independent review", async () => {
  await checkRecordWeeks("closeout-in-review-open", "in_review", null);
});
