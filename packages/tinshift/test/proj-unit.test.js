// Port of PROJ test/unit/test_tinshift.cpp
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TinShift, TinFile, ParsingError } from '../src/index.js';

const minValid = () => ({
  file_type: 'triangulation_file',
  format_version: '1.0',
  input_crs: 'EPSG:2393',
  output_crs: 'EPSG:3067',
  transformed_components: ['horizontal'],
  vertices_columns: ['source_x', 'source_y', 'target_x', 'target_y'],
  triangles_columns: ['idx_vertex1', 'idx_vertex2', 'idx_vertex3'],
  vertices: [
    [0, 0, 101, 101],
    [0, 1, 100, 101],
    [1, 1, 100, 100],
  ],
  triangles: [[0, 1, 2]],
});

test('parse errors', () => {
  assert.throws(() => TinFile.parse('foo'), ParsingError);
  assert.throws(() => TinFile.parse('null'), ParsingError);
  assert.throws(() => TinFile.parse('{}'), ParsingError);
});

test('basic horizontal', () => {
  const f = TinFile.parse(JSON.stringify(minValid()));
  assert.equal(f.fileType, 'triangulation_file');
  assert.equal(f.formatVersion, '1.0');
  assert.equal(f.inputCRS, 'EPSG:2393');
  assert.equal(f.outputCRS, 'EPSG:3067');
  assert.equal(f.fallbackStrategy, 'none');
  const t = new TinShift(f);
  assert.equal(t.forward([-0.1, 0.0, 1000.0]), null);
  assert.deepEqual(t.forward([0.0, 0.0, 1000.0]), [101, 101, 1000]);
  assert.deepEqual(t.forward([0.0, 1.0, 1000.0]), [100, 101, 1000]);
  assert.deepEqual(t.forward([1.0, 1.0, 1000.0]), [100, 100, 1000]);
  assert.deepEqual(t.forward([0.0, 0.5, 1000.0]), [100.5, 101, 1000]);
  assert.deepEqual(t.forward([0.5, 0.5, 1000.0]), [100.5, 100.5, 1000]);
  assert.deepEqual(t.forward([0.5, 0.75, 1000.0]), [100.25, 100.5, 1000]);
  assert.deepEqual(t.inverse([100.25, 100.5, 1000.0]), [0.5, 0.75, 1000]);
});

test('vertical only, through source_z / target_z', () => {
  const j = minValid();
  j.transformed_components = ['vertical'];
  j.vertices_columns = ['source_x', 'source_y', 'source_z', 'target_z'];
  j.vertices = [
    [0, 0, 10.5, 10.6],
    [0, 1, 15.0, 15.2],
    [1, 1, 17.5, 18.0],
  ];
  const t = TinShift.fromJSON(j);
  assert.deepEqual(t.forward([0, 0, 1000]), [0, 0, 1000.1]);
  assert.deepEqual(t.forward([0.5, 0.75, 1000]), [0.5, 0.75, 1000.325]);
  assert.deepEqual(t.inverse([0.5, 0.75, 1000.325]), [0.5, 0.75, 1000]);
});

test('vertical only, through offset_z', () => {
  const j = minValid();
  j.transformed_components = ['vertical'];
  j.vertices_columns = ['source_x', 'source_y', 'offset_z'];
  j.vertices = [
    [0, 0, 0.1],
    [0, 1, 0.2],
    [1, 1, 0.5],
  ];
  const t = TinShift.fromJSON(j);
  assert.deepEqual(t.forward([0, 0, 1000]), [0, 0, 1000.1]);
  assert.deepEqual(t.forward([0.5, 0.75, 1000]), [0.5, 0.75, 1000.325]);
  assert.deepEqual(t.inverse([0.5, 0.75, 1000.325]), [0.5, 0.75, 1000]);
});

