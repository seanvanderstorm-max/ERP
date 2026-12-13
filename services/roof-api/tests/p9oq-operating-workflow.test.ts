import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9OQ Weekly comparison \u00b7 Daily field reports awaiting submission", async () => {
  await checkOperatingWeeks("field-draft-open", "draft", null);
});
