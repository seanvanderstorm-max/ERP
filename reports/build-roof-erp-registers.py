"""Build planning registers from the authored specification and existing source catalogs.

This utility does not alter product code, vendor evidence, or company books.
Run from any directory with Python's standard library.
"""
from pathlib import Path
import csv
import hashlib
import json
import re

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
MASTER = HERE / 'ROOF-ERP-MASTER-BUILD-PROMPT-V2.md'
text = MASTER.read_text(encoding='utf-8')

# Values below are planning assignments, not inferred source implementation status.
modules = {
    'CRM': ('CRM and marketing', 'P2', 'Sales manager', 'AC-34 AC-39', 'P1', 'Roofr/RoofSnap workflow research'),
    'INS': ('Inspection and roof assets', 'P2', 'Operations manager', 'AC-33 AC-34', 'P1', 'Roofr/RoofSnap photo and job research'),
    'TAK': ('Measurement and takeoff', 'P3', 'Estimating lead', 'AC-30 AC-31 AC-32', 'P1 P2', 'Calculation backend; TRT; Roof Wizard; Arrow'),
    'EST': ('Catalog and estimating', 'P2', 'Estimating lead', 'AC-31', 'P1', 'Existing domain rules; Roofr/RoofSnap/Roof Wizard research'),
    'CON': ('Contracts and financing', 'P2', 'Sales manager', 'AC-07 AC-11 AC-31', 'P1', 'Existing contract demo; Roofr behavior contracts'),
    'CLM': ('Insurance restoration', 'P7', 'Supplement manager and controller', 'AC-10 AC-11 AC-12', 'P4 P5 P6', 'Existing split-payer fixture; roofing workflow research'),
    'JOB': ('Job cost and forecasting', 'P4', 'Project manager and controller', 'AC-01 AC-02 AC-13 AC-15', 'P2', 'Existing job-cost demo; Sage project allocations'),
    'PUR': ('Procurement and suppliers', 'P4', 'Purchasing manager', 'AC-13 AC-14 AC-16 AC-36', 'P2', 'Existing PO prototype; Sage purchases; Intacct commitments'),
    'INV': ('Inventory valuation and control', 'P8', 'Warehouse manager and controller', 'AC-13 AC-14 AC-15', 'P4 P5', 'Existing stock fixtures; Sage inventory ledger'),
    'PRO': ('Production and field', 'P4', 'Production manager', 'AC-31 AC-33', 'P2', 'Existing local field drafts; roofing workflow research'),
    'SUB': ('Subcontractors', 'P4', 'Project manager and AP lead', 'AC-21 AC-23 AC-36', 'P2', 'Sage purchases/payments; Intacct commitments'),
    'LAB': ('Workforce and payroll', 'P6', 'Payroll lead', 'AC-24 AC-25 AC-34', 'P5', 'Existing payroll-clearing fixture; Sage payroll boundary'),
    'GL': ('General ledger and close', 'P5', 'Controller', 'AC-01 AC-03 AC-04 AC-05 AC-06 AC-07 AC-27 AC-37', 'P1', 'Existing deterministic ledger; Sage journals and periods'),
    'AR': ('Receivables and collections', 'P5', 'AR lead', 'AC-08 AC-09 AC-10 AC-17 AC-20 AC-21', 'P1', 'Existing AR/deposit fixtures; Sage receipts'),
    'AP': ('Payables and disbursements', 'P5', 'AP lead and treasury', 'AC-13 AC-14 AC-16 AC-23 AC-36', 'P1', 'Existing cost fixture; Sage purchases/payments'),
    'BNK': ('Banking and cash', 'P6', 'Treasury and controller', 'AC-17 AC-18 AC-19 AC-20 AC-36', 'P5', 'Existing reconciliation fixture; Sage bank structures'),
    'WIP': ('Commercial construction accounting', 'P7', 'Controller', 'AC-21 AC-22 AC-23', 'P5 P6', 'Existing retainage specification; Intacct and QBD official evidence'),
    'FIN': ('Financial schedules and US localization', 'P8', 'Controller and tax/payroll owners', 'AC-26 AC-27', 'P5', 'Sage breadth; original US policy design required'),
    'SVC': ('Service and warranty', 'P8', 'Service manager', 'AC-34', 'P4 P5', 'Roof asset and ERP capability planning'),
    'EQP': ('Equipment and fleet', 'P8', 'Equipment manager', 'AC-34', 'P4 P5', 'Construction ERP capability planning'),
    'ENT': ('Enterprise and consolidation', 'P9', 'Group controller', 'AC-28 AC-29 AC-34', 'P5', 'Existing elimination/FX fixtures; enterprise research'),
    'RPT': ('Reporting and analytics', 'P5', 'Controller and operations', 'AC-01 AC-02 AC-34 AC-37 AC-40', 'P1', 'Existing TB/job reports; Sage reports and mappings'),
    'AI': ('AI and automation', 'P10', 'Product owner and security lead', 'AC-34 AC-35 AC-39', 'Relevant released module', 'Proposed original capability; task evaluation required'),
    'INT': ('Integrations and API', 'P1', 'Integration lead', 'AC-03 AC-04 AC-17 AC-24 AC-38', 'P0', 'Existing API contracts; provider access unverified'),
    'SEC': ('Security and tenant administration', 'P1', 'Security lead', 'AC-34 AC-35 AC-36 AC-40', 'P0', 'Existing production security specification; controls unproven'),
    'UX': ('Mobile offline and accessibility', 'P1', 'Design and field operations', 'AC-33 AC-34', 'P0', 'Existing responsive demo and local drafts; sync unimplemented'),
    'OPS': ('Operations and recovery', 'P1', 'Operations lead', 'AC-32 AC-37 AC-38', 'P0', 'Existing operations plan; recovery targets unproven'),
    'MIG': ('Migration and adoption', 'P0', 'Implementation manager and controller', 'AC-37 AC-40', 'P0; live cutover after P5/P6', 'Existing migration plan; source company facts unknown'),
    'POR': ('External portals', 'P4', 'Customer success and operations', 'AC-34', 'P1 P2', 'Vendor-described portal workflows; original target design'),
    'DOC': ('Documents and knowledge', 'P1', 'Operations and security', 'AC-31 AC-34 AC-35', 'P0', 'Private file and template design; source evidence catalogs'),
    'CFG': ('Configuration and workflow engine', 'P1', 'Tenant administrator and controller', 'AC-07 AC-34 AC-39', 'P0', 'Roofr workflow observations; original execution contract'),
    'LABS': ('Optional differentiation experiments', 'P10', 'Product sponsor', 'Experiment-specific acceptance required', 'Relevant verified modules', 'Proposed experiments; no uniqueness or outcome claim'),
}

