import test from 'node:test';
import {checkTimeTarget} from './helpers/check-time-target.js';

test("P9TR Time target review \u00b7 Variance explanations still in preparation", async () => {
  await checkTimeTarget("variance-draft-open", "draft", null);
});
