import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9YT Period record review \u00b7 Time to convert an accepted contract to a job", async () => {
  await checkPeriodRecords("contract-accepted-to-converted", "accepted", "converted");
});
