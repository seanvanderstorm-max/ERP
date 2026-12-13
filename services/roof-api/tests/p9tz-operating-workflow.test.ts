import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TZ Time target review \u00b7 Accounting handoffs awaiting submission", async () => {
  await checkTimeTarget("package-draft-open", "draft", null);
});
