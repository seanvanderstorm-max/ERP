import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAD Period record review \u00b7 Time to submit an installed progress review", async () => {
  await checkPeriodRecords("progress-draft-to-in-review", "draft", "in_review");
});
