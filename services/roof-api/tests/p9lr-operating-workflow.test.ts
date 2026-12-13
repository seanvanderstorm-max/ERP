import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LR Cost allocations returned for recoding", async () => {
  await checkBaseline("allocation-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Cost allocations returned for recoding"});
});
