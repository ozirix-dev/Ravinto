'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const REPORT_SCHEMA = 'ravinto.nutrition-reference-comparison/1.0';
const REPORT_FILE_NAMES = Object.freeze([
  'manifest.json',
  'changes.jsonl',
  'summary.md',
]);
const PRIORITY_SCHEMA = 'ravinto.priorities/1.0';
const PRIORITY_REPOSITORY = 'ozirix-dev/Reseptit';
const PRIORITY_COMMIT = '2d293e456a03d636f27d1da6c05b615f896c9faf';
const REPOSITORY_ROOT = path.resolve(__dirname, '../..');
const REPORT_ROOT = path.join(REPOSITORY_ROOT, 'tmp', 'nutrition');
const REFERENCE_BASIS = 'per100g-edible';
const REFERENCE_CARBOHYDRATE_DEFINITION = 'EU_AVAILABLE';
const REFERENCE_FIELDS = [
  'available_carbohydrate_g_per_100g',
  'fibre_g_per_100g',
  'polyols_g_per_100g',
  'protein_g_per_100g',
  'fat_g_per_100g',
];
const RECORD_FIELD_MAP = {
  available_carbohydrate_g_per_100g: 'carbohydrate',
  fibre_g_per_100g: 'fibre',
  polyols_g_per_100g: 'polyols',
  protein_g_per_100g: 'protein',
  fat_g_per_100g: 'fat',
};
const R1_SOURCE_IDS = [
  '858',
  '335',
  '631',
  '11521',
  '500',
  '393',
  '11177',
  '153',
  '74',
  '11557',
  '34764',
];
const LEMON_DUPLICATE_ID = 'fineli-11557-2026-10-24';
const LEMON_DUPLICATE_DIGESTS = [
  'aa00ef420ecb63f32044112e2d8be0326863561200273adef982c1b47e73fb67',
  '752abe09c78b5b38d82a42c71c3a0d17247deb80fbdb1f80a770c0353d621834',
];
const R1_CONTRACT = {
  repository: PRIORITY_REPOSITORY,
  commit: PRIORITY_COMMIT,
  priorities: {
    bytes: 68670,
    sha256: '2a05fcf717b6810251ee1ad5da2f396702b8efe5c12c0d0291c17eaa9f59a469',
    gitBlobSha1: '294de7252a003f779c6fb15fc3bfa6be1a6b681f',
  },
  inputs: [
    {
      role: 'pilot',
      repositoryPath: 'docs/nutrition/glycemic-load-pilot-input.json',
      bytes: 1177138,
      sha256: 'd74a5c11589b8f4ad3abe6ef1df5f7e655d8f540df549d90611f45a6cb19a716',
      gitBlobSha1: '1a35f1a711b680e6fc5ab3f3a98f3b95dd9eaa6f',
    },
    {
      role: 'historical_records',
      repositoryPath: 'docs/nutrition/food-records.json',
      bytes: 551586,
      sha256: '361a945c3d6702ec64529dff267f8cd849ba0a8a14fd42ee6798d189a619dcd3',
      gitBlobSha1: 'd7d6b83b45ed6b048582850f39425d08eb8d1ec6',
    },
    {
      role: 'release_reference',
      repositoryPath: 'docs/nutrition/fineli-release-20-reference.json',
      bytes: 5566321,
      sha256: '95936da78358138d303f85e8e21962b33052d47b71860d994905717d0a282e76',
      gitBlobSha1: 'f68c4f3e01a45274fd192cd46a4d9cb9c37761b8',
    },
  ],
  cases: [
    {
      recipeId: 'kaurakeksit',
      repositoryPath: 'docs/nutrition/calculations/kaurakeksit.json',
      bytes: 10329,
      sha256: '8ddd28b0621d58c57cea67b0429e75c90b87fc74b7885ee277cc0e6973af1a1e',
      gitBlobSha1: 'd05c8a86e14a7be68ed7eb04f99e3f820d92ce5d',
    },
    {
      recipeId: 'keto-joulutortut',
      repositoryPath: 'docs/nutrition/calculations/keto-joulutortut.json',
      bytes: 7398,
      sha256: '7f8d1b009490e75863a5cec1c149f49fe0a6cafea8fb88a7da1c3efe333de362',
      gitBlobSha1: 'c98eca4213669c6ea1ca5a0bf24a04a169a17d5d',
    },
  ],
};

class ReferenceError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ReferenceError';
  }
}

