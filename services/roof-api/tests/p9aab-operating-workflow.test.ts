import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAB Period record review \u00b7 Daily field reports awaiting submission", async () => {
  await checkPeriodRecords("field-draft-open", "draft", null);
});
