"""Build a focused offline reference archive; never execute recovered code."""
import csv
import hashlib
import io
import json
import re
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / 'reports/trt-speed-kit'
OUT = ROOT / 'reports/TRT-Takeoff-Speed-AI-Kit.zip'
payload = {}
provenance = []

def sha(data):
    return hashlib.sha256(data).hexdigest()

def add(name, data, origin, kind, **extra):
    assert name not in payload, name
    assert not name.startswith('/') and '..' not in Path(name).parts
    payload[name] = data
    provenance.append(dict(path=name, origin=str(origin), classification=kind, **extra))

def file(name, path, kind):
    add(name, path.read_bytes(), path, kind)

for p in sorted(DOCS.iterdir()):
    if p.is_file():
        file(p.name, p, 'original implementation guidance / verification tooling')

arrow = ROOT / 'artifacts/arrow/decompiled'
core = ['Item.cs', 'ItemDto.cs', 'LengthUnit.cs', 'Rectangle_c.cs',
        'PdfVectorData.cs', 'PdfVectorExtractor.cs', 'MeasuringToolMode.cs',
        'RoomAcceptMode.cs', 'DetectionPreset.cs']
for name in core:
    p = arrow / 'WpfApp2' / name
    file('sources/arrow/WpfApp2/' + name, p, 'reconstructed managed C#; not original source')
for p in sorted(arrow.glob('*Dto.cs')):
    file('sources/arrow/' + p.name, p, 'reconstructed geometry DTO')
for p in sorted((arrow / 'WpfApp2.AI').glob('*.cs')):
    if p.name not in {'ConfidenceToWidthConverter.cs', 'HexColorConverter.cs'}:
        file('sources/arrow/WpfApp2.AI/' + p.name, p, 'reconstructed detection / scale code')

snap = ROOT / 'artifacts/roofsnap/source/index-Devm_q9B.js'
snap_bytes = snap.read_bytes()
# Existing evidence uses JavaScript UTF-16 offsets; slice UTF-16, not Python code points.
snap_u16 = snap_bytes.decode('utf-8').encode('utf-16-le')
spans = [
    ('drawing-request', 14856406, 14857261),
    ('measurement-graph-transform', 15423871, 15424501),
    ('measurement-service-boundary', 15422547, 15422663),
    ('measurement-result-mapping', 15427899, 15428493),
    ('pitch-aware-edge-length', 15490915, 15492373),
    ('pixel-distance', 15492114, 15492230),
    ('pixel-to-feet', 15468329, 15468404),
    ('facet-discovery-and-identity', 15555704, 15556464),
    ('versioned-save', 15418523, 15419098),
    ('save-conflict-412', 15431900, 15432015),
    ('save-pipeline', 15922008, 15922284),
]
for label, start, end in spans:
    data = snap_u16[start*2:end*2].decode('utf-16-le').encode('utf-8')
    add('sources/roofsnap/' + label + '.js.txt', data, snap,
        'exact browser JavaScript excerpt; not standalone executable',
        original_sha256=sha(snap_bytes), utf16_start=start, utf16_end_exclusive=end)

wizard = ROOT / 'artifacts/roof-wizard'
idx = json.loads((wizard / 'backend/function-definitions.json').read_text(encoding='utf-8'))
addresses = [0x862a90, 0x8627a0, 0x86ab90, 0x879320, 0x94add0, 0x86c1b0, 0x899650]
selected = []
for address in addresses:
    matches = [x for x in idx['functions'] if x['module'] == 'AppliCad'
               and x['address'].lower().startswith('0x') and int(x['address'], 16) == address]
    assert len(matches) == 1, (hex(address), len(matches))
    entry = matches[0]
    shard = wizard / f"backend/bodies/{entry['body_shard']}.js"
    text = shard.read_text(encoding='utf-8')
    marker = f"window.BODIES[{entry['body_shard']} ]=".replace(' ]', ']')
    array_text = text.split(marker, 1)[1].rstrip().removesuffix(';')
    bodies = json.loads(array_text)
    body = bodies[entry['body_slot']]
    assert entry['name'] in body
    name = f"sources/roof-wizard/{entry['name']}.c"
    add(name, body.encode('utf-8'), shard,
        'complete selected inferred native function body; not original source',
        shard_sha256=sha(shard.read_bytes()), function_metadata=entry)
    selected.append(dict(package_path=name, **entry))
add('sources/roof-wizard/FUNCTION-INDEX.json',
    json.dumps(selected, indent=2).encode(), 'existing function index', 'selected provenance metadata')

for name in ['config-code-ops.md', 'failures-and-history.md', 'frontend-rea.md']:
    file('evidence/' + name, Path('C:/WSL/analysis') / name, 'retained historical TRT investigation')
file('evidence/TRT_Dashboard_Complete_Dossier.odt',
     Path('C:/Users/Sean/Downloads/TRT_Dashboard_Complete_Dossier.odt'), 'user supplied dossier')
file('evidence/TRT-dossier-readable.txt', ROOT / 'reports/TRT-dossier-extracted.txt',
     'plain text extraction of user dossier; figures omitted')

add('PROVENANCE.json', json.dumps(provenance, indent=2).encode(),
    'package builder', 'package provenance')

# Narrow high-confidence credential patterns; never print matched content.
patterns = [rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',
            rb'\bsk-(?:proj-)?[A-Za-z0-9_-]{40,}',
            rb'\bgh[pousr]_[A-Za-z0-9]{30,}',
            rb'\bgithub_pat_[A-Za-z0-9_]{40,}']
hits = [name for name, data in payload.items()
        if not name.endswith('.odt') and any(re.search(p, data) for p in patterns)]
assert not hits, 'Credential-shaped material requires review in: ' + ', '.join(hits)

buf = io.StringIO(newline='')
writer = csv.DictWriter(buf, fieldnames=['path', 'bytes', 'sha256'], lineterminator='\n')
writer.writeheader()
for name, data in sorted(payload.items()):
    writer.writerow(dict(path=name, bytes=len(data), sha256=sha(data)))
manifest = buf.getvalue().encode()
with zipfile.ZipFile(OUT, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as archive:
    for name, data in sorted(payload.items()):
        archive.writestr(name, data)
    archive.writestr('MANIFEST.csv', manifest)

with zipfile.ZipFile(OUT) as archive:
    assert archive.testzip() is None
    assert len(archive.namelist()) == len(set(archive.namelist()))
    for row in csv.DictReader(io.StringIO(archive.read('MANIFEST.csv').decode())):
        data = archive.read(row['path'])
        assert len(data) == int(row['bytes']) and sha(data) == row['sha256'], row['path']
    assert len(archive.namelist()) == len(payload) + 1

summary = dict(archive=str(OUT), files=len(payload)+1,
               source_files=sum(n.startswith('sources/') for n in payload),
               compressed_bytes=OUT.stat().st_size,
               uncompressed_bytes=sum(map(len, payload.values())) + len(manifest),
               sha256=sha(OUT.read_bytes()), crc_verified=True, all_payload_hashes_verified=True,
               narrow_credential_pattern_matches=0,
               caveat='Static references only; no TRT implementation or runtime benchmark performed')
OUT.with_suffix('.verification.json').write_text(json.dumps(summary, indent=2), encoding='utf-8')
OUT.with_suffix('.sha256').write_text(summary['sha256']+'  '+OUT.name+'\n', encoding='utf-8')
print(json.dumps(summary, indent=2))
