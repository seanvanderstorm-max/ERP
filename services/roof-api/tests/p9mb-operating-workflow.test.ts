import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9MB Variance explanations still in preparation", async () => {
  await checkBaseline("variance-draft-open", {"from": "draft", "to": null, "title": "Variance explanations still in preparation"});
});
