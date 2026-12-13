import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LV Cost changes returned for clarification", async () => {
  await checkBaseline("change-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Cost changes returned for clarification"});
});
