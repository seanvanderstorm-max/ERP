import test from 'node:test';
import {checkPeriodRecords} from './helpers/check-period-records.js';

test("P9ABH Period record review \u00b7 Variance explanations still in preparation", async () => {
  await checkPeriodRecords("variance-draft-open", "draft", null);
});
