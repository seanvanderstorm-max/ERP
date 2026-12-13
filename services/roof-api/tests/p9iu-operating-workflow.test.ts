import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9IU Age of unsubmitted estimate drafts", async () => {
  await checkBaseline("estimate-draft-open", {"from": "draft", "to": null, "title": "Age of unsubmitted estimate drafts"});
});
