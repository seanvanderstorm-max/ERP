import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9RS Time target review \u00b7 Orders with uncertain supplier dispatch", async () => {
  await checkTimeTarget("issue-uncertain-open", "uncertain", null);
});
