import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LD Punch evidence returned for correction", async () => {
  await checkBaseline("punch-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Punch evidence returned for correction"});
});
