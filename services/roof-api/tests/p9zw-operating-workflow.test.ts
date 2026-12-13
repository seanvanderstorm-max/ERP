import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ZW Period record review \u00b7 Crew plans returned for revision", async () => {
  await checkPeriodRecords("plan-in-review-to-draft", "in_review", "draft");
});
