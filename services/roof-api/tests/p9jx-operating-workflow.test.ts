import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9JX Purchase orders returned for correction", async () => {
  await checkBaseline("order-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Purchase orders returned for correction"});
});
