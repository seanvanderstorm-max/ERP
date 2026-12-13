import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9QK Time target review \u00b7 Age of unsubmitted estimate drafts", async () => {
  await checkTimeTarget("estimate-draft-open", "draft", null);
});