function stableJson(value) {
  if (value === undefined) {
    return 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map(stableJson).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    const entries = Object.keys(value)
      .sort()
      .map(key => `${JSON.stringify(key)}:${stableJson(value[key])}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

function validateJsonlText(text, expectedLines) {
  const normalized = text.endsWith('\n') ? text.slice(0, -1) : text;
  const lines = normalized === '' ? [] : normalized.split('\n');
  if (lines.length !== expectedLines) {
    throw new ReferenceError(
      `JSONL line count mismatch: expected ${expectedLines}, found ${lines.length}`,
    );
  }
  for (const [index, line] of lines.entries()) {
    let value;
    try {
      value = JSON.parse(line);
    } catch (error) {
      throw new ReferenceError(
        `Invalid JSONL line ${index + 1}: ${error.message}`,
      );
    }
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      throw new ReferenceError(`JSONL line ${index + 1} must be an object`);
    }
    if (typeof value.kind !== 'string' || value.kind.length === 0) {
      throw new ReferenceError(`JSONL line ${index + 1} is missing kind`);
    }
    if (typeof value.decision !== 'string' || value.decision.length === 0) {
      throw new ReferenceError(`JSONL line ${index + 1} is missing decision`);
    }
    if (value.can_replace_automatically === true) {
      throw new ReferenceError(`JSONL line ${index + 1} permits automatic replacement`);
    }
    if (value.writes_to_consumer !== 0) {
      throw new ReferenceError(`JSONL line ${index + 1} writes to the consumer`);
    }
    if (stableJson(value) !== line) {
      throw new ReferenceError(`JSONL line ${index + 1} is not canonical JSON`);
    }
  }
}

function serializeChanges(changes) {
  const lines = changes.map(change => stableJson(change));
  const text = `${lines.join('\n')}\n`;
  validateJsonlText(text, lines.length);
  return text;
}

function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function gitBlobSha(bytes) {
  return crypto
    .createHash('sha1')
    .update(Buffer.from(`blob ${bytes.length}\0`))
    .update(bytes)
    .digest('hex');
}

function recordDigest(record) {
  return sha256(Buffer.from(stableJson(record), 'utf8'));
}

function readJsonFile(filePath, role) {
  const absolutePath = path.resolve(filePath);
  let bytes;
  try {
    bytes = fs.readFileSync(absolutePath);
  } catch (error) {
    throw new ReferenceError(`Cannot read ${role}: ${absolutePath} (${error.message})`);
  }

  let data;
  try {
    data = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, ''));
  } catch (error) {
    throw new ReferenceError(`Invalid JSON in ${role}: ${absolutePath} (${error.message})`);
  }

  return {
    absolutePath,
    label: path.basename(absolutePath),
    role,
    bytes: bytes.length,
    sha256: sha256(bytes),
    gitBlobSha1: gitBlobSha(bytes),
    data,
  };
}

function requireObject(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new ReferenceError(`${label} must be an object`);
  }
}

function requireArray(value, label) {
  if (!Array.isArray(value)) {
    throw new ReferenceError(`${label} must be an array`);
  }
}

function validatePilot(pilot) {
  requireObject(pilot, 'pilot input');
  requireArray(pilot.recipes, 'pilot.recipes');
  const ids = new Set();
  for (const [recipeIndex, recipe] of pilot.recipes.entries()) {
    requireObject(recipe, `pilot.recipes[${recipeIndex}]`);
    if (typeof recipe.recipeId !== 'string' || recipe.recipeId.length === 0) {
      throw new ReferenceError(`pilot.recipes[${recipeIndex}].recipeId must be a string`);
    }
    if (ids.has(recipe.recipeId)) {
      throw new ReferenceError(`Duplicate pilot recipeId: ${recipe.recipeId}`);
    }
    ids.add(recipe.recipeId);
    requireArray(recipe.ingredients, `pilot recipe ${recipe.recipeId}.ingredients`);
    for (const [ingredientIndex, ingredient] of recipe.ingredients.entries()) {
      requireObject(
        ingredient,
        `pilot recipe ${recipe.recipeId} ingredient ${ingredientIndex}`,
      );
      if (
        ingredient.fineliRecordId !== null &&
        ingredient.fineliRecordId !== undefined &&
        typeof ingredient.fineliRecordId !== 'string'
      ) {
        throw new ReferenceError(
          `pilot recipe ${recipe.recipeId} ingredient ${ingredientIndex} has a non-string fineliRecordId`,
        );
      }
    }
  }
}

function validateHistory(history) {
  requireArray(history, 'historical records');
  const byId = new Map();
  for (const [index, record] of history.entries()) {
    requireObject(record, `historical records[${index}]`);
    if (typeof record.id !== 'string' || record.id.length === 0) {
      throw new ReferenceError(`historical records[${index}].id must be a string`);
    }
    requireObject(record.per100g, `historical record ${record.id}.per100g`);
    if (!byId.has(record.id)) byId.set(record.id, []);
    byId.get(record.id).push(record);
  }
  return byId;
}

function validateRelease(reference) {
  requireObject(reference, 'release reference');
  requireArray(reference.foods, 'release reference.foods');
  const byId = new Map();
  for (const [index, food] of reference.foods.entries()) {
    requireObject(food, `release reference.foods[${index}]`);
    const sourceId = String(food.source_id ?? '');
    if (!sourceId) {
      throw new ReferenceError(`release reference.foods[${index}].source_id must be set`);
    }
    if (byId.has(sourceId)) {
      throw new ReferenceError(`Duplicate release reference source_id: ${sourceId}`);
    }
    requireObject(food.per100g, `release food ${sourceId}.per100g`);
    byId.set(sourceId, food);
  }
  return byId;
}

function getRecordMeasures(record) {
  const measure = record.portionMasses_g ?? record.portionMassG;
  return measure && typeof measure === 'object' && !Array.isArray(measure) ? measure : {};
}

function getReferenceMeasures(food) {
  const measure = food?.portion_mass_g;
  return measure && typeof measure === 'object' && !Array.isArray(measure) ? measure : {};
}

function sameNumber(left, right) {
  return left === right || (Number.isNaN(left) && Number.isNaN(right));
}

function pathKey(value) {
  const resolved = path.resolve(value);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

function isPathInside(rootPath, candidatePath) {
  const relative = path.relative(rootPath, candidatePath);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
}

function assertContractFile(input, expected, label) {
  if (
    input.bytes !== expected.bytes ||
    input.sha256 !== expected.sha256 ||
    input.gitBlobSha1 !== expected.gitBlobSha1
  ) {
    throw new ReferenceError(
      `${label} differs from the locked R1 bytes/SHA-256/Git blob`,
    );
  }
}

function githubBlobUrl(contract, repositoryPath) {
  return `https://github.com/${contract.repository}/blob/${contract.commit}/${repositoryPath}`;
}

function valueState(value, exists = true) {
  if (!exists) return 'MISSING_FIELD';
  if (value === null) return 'MISSING_MEASUREMENT';
  if (typeof value === 'number') return value === 0 ? 'REPORTED_ZERO' : 'REPORTED_NUMERIC';
  if (typeof value === 'string') {
    const text = value.trim().toLocaleLowerCase('en-US');
    if (/^conflict\b|^ristiriita\b/.test(text)) return 'CONFLICT';
    if (/^unknown\b|^tuntematon\b/.test(text)) return 'UNKNOWN';
    if (/^censored\b|^below\s|^alle\s|^<|^≤|^\u2264/.test(text)) return 'CENSORED';
    if (/^trace\b|^jääm/.test(text)) return 'TRACE';
    if (/^missing_measurement\b|^missing\b/.test(text)) return 'MISSING_MEASUREMENT';
    if (/^component_not_reported\b/.test(text)) return 'COMPONENT_NOT_REPORTED';
  }
  if (value === undefined) return 'UNKNOWN';
  return 'REPORTED_VALUE';
}

function normalizeProcess(value) {
  if (typeof value !== 'string' || value.length === 0) return 'UNKNOWN';
  const tokens = new Set(
    value
      .toLocaleLowerCase('en-US')
      .match(/[\p{L}\p{N}_-]+/gu) ?? [],
  );
  const cooked = [
    'cooked',
    'keitetty',
    'keitettyä',
    'keitettu',
    'kypsä',
    'kypsennetty',
  ].some(token => tokens.has(token));
  const raw = [
    'uncooked',
    'raw',
    'dry',
    'drie',
    'raaka',
    'kuiva',
    'kuivaa',
  ].some(token => tokens.has(token));
  const mash = tokens.has('mash');
  const industrial = tokens.has('ind') || tokens.has('industrial');
  const matches = [cooked, raw, mash, industrial].filter(Boolean).length;
  if (matches !== 1) return matches > 1 ? 'CONFLICT' : 'UNKNOWN';
  if (cooked) return 'COOKED';
  if (raw) return 'RAW';
  if (mash) return 'MASH';
  if (industrial) return 'IND';
  return 'UNKNOWN';
}

function computeAnalysis(pilot, history, release) {
  const historyById = validateHistory(history);
  const referenceById = validateRelease(release);
  const sourceRows = new Map();
  const matchedRecordIds = new Set();
  let allRows = 0;

  for (const recipe of pilot.recipes) {
    for (const [ingredientIndex, ingredient] of recipe.ingredients.entries()) {
      allRows += 1;
      const recordId = ingredient.fineliRecordId;
      if (typeof recordId !== 'string') continue;
      const match = /^fineli-(\d+)(?:-|$)/.exec(recordId);
      if (!match) continue;
      const sourceId = match[1];
      matchedRecordIds.add(recordId);
      if (!sourceRows.has(sourceId)) sourceRows.set(sourceId, []);
      sourceRows.get(sourceId).push({
        recipeId: recipe.recipeId,
        ingredientIndex,
        recordId,
        ingredient,
      });
    }
  }
  for (const recordId of matchedRecordIds) {
    if (
      !historyById.has(recordId) &&
      recordId !== 'fineli-34764-release-20'
    ) {
      throw new ReferenceError(
        `Used record ${recordId} is absent from the historical registry`,
      );
    }
  }
  const scopedCreamCheeseRows = sourceRows.get('34764') ?? [];
  if (
    scopedCreamCheeseRows.length > 1 ||
    scopedCreamCheeseRows.some(row =>
      row.recipeId !== 'keto-joulutortut' ||
      row.recordId !== 'fineli-34764-release-20' ||
      row.ingredient.grams !== 100,
    )
  ) {
    throw new ReferenceError(
      'fineli-34764-release-20 may be used only by the 100 g keto-joulutortut evidence row',
    );
  }

  const rankedSourceIds = [...sourceRows.keys()].sort((left, right) => {
    const leftRecipes = new Set(sourceRows.get(left).map(row => row.recipeId)).size;
    const rightRecipes = new Set(sourceRows.get(right).map(row => row.recipeId)).size;
    return rightRecipes - leftRecipes || Number(left) - Number(right);
  });

  const items = rankedSourceIds.map((sourceId, index) => {
    const rows = sourceRows.get(sourceId);
    const food = referenceById.get(sourceId);
    if (!food) {
      throw new ReferenceError(
        `Matched Fineli source ${sourceId} is missing from the release reference`,
      );
    }
    const missingFields = REFERENCE_FIELDS.filter(
      field => !Object.prototype.hasOwnProperty.call(food.per100g, field),
    );
    if (missingFields.length > 0) {
      throw new ReferenceError(
        `Release food ${sourceId} has missing per100g keys: ${missingFields.join(', ')}`,
      );
    }
    const nullFields = REFERENCE_FIELDS.filter(field => food.per100g[field] === null);
    const measures = getReferenceMeasures(food);
    return {
      rank: index + 1,
      source_id: sourceId,
      fi_reference_name: food.name,
      recipe_count: new Set(rows.map(row => row.recipeId)).size,
      row_count: rows.length,
      reference_null_fields: nullFields.map(field =>
        field.replace('_g_per_100g', ''),
      ),
      has_reference_measure:
        Object.keys(measures).length > 0 &&
        Object.values(measures).some(value => typeof value === 'number' && value > 0),
      record_ids: [...new Set(rows.map(row => row.recordId))].sort(),
    };
  });

  const itemBySourceId = new Map(items.map(item => [item.source_id, item]));
  const allRecipes = new Set(pilot.recipes.map(recipe => recipe.recipeId));
  const matchedRecipes = new Set(
    [...sourceRows.values()].flat().map(row => row.recipeId),
  );
  const unionRecipeCount = sourceIds =>
    new Set(
      sourceIds.flatMap(sourceId =>
        (sourceRows.get(sourceId) ?? []).map(row => row.recipeId),
      ),
    ).size;
  const rowCount = sourceIds =>
    sourceIds.reduce((total, sourceId) => total + (sourceRows.get(sourceId) ?? []).length, 0);
  const topFiveIds = items.slice(0, 5).map(item => item.source_id);
  const topTenIds = items.slice(0, 10).map(item => item.source_id);
  const hasNull = (item, field) => item.reference_null_fields.includes(field);
  const selectedNullItems = field =>
    items.filter(item => !field || hasNull(item, field));
  const anyNullItems = items.filter(item => item.reference_null_fields.length > 0);
  const noMeasureItems = items.filter(item => !item.has_reference_measure);

  const groupMetric = selected =>
    ({
      food_ids: selected.length,
      ingredient_rows: rowCount(selected.map(item => item.source_id)),
      distinct_recipes: unionRecipeCount(selected.map(item => item.source_id)),
    });

  const baseline = {
    all_recipes: allRecipes.size,
    all_rows: allRows,
    distinct_matched_record_ids: matchedRecordIds.size,
    matched: {
      food_ids: items.length,
      ingredient_rows: rowCount(items.map(item => item.source_id)),
      distinct_recipes: matchedRecipes.size,
    },
    top_five: {
      food_ids: Math.min(5, items.length),
      ingredient_rows: rowCount(topFiveIds),
      distinct_recipes: unionRecipeCount(topFiveIds),
    },
    top_ten: {
      food_ids: Math.min(10, items.length),
      ingredient_rows: rowCount(topTenIds),
      distinct_recipes: unionRecipeCount(topTenIds),
    },
    null_fibre: groupMetric(selectedNullItems('fibre')),
    null_polyols: groupMetric(selectedNullItems('polyols')),
    any_null: groupMetric(anyNullItems),
    no_measure: groupMetric(noMeasureItems),
  };

  return {
    historyById,
    referenceById,
    sourceRows,
    items,
    itemBySourceId,
    baseline,
    matchedRecordIds,
  };
}

function validateHistoricalDuplicates(historyById) {
  const duplicateSummaries = [];
  for (const [id, records] of [...historyById].sort(([left], [right]) =>
    left.localeCompare(right),
  )) {
    if (records.length < 2) continue;
    const digests = records.map(recordDigest);
    if (id !== LEMON_DUPLICATE_ID || stableJson(digests) !== stableJson(LEMON_DUPLICATE_DIGESTS)) {
      throw new ReferenceError(
        `Unreviewed or reordered duplicate historical record ${id}: ${digests.join(', ')}`,
      );
    }
    duplicateSummaries.push({ id, count: records.length, digests });
  }
  return duplicateSummaries;
}

function compareRecord(record, food, sourceContractVerified) {
  const differences = [];
  const observations = [];
  const currentUnit = record.valueUnit ?? 'g_per_100g';
  const candidateUnit = food.valueUnit ?? 'g_per_100g';
  const explicitCandidateBasis =
    typeof food.basis === 'string' && food.basis.length > 0
      ? food.basis
      : null;
  const candidateBasis =
    explicitCandidateBasis ??
    (sourceContractVerified ? REFERENCE_BASIS : 'UNKNOWN');
  const explicitCandidateCarbohydrateDefinition =
    typeof food.carbohydrateDefinition === 'string' &&
    food.carbohydrateDefinition.length > 0
      ? food.carbohydrateDefinition
      : null;
  const candidateCarbohydrateDefinition =
    explicitCandidateCarbohydrateDefinition ??
    (sourceContractVerified ? REFERENCE_CARBOHYDRATE_DEFINITION : 'UNKNOWN');
  const currentProcess = normalizeProcess(record.state ?? record.process);
  const candidateProcess = normalizeProcess(food.process);
  const currentProvenance =
    record.componentProvenance ??
    record.component_provenance ??
    record.componentIds ??
    null;
  const candidateProvenance = food.component_provenance ?? null;
  const observe = (field, current, candidate, currentExists = true, candidateExists = true) => {
    const matches =
      currentExists &&
      candidateExists &&
      (typeof current === 'number' || typeof candidate === 'number'
        ? sameNumber(current, candidate)
        : stableJson(current) === stableJson(candidate));
    observations.push({
      field,
      matches,
      current: {
        exists: currentExists,
        state: valueState(current, currentExists),
        value: current,
      },
      candidate: {
        exists: candidateExists,
        state: valueState(candidate, candidateExists),
        value: candidate,
      },
    });
    return matches;
  };

  if (!observe('basis', record.basis, candidateBasis, record.basis !== undefined)) {
    differences.push('basis');
  }
  if (sourceContractVerified) {
    if (!observe('basis_source_contract', candidateBasis, REFERENCE_BASIS)) {
      differences.push('basis_source_contract');
    }
  } else if (!explicitCandidateBasis) {
    differences.push('basis_source_unverified');
    observe('basis_source_unverified', candidateBasis, 'UNKNOWN');
  }
  if (
    currentProcess === 'UNKNOWN' ||
    candidateProcess === 'UNKNOWN' ||
    currentProcess !== candidateProcess
  ) {
    differences.push(
      currentProcess === 'UNKNOWN' || candidateProcess === 'UNKNOWN'
        ? 'state_process_unknown'
        : 'state_process',
    );
  }
  observe('state_process', currentProcess, candidateProcess);
  if (
    !observe(
      'carbohydrate_definition',
      record.carbohydrateDefinition,
      candidateCarbohydrateDefinition,
      record.carbohydrateDefinition !== undefined,
    )
  ) {
    differences.push('carbohydrate_definition');
  }
  if (sourceContractVerified) {
    if (
      !observe(
        'carbohydrate_definition_source_contract',
        candidateCarbohydrateDefinition,
        REFERENCE_CARBOHYDRATE_DEFINITION,
      )
    ) {
      differences.push('carbohydrate_definition_source_contract');
    }
  } else if (!explicitCandidateCarbohydrateDefinition) {
    differences.push('carbohydrate_definition_source_unverified');
    observe(
      'carbohydrate_definition_source_unverified',
      candidateCarbohydrateDefinition,
      'UNKNOWN',
    );
  }
  if (!observe('unit', currentUnit, candidateUnit)) differences.push('unit');
  for (const [referenceField, recordField] of Object.entries(RECORD_FIELD_MAP)) {
    const oldValue = record.per100g[recordField];
    const newValue = food.per100g[referenceField];
    const oldExists = Object.prototype.hasOwnProperty.call(record.per100g, recordField);
    const newExists = Object.prototype.hasOwnProperty.call(food.per100g, referenceField);
    if (!observe(`per100g.${recordField}`, oldValue, newValue, oldExists, newExists)) {
      differences.push(
        oldExists ? `per100g.${recordField}` : `per100g.${recordField}.missing`,
      );
    }
  }
  const oldMeasures = getRecordMeasures(record);
  const newMeasures = getReferenceMeasures(food);
  if (!observe('measure_evidence', oldMeasures, newMeasures)) {
    differences.push('measure_evidence');
  }
  if (!observe('component_provenance', currentProvenance, candidateProvenance)) {
    differences.push('component_provenance');
  }

  return {
    referenceBasis: candidateBasis,
    referenceCarbohydrateDefinition: candidateCarbohydrateDefinition,
    differences: [...new Set(differences)],
    observations,
  };
}

function usageForRecord(analysis, recordId) {
  const rows = [...analysis.sourceRows.values()]
    .flat()
    .filter(row => row.recordId === recordId);
  return {
    row_count: rows.length,
    recipe_count: new Set(rows.map(row => row.recipeId)).size,
  };
}

function recordComparisonChanges(analysis, sourceRevision, sourceContractVerified) {
  const changes = [];
  for (const sourceId of R1_SOURCE_IDS) {
    const item = analysis.itemBySourceId.get(sourceId);
    if (!item) continue;
    const food = analysis.referenceById.get(sourceId);
    for (const recordId of item.record_ids) {
      const records = analysis.historyById.get(recordId);
      if (!records || records.length === 0) {
        if (recordId !== 'fineli-34764-release-20') {
          throw new ReferenceError(
            `Used record ${recordId} is absent from the historical registry`,
          );
        }
        changes.push({
          kind: 'record_comparison',
          source_id: sourceId,
          current_record_id: recordId,
          candidate_record_id: `fineli-${sourceId}-release-20`,
          decision: 'SCOPED_EVIDENCE_REQUIRED',
          differences: ['historical_registry_missing'],
          ...usageForRecord(analysis, recordId),
          can_replace_automatically: false,
          writes_to_consumer: 0,
        });
        continue;
      }
      const current = records[records.length - 1];
      const comparison = compareRecord(current, food, sourceContractVerified);
      changes.push({
        kind: 'record_comparison',
        source_id: sourceId,
        current_record_id: recordId,
        candidate_record_id: `fineli-${sourceId}-release-20`,
        decision:
          comparison.differences.length === 0
            ? 'SAME_VALUES_DIFFERENT_VERSION'
            : 'REVIEW_REQUIRED',
        differences: comparison.differences,
        observations: comparison.observations,
        current_basis: current.basis ?? null,
        candidate_basis: comparison.referenceBasis,
        current_measure_evidence: getRecordMeasures(current),
        candidate_measure_evidence: getReferenceMeasures(food),
        current_record: {
          id: current.id,
          record_sha256: recordDigest(current),
          source_url: current.sourceUrl ?? null,
          basis: current.basis ?? null,
          state: current.state ?? null,
          carbohydrate_definition: current.carbohydrateDefinition ?? null,
          unit: current.valueUnit ?? 'g_per_100g',
          per100g: current.per100g,
          component_provenance:
            current.componentProvenance ??
            current.component_provenance ??
            current.componentIds ??
            null,
        },
        candidate_record: {
          id: `fineli-${sourceId}-release-20`,
          record_sha256: recordDigest(food),
          source_revision: sourceRevision,
          source_id: sourceId,
          basis: comparison.referenceBasis,
          basis_origin:
            typeof food.basis === 'string' && food.basis.length > 0
            ? 'explicit_candidate'
            : sourceContractVerified
              ? 'locked_release_contract'
              : 'unverified_reference_missing',
          process: food.process ?? null,
          carbohydrate_definition: comparison.referenceCarbohydrateDefinition,
          carbohydrate_definition_origin:
            typeof food.carbohydrateDefinition === 'string' &&
            food.carbohydrateDefinition.length > 0
              ? 'explicit_candidate'
              : sourceContractVerified
                ? 'locked_release_contract'
                : 'unverified_reference_missing',
          unit: food.valueUnit ?? 'g_per_100g',
          edible_portion_percent: food.edible_portion_percent ?? null,
          per100g: food.per100g,
          component_provenance: food.component_provenance ?? null,
        },
        ...usageForRecord(analysis, recordId),
        can_replace_automatically: false,
        writes_to_consumer: 0,
      });
    }
  }
  return changes;
}

function findRecipe(pilot, recipeId) {
  return pilot.recipes.find(recipe => recipe.recipeId === recipeId) ?? null;
}

function findCase(cases, recipeId) {
  return cases.find(item => item.data?.recipeId === recipeId) ?? null;
}

function assertExpectedValue(actual, expected, label) {
  if (!sameNumber(actual, expected)) {
    throw new ReferenceError(`${label}: expected ${expected}, found ${actual}`);
  }
}

function collectProcessEvidence(ingredient, fields) {
  return fields.flatMap(field => {
    if (typeof ingredient[field] !== 'string' || ingredient[field].trim() === '') return [];
    return [{
      field,
      value: ingredient[field],
      process: normalizeProcess(ingredient[field]),
    }];
  });
}

function aggregateProcessEvidence(evidence) {
  const explicitUnknown = evidence.some(item =>
    item.process === 'UNKNOWN' &&
    /^(unknown|tuntematon)$/i.test(item.value.trim()),
  );
  const processes = [...new Set(
    evidence
      .map(item => item.process)
      .filter(process => process !== 'UNKNOWN'),
  )];
  if (processes.includes('CONFLICT') || processes.length > 1) return 'CONFLICT';
  if (explicitUnknown) return 'UNKNOWN';
  return processes[0] ?? 'UNKNOWN';
}

function inferIngredientProcess(ingredient) {
  const explicitState = collectProcessEvidence(ingredient, [
    'preparationState',
    'ingredientState',
    'process',
    'state',
  ]);
  const explicitProcess = aggregateProcessEvidence(explicitState);
  if (explicitState.length > 0) {
    return {
      process: explicitProcess,
      evidence: explicitState,
      nameProcess: normalizeProcess(String(ingredient.name ?? '')),
      origin: 'explicit_state',
    };
  }
  return {
    process: normalizeProcess(String(ingredient.name ?? '')),
    evidence: [],
    nameProcess: normalizeProcess(String(ingredient.name ?? '')),
    origin: 'ingredient_name',
  };
}

function buildEggEvidence(pilot, analysis) {
  const recipe = findRecipe(pilot, 'munakokkeli');
  const food = analysis.referenceById.get('858');
  if (!recipe || !food) {
    return {
      kind: 'recipe_measure_case',
      case: 'munakokkeli-858',
      decision: 'NOT_SUPPLIED',
      can_replace_automatically: false,
      writes_to_consumer: 0,
    };
  }
  const ingredient = recipe.ingredients.find(row =>
    /^fineli-858(?:-|$)/.test(row.fineliRecordId ?? ''),
  );
  if (!ingredient) {
    throw new ReferenceError('munakokkeli is missing its 858 ingredient evidence');
  }
  const count = Number(
    String(ingredient.massEvidence ?? '').match(/(?:^|\D)(\d+(?:[.,]\d+)?)\s*kpl\b/i)?.[1]
      ?.replace(',', '.'),
  );
  const pieceMass = getReferenceMeasures(food).KPL_M;
  const calculatedMass = count && pieceMass ? count * pieceMass : null;
  if (!count || !pieceMass || calculatedMass !== ingredient.grams) {
    throw new ReferenceError(
      `munakokkeli 858 mass evidence does not equal its listed grams: ${ingredient.grams}`,
    );
  }
  const variants = analysis.itemBySourceId.get('858')?.record_ids ?? [];
  if (variants.length !== 3) {
    throw new ReferenceError(`Expected exactly three 858 record variants, found ${variants.length}`);
  }
  return {
    kind: 'recipe_measure_case',
    case: 'munakokkeli-858',
    decision: 'REVIEW_REQUIRED',
    recipe_id: recipe.recipeId,
    current_record_id: ingredient.fineliRecordId,
    record_variants: variants,
    piece_count: count,
    piece_size: 'KPL_M',
    grams_per_piece: pieceMass,
    listed_grams: ingredient.grams,
    calculated_grams: calculatedMass,
    no_new_serving_calculation: true,
    can_replace_automatically: false,
    writes_to_consumer: 0,
  };
}

function buildMeasureGuards(analysis) {
  const onion = getReferenceMeasures(analysis.referenceById.get('335'));
  const butter = getReferenceMeasures(analysis.referenceById.get('500'));
  const cream = getReferenceMeasures(analysis.referenceById.get('631'));
  const rice = getReferenceMeasures(analysis.referenceById.get('11521'));
  assertExpectedValue(onion.KPL_S, 30, 'source 335 KPL_S');
  assertExpectedValue(onion.KPL_M, 55, 'source 335 KPL_M');
  assertExpectedValue(onion.KPL_L, 200, 'source 335 KPL_L');
  assertExpectedValue(butter.RKL, 14, 'source 500 RKL');
  assertExpectedValue(cream.RKL, 15, 'source 631 RKL');
  assertExpectedValue(rice.RKL, 12, 'source 11521 RKL');
  if (analysis.referenceById.get('11521')?.process !== 'RAW') {
    throw new ReferenceError('source 11521 must remain a RAW-state reference for R1');
  }
  const riceUsage = (analysis.sourceRows.get('11521') ?? [])
    .map(row => {
      const ingredientEvidence = inferIngredientProcess(row.ingredient);
      const processEvidence = collectProcessEvidence(row.ingredient, [
        'preparationEvidence',
        'massEvidence',
        'stateEvidence',
      ]);
      const evidenceProcess = aggregateProcessEvidence(processEvidence);
      const sourceProcess = normalizeProcess(
        analysis.referenceById.get('11521')?.process,
      );
      const explicitUnknown =
        ingredientEvidence.process === 'UNKNOWN' &&
        ingredientEvidence.origin === 'explicit_state';
      const ingredientProcess = ingredientEvidence.process;
      const stateConflict =
        (ingredientProcess !== 'UNKNOWN' &&
          evidenceProcess !== 'UNKNOWN' &&
          ingredientProcess !== evidenceProcess) ||
        (ingredientProcess !== 'UNKNOWN' &&
          sourceProcess !== 'UNKNOWN' &&
          ingredientProcess !== sourceProcess) ||
        (evidenceProcess !== 'UNKNOWN' &&
          sourceProcess !== 'UNKNOWN' &&
          evidenceProcess !== sourceProcess);
      const decision =
        stateConflict || ingredientProcess === 'CONFLICT' || evidenceProcess === 'CONFLICT'
          ? 'BLOCK_STATE_CONFLICT'
          : explicitUnknown
            ? 'REVIEW_EXPLICIT_STATE_UNKNOWN'
          : ingredientProcess === 'COOKED'
            ? 'BLOCK_COOKED_WITH_RAW_SOURCE'
            : ingredientProcess === 'RAW'
              ? 'STATE_MATCHES_SOURCE'
              : 'REVIEW_STATE_UNKNOWN';
      return {
        recipe_id: row.recipeId,
        ingredient_index: row.ingredientIndex,
        record_id: row.recordId,
        ingredient_process: ingredientProcess,
        ingredient_process_origin: ingredientEvidence.origin,
        explicit_state_evidence: ingredientEvidence.evidence,
        ingredient_name_process: ingredientEvidence.nameProcess,
        evidence_process: evidenceProcess,
        evidence: processEvidence,
        source_process: sourceProcess,
        state_conflict: stateConflict,
        explicit_state_unknown: explicitUnknown,
        decision,
        source_basis: row.ingredient.massEvidence ?? null,
      };
    })
    .sort((left, right) =>
      left.recipe_id.localeCompare(right.recipe_id) ||
      left.ingredient_index - right.ingredient_index ||
      left.record_id.localeCompare(right.record_id),
    );
  const riceStateCounts = {
    raw: riceUsage.filter(row => row.ingredient_process === 'RAW').length,
    cooked: riceUsage.filter(row => row.ingredient_process === 'COOKED').length,
    unknown: riceUsage.filter(row => row.ingredient_process === 'UNKNOWN').length,
    conflict: riceUsage.filter(row => row.ingredient_process === 'CONFLICT' || row.state_conflict).length,
  };
  const riceStateDecision =
    riceUsage.length === 0
      ? 'NOT_SUPPLIED'
      : riceStateCounts.cooked > 0 || riceStateCounts.conflict > 0
        ? 'STATE_MISMATCHES_BLOCKED'
        : riceStateCounts.unknown > 0
          ? 'STATE_REVIEW_REQUIRED'
          : 'STATE_MATCHED';

  return [
    {
      kind: 'measure_guard',
      case: 'onion-size-must-be-explicit',
      source_id: '335',
      measures_g: {
        KPL_S: onion.KPL_S,
        KPL_M: onion.KPL_M,
        KPL_L: onion.KPL_L,
      },
      default_piece_size: null,
      decision: 'BLOCK_AMBIGUOUS_PIECE',
      can_replace_automatically: false,
      writes_to_consumer: 0,
    },
    {
      kind: 'measure_guard',
      case: 'one-spoon-is-product-specific',
      source_measures_g: {
        '500': { RKL: butter.RKL },
        '631': { RKL: cream.RKL },
        '11521': { RKL: rice.RKL },
      },
      default_universal_spoon_mass: null,
      decision: 'BLOCK_GENERIC_SPOON_CONVERSION',
      can_replace_automatically: false,
      writes_to_consumer: 0,
    },
    {
      kind: 'state_guard',
      case: 'rice-raw-versus-cooked',
      source_id: '11521',
      reference_process: analysis.referenceById.get('11521')?.process,
      usage_state_counts: riceStateCounts,
      usages: riceUsage,
      decision: riceStateDecision,
      inferred_water_or_yield: false,
      can_replace_automatically: false,
      writes_to_consumer: 0,
    },
  ];
}

function buildMissingValueGuard(analysis) {
  const expected = {
    393: { fibre: null, polyols: 0 },
    11177: { fibre: null, polyols: null },
    153: { polyols: null },
    74: { polyols: null },
  };
  for (const [sourceId, values] of Object.entries(expected)) {
    const per100g = analysis.referenceById.get(sourceId)?.per100g;
    if (!per100g) throw new ReferenceError(`Missing R1 reference ${sourceId}`);
    for (const [field, value] of Object.entries(values)) {
      const actualField = `${field}_g_per_100g`;
      assertExpectedValue(per100g[actualField], value, `source ${sourceId} ${actualField}`);
    }
  }
  return {
    kind: 'missing_value_guard',
    case: 'missing-is-not-zero',
    source_values: {
      '393': {
        fibre: analysis.referenceById.get('393').per100g.fibre_g_per_100g,
        polyols: analysis.referenceById.get('393').per100g.polyols_g_per_100g,
      },
      '11177': {
        fibre: analysis.referenceById.get('11177').per100g.fibre_g_per_100g,
        polyols: analysis.referenceById.get('11177').per100g.polyols_g_per_100g,
      },
      '153': {
        polyols: analysis.referenceById.get('153').per100g.polyols_g_per_100g,
      },
      '74': {
        polyols: analysis.referenceById.get('74').per100g.polyols_g_per_100g,
      },
    },
    converts_missing_to_zero: false,
    decision: 'PRESERVE_OPEN_VALUES',
    can_replace_automatically: false,
    writes_to_consumer: 0,
  };
}

function buildCaseChanges(cases, historyById, referenceById, analysis) {
  const changes = [];
  const oatCase = findCase(cases, 'kaurakeksit');
  if (!oatCase) {
    changes.push({
      kind: 'consumer_case',
      case: 'kaurakeksit',
      decision: 'NOT_SUPPLIED',
      can_replace_automatically: false,
      writes_to_consumer: 0,
    });
  } else {
    const oats = oatCase.data.ingredients?.find(
      ingredient => ingredient.record?.id === 'fineli-153-release-20',
    );
    const baking = oatCase.data.ingredients?.find(
      ingredient => ingredient.record?.id === 'fineli-74-2026-10-25',
    );
    if (
      oatCase.data.servings !== 30 ||
      !oats ||
      oats.record?.per100g?.polyols !== null ||
      oats.record?.polyolsSourceVerified !== false ||
      !baking ||
      baking.amount !== 1 ||
      baking.unit !== 'tl' ||
      baking.gramsPerUnit !== 5 ||
      baking.record?.per100g?.polyols !== null ||
      baking.record?.polyolsSourceVerified !== false
    ) {
      throw new ReferenceError('kaurakeksit scoped evidence does not match the R1 hold contract');
    }
    changes.push({
      kind: 'consumer_case',
      case: 'kaurakeksit',
      decision: 'HOLD_SOURCE_INCOMPLETE',
      servings: oatCase.data.servings,
      publication_status: oatCase.data.publicationStatus ?? null,
      oats_polyols: oats.record.per100g.polyols,
      baking_powder_polyols: baking.record.per100g.polyols,
      baking_powder_teaspoon_g: baking.gramsPerUnit,
      source_zero_conversions: 0,
      can_replace_automatically: false,
      writes_to_consumer: 0,
    });
  }

  const christmasCase = findCase(cases, 'keto-joulutortut');
  if (!christmasCase) {
    changes.push({
      kind: 'consumer_case',
      case: 'keto-joulutortut',
      decision: 'NOT_SUPPLIED',
      can_replace_automatically: false,
      writes_to_consumer: 0,
    });
  } else {
    const creamCheese = christmasCase.data.ingredients?.find(
      ingredient => ingredient.record?.id === 'fineli-34764-release-20',
    );
    const reference = referenceById.get('34764');
    const pilotUsage = analysis.sourceRows.get('34764') ?? [];
    if (
      !creamCheese ||
      historyById.has('fineli-34764-release-20') ||
      !reference ||
      christmasCase.data.servings !== 8 ||
      creamCheese.amount !== 100 ||
      creamCheese.unit !== 'g' ||
      creamCheese.record?.basis !== REFERENCE_BASIS ||
      creamCheese.record?.state !== 'plain lactose-free cream cheese, 25% fat' ||
      pilotUsage.length !== 1 ||
      pilotUsage[0].recipeId !== 'keto-joulutortut' ||
      pilotUsage[0].ingredient.grams !== 100
    ) {
      throw new ReferenceError('keto-joulutortut 34764 record is not scoped outside history');
    }
    for (const [referenceField, recordField] of Object.entries(RECORD_FIELD_MAP)) {
      if (!sameNumber(creamCheese.record.per100g[recordField], reference.per100g[referenceField])) {
        throw new ReferenceError(`keto-joulutortut 34764 mismatch for ${recordField}`);
      }
    }
    changes.push({
      kind: 'consumer_case',
      case: 'keto-joulutortut',
      decision: 'SCOPED_EVIDENCE_ONLY',
      record_id: creamCheese.record.id,
      servings: christmasCase.data.servings,
      pilot_usage: {
        recipe_id: pilotUsage[0].recipeId,
        ingredient_index: pilotUsage[0].ingredientIndex,
        grams: pilotUsage[0].ingredient.grams,
      },
      case_evidence: {
        amount: creamCheese.amount,
        unit: creamCheese.unit,
        basis: creamCheese.record.basis,
        state: creamCheese.record.state,
        record_sha256: recordDigest(creamCheese.record),
      },
      add_to_historical_registry: false,
      can_replace_automatically: false,
      writes_to_consumer: 0,
    });
  }

  return changes;
}

function compareCases(loaded, analysis, sourceRevision, sourceContractVerified) {
  const changes = recordComparisonChanges(
    analysis,
    sourceRevision,
    sourceContractVerified,
  );
  changes.push(buildEggEvidence(loaded.pilot.data, analysis));
  changes.push(...buildMeasureGuards(analysis));
  changes.push(buildMissingValueGuard(analysis));

  const duplicate = validateHistoricalDuplicates(analysis.historyById);
  const lemonDuplicate = duplicate.find(item => item.id === LEMON_DUPLICATE_ID);
  changes.push({
    kind: 'duplicate_guard',
    case: 'sitruunamehu-11557',
    decision: lemonDuplicate ? 'ORDERED_DUPLICATE_PAIR_VERIFIED' : 'NOT_SUPPLIED',
    duplicate_records: lemonDuplicate ? [lemonDuplicate] : [],
    accepts_other_duplicate_orders: false,
    can_replace_automatically: false,
    writes_to_consumer: 0,
  });
  changes.push(
    ...buildCaseChanges(
      loaded.cases,
      analysis.historyById,
      analysis.referenceById,
      analysis,
    ),
  );
  return changes;
}

function jsonEqual(left, right) {
  return stableJson(left) === stableJson(right);
}

function validateScopedCaseContracts(cases, contract) {
  if (cases.length !== contract.cases.length) {
    throw new ReferenceError(
      `R1 requires exactly ${contract.cases.length} scoped case files`,
    );
  }
  const bindings = [];
  for (const expected of contract.cases) {
    const matches = cases.filter(input => input.data?.recipeId === expected.recipeId);
    if (matches.length !== 1) {
      throw new ReferenceError(
        `R1 case ${expected.recipeId} must have exactly one named evidence file`,
      );
    }
    const input = matches[0];
    assertContractFile(input, expected, `case ${expected.recipeId}`);
    bindings.push({
      input,
      repository: contract.repository,
      repository_path: expected.repositoryPath,
      source_revision: contract.commit,
      url: githubBlobUrl(contract, expected.repositoryPath),
      contract_status: 'VERIFIED',
    });
  }
  return bindings;
}

function validatePriorities(prioritiesInput, loaded, analysis, contract) {
  const priorities = prioritiesInput.data;
  assertContractFile(prioritiesInput, contract.priorities, 'priority manifest');
  requireObject(priorities, 'priority manifest');
  if (priorities.schema !== PRIORITY_SCHEMA) {
    throw new ReferenceError(
      `Unsupported priority schema: ${String(priorities.schema)}`,
    );
  }
  if (priorities.repo !== contract.repository) {
    throw new ReferenceError(`Unexpected priority repository: ${String(priorities.repo)}`);
  }
  if (priorities.commit !== contract.commit) {
    throw new ReferenceError(
      `Priority commit mismatch: expected ${contract.commit}, found ${String(priorities.commit)}`,
    );
  }
  if (!jsonEqual(priorities.baseline, analysis.baseline)) {
    throw new ReferenceError(
      'Priority baseline differs from the locally reproduced Reseptit baseline',
    );
  }
  requireArray(priorities.inputs, 'priority manifest.inputs');
  const expectedBindings = contract.inputs.map(input => ({
    url: githubBlobUrl(contract, input.repositoryPath),
    git_blob: input.gitBlobSha1,
  }));
  if (!jsonEqual(priorities.inputs, expectedBindings)) {
    throw new ReferenceError(
      'Priority input URLs/paths/blobs differ from the locked R1 repository contract',
    );
  }
  const loadedByRole = new Map([
    ['pilot', loaded.pilot],
    ['historical_records', loaded.history],
    ['release_reference', loaded.reference],
  ]);
  const inputBindings = contract.inputs.map(expected => {
    const input = loadedByRole.get(expected.role);
    if (!input) throw new ReferenceError(`Missing R1 input role: ${expected.role}`);
    assertContractFile(input, expected, `input ${expected.repositoryPath}`);
    return {
      input,
      repository: contract.repository,
      repository_path: expected.repositoryPath,
      source_revision: contract.commit,
      url: githubBlobUrl(contract, expected.repositoryPath),
      contract_status: 'VERIFIED',
    };
  });
  const caseBindings = validateScopedCaseContracts(loaded.cases, contract);
  if (priorities.source !== 'https://fineli.fi/fineli/fi/avoin-data') {
    throw new ReferenceError('Priority manifest source URL differs from the locked Fineli source');
  }
  if (!Array.isArray(priorities.items) || priorities.items.length !== analysis.items.length) {
    throw new ReferenceError(
      `Priority item count differs: expected ${priorities.items.length}, computed ${analysis.items.length}`,
    );
  }
  for (let index = 0; index < analysis.items.length; index += 1) {
    if (!jsonEqual(priorities.items[index], analysis.items[index])) {
      throw new ReferenceError(
        `Priority item ${index + 1} differs for source ${
          analysis.items[index]?.source_id ?? 'unknown'
        }`,
      );
    }
  }
  return {
    status: 'VERIFIED',
    schema: priorities.schema,
    source_revision: priorities.commit,
    item_count: analysis.items.length,
    manifest: {
      bytes: prioritiesInput.bytes,
      sha256: prioritiesInput.sha256,
      git_blob_sha1: prioritiesInput.gitBlobSha1,
    },
    case_contract_status: 'VERIFIED',
    inputBindings,
    caseBindings,
  };
}

function inputManifestEntry(input, binding = null) {
  return {
    role: input.role,
    label: input.label,
    bytes: input.bytes,
    sha256: input.sha256,
    git_blob_sha1: input.gitBlobSha1,
    contract_status: binding?.contract_status ?? 'NOT_SUPPLIED',
    source_repository: binding?.repository ?? null,
    source_revision: binding?.source_revision ?? null,
    repository_path: binding?.repository_path ?? null,
    source_url: binding?.url ?? null,
  };
}

function requiredReportGates(priorityContract, changes) {
  const decision = caseName =>
    changes.find(change => change.case === caseName)?.decision ?? 'NOT_SUPPLIED';
  return [
    {
      gate: 'locked_priority_contract',
      status: priorityContract.status,
      required_status: 'VERIFIED',
    },
    {
      gate: 'munakokkeli-858',
      status: decision('munakokkeli-858'),
      required_status: 'REVIEW_REQUIRED',
    },
    {
      gate: 'rice-raw-versus-cooked',
      status: decision('rice-raw-versus-cooked'),
      accepted_statuses: [
        'STATE_MISMATCHES_BLOCKED',
        'STATE_REVIEW_REQUIRED',
        'STATE_MATCHED',
      ],
    },
    {
      gate: 'sitruunamehu-11557',
      status: decision('sitruunamehu-11557'),
      required_status: 'ORDERED_DUPLICATE_PAIR_VERIFIED',
    },
    {
      gate: 'kaurakeksit',
      status: decision('kaurakeksit'),
      required_status: 'HOLD_SOURCE_INCOMPLETE',
    },
    {
      gate: 'keto-joulutortut',
      status: decision('keto-joulutortut'),
      required_status: 'SCOPED_EVIDENCE_ONLY',
    },
  ].map(gate => ({
    ...gate,
    passed:
      gate.required_status !== undefined
        ? gate.status === gate.required_status
        : gate.accepted_statuses.includes(gate.status),
  }));
}

function deriveReportStatus(priorityContract, changes) {
  const gates = requiredReportGates(priorityContract, changes);
  return {
    status: gates.every(gate => gate.passed) ? 'REVIEW_REQUIRED' : 'PARTIAL',
    gates,
  };
}

function renderSummary(manifest, changes) {
  const changeByCase = caseName =>
    changes.find(change => change.case === caseName);
  const decision = caseName => changeByCase(caseName)?.decision ?? 'NOT_SUPPLIED';
  const egg = changeByCase('munakokkeli-858');
  const onion = changeByCase('onion-size-must-be-explicit');
  const spoon = changeByCase('one-spoon-is-product-specific');
  const rice = changeByCase('rice-raw-versus-cooked');
  const scoped = changeByCase('keto-joulutortut');
  const lines = [
    '# RAV-01 — paikallinen Reseptit-lähdevertailu',
    '',
    `- Tila: **${manifest.status}**`,
    `- Reseptit-revisio: \`${manifest.source_revision ?? 'EI ANNETTU'}\``,
    `- Prioriteettisopimus: **${manifest.priority_contract.status}**`,
    '- Kuluttajarepoon tehdyt kirjoitukset: **0**',
    '- Automaattiset korvauspyynnöt: **0**',
    '- Riippumaton tarkistus: **PUUTTUU**',
    '',
    '## Toistettu lähtötila',
    '',
    '| Mitta | Arvo |',
    '| --- | ---: |',
    `| Eri reseptit | ${manifest.baseline.all_recipes} |`,
    `| Ainesrivit | ${manifest.baseline.all_rows} |`,
    `| Numeerisesti tunnistetut lähde-ID:t | ${manifest.baseline.matched.food_ids} |`,
    `| Täsmäävät ainesrivit | ${manifest.baseline.matched.ingredient_rows} |`,
    `| Täsmäävät reseptit | ${manifest.baseline.matched.distinct_recipes} |`,
    `| Täydet lähdeviitteet | ${manifest.baseline.distinct_matched_record_ids} |`,
    `| Viiden kärjen rivit / reseptit | ${manifest.baseline.top_five.ingredient_rows} / ${manifest.baseline.top_five.distinct_recipes} |`,
    '',
    '## R1:n suojaavat havainnot',
    '',
    egg?.decision === 'REVIEW_REQUIRED'
      ? `- Munakokkeli 858: ${egg.piece_count} × ${egg.grams_per_piece} g = ${egg.calculated_grams} g; ${egg.record_variants.length} viiteversiota eroteltu.`
      : `- Munakokkeli 858: ${decision('munakokkeli-858')}; mittaväitettä ei esitetä.`,
    onion
      ? `- 335 mittakoot: ${onion.measures_g.KPL_S}/${onion.measures_g.KPL_M}/${onion.measures_g.KPL_L} g; ${onion.decision}.`
      : '- 335 mittanäyttö: NOT_SUPPLIED.',
    spoon
      ? `- 500/631/11521 RKL: ${spoon.source_measures_g['500'].RKL}/${spoon.source_measures_g['631'].RKL}/${spoon.source_measures_g['11521'].RKL} g; ${spoon.decision}.`
      : '- RKL-mittanäyttö: NOT_SUPPLIED.',
    rice
      ? `- 11521 tila: RAW-lähde, ${rice.usage_state_counts.raw} RAW-, ${rice.usage_state_counts.cooked} COOKED-, ${rice.usage_state_counts.conflict} ristiriita- ja ${rice.usage_state_counts.unknown} UNKNOWN-riviä; ${rice.decision}.`
      : '- 11521 tilan näyttö: NOT_SUPPLIED.',
    `- 11557 duplikaattijärjestys: ${decision('sitruunamehu-11557')}.`,
    `- Kaurakeksien rajaus: ${decision('kaurakeksit')}.`,
    scoped?.decision === 'SCOPED_EVIDENCE_ONLY'
      ? `- 34764: vain resepti ${scoped.pilot_usage.recipe_id}, rivi ${scoped.pilot_usage.ingredient_index}, ${scoped.case_evidence.amount} ${scoped.case_evidence.unit}; rekisterilisäys estetty.`
      : '- 34764: NOT_SUPPLIED tai scope ei varmennettu; historiallista lisäystä ei sallita.',
    '',
    '## Pakolliset portit',
    '',
    '| Portti | Tila | Ehto |',
    '| --- | --- | --- |',
    ...manifest.required_gates.map(gate =>
      `| ${gate.gate} | ${gate.status} | ${gate.passed ? 'PASS' : 'PARTIAL'} |`,
    ),
    '',
    '## Päätösraja',
    '',
    'Raportti on vertailu- ja katselmointiaineisto. Yksikään havainto ei hyväksy',
    'lähteen vaihtoa, reseptilaskentaa, ravintoarvoa, wiki-käännöstä tai julkaisua.',
    'Täyden muutossarjan lopullinen hyväksyntä tarvitsee ulkopuolisen tarkistajan',
    'näytön ja omistajan erillisen päätöksen.',
    '',
    `Analyysitarkiste: \`${manifest.analysis_sha256}\``,
    '',
  ];
  return lines.join('\n');
}

function buildReport(options, contract = R1_CONTRACT) {
  const loaded = {
    pilot: readJsonFile(options.pilotPath, 'pilot'),
    history: readJsonFile(options.historyPath, 'historical_records'),
    reference: readJsonFile(options.referencePath, 'release_reference'),
    cases: (options.casePaths ?? []).map((casePath, index) =>
      readJsonFile(casePath, `case_${index + 1}`),
    ),
  };
  const prioritiesInput = options.prioritiesPath
    ? readJsonFile(options.prioritiesPath, 'priorities')
    : null;

  validatePilot(loaded.pilot.data);
  const analysis = computeAnalysis(
    loaded.pilot.data,
    loaded.history.data,
    loaded.reference.data,
  );
  const priorityValidation = prioritiesInput
    ? validatePriorities(prioritiesInput, loaded, analysis, contract)
    : { status: 'NOT_SUPPLIED', schema: null, source_revision: null, item_count: null };
  const priorityContract = {
    status: priorityValidation.status,
    schema: priorityValidation.schema,
    source_revision: priorityValidation.source_revision,
    item_count: priorityValidation.item_count,
    ...(priorityValidation.manifest
      ? {
        manifest: priorityValidation.manifest,
        case_contract_status: priorityValidation.case_contract_status,
      }
      : {}),
  };
  const changes = compareCases(
    loaded,
    analysis,
    priorityContract.source_revision,
    priorityContract.status === 'VERIFIED',
  );
  const reportStatus = deriveReportStatus(priorityContract, changes);
  const status = reportStatus.status;
  const analysisSha256 = sha256(
    Buffer.from(
      stableJson({
        baseline: analysis.baseline,
        items: analysis.items,
        changes,
      }),
      'utf8',
    ),
  );
  const changesText = serializeChanges(changes);
  const manifestBase = {
    schema: REPORT_SCHEMA,
    status,
    source_revision: priorityContract.source_revision,
    priority_contract: priorityContract,
    inputs: [
      ...(prioritiesInput
        ? [inputManifestEntry(prioritiesInput, {
          contract_status: 'VERIFIED',
        })]
        : []),
      inputManifestEntry(
        loaded.pilot,
        priorityValidation.inputBindings?.find(binding =>
          binding.input === loaded.pilot,
        ),
      ),
      inputManifestEntry(
        loaded.history,
        priorityValidation.inputBindings?.find(binding =>
          binding.input === loaded.history,
        ),
      ),
      inputManifestEntry(
        loaded.reference,
        priorityValidation.inputBindings?.find(binding =>
          binding.input === loaded.reference,
        ),
      ),
      ...loaded.cases.map(input =>
        inputManifestEntry(
          input,
          priorityValidation.caseBindings?.find(binding =>
            binding.input === input,
          ),
        ),
      ),
    ],
    baseline: analysis.baseline,
    required_gates: reportStatus.gates,
    analysis_sha256: analysisSha256,
    report_sha256: null,
    writes_to_consumer: 0,
    automatic_replacements: 0,
    outputs: {
      'changes.jsonl': {
        sha256: sha256(Buffer.from(changesText, 'utf8')),
        bytes: Buffer.byteLength(changesText, 'utf8'),
      },
      'summary.md': null,
    },
  };
  const summaryDraft = renderSummary(manifestBase, changes);
  manifestBase.outputs['summary.md'] = {
    sha256: sha256(Buffer.from(summaryDraft, 'utf8')),
    bytes: Buffer.byteLength(summaryDraft, 'utf8'),
  };
  const summaryText = renderSummary(manifestBase, changes);
  manifestBase.report_sha256 = sha256(
    Buffer.from(`${changesText}\0${summaryText}`, 'utf8'),
  );
  const finalizedManifestText = `${JSON.stringify(manifestBase, null, 2)}\n`;

  if (summaryText !== summaryDraft) {
    throw new ReferenceError('Summary content changed after manifest hashing');
  }

  return {
    status,
    sourceRevision: manifestBase.source_revision,
    baseline: analysis.baseline,
    items: analysis.items,
    analysisSha256,
    changes,
    outputs: {
      'manifest.json': finalizedManifestText,
      'changes.jsonl': changesText,
      'summary.md': summaryText,
    },
  };
}

function parseArguments(argv) {
  const options = { casePaths: [] };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--help' || arg === '-h') return { help: true };
    const target = argv[index + 1];
    if (!target || target.startsWith('--')) {
      throw new ReferenceError(`Missing value for ${arg}`);
    }
    const assignments = {
      '--pilot': 'pilotPath',
      '--history': 'historyPath',
      '--reference': 'referencePath',
      '--priorities': 'prioritiesPath',
      '--output': 'outputPath',
    };
    if (Object.prototype.hasOwnProperty.call(assignments, arg)) {
      options[assignments[arg]] = target;
    } else if (arg === '--case') {
      options.casePaths.push(target);
    } else {
      throw new ReferenceError(`Unknown option: ${arg}`);
    }
    index += 1;
  }
  for (const [key, label] of [
    ['pilotPath', '--pilot'],
    ['historyPath', '--history'],
    ['referencePath', '--reference'],
    ['outputPath', '--output'],
  ]) {
    if (!options[key]) throw new ReferenceError(`Missing required option ${label}`);
  }
  return options;
}

function usageText() {
  return [
    'Usage:',
    '  node scripts/nutrition/compare.js \\',
    '    --pilot <glycemic-load-pilot-input.json> \\',
    '    --history <food-records.json> \\',
    '    --reference <fineli-release-20-reference.json> \\',
    '    [--priorities <priority.json>] \\',
    '    [--case <calculation-evidence.json> ...] \\',
    '    --output <directory>',
    '',
    'The command performs no network access and writes only the three named',
    'report files under the repository tmp/nutrition/ boundary.',
  ].join('\n');
}

function assertRealDirectory(directoryPath, create) {
  if (!fs.existsSync(directoryPath)) {
    if (!create) throw new ReferenceError(`Report directory is missing: ${directoryPath}`);
    fs.mkdirSync(directoryPath);
  }
  const stat = fs.lstatSync(directoryPath);
  if (stat.isSymbolicLink() || !stat.isDirectory()) {
    throw new ReferenceError(`Report path contains a symlink/junction or non-directory: ${directoryPath}`);
  }
  const realPath = fs.realpathSync.native(directoryPath);
  if (pathKey(realPath) !== pathKey(directoryPath)) {
    throw new ReferenceError(`Report path is a reparse/alias outside its lexical path: ${directoryPath}`);
  }
}

function resolveSafeOutputDirectory(outputPath, create) {
  const absolute = path.isAbsolute(outputPath)
    ? path.resolve(outputPath)
    : path.resolve(REPOSITORY_ROOT, outputPath);
  if (!isPathInside(REPORT_ROOT, absolute)) {
    throw new ReferenceError(
      `Report output must stay under ${path.relative(REPOSITORY_ROOT, REPORT_ROOT)}: ${absolute}`,
    );
  }
  assertRealDirectory(REPOSITORY_ROOT, false);
  const relativeParts = path.relative(REPOSITORY_ROOT, absolute).split(path.sep).filter(Boolean);
  let current = REPOSITORY_ROOT;
  for (const part of relativeParts) {
    current = path.join(current, part);
    assertRealDirectory(current, create);
  }
  return absolute;
}

function assertReportOutputs(report) {
  const actual = Object.keys(report?.outputs ?? {}).sort();
  const expected = [...REPORT_FILE_NAMES].sort();
  if (stableJson(actual) !== stableJson(expected)) {
    throw new ReferenceError(
      `Report must define exactly: ${expected.join(', ')}`,
    );
  }
}

function assertNoUnexpectedReportEntries(outputDirectory) {
  const normalize = name =>
    process.platform === 'win32' ? name.toLocaleLowerCase('en-US') : name;
  const expected = new Set(REPORT_FILE_NAMES.map(normalize));
  const unexpected = fs.readdirSync(outputDirectory, { withFileTypes: true })
    .map(entry => entry.name)
    .filter(name => !expected.has(normalize(name)));
  if (unexpected.length > 0) {
    throw new ReferenceError(
      `Report directory contains unexpected entries: ${unexpected.sort().join(', ')}`,
    );
  }
}

function assertExactReportEntries(outputDirectory) {
  const entries = fs.readdirSync(outputDirectory, { withFileTypes: true });
  const names = entries.map(entry => entry.name).sort();
  const expected = [...REPORT_FILE_NAMES].sort();
  if (stableJson(names) !== stableJson(expected)) {
    throw new ReferenceError(
      `Report directory must contain exactly: ${expected.join(', ')}`,
    );
  }
  for (const entry of entries) {
    if (!entry.isFile()) {
      throw new ReferenceError(`Report entry is not a regular file: ${entry.name}`);
    }
  }
}

function sameFileIdentity(left, right) {
  return (
    left.ino !== 0 &&
    right.ino !== 0 &&
    left.dev === right.dev &&
    left.ino === right.ino
  );
}

function loadInputIdentity(inputPath) {
  const absolute = path.resolve(inputPath);
  const stat = fs.lstatSync(absolute);
  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new ReferenceError(`Input must be a regular non-symlink file: ${absolute}`);
  }
  return {
    absolute,
    real: fs.realpathSync.native(absolute),
    stat: fs.statSync(absolute),
  };
}

