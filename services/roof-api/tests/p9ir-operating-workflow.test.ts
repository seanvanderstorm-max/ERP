import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9IR Time to approve a submitted estimate", async () => {
  await checkBaseline("estimate-in-review-to-approved", {"from": "in_review", "to": "approved", "title": "Time to approve a submitted estimate"});
});
