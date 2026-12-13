import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LZ Variance explanations returned to the preparer", async () => {
  await checkBaseline("variance-in-review-to-draft", {"from": "in_review", "to": "draft", "title": "Variance explanations returned to the preparer"});
});