function preflightOutputTargets(outputDirectory, report, inputPaths) {
  const inputs = inputPaths.filter(Boolean).map(loadInputIdentity);
  const targets = Object.keys(report.outputs).map(fileName => {
    const target = path.join(outputDirectory, fileName);
    const identity = {
      fileName,
      target,
      exists: fs.existsSync(target),
    };
    if (identity.exists) {
      const stat = fs.lstatSync(target);
      if (stat.isSymbolicLink() || !stat.isFile()) {
        throw new ReferenceError(`Report target must be a regular non-symlink file: ${target}`);
      }
      identity.real = fs.realpathSync.native(target);
      identity.stat = fs.statSync(target);
    }
    return identity;
  });

  for (const target of targets) {
    for (const input of inputs) {
      const lexicalCollision =
        pathKey(target.target) === pathKey(input.absolute) ||
        pathKey(target.target) === pathKey(input.real);
      const identityCollision =
        target.exists && sameFileIdentity(target.stat, input.stat);
      if (lexicalCollision || identityCollision) {
        throw new ReferenceError(`Report output would overwrite input ${input.absolute}`);
      }
    }
  }
  return targets;
}

function writeReport(report, outputPath, inputPaths) {
  const outputDirectory = resolveSafeOutputDirectory(outputPath, true);
  assertReportOutputs(report);
  assertNoUnexpectedReportEntries(outputDirectory);
  preflightOutputTargets(outputDirectory, report, inputPaths);
  const staging = fs.mkdtempSync(path.join(outputDirectory, '.r1-stage-'));
  const installed = [];
  const backups = [];
  try {
    for (const [fileName, text] of Object.entries(report.outputs)) {
      fs.writeFileSync(path.join(staging, fileName), text, {
        encoding: 'utf8',
        flag: 'wx',
      });
    }
    const targets = preflightOutputTargets(outputDirectory, report, inputPaths);
    for (const target of targets) {
      if (!target.exists) continue;
      const backup = path.join(staging, `${target.fileName}.previous`);
      fs.renameSync(target.target, backup);
      backups.push({ target: target.target, backup });
    }
    for (const { fileName, target } of targets) {
      fs.renameSync(path.join(staging, fileName), target);
      installed.push(target);
    }
  } catch (error) {
    for (const target of installed.reverse()) {
      if (fs.existsSync(target)) fs.unlinkSync(target);
    }
    for (const { target, backup } of backups.reverse()) {
      if (fs.existsSync(backup)) fs.renameSync(backup, target);
    }
    if (error instanceof ReferenceError) throw error;
    throw new ReferenceError(`Could not commit report package: ${error.message}`);
  } finally {
    fs.rmSync(staging, { recursive: true, force: true });
  }
}

