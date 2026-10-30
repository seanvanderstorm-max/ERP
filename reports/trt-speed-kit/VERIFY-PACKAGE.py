"""Verify all extracted payload hashes. Run from any working directory."""
import csv
import hashlib
from pathlib import Path

root = Path(__file__).resolve().parent
with (root / 'MANIFEST.csv').open(encoding='utf-8', newline='') as stream:
    rows = list(csv.DictReader(stream))
for row in rows:
    path = (root / row['path']).resolve()
    if not path.is_relative_to(root):
        raise SystemExit('Unsafe manifest path')
    data = path.read_bytes()
    if len(data) != int(row['bytes']) or hashlib.sha256(data).hexdigest() != row['sha256']:
        raise SystemExit('FAIL: ' + row['path'])
print(f'PASS: {len(rows)} payload files verified')
