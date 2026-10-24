import fs from 'node:fs/promises';
import { calculate } from './calculations.mjs';
try {
  const [, , operation, file] = process.argv;
  if (!operation || !file) throw new Error('Usage: node src/cli.mjs OPERATION INPUT.json, or node src/cli.mjs --dab FILE.dab');
  if (operation==='--dab') {
    if ((await fs.stat(file)).size>8388608) throw new Error('DAB file exceeds 8 MiB');
    console.log(JSON.stringify(calculate('read-dab-directory',{dataBase64:(await fs.readFile(file)).toString('base64')}),null,2));
  } else console.log(JSON.stringify(calculate(operation, JSON.parse(await fs.readFile(file, 'utf8'))), null, 2));
} catch (error) { console.error(JSON.stringify({error: error.code ?? 'INVALID_INPUT', message: error.message})); process.exitCode = 1; }
