import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9LI Unsubmitted closeout packets", async () => {
  await checkBaseline("closeout-draft-open", {"from": "draft", "to": null, "title": "Unsubmitted closeout packets"});
});
