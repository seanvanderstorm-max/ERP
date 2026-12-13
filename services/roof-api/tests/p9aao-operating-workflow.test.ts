import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9AAO Period record review \u00b7 Unsubmitted closeout packets", async () => {
  await checkPeriodRecords("closeout-draft-open", "draft", null);
});
