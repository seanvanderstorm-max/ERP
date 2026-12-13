import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KZ Progress reviews returned for measurement corrections", async () => {
  await checkBaseline("progress-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Progress reviews returned for measurement corrections"});
});
