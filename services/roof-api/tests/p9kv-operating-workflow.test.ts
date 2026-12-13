import test from 'node:test';
import {checkBaseline} from './helpers/check-baseline.js';

test("P9KV Daily field reports awaiting submission", async () => {
  await checkBaseline("field-draft-open", {"from": "draft", "to": null, "title": "Daily field reports awaiting submission"});
});
