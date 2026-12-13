import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9SL Time target review \u00b7 Daily field reports awaiting submission", async () => {
  await checkTimeTarget("field-draft-open", "draft", null);
});
