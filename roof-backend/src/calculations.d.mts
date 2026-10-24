/** Authored declarations for the reconstruction, not recovered vendor types.
 * Numeric bounds, array sizes and geometric preconditions are checked at runtime
 * or documented in README.md; TypeScript does not establish native parity.
 */
export class ContractError extends Error {
  constructor(message: string, code?: string);
  code: string;
}
export interface LabourRow { description: string; quantity: number; rate: number; amount: number }
export interface StockCandidate {
  stockIndex: number; primaryCount: number; primaryLength: number;
  secondaryCount: number; secondaryLength: number; score: number;
  totalLength: number; excessLength: number;
}
export interface DabEntry {
  blockOffset: number; slot: number; typeFlags: number; name: string;
  value0: number; value1: number; dateBytesHex: string; timeBytesHex: string;
}
export interface Inputs {
  'round-quantity': {value: number};
  'rate-band': {quantity: number; thresholds: number[]; rates: number[]};
  'category-allowance': {category: number; settings: Record<string, number>};
  'split-pieces': {mode: 0|1|2|3|4; stockLength: number; allowance: number; runLength: number};
  'normalize-lengths': {lengths: number[]; increment: number; mode?: 'non-imperial'};
  'convert-measurement': {value: number; dimension: 'length'|'area'; system: 'metric'|'imperial'};
  'stock-candidate-score': {primaryCount: number; primaryLength: number; secondaryCount: number; secondaryLength: number};
  'contains-stock-length': {value: number; lengths: number[]};
  'stock-candidates': {runLength: number; stockLengths: number[]};
  'accumulate-labour-line': {
    rows: LabourRow[]; description: string; quantity: number; alternateQuantity: number;
    rate: number; mode: 0|1; skipMarker: string; nonMergeDescription: string;
  };
  'find-rate-item': {name: string; names: string[]};
  'measure-planar-loops': {loops: [number, number][][]};
  'read-dab-directory': {dataBase64: string; typeMask?: number};
  'quote-lines': {lines: {unitPriceCents: number; quantityMilli: number}[]};
  'quote-summary': {
    materialSubtotalCents: number; labourSubtotalCents: number;
    materialMarkupBasisPoints: number; labourMarkupBasisPoints: number; taxBasisPoints: number;
  };
}
export interface Results {
  'round-quantity': {quantity: number};
  'rate-band': {band: number|null; rate: number};
  'category-allowance': {offset: string|null; allowance: number};
  'split-pieces': {count: number; pieceLength: number; fallback: boolean};
  'normalize-lengths': {lengths: number[]};
  'convert-measurement': {value: number; unit: 'ft'|'m'|'ft2'|'m2'; sourceUnit: 'mm'|'mm2'; interpretation: string};
  'stock-candidate-score': {score: number};
  'contains-stock-length': {found: boolean};
  'stock-candidates': {effectiveStockLengths: number[]; substituted: boolean; candidates: StockCandidate[]; selectedCandidate: null; selectionStatus: string};
  'accumulate-labour-line': {
    rows: LabourRow[]; action: 'skipped'|'merged'|'capacity-reached'|'appended';
    matchedRows: number[]; nativeReturn: 1; amountsRecalculated: false;
  };
  'find-rate-item': {found: boolean; index: number};
  'measure-planar-loops': {area: number; perimeter: number; centroid: [number, number]; coordinateSystem: string; topologyValidated: false};
  'read-dab-directory': {layout: 'LFILE-54'|'NFILE-32'; blocksVisited: number; entries: DabEntry[]; nameDecoding: string; geometryDecoded: false};
  'quote-lines': {lines: {index: number; unitPriceCents: number; quantityMilli: number; totalCents: number}[]; subtotalCents: number; policy: string};
  'quote-summary': {materialTotalCents: number; labourTotalCents: number; beforeTaxCents: number; taxCents: number; totalCents: number; policy: string};
}
export type Operation = keyof Inputs;
export interface Provenance {
  address: string|null; basis: string; sourceSha256: string|null; evidenceId: string|null;
  sourceModule?: string; documentSha256?: string; documentPage?: number;
  originalSource: false; runtimeParityVerified: false;
}
export interface CalculationResponse<K extends Operation> {operation: K; result: Results[K]; provenance: Provenance}
export function calculate<K extends Operation>(operation: K, input: Inputs[K]): CalculationResponse<K>;
export function roundQuantity(input: Inputs['round-quantity']): Results['round-quantity'];
export function rateBand(input: Inputs['rate-band']): Results['rate-band'];
export function categoryAllowance(input: Inputs['category-allowance']): Results['category-allowance'];
export function splitPieces(input: Inputs['split-pieces']): Results['split-pieces'];
export function normalizeLengths(input: Inputs['normalize-lengths']): Results['normalize-lengths'];
export function convertMeasurement(input: Inputs['convert-measurement']): Results['convert-measurement'];
export function stockCandidateScore(input: Inputs['stock-candidate-score']): Results['stock-candidate-score'];
export function containsStockLength(input: Inputs['contains-stock-length']): Results['contains-stock-length'];
export function stockCandidates(input: Inputs['stock-candidates']): Results['stock-candidates'];
export function accumulateLabourLine(input: Inputs['accumulate-labour-line']): Results['accumulate-labour-line'];
export function findRateItem(input: Inputs['find-rate-item']): Results['find-rate-item'];
export function measurePlanarLoops(input: Inputs['measure-planar-loops']): Results['measure-planar-loops'];
export function readDabDirectory(input: Inputs['read-dab-directory']): Results['read-dab-directory'];
export function quoteLines(input: Inputs['quote-lines']): Results['quote-lines'];
export function quoteSummary(input: Inputs['quote-summary']): Results['quote-summary'];
export const OPERATIONS: Readonly<{[K in Operation]: {
  run: (input: Inputs[K]) => Results[K]; address: string|null; basis: string;
  sourceModule?: string; sourceSha256?: string; documentSha256?: string; documentPage?: number;
}}>;
