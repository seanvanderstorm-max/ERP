import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9IS Estimate reviews returned for changes", async () => {
  await checkBaseline("estimate-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Estimate reviews returned for changes"});
});
