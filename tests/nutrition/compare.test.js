'use strict';

const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const {
  LEMON_DUPLICATE_DIGESTS,
  buildReport,
  gitBlobSha,
  recordDigest,
  sha256,
  validateReport,
  writeReport,
} = require('../../scripts/nutrition/reference');
const {
  checkPublicationExclusion,
} = require('../../scripts/nutrition/check_site_probe');

const ROOT = path.resolve(__dirname, '../..');
const TEST_ROOT = path.join(ROOT, 'tmp', 'nutrition', 'tests');
const temporaryRoots = [];

function temporaryDirectory() {
  fs.mkdirSync(TEST_ROOT, { recursive: true });
  const directory = fs.mkdtempSync(path.join(TEST_ROOT, 'r1-'));
  temporaryRoots.push(directory);
  return directory;
}

test.after(() => {
  for (const directory of temporaryRoots) {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

function per100g(overrides = {}) {
  return {
    available_carbohydrate_g_per_100g: 1,
    fibre_g_per_100g: 1,
    polyols_g_per_100g: 0,
    protein_g_per_100g: 1,
    fat_g_per_100g: 1,
    ...overrides,
  };
}

function food(sourceId, options = {}) {
  return {
    source_id: sourceId,
    name: options.name ?? `FOOD ${sourceId}`,
    food_type: 'FOOD',
    process: options.process ?? 'RAW',
    edible_portion_percent: 100,
    ingredient_class: 'TEST',
    food_class: 'TEST',
    per100g: per100g(options.per100g),
    component_provenance: options.componentProvenance ?? {},
    portion_mass_g: options.measures ?? {},
    ...(options.extra ?? {}),
  };
}

function historicalRecord(id, overrides = {}) {
  return {
    id,
    name: overrides.name ?? id,
    sourceUrl: overrides.sourceUrl ?? `https://example.invalid/${id}`,
    retrievedAt: '2026-10-24',
    licence: 'synthetic test fixture',
    state: overrides.state ?? 'RAW',
    basis: overrides.basis ?? 'per100g-edible',
    carbohydrateDefinition: overrides.carbohydrateDefinition ?? 'EU_AVAILABLE',
    per100g: {
      carbohydrate: 1,
      fibre: 1,
      polyols: 0,
      protein: 1,
      fat: 1,
      ...(overrides.per100g ?? {}),
    },
    ...(overrides.extra ?? {}),
  };
}

const legacyLemon = {
  id: 'fineli-11557-2026-10-24',
  name: 'TÃ„YSMEHU, SITRUUNATÃ„YSMEHU, LAIMENTAMATON',
  sourceUrl: 'https://fineli.fi/fineli/fi/elintarvikkeet/11557',
  retrievedAt: '2026-10-24',
  licence:
    'THL Fineli Food Composition Database Release 20, CC BY 4.0; available carbohydrate CHOAVL, fibre FIBT, sugar alcohols SUGOH',
  state: 'as-listed-edible-food',
  basis: 'per100g-edible',
  carbohydrateDefinition: 'EU_AVAILABLE',
  componentValues: { CHO: 1.6, FIBT: 0.1, POLYL: 0 },
  componentIds: { CHO: 2034, FIBT: 2168, POLYL: 2260 },
  per100g: { carbohydrate: 1.6, fibre: 0.1, polyols: 0 },
};

const canonicalLemon = {
  id: 'fineli-11557-2026-10-24',
  name: 'TÄYSMEHU, SITRUUNATÄYSMEHU, LAIMENTAMATON',
  sourceUrl: 'https://fineli.fi/fineli/api/v1/foods/11557?c=2034&c2=2168',
  retrievedAt: '2026-10-24',
  licence: 'THL, Fineli Rel20, CC BY 4.0',
  state: 'lemon juice, undiluted',
  basis: 'per100g-edible',
  carbohydrateDefinition: 'EU_AVAILABLE',
  componentValues: { CHO: 1.6, FIBT: 0.1, POLYL: 0 },
  componentIds: { CHO: 2034, FIBT: 2168, POLYL: 2260 },
  polyolsSourceVerified: true,
  polyolsEvidence: 'Fineli Rel20 POLYL component 2260',
  per100g: { carbohydrate: 1.6, fibre: 0.1, polyols: 0, protein: 0.31, fat: 0 },
};

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function fileMetadata(filePath) {
  const bytes = fs.readFileSync(filePath);
  return {
    bytes: bytes.length,
    sha256: sha256(bytes),
    gitBlobSha1: gitBlobSha(bytes),
  };
}

function makeFixture() {
  const directory = temporaryDirectory();
  const pilot = {
    recipes: [
      {
        recipeId: 'munakokkeli',
        servings: 2,
        ingredients: [
          {
            name: 'kananmuna',
            grams: 220,
            fineliRecordId: 'fineli-858-2026-10-24',
            massEvidence: '4 kpl × test reference 55 g/kpl',
          },
        ],
      },
      {
        recipeId: 'egg-new',
        servings: 1,
        ingredients: [{ fineliRecordId: 'fineli-858-2026-10-25', grams: 55 }],
      },
      {
        recipeId: 'egg-release',
        servings: 1,
        ingredients: [{ fineliRecordId: 'fineli-858-release-20', grams: 55 }],
      },
      {
        recipeId: 'rice-raw',
        servings: 1,
        ingredients: [{
          name: 'kuivaa riisiä',
          grams: 100,
          fineliRecordId: 'fineli-11521-release-20',
          massEvidence: 'Dry uncooked long-grain rice.',
        }],
      },
      {
        recipeId: 'rice-cooked',
        servings: 1,
        ingredients: [{
          name: 'keitettyä riisiä',
          grams: null,
          fineliRecordId: 'fineli-11521-release-20',
          massEvidence: 'Mapped source remains dry uncooked long-grain rice.',
        }],
      },
      {
        recipeId: 'rice-unknown',
        servings: 1,
        ingredients: [{
          name: 'riisi',
          grams: 100,
          fineliRecordId: 'fineli-11521-release-20',
          massEvidence: 'Recipe-listed 100 g mapped to the source.',
        }],
      },
      {
        recipeId: 'lemon',
        servings: 1,
        ingredients: [{ fineliRecordId: 'fineli-11557-2026-10-24', grams: 10 }],
      },
      {
        recipeId: 'keto-joulutortut',
        servings: 8,
        ingredients: [{
          name: 'laktoositon tuorejuusto',
          grams: 100,
          fineliRecordId: 'fineli-34764-release-20',
        }],
      },
    ],
  };
  const history = [
    historicalRecord('fineli-858-2026-10-24', {
      basis: 'per100g-as-listed',
      state: 'as-listed; raw product form not independently modelled',
      per100g: { protein: 12.6, fat: 9.2 },
      extra: { portionMasses_g: { KPL_M: 55 } },
    }),
    historicalRecord('fineli-858-2026-10-25', {
      state: 'RAW',
      per100g: { protein: 12.61, fat: 9.24 },
    }),
    historicalRecord('fineli-858-release-20', {
      state: 'raw edible egg, shell removed',
      per100g: { protein: 12.61, fat: 9.24 },
    }),
    historicalRecord('fineli-11521-release-20', {
      state: 'dry uncooked long-grain white rice',
      per100g: { carbohydrate: 79, fibre: 1, polyols: 0, protein: 8.13, fat: 1.03 },
      extra: { portionMassG: { RKL: 12 } },
    }),
    legacyLemon,
    canonicalLemon,
  ];
  const reference = {
    source: 'synthetic',
    counts: { foods: 11 },
    foods: [
      food('858', {
        name: 'KANANMUNA, KUORETON',
        per100g: { protein_g_per_100g: 12.61, fat_g_per_100g: 9.24 },
        measures: { KPL_M: 55 },
        componentProvenance: { test: 'egg' },
      }),
      food('335', { measures: { KPL_S: 30, KPL_M: 55, KPL_L: 200 } }),
      food('631', { measures: { RKL: 15 } }),
      food('11521', { measures: { RKL: 12 } }),
      food('500', { measures: { RKL: 14 } }),
      food('393', {
        per100g: { fibre_g_per_100g: null, polyols_g_per_100g: 0 },
      }),
      food('11177', {
        per100g: { fibre_g_per_100g: null, polyols_g_per_100g: null },
      }),
      food('153', { per100g: { polyols_g_per_100g: null } }),
      food('74', {
        process: 'DRIE',
        per100g: { polyols_g_per_100g: null },
        measures: { TL: 5 },
      }),
      food('11557', {
        process: 'MASH',
        per100g: {
          available_carbohydrate_g_per_100g: 1.6,
          fibre_g_per_100g: 0.1,
          polyols_g_per_100g: 0,
          protein_g_per_100g: 0.31,
          fat_g_per_100g: 0,
        },
        measures: { TL: 5 },
      }),
      food('34764', {
        process: 'IND',
        per100g: {
          available_carbohydrate_g_per_100g: 2.724,
          fibre_g_per_100g: 0,
          polyols_g_per_100g: 0,
          protein_g_per_100g: 6.28,
          fat_g_per_100g: 25.031,
        },
      }),
    ],
  };
  const oatsCase = {
    recipeId: 'kaurakeksit',
    servings: 30,
    publicationStatus: 'WITHHELD_SOURCE_INCOMPLETE',
    ingredients: [
      {
        record: {
          id: 'fineli-153-release-20',
          per100g: { polyols: null },
          polyolsSourceVerified: false,
        },
      },
      {
        record: {
          id: 'fineli-74-2026-10-25',
          per100g: { polyols: null },
          polyolsSourceVerified: false,
        },
        amount: 1,
        unit: 'tl',
        gramsPerUnit: 5,
      },
    ],
  };
  const christmasCase = {
    recipeId: 'keto-joulutortut',
    servings: 8,
    ingredients: [
      {
        amount: 100,
        unit: 'g',
        record: {
          id: 'fineli-34764-release-20',
          basis: 'per100g-edible',
          state: 'plain lactose-free cream cheese, 25% fat',
          per100g: {
            carbohydrate: 2.724,
            fibre: 0,
            polyols: 0,
            protein: 6.28,
            fat: 25.031,
          },
        },
      },
    ],
  };

  const pilotPath = path.join(directory, 'glycemic-load-pilot-input.json');
  const historyPath = path.join(directory, 'food-records.json');
  const referencePath = path.join(directory, 'fineli-release-20-reference.json');
  const oatsPath = path.join(directory, 'kaurakeksit.json');
  const christmasPath = path.join(directory, 'keto-joulutortut.json');
  writeJson(pilotPath, pilot);
  writeJson(historyPath, history);
  writeJson(referencePath, reference);
  writeJson(oatsPath, oatsCase);
  writeJson(christmasPath, christmasCase);

  return {
    directory,
    pilot,
    history,
    reference,
    oatsCase,
    christmasCase,
    pilotPath,
    historyPath,
    referencePath,
    oatsPath,
    christmasPath,
    options: {
      pilotPath,
      historyPath,
      referencePath,
      casePaths: [oatsPath, christmasPath],
    },
  };
}

function bindSyntheticPriority(fixture) {
  const preliminary = buildReport(fixture.options);
  const contract = {
    repository: 'ozirix-dev/Reseptit',
    commit: '2d293e456a03d636f27d1da6c05b615f896c9faf',
    inputs: [
      {
        role: 'pilot',
        repositoryPath: 'docs/nutrition/glycemic-load-pilot-input.json',
        ...fileMetadata(fixture.pilotPath),
      },
      {
        role: 'historical_records',
        repositoryPath: 'docs/nutrition/food-records.json',
        ...fileMetadata(fixture.historyPath),
      },
      {
        role: 'release_reference',
        repositoryPath: 'docs/nutrition/fineli-release-20-reference.json',
        ...fileMetadata(fixture.referencePath),
      },
    ],
    cases: [
      {
        recipeId: 'kaurakeksit',
        repositoryPath: 'docs/nutrition/calculations/kaurakeksit.json',
        ...fileMetadata(fixture.oatsPath),
      },
      {
        recipeId: 'keto-joulutortut',
        repositoryPath: 'docs/nutrition/calculations/keto-joulutortut.json',
        ...fileMetadata(fixture.christmasPath),
      },
    ],
    priorities: null,
  };
  const url = repositoryPath =>
    `https://github.com/${contract.repository}/blob/${contract.commit}/${repositoryPath}`;
  const priority = {
    schema: 'ravinto.priorities/1.0',
    repo: contract.repository,
    commit: contract.commit,
    source: 'https://fineli.fi/fineli/fi/avoin-data',
    inputs: contract.inputs.map(input => ({
      url: url(input.repositoryPath),
      git_blob: input.gitBlobSha1,
    })),
    baseline: preliminary.baseline,
    items: preliminary.items,
  };
  const prioritiesPath = path.join(fixture.directory, 'priorities.json');
  writeJson(prioritiesPath, priority);
  contract.priorities = fileMetadata(prioritiesPath);
  return {
    contract,
    priority,
    prioritiesPath,
    options: { ...fixture.options, prioritiesPath },
  };
}

test('R1 reports are deterministic, traceable, and explicitly partial without a lock', () => {
  const fixture = makeFixture();
  const inputPaths = [
    fixture.pilotPath,
    fixture.historyPath,
    fixture.referencePath,
    fixture.oatsPath,
    fixture.christmasPath,
  ];
  const before = Object.fromEntries(
    inputPaths.map(file => [file, sha256(fs.readFileSync(file))]),
  );

  const first = buildReport(fixture.options);
  const second = buildReport(fixture.options);
  assert.equal(first.status, 'PARTIAL');
  assert.equal(first.analysisSha256, second.analysisSha256);
  assert.deepEqual(first.outputs, second.outputs);
  assert.equal(first.baseline.all_recipes, 8);
  assert.equal(first.baseline.all_rows, 8);
  for (const line of first.outputs['changes.jsonl'].trimEnd().split('\n')) {
    const parsed = JSON.parse(line);
    assert.equal(typeof parsed.kind, 'string');
    assert.equal(typeof parsed.decision, 'string');
  }

  const outputOne = path.join(fixture.directory, 'output-one');
  const outputTwo = path.join(fixture.directory, 'output-two');
  writeReport(first, outputOne, inputPaths);
  writeReport(second, outputTwo, inputPaths);
  validateReport(first, outputOne);
  for (const file of Object.keys(first.outputs)) {
    assert.equal(
      fs.readFileSync(path.join(outputOne, file), 'utf8'),
      fs.readFileSync(path.join(outputTwo, file), 'utf8'),
    );
  }
  for (const file of inputPaths) {
    assert.equal(sha256(fs.readFileSync(file)), before[file]);
  }

  const egg = first.changes.find(
    change =>
      change.kind === 'record_comparison' &&
      change.current_record_id === 'fineli-858-2026-10-24',
  );
  assert.match(egg.current_record.record_sha256, /^[0-9a-f]{64}$/);
  assert.match(egg.candidate_record.record_sha256, /^[0-9a-f]{64}$/);
  assert.ok(egg.differences.includes('basis'));
  assert.ok(egg.differences.includes('per100g.protein'));
  assert.ok(egg.observations.some(item => item.field === 'component_provenance'));
  assert.equal(
    egg.observations.find(item => item.field === 'per100g.protein').candidate.state,
    'REPORTED_NUMERIC',
  );
});

test('locked priority, paths, blobs, cases, and revision must all match', () => {
  const fixture = makeFixture();
  const bound = bindSyntheticPriority(fixture);
  const verified = buildReport(bound.options, bound.contract);
  assert.equal(verified.status, 'REVIEW_REQUIRED');
  const manifest = JSON.parse(verified.outputs['manifest.json']);
  assert.equal(manifest.priority_contract.status, 'VERIFIED');
  assert.equal(manifest.priority_contract.manifest.sha256, bound.contract.priorities.sha256);
  assert.equal(manifest.source_revision, bound.contract.commit);
  assert.ok(manifest.inputs.every(input => input.contract_status === 'VERIFIED'));
  const lockedEgg = verified.changes.find(
    change => change.current_record_id === 'fineli-858-release-20',
  );
  assert.equal(lockedEgg.candidate_record.basis, 'per100g-edible');
  assert.equal(lockedEgg.candidate_record.basis_origin, 'locked_release_contract');
  assert.equal(
    lockedEgg.candidate_record.carbohydrate_definition_origin,
    'locked_release_contract',
  );

  const wrongCommit = structuredClone(bound.priority);
  wrongCommit.commit = '0'.repeat(40);
  writeJson(bound.prioritiesPath, wrongCommit);
  const wrongContract = structuredClone(bound.contract);
  wrongContract.priorities = fileMetadata(bound.prioritiesPath);
  assert.throws(
    () => buildReport(bound.options, wrongContract),
    /Priority commit mismatch/,
  );

  writeJson(bound.prioritiesPath, bound.priority);
  const wrongUrl = structuredClone(bound.priority);
  wrongUrl.inputs[0].url = 'https://example.invalid/glycemic-load-pilot-input.json';
  writeJson(bound.prioritiesPath, wrongUrl);
  wrongContract.priorities = fileMetadata(bound.prioritiesPath);
  assert.throws(
    () => buildReport(bound.options, wrongContract),
    /URLs\/paths\/blobs differ/,
  );

  writeJson(bound.prioritiesPath, bound.priority);
  const duplicate = structuredClone(bound.priority);
  duplicate.inputs.push(duplicate.inputs[0]);
  writeJson(bound.prioritiesPath, duplicate);
  wrongContract.priorities = fileMetadata(bound.prioritiesPath);
  assert.throws(
    () => buildReport(bound.options, wrongContract),
    /URLs\/paths\/blobs differ/,
  );

  writeJson(bound.prioritiesPath, bound.priority);
  const tamperedCase = structuredClone(fixture.oatsCase);
  tamperedCase.publicationStatus = 'PUBLISHED';
  writeJson(fixture.oatsPath, tamperedCase);
  assert.throws(
    () => buildReport(bound.options, bound.contract),
    /case kaurakeksit differs/,
  );
});

test('Fineli 34764 cannot leak to another recipe or drift from scoped evidence', () => {
  const fixture = makeFixture();
  const leaked = structuredClone(fixture.pilot);
  leaked.recipes.push({
    recipeId: 'another-recipe',
    servings: 1,
    ingredients: [{ fineliRecordId: 'fineli-34764-release-20', grams: 100 }],
  });
  writeJson(fixture.pilotPath, leaked);
  assert.throws(
    () => buildReport(fixture.options),
    /may be used only by the 100 g keto-joulutortut evidence row/,
  );

  writeJson(fixture.pilotPath, fixture.pilot);
  const alteredCase = structuredClone(fixture.christmasCase);
  alteredCase.ingredients[0].record.state = 'COOKED cream cheese';
  writeJson(fixture.christmasPath, alteredCase);
  assert.throws(
    () => buildReport(fixture.options),
    /34764 record is not scoped outside history/,
  );
});

test('RAW, COOKED, UNKNOWN, definition, provenance, and unit drift are visible', () => {
  const fixture = makeFixture();
  const report = buildReport(fixture.options);
  const rice = report.changes.find(change => change.case === 'rice-raw-versus-cooked');
  assert.deepEqual(
    rice.usage_state_counts,
    { raw: 1, cooked: 1, unknown: 1, conflict: 1 },
  );
  assert.equal(rice.decision, 'STATE_MISMATCHES_BLOCKED');
  assert.equal(
    rice.usages.find(row => row.recipe_id === 'rice-cooked').decision,
    'BLOCK_STATE_CONFLICT',
  );
  assert.equal(
    rice.usages.find(row => row.recipe_id === 'rice-raw').evidence_process,
    'RAW',
  );
  const riceRecord = report.changes.find(
    change => change.current_record_id === 'fineli-11521-release-20',
  );
  assert.equal(riceRecord.differences.includes('state_process'), false);
  assert.equal(riceRecord.differences.includes('state_process_unknown'), false);

  const changed = structuredClone(fixture.history);
  const egg = changed.find(record => record.id === 'fineli-858-release-20');
  egg.state = 'COOKED egg';
  egg.carbohydrateDefinition = 'US_TOTAL';
  egg.valueUnit = 'mg_per_100g';
  writeJson(fixture.historyPath, changed);
  const drift = buildReport(fixture.options);
  const comparison = drift.changes.find(
    change => change.current_record_id === 'fineli-858-release-20',
  );
  assert.ok(comparison.differences.includes('state_process'));
  assert.ok(comparison.differences.includes('carbohydrate_definition'));
  assert.ok(comparison.differences.includes('unit'));
  assert.ok(comparison.differences.includes('component_provenance'));
});

test('uncooked is RAW and explicit ingredient state takes priority over its name', () => {
  const fixture = makeFixture();
  const changed = structuredClone(fixture.pilot);
  changed.recipes.push({
    recipeId: 'rice-token-check',
    servings: 1,
    ingredients: [{
      name: 'keitettyä riisiä',
      state: 'uncooked long-grain rice',
      grams: 100,
      fineliRecordId: 'fineli-11521-release-20',
      massEvidence: 'Dry uncooked long-grain rice.',
    }],
  });
  writeJson(fixture.pilotPath, changed);
  const report = buildReport(fixture.options);
  const rice = report.changes.find(change => change.case === 'rice-raw-versus-cooked');
  const usage = rice.usages.find(item => item.recipe_id === 'rice-token-check');
  assert.equal(usage.ingredient_process, 'RAW');
  assert.equal(usage.evidence_process, 'RAW');
  assert.equal(usage.state_conflict, false);
  assert.equal(usage.decision, 'STATE_MATCHES_SOURCE');
});

test('all rice state evidence is compared and explicit UNKNOWN stays unresolved', () => {
  const fixture = makeFixture();
  const conflicted = structuredClone(fixture.pilot);
  conflicted.recipes.push({
    recipeId: 'rice-evidence-conflict',
    servings: 1,
    ingredients: [{
      name: 'riisi',
      preparationState: 'RAW',
      preparationEvidence: 'raw rice',
      massEvidence: 'cooked rice',
      stateEvidence: 'UNKNOWN',
      grams: 100,
      fineliRecordId: 'fineli-11521-release-20',
    }],
  }, {
    recipeId: 'rice-explicit-unknown',
    servings: 1,
    ingredients: [{
      name: 'uncooked rice',
      preparationState: 'UNKNOWN',
      grams: 100,
      fineliRecordId: 'fineli-11521-release-20',
    }],
  });
  writeJson(fixture.pilotPath, conflicted);
  const report = buildReport(fixture.options);
  const rice = report.changes.find(change => change.case === 'rice-raw-versus-cooked');

  const conflict = rice.usages.find(
    usage => usage.recipe_id === 'rice-evidence-conflict',
  );
  assert.equal(conflict.ingredient_process, 'RAW');
  assert.equal(conflict.evidence_process, 'CONFLICT');
  assert.equal(conflict.state_conflict, true);
  assert.equal(conflict.evidence.length, 3);
  assert.equal(
    conflict.evidence.find(item => item.field === 'stateEvidence').process,
    'UNKNOWN',
  );
  assert.equal(conflict.decision, 'BLOCK_STATE_CONFLICT');

  const unknown = rice.usages.find(
    usage => usage.recipe_id === 'rice-explicit-unknown',
  );
  assert.equal(unknown.ingredient_process, 'UNKNOWN');
  assert.equal(unknown.ingredient_name_process, 'RAW');
  assert.equal(unknown.explicit_state_unknown, true);
  assert.equal(unknown.decision, 'REVIEW_EXPLICIT_STATE_UNKNOWN');
});

test('explicit candidate basis and carbohydrate definition are not overwritten', () => {
  const fixture = makeFixture();
  const changed = structuredClone(fixture.reference);
  const egg = changed.foods.find(food => food.source_id === '858');
  egg.basis = 'per-serving';
  egg.carbohydrateDefinition = 'TOTAL';
  writeJson(fixture.referencePath, changed);
  const report = buildReport(fixture.options);
  const comparison = report.changes.find(
    change => change.current_record_id === 'fineli-858-release-20',
  );
  assert.equal(comparison.candidate_record.basis, 'per-serving');
  assert.equal(comparison.candidate_record.basis_origin, 'explicit_candidate');
  assert.equal(comparison.candidate_record.carbohydrate_definition, 'TOTAL');
  assert.ok(comparison.differences.includes('basis'));
  assert.ok(comparison.differences.includes('carbohydrate_definition'));
  assert.equal(comparison.differences.includes('basis_source_contract'), false);
  assert.equal(
    comparison.differences.includes('carbohydrate_definition_source_contract'),
    false,
  );
  assert.equal(comparison.differences.includes('basis_source_unverified'), false);
  assert.equal(
    comparison.differences.includes('carbohydrate_definition_source_unverified'),
    false,
  );
});

test('unlocked references do not inherit locked basis or definition origins', () => {
  const fixture = makeFixture();
  const report = buildReport(fixture.options);
  const comparison = report.changes.find(
    change => change.current_record_id === 'fineli-858-release-20',
  );
  assert.equal(comparison.candidate_record.basis, 'UNKNOWN');
  assert.equal(
    comparison.candidate_record.basis_origin,
    'unverified_reference_missing',
  );
  assert.equal(
    comparison.candidate_record.carbohydrate_definition,
    'UNKNOWN',
  );
  assert.equal(
    comparison.candidate_record.carbohydrate_definition_origin,
    'unverified_reference_missing',
  );
  assert.ok(comparison.differences.includes('basis_source_unverified'));
  assert.ok(
    comparison.differences.includes('carbohydrate_definition_source_unverified'),
  );
});

test('trace, censored, unknown, conflict, missing, and zero remain distinct states', () => {
  const fixture = makeFixture();
  const expected = [
    ['TRACE', 'TRACE'],
    ['<0.1', 'CENSORED'],
    ['≤0.1', 'CENSORED'],
    ['UNKNOWN', 'UNKNOWN'],
    ['CONFLICT', 'CONFLICT'],
    [null, 'MISSING_MEASUREMENT'],
    [0, 'REPORTED_ZERO'],
    [1.25, 'REPORTED_NUMERIC'],
  ];
  for (const [value, state] of expected) {
    const changed = structuredClone(fixture.history);
    changed.find(record => record.id === 'fineli-858-release-20').per100g.protein = value;
    writeJson(fixture.historyPath, changed);
    const report = buildReport(fixture.options);
    const observation = report.changes
      .find(change => change.current_record_id === 'fineli-858-release-20')
      .observations.find(item => item.field === 'per100g.protein');
    assert.equal(observation.current.state, state, String(value));
  }

  const missingField = structuredClone(fixture.history);
  delete missingField.find(record => record.id === 'fineli-858-release-20').per100g.protein;
  writeJson(fixture.historyPath, missingField);
  const missingReport = buildReport(fixture.options);
  const missingObservation = missingReport.changes
    .find(change => change.current_record_id === 'fineli-858-release-20')
    .observations.find(item => item.field === 'per100g.protein');
  assert.equal(missingObservation.current.state, 'MISSING_FIELD');
});

test('missing fibre and reported zero remain distinct in the reference guard', () => {
  const fixture = makeFixture();
  const report = buildReport(fixture.options);
  const missing = report.changes.find(change => change.kind === 'missing_value_guard');
  assert.equal(missing.source_values['393'].fibre, null);
  assert.equal(missing.source_values['393'].polyols, 0);
  assert.equal(missing.source_values['11177'].fibre, null);
  assert.equal(missing.source_values['11177'].polyols, null);

  const zeroed = structuredClone(fixture.reference);
  zeroed.foods.find(item => item.source_id === '393').per100g.fibre_g_per_100g = 0;
  writeJson(fixture.referencePath, zeroed);
  assert.throws(
    () => buildReport(fixture.options),
    /source 393 fibre_g_per_100g/,
  );
});

test('missing required evidence makes status PARTIAL and summary factual', () => {
  const fixture = makeFixture();
  const withoutEgg = structuredClone(fixture.pilot);
  withoutEgg.recipes = withoutEgg.recipes.filter(recipe => recipe.recipeId !== 'munakokkeli');
  writeJson(fixture.pilotPath, withoutEgg);
  const report = buildReport(fixture.options);
  const summary = report.outputs['summary.md'];
  assert.equal(report.status, 'PARTIAL');
  assert.match(summary, /Munakokkeli 858: NOT_SUPPLIED/);
  assert.doesNotMatch(summary, /4 × 55 g = 220 g/);
  assert.match(summary, /locked_priority_contract.*NOT_SUPPLIED.*PARTIAL/);
});

test('output paths cannot overwrite inputs through Windows case aliases', () => {
  const fixture = makeFixture();
  const output = path.join(fixture.directory, 'collision-output');
  fs.mkdirSync(output, { recursive: true });
  const aliasInput = path.join(output, 'MANIFEST.json');
  fs.writeFileSync(aliasInput, 'INPUT', 'utf8');
  const report = buildReport(fixture.options);
  const before = sha256(fs.readFileSync(aliasInput));

  if (process.platform === 'win32') {
    assert.throws(
      () => writeReport(report, output, [aliasInput]),
      /would overwrite input/,
    );
    assert.equal(fs.readFileSync(aliasInput, 'utf8'), 'INPUT');
    assert.equal(sha256(fs.readFileSync(aliasInput)), before);
    assert.equal(fs.existsSync(path.join(output, 'changes.jsonl')), false);
    assert.equal(fs.existsSync(path.join(output, 'summary.md')), false);
  } else {
    assert.throws(
      () => writeReport(report, output, [aliasInput]),
      /unexpected entries/,
    );
    assert.equal(fs.readFileSync(aliasInput, 'utf8'), 'INPUT');
    assert.equal(sha256(fs.readFileSync(aliasInput)), before);
    assert.equal(fs.existsSync(path.join(output, 'changes.jsonl')), false);
    assert.equal(fs.existsSync(path.join(output, 'summary.md')), false);
  }
});

test('output is limited to tmp/nutrition and rejects reparse points and non-file targets', () => {
  const fixture = makeFixture();
  const report = buildReport(fixture.options);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'ravinto-outside-'));
  temporaryRoots.push(outside);
  assert.throws(
    () => writeReport(report, outside, [fixture.pilotPath]),
    /must stay under/,
  );

  const junction = path.join(TEST_ROOT, `link-${path.basename(fixture.directory)}`);
  fs.symlinkSync(outside, junction, process.platform === 'win32' ? 'junction' : 'dir');
  try {
    assert.throws(
      () => writeReport(report, junction, [fixture.pilotPath]),
      /symlink|outside|reparse/i,
    );
  } finally {
    fs.rmSync(junction, { force: true });
  }

  const collision = path.join(fixture.directory, 'late-collision');
  fs.mkdirSync(collision);
  fs.mkdirSync(path.join(collision, 'summary.md'));
  assert.throws(
    () => writeReport(report, collision, [fixture.pilotPath]),
    /regular non-symlink file/,
  );
  assert.equal(fs.existsSync(path.join(collision, 'manifest.json')), false);
});

test('hard-linked report targets cannot overwrite an input alias', () => {
  const fixture = makeFixture();
  const report = buildReport(fixture.options);
  const inputPath = path.join(fixture.directory, 'hardlink-input.json');
  const output = path.join(fixture.directory, 'hardlink-output');
  fs.writeFileSync(inputPath, 'INPUT-HARDLINK\n', 'utf8');
  fs.mkdirSync(output);
  fs.linkSync(inputPath, path.join(output, 'manifest.json'));
  const before = sha256(fs.readFileSync(inputPath));
  assert.throws(
    () => writeReport(report, output, [inputPath]),
    /would overwrite input/,
  );
  assert.equal(sha256(fs.readFileSync(inputPath)), before);
  assert.equal(fs.existsSync(path.join(output, 'changes.jsonl')), false);
  assert.equal(fs.existsSync(path.join(output, 'summary.md')), false);
});

test('writer and validator reject unexpected report-package files', () => {
  const fixture = makeFixture();
  const report = buildReport(fixture.options);
  const output = path.join(fixture.directory, 'exact-package');
  fs.mkdirSync(output);
  const unexpected = path.join(output, 'unexpected.txt');
  fs.writeFileSync(unexpected, 'KEEP', 'utf8');
  const before = sha256(fs.readFileSync(unexpected));
  assert.throws(
    () => writeReport(report, output, [fixture.pilotPath]),
    /unexpected entries/,
  );
  assert.equal(sha256(fs.readFileSync(unexpected)), before);
  assert.equal(fs.existsSync(path.join(output, 'manifest.json')), false);

  fs.unlinkSync(unexpected);
  writeReport(report, output, [fixture.pilotPath]);
  fs.writeFileSync(unexpected, 'KEEP', 'utf8');
  assert.throws(
    () => validateReport(report, output),
    /contain exactly/,
  );
  assert.equal(sha256(fs.readFileSync(unexpected)), before);
});

test('semantic analysis is order-independent while lemon order remains binding', () => {
  const fixture = makeFixture();
  const first = buildReport(fixture.options);
  const reorderedPilot = structuredClone(fixture.pilot);
  reorderedPilot.recipes.reverse();
  writeJson(fixture.pilotPath, reorderedPilot);

  const reorderedHistory = structuredClone(fixture.history);
  const lemonPair = reorderedHistory.slice(-2);
  const others = reorderedHistory.slice(0, -2).reverse();
  writeJson(fixture.historyPath, [...others, ...lemonPair]);
  const second = buildReport(fixture.options);
  assert.equal(second.analysisSha256, first.analysisSha256);
  assert.equal(second.outputs['changes.jsonl'], first.outputs['changes.jsonl']);

  writeJson(fixture.historyPath, [...others, ...lemonPair.reverse()]);
  assert.throws(
    () => buildReport(fixture.options),
    /Unreviewed or reordered duplicate historical record/,
  );
  assert.deepEqual(
    [recordDigest(legacyLemon), recordDigest(canonicalLemon)],
    LEMON_DUPLICATE_DIGESTS,
  );
});

test('CLI compares and validates only safe named outputs', () => {
  const fixture = makeFixture();
  const output = path.join(fixture.directory, 'cli-output');
  const common = [
    '--pilot', fixture.pilotPath,
    '--history', fixture.historyPath,
    '--reference', fixture.referencePath,
    '--case', fixture.oatsPath,
    '--case', fixture.christmasPath,
    '--output', output,
  ];
  const compare = spawnSync(
    process.execPath,
    [path.join(ROOT, 'scripts/nutrition/compare.js'), ...common],
    { cwd: ROOT, encoding: 'utf8' },
  );
  assert.equal(compare.status, 0, compare.stderr);
  assert.deepEqual(
    fs.readdirSync(output).sort(),
    ['changes.jsonl', 'manifest.json', 'summary.md'],
  );
  const validate = spawnSync(
    process.execPath,
    [path.join(ROOT, 'scripts/nutrition/validate.js'), ...common],
    { cwd: ROOT, encoding: 'utf8' },
  );
  assert.equal(validate.status, 0, validate.stderr);
});

test('invalid JSON and unreviewed missing history records stop approval', () => {
  const fixture = makeFixture();
  const invalidPath = path.join(fixture.directory, 'invalid.json');
  fs.writeFileSync(invalidPath, '{', 'utf8');
  assert.throws(
    () => buildReport({ ...fixture.options, pilotPath: invalidPath }),
    /Invalid JSON/,
  );

  const unknown = structuredClone(fixture.pilot);
  unknown.recipes.push({
    recipeId: 'unknown',
    ingredients: [{ fineliRecordId: 'fineli-999999-2026-10-24', grams: 1 }],
  });
  writeJson(fixture.pilotPath, unknown);
  fixture.reference.foods.push(food('999999'));
  writeJson(fixture.referencePath, fixture.reference);
  assert.throws(
    () => buildReport(fixture.options),
    /Used record fineli-999999-2026-10-24 is absent/,
  );
});

test('missing lemon pair use is never reported as verified', () => {
  const fixture = makeFixture();
  const withoutDuplicates = fixture.history.filter(
    record => record.id !== 'fineli-11557-2026-10-24',
  );
  writeJson(fixture.historyPath, withoutDuplicates);
  assert.throws(
    () => buildReport(fixture.options),
    /Used record fineli-11557-2026-10-24 is absent/,
  );

  const withoutLemonUsage = structuredClone(fixture.pilot);
  withoutLemonUsage.recipes = withoutLemonUsage.recipes.filter(
    recipe => recipe.recipeId !== 'lemon',
  );
  writeJson(fixture.pilotPath, withoutLemonUsage);
  const report = buildReport(fixture.options);
  assert.equal(
    report.changes.find(change => change.case === 'sitruunamehu-11557').decision,
    'NOT_SUPPLIED',
  );
  assert.equal(report.status, 'PARTIAL');
});

test('publication probe rejects private paths and marker bytes in built site', () => {
  const root = temporaryDirectory();
  const markerPath = path.join(root, 'tmp', 'nutrition', 'publication-probe', 'marker.txt');
  fs.mkdirSync(path.dirname(markerPath), { recursive: true });
  fs.mkdirSync(path.join(root, '_site'), { recursive: true });
  fs.writeFileSync(markerPath, 'RAVINTO_TEST_PUBLICATION_PROBE\n', 'utf8');
  fs.writeFileSync(path.join(root, '_site', 'index.html'), '<p>safe</p>', 'utf8');
  const result = checkPublicationExclusion(root);
  assert.equal(result.marker, 'RAVINTO_TEST_PUBLICATION_PROBE');
  fs.writeFileSync(
    path.join(root, '_site', 'search.json'),
    'RAVINTO_TEST_PUBLICATION_PROBE',
    'utf8',
  );
  assert.throws(
    () => checkPublicationExclusion(root),
    /publication probe leaked/,
  );
  fs.unlinkSync(path.join(root, '_site', 'search.json'));
  fs.mkdirSync(path.join(root, '_site', 'scripts', 'nutrition'), { recursive: true });
  assert.throws(
    () => checkPublicationExclusion(root),
    /private path leaked/,
  );
});
