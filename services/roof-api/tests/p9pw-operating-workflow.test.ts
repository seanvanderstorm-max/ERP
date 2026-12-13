import test from 'node:test';
import {checkOperatingWeeks} from './helpers/check-operating-weeks.js';

test("P9PW Weekly comparison \u00b7 Variance explanations still in preparation", async () => {
  await checkOperatingWeeks("variance-draft-open", "draft", null);
});
