import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9MI Accounting handoffs returned for correction", async () => {
  await checkBaseline("package-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Accounting handoffs returned for correction"});
});
