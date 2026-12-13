import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAH Period record review \u00b7 Time to submit punch item evidence", async () => {
  await checkPeriodRecords("punch-draft-to-in-review", "draft", "in_review");
});
