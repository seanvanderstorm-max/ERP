import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LH Closeout packets returned for missing support", async () => {
  await checkBaseline("closeout-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Closeout packets returned for missing support"});
});
