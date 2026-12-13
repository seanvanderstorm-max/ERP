import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABM Period record review \u00b7 Time to assemble an accounting handoff", async () => {
  await checkPeriodRecords("package-draft-to-in-review", "draft", "in_review");
});
