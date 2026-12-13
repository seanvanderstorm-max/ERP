import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KP Time to approve a crew plan", async () => {
  await checkBaseline("plan-in-review-to-approved", {"from": "in_review", "to": "approved", "title": "Time to approve a crew plan"});
});