function validateReport(report, outputPath) {
  const outputDirectory = resolveSafeOutputDirectory(outputPath, false);
  assertReportOutputs(report);
  assertExactReportEntries(outputDirectory);
  for (const [fileName, expected] of Object.entries(report.outputs)) {
    const target = path.join(outputDirectory, fileName);
    const stat = fs.lstatSync(target);
    if (!stat.isFile() || stat.isSymbolicLink()) {
      throw new ReferenceError(`Report target must be a regular non-symlink file: ${target}`);
    }
    let actual;
    try {
      actual = fs.readFileSync(target, 'utf8');
    } catch (error) {
      throw new ReferenceError(`Missing report file ${target} (${error.message})`);
    }
    if (actual !== expected) {
      throw new ReferenceError(`Report file differs from deterministic output: ${target}`);
    }
  }
  validateJsonlText(
    fs.readFileSync(path.join(outputDirectory, 'changes.jsonl'), 'utf8'),
    fs.readFileSync(path.join(outputDirectory, 'changes.jsonl'), 'utf8')
      .split('\n')
      .filter(Boolean).length,
  );
}

module.exports = {
  LEMON_DUPLICATE_DIGESTS,
  LEMON_DUPLICATE_ID,
  REPORT_SCHEMA,
  ReferenceError,
  buildReport,
  gitBlobSha,
  parseArguments,
  recordDigest,
  renderSummary,
  sha256,
  stableJson,
  usageText,
  validateReport,
  writeReport,
};