def write_csv(path, fields, rows):
    with path.open('w', encoding='utf-8-sig', newline='') as f:
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)

requirements = []
for m in re.finditer(r'^\*\*([A-Z]+-\d+) — (.+?)\.\*\* (.+?)(?=\n\n|\Z)', text, re.M | re.S):
    rid, title, body = m.groups()
    mod, phase, owner, acceptance, dependency, basis = modules[rid.split('-')[0]]
    requirements.append(dict(
        requirement_id=rid, title=title, module=mod, baseline_phase=phase,
        dependencies=dependency, accountable_role=owner,
        requirement_text=' '.join(body.split()), acceptance_scenarios=acceptance,
        specification='ROOF-ERP-MASTER-BUILD-PROMPT-V2.md',
        source_basis=basis, specification_status='specified capability family',
        implementation_status='not assessed by this documentation task',
        verification_status='not executed by this documentation task',
        release_status='not claimed',
        decomposition='split into atomic stories before implementation',
        phase_note='Baseline assignment; advanced subfeatures may require later phases. See master phase dependencies.',
    ))
assert requirements and len({r['requirement_id'] for r in requirements}) == len(requirements)
write_csv(HERE / 'ROOF-ERP-REQUIREMENTS.csv', list(requirements[0]), requirements)

scenarios = []
for m in re.finditer(r'^\| (AC-\d+) \| (.*?) \| (.*?) \|$', text, re.M):
    scenarios.append(dict(scenario_id=m[1], scenario=m[2], expected_result=m[3],
                          execution_status='specification only; not run in this task',
                          implementation_evidence='', business_signoff=''))
assert len(scenarios) == 40
write_csv(HERE / 'ROOF-ERP-ACCEPTANCE-SCENARIOS.csv', list(scenarios[0]), scenarios)

source_rows = []
tables_path = ROOT / 'artifacts/sage-50/structure/tables-CAN-33101.csv'
with tables_path.open(encoding='utf-8-sig', newline='') as f:
    for row in csv.DictReader(f):
        source_rows.append(dict(source_kind='Sage Canadian verifier table',
            source_identifier=row['name'], source_summary=f"{row['fieldCount']} declared fields",
            source_path=str(tables_path.relative_to(ROOT)).replace('\\', '/'),
            disposition='pending module-level review', target_requirement='',
            review_instruction='Map behavior and localization relevance; do not copy schema by default.',
            runtime_validation='not established'))
sdk_path = ROOT / 'artifacts/sage-50/inventory/sdk/sdk-api-documentation-members.csv'
with sdk_path.open(encoding='utf-8-sig', newline='') as f:
    for row in csv.DictReader(f):
        source_rows.append(dict(source_kind=f"Sage SDK member {row['Kind']}",
            source_identifier=row['Member'], source_summary=row['Summary'],
            source_path=str(sdk_path.relative_to(ROOT)).replace('\\', '/'),
            disposition='pending module-level review', target_requirement='',
            review_instruction='Determine public interface purpose, dependencies, US relevance, and independent tests.',
            runtime_validation='not established'))
write_csv(HERE / 'ROOF-ERP-SAGE-SOURCE-COVERAGE.csv', list(source_rows[0]), source_rows)

files = [MASTER, HERE/'ROOF-ERP-RESEARCH-AND-SOURCE-ASSESSMENT.md', HERE/'ROOF-ERP-PHASE-EXECUTION-PROMPTS.md']
local_links = []
for path in files:
    for target in re.findall(r'\[[^\]]*\]\(([^\s)]+)\)', path.read_text(encoding='utf-8')):
        if re.match(r'^(https?://|#|mailto:)', target):
            continue
        resolved = path.parent / target.split('#')[0]
        assert resolved.exists(), f'Missing link: {path.name} -> {target}'
        local_links.append(target)

stats = dict(date='2026-10-16', market='US first; Sage-informed accounting depth',
    capability_families=len(requirements), acceptance_scenarios=len(scenarios),
    phases=12, sage_table_review_rows=sum(r['source_kind']=='Sage Canadian verifier table' for r in source_rows),
    sage_sdk_review_rows=sum(r['source_kind'].startswith('Sage SDK') for r in source_rows),
    source_review_status='Checklist generated; individual rows remain pending, not claimed reviewed.',
    checked_local_links=len(local_links),
    documents=[dict(file=p.name, words=len(re.findall(r'\b[\w-]+\b',p.read_text(encoding='utf-8'))),
                    sha256=hashlib.sha256(p.read_bytes()).hexdigest()) for p in files])
(HERE/'ROOF-ERP-DELIVERY-VERIFICATION.json').write_text(json.dumps(stats, indent=2)+'\n', encoding='utf-8')
print(json.dumps(stats, indent=2))