test('horizontal + vertical', () => {
  const j = minValid();
  j.transformed_components = ['horizontal', 'vertical'];
  j.vertices_columns = ['source_x', 'source_y', 'target_x', 'target_y', 'offset_z'];
  j.vertices = [
    [0, 0, 101, 101, 0.1],
    [0, 1, 100, 101, 0.2],
    [1, 1, 100, 100, 0.5],
  ];
  const t = TinShift.fromJSON(j);
  assert.deepEqual(t.forward([0, 0, 1000]), [101, 101, 1000.1]);
  assert.deepEqual(t.forward([0.5, 0.75, 1000]), [100.25, 100.5, 1000.325]);
  assert.deepEqual(t.inverse([100.25, 100.5, 1000.325]), [0.5, 0.75, 1000]);
});

test('invalid fallback_strategy with format 1.0', () => {
  const j = minValid();
  j.fallback_strategy = 'none';
  assert.throws(() => TinFile.parse(j), /needs format_version 1.1/);
});

test('invalid fallback_strategy with format 1.1', () => {
  const j = minValid();
  j.format_version = '1.1';
  j.fallback_strategy = 'invalid';
  assert.throws(() => TinFile.parse(j), /invalid fallback_strategy/);
});

test('fail with no triangles and fallback nearest_side', () => {
  const j = minValid();
  j.format_version = '1.1';
  j.fallback_strategy = 'nearest_side';
  j.triangles = [];
  assert.equal(TinShift.fromJSON(j).forward([1, 1, 1]), null);
});

test('fail with only degenerate triangles (zero length side)', () => {
  const j = minValid();
  j.format_version = '1.1';
  j.fallback_strategy = 'nearest_side';
  j.vertices = [
    [0, 0, 101, 101],
    [0, 1, 100, 101],
    [0, 1, 100, 100],
  ];
  assert.equal(TinShift.fromJSON(j).forward([1, 1, 1]), null);
});

test('fail with only degenerate triangles (two 0 degree angles)', () => {
  const j = minValid();
  j.format_version = '1.1';
  j.fallback_strategy = 'nearest_side';
  j.vertices = [
    [0, 0, 101, 101],
    [0, 0.5, 100, 101],
    [0, 1, 100, 100],
  ];
  assert.equal(TinShift.fromJSON(j).forward([1, 1, 1]), null);
});

// Extra validation cases mirroring each ParsingException in PROJ.
test('validation messages', () => {
  const cases = [
    [(j) => delete j.file_type, 'Missing "file_type" key'],
    [(j) => (j.format_version = 1), 'The value of "format_version" should be a string'],
    [(j) => (j.authority = []), 'authority is not a object'],
    [(j) => (j.links = {}), 'links is not an array'],
    [(j) => (j.links = [1]), 'links[] item is not an object'],
    [(j) => (j.transformed_components = 'horizontal'), 'The value of "transformed_components" should be a array'],
    [(j) => (j.transformed_components = ['foo']), 'transformed_components[] = foo is not handled'],
    [(j) => (j.vertices_columns = ['source_y', 'target_x', 'target_y']), 'source_x must be specified in vertices_columns[]'],
    [(j) => (j.vertices_columns = ['source_x', 'source_y', 'target_y', 'foo']), 'target_x must be specified in vertices_columns[]'],
    [(j) => (j.triangles_columns = ['idx_vertex1', 'idx_vertex2', 'foo']), 'idx_vertex3 must be specified in triangles_columns[]'],
    [(j) => (j.vertices[0] = [0, 0, 1]), 'vertices[] item has not expected number of elements'],
    [(j) => (j.vertices[0] = [0, '0', 1, 1]), 'vertices[][] item is not a number'],
    [(j) => (j.triangles[0] = [0, 1]), 'triangles[] item has not expected number of elements'],
    [(j) => (j.triangles[0] = [0, 1, -1]), 'triangles[][] item is not an integer'],
    [(j) => (j.triangles[0] = [0, 1, 1.5]), 'triangles[][] item is not an integer'],
    [(j) => (j.triangles[0] = [0, 1, 3]), 'Invalid value for a vertex index'],
  ];
  for (const [mutate, message] of cases) {
    const j = minValid();
    mutate(j);
    assert.throws(() => TinFile.parse(j), (e) => e instanceof ParsingError && e.message === message, message);
  }
  let deep = 0;
  for (let i = 0; i < 200; ++i) deep = [deep];
  const j = minValid();
  j.name = deep;
  assert.throws(() => TinFile.parse(j), /Too deep nesting/);
});
