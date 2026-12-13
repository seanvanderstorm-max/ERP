import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LN Job-cost sources waiting for verification", async () => {
  await checkBaseline("source-in-review-open", {"from": "in_review", "to": null, "title": "Job-cost sources waiting for verification"});
});
