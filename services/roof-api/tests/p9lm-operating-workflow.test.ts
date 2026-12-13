import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LM Job-cost sources returned for correction", async () => {
  await checkBaseline("source-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Job-cost sources returned for correction"});
});
