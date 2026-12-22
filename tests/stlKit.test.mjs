/**
 * @file Tests of the 3D print kit.
 */
import { test } from 'node:test';
import { addFailure, assert, assertArrayEqual, assertClose, assertEqual } from './assertions.mjs';
import { DEFAULT_FILTERS, loadCatalogue } from './support.mjs';
import { computeConnectionPairs } from '../src/features/connections/connectionPairs.js';
import { applyFilters } from '../src/features/filters/pipeline/index.js';
import { loadStellarClassData } from '../src/features/filters/logic/stellarClassData.js';
import { CSG } from '../src/vendor/csg.js';
import { buildPrintableSTLKitFiles } from '../src/features/export/stlKitExporter.js';
import { VECTOR_GLYPHS, getGlyphLineMetrics, layoutDigits } from '../src/features/export/stlTextGlyphs.js';
import { FEATURE_CANDIDATES, findFeatureDirection } from '../src/features/export/stlFeatureDirections.js';
import {
  buildFeatureBasis,
  orientStarForPrint,
  placeTrianglesOnBuildPlate,
  rotatePointIntoBasis
} from '../src/features/export/stlPrintOrientation.js';
import {
  FACET_BOX_HALF_DEPTH_FACTOR,
  FACET_BOX_HALF_EXTENT_FACTOR,
  FACET_DEPTH_FACTOR,
  getFacetBoxHalfDepth,
  getFacetBoxHalfExtent,
  getFacetDepth,
  getFacetDiameter,
  getFacetPlaneOffset,
  makePointOnFacet
} from '../src/features/export/stlFacetGeometry.js';
import {
  buildSegmentLabelBasis,
  computeTubeLabelLayout,
  getTubeFlatLayout,
  getTubeLabelMaxHeight,
  getTubeLabelMaxWidth
} from '../src/features/export/stlTubeLabelLayout.js';
import {
  vecAdd,
  vecCross,
  vecDistance,
  vecDot,
  vecLength,
  vecNormalise,
  vecScale,
  vecSub
} from '../src/features/export/stlVectorMath.js';
import {
  buildKitManifest,
  buildSystemRankMap,
  getSystemName,
  sanitizeSTLFilename
} from '../src/features/export/stlKitMetadata.js';
import {
  buildPrintableConnectionPlan,
  buildPrintableSystemInfo,
  MIN_PRINTABLE_TUBE_LENGTH
} from '../src/features/export/stlKitPlanning.js';
import { validateBinarySTL } from '../src/features/export/stlValidation.js';
import {
  HOLE_CLUSTER_CLEARANCE,
  HOLE_RADIUS,
  HOLE_TOLERANCE,
  TUBE_INSERTION_DEPTH,
  Y_JUNCTION_OUTSIDE,
  buildEndpointMap,
  buildForcedMergeMap,
  buildSystemSocketPlan,
  buildSystemSocketPlans,
  buildTubeComponents,
  clusterHoleEndpoints,
  getClusterMergedDirection,
  getForcedMergeSignature,
  mergeConnectionGroups,
  toWorldPoint
} from '../src/features/export/stlSocketPlanning.js';
import {
  createSTLKitWorkerPayload,
  getSTLKitTransferableBuffers,
  serializeConnectionsForWorker,
  serializeStarForWorker,
  serializeStarsForWorker
} from '../src/features/export/stlKitWorkerPayload.js';

const printableStar = {
  starId: 'sol',
  Common_name_of_the_star: 'Sol',
  Common_name_of_the_star_system: 'Sol',
  Stellar_class: 'G2V',
  distance: 0,
  truePosition: { x: 0, y: 0, z: 0 }
};

test('builds a printable kit and can be cancelled', async () => {
  const stlBuildProgress = [];
  const kit = await buildPrintableSTLKitFiles([printableStar], [], {
    allStars: [printableStar],
    onBuildProgress(update) {
      stlBuildProgress.push(update);
    }
  });
  assert(kit, 'STL kit builder should return a result for printable stars');
  assert(stlBuildProgress.some(update => update.label === 'Preparing printable systems'), 'STL kit builder should report system-preparation progress');
  assert(stlBuildProgress.some(update => update.progress >= 0.98), 'STL kit builder should report near-complete build progress');
  assertEqual(kit.summary.starCount, 1, 'STL kit star count');
  assertEqual(kit.summary.tubeCount, 0, 'STL kit tube count');
  assert(kit.files.some(file => file.path === 'README.txt' && file.text.includes('Astrography 3D Print Kit')), 'STL kit should include README metadata');
  const stlFile = kit.files.find(file => file.path === 'stars/1_Sol.stl');
  assert(stlFile?.buffer instanceof ArrayBuffer, 'STL kit should include a star STL ArrayBuffer');
  assert(stlFile?.buffer?.byteLength > 84, 'STL star buffer should contain binary STL data');
  const stlSummary = validateBinarySTL(stlFile.buffer);
  assert(stlSummary.triangleCount > 0, 'STL validation should report triangles for generated star mesh');
  assert(stlSummary.nonZeroAreaTriangles > 0, 'STL validation should report non-degenerate triangles');
  const stlAbortController = new AbortController();
  stlAbortController.abort();
  try {
    await buildPrintableSTLKitFiles([printableStar], [], {
      allStars: [printableStar],
      signal: stlAbortController.signal
    });
    addFailure('STL kit builder should reject an already-aborted export signal');
  } catch (error) {
    assertEqual(error.name, 'AbortError', 'STL kit builder aborted-signal error');
  }
  try {
    validateBinarySTL(new ArrayBuffer(84));
    addFailure('STL validation should reject empty triangle buffers by default');
  } catch (error) {
    assert(error.message.includes('mesh contains no triangles'), 'STL validation empty-buffer error');
  }
});

test('plans systems, connections and file names', () => {
  assertEqual(sanitizeSTLFilename('Alpha / Beta:*?'), 'Alpha_Beta', 'STL filename sanitizer');
  assertEqual(
    getSystemName({
      Common_name_of_the_star_system: 'Alpha System',
      Common_name_of_the_star: 'Alpha',
      starId: 'alpha'
    }),
    'Alpha System',
    'STL system-name preference'
  );
  const rankMap = buildSystemRankMap([
    {
      starId: 'far',
      Common_name_of_the_star_system: 'Far',
      Stellar_class: 'G2V',
      absoluteMagnitude: 5,
      distance: 10
    },
    {
      starId: 'near',
      Common_name_of_the_star_system: 'Near',
      Stellar_class: 'G2V',
      absoluteMagnitude: 5,
      distance: 2
    }
  ]);
  assertEqual(rankMap.get('Near'), 1, 'STL system rank map should rank nearer systems first');
  assertEqual(rankMap.get('Far'), 2, 'STL system rank map should retain farther systems');
  const planStars = [
    {
      starId: 'pa',
      Common_name_of_the_star_system: 'Plan A',
      Stellar_class: 'G2V',
      distance: 1,
      truePosition: { x: 0, y: 0, z: 0 }
    },
    {
      starId: 'pb',
      Common_name_of_the_star_system: 'Plan B',
      Stellar_class: 'G2V',
      distance: 20,
      truePosition: { x: 20, y: 0, z: 0 }
    }
  ];
  const { systemInfo: plannedSystems } = buildPrintableSystemInfo(
    planStars,
    buildSystemRankMap(planStars),
    { mmPerLy: 5 }
  );
  assertEqual(plannedSystems.size, 2, 'STL planning should build printable system metadata');
  const connectionPlan = buildPrintableConnectionPlan([
    { starA: planStars[0], starB: planStars[1] },
    { starA: planStars[1], starB: planStars[0] },
    { starA: planStars[0], starB: { Common_name_of_the_star_system: 'Missing', starId: 'missing' } }
  ], plannedSystems);
  assertEqual(connectionPlan.candidateConnections.length, 1, 'STL planning should deduplicate printable connections');
  assertEqual(connectionPlan.skippedConnections.length, 1, 'STL planning should report unexported connection endpoints');
  assertArrayEqual(connectionPlan.candidateConnections[0].dirA, [1, 0, 0], 'STL planning should orient connection direction');
  const forcedShortPlan = buildPrintableConnectionPlan([
    { starA: planStars[0], starB: planStars[1] }
  ], plannedSystems, { minTubeLength: 500 });
  assertEqual(forcedShortPlan.candidateConnections.length, 0, 'STL planning should skip connections shorter than the printable threshold');
  assert(forcedShortPlan.skippedConnections[0].reason.includes('500'), 'STL planning skip reason should include tube threshold');
  assert(MIN_PRINTABLE_TUBE_LENGTH > 0, 'STL printable tube length threshold should be positive');
  const manifest = buildKitManifest({
    sourceStarCount: 2,
    inputConnectionCount: 1,
    exportedSystemCount: 2,
    printableConnectionCount: 0,
    starFileCount: 2,
    tubeFileCount: 0,
    skippedConnections: [{ sysA: 'A', sysB: 'B', reason: 'too short' }]
  });
  assert(manifest.includes('Scale: 1 LY = 5 mm'), 'STL kit manifest should include shared scale');
  assert(manifest.includes('Tube diameter: 4 mm'), 'STL kit manifest should include shared tube diameter');
  assert(manifest.includes('- A -> B: too short'), 'STL kit manifest should include skipped connection details');
});

test('lays out the labels on tubes', () => {
  const tubeFlatLayout = getTubeFlatLayout(10);
  assertEqual(tubeFlatLayout.flatLength, 7.6, 'STL tube flat layout should reserve rounded end margins');
  assertEqual(tubeFlatLayout.flatWidth, 3.6, 'STL tube flat layout should use capped flat width');
  assert(
    Math.abs(tubeFlatLayout.surfaceZ - 0.8717797887081347) < 1e-9,
    'STL tube flat layout should compute the flat crown surface height'
  );
  assert(Math.abs(getTubeLabelMaxWidth(tubeFlatLayout) - 6.46) < 1e-9, 'STL tube label max width');
  assert(Math.abs(getTubeLabelMaxHeight(tubeFlatLayout) - 2.808) < 1e-9, 'STL tube label max height');
  assertArrayEqual(
    computeTubeLabelLayout('12', tubeFlatLayout).lines,
    ['12'],
    'STL tube label layout should keep short labels on one line'
  );
  const segmentBasis = buildSegmentLabelBasis([0, 0, 4], [0, 0, 1]);
  assertArrayEqual(segmentBasis.axisX, [0, 0, 1], 'STL segment label basis axisX');
  assertArrayEqual(segmentBasis.axisY, [1, 0, 0], 'STL segment label basis fallback axisY');
  assertArrayEqual(segmentBasis.axisZ, [0, 1, 0], 'STL segment label basis fallback axisZ');
});

test('turns stars so that they can be printed', () => {
  const featureBasis = buildFeatureBasis([0, 0, 1]);
  assertArrayEqual(featureBasis.right, [1, 0, 0], 'STL print feature basis right axis');
  assertArrayEqual(featureBasis.up, [0, 1, 0], 'STL print feature basis up axis');
  assertArrayEqual(featureBasis.forward, [0, 0, 1], 'STL print feature basis forward axis');
  const verticalFeatureBasis = buildFeatureBasis([0, 1, 0]);
  assertArrayEqual(verticalFeatureBasis.right, [0, 0, 1], 'STL print feature basis vertical fallback right axis');
  assertArrayEqual(verticalFeatureBasis.up, [1, 0, 0], 'STL print feature basis vertical fallback up axis');
  assertArrayEqual(
    rotatePointIntoBasis([1, 2, 3], featureBasis),
    [1, 2, 3],
    'STL print orientation should project points into the feature basis'
  );
  const floatingTriangles = [{ a: [0, 0, -2], b: [1, 0, 3], c: [0, 1, 1] }];
  const placedTriangles = placeTrianglesOnBuildPlate(floatingTriangles);
  assertArrayEqual(placedTriangles[0].a, [0, 0, 0], 'STL build-plate placement should lift the minimum z');
  assertArrayEqual(placedTriangles[0].b, [1, 0, 5], 'STL build-plate placement should preserve triangle shape');
  assertArrayEqual(floatingTriangles[0].a, [0, 0, -2], 'STL build-plate placement should not mutate source triangles');
  const printedTriangles = orientStarForPrint(floatingTriangles, [0, 0, 1]);
  assertEqual(printedTriangles.length, 1, 'STL print orientation should preserve triangle count');
  assertArrayEqual(printedTriangles[0].a, [0, 0, 0], 'STL print orientation should place the model on the build plate');
});

test('places the flat facet of a star', () => {
  assertEqual(FACET_DEPTH_FACTOR, 0.3, 'STL facet depth factor');
  assertEqual(FACET_BOX_HALF_DEPTH_FACTOR, 1.5, 'STL facet trim box depth factor');
  assertEqual(FACET_BOX_HALF_EXTENT_FACTOR, 2.2, 'STL facet trim box extent factor');
  assertEqual(getFacetDepth(10), 3, 'STL facet depth');
  assertEqual(getFacetPlaneOffset(10), 7, 'STL facet plane offset');
  assert(Math.abs(getFacetDiameter(10) - 14.2828568570857) < 1e-12, 'STL facet diameter');
  assertEqual(getFacetBoxHalfDepth(10), 15, 'STL facet trim box half depth');
  assertEqual(getFacetBoxHalfExtent(10), 22, 'STL facet trim box half extent');
  assertArrayEqual(
    makePointOnFacet([1, 0, 0], [0, 1, 0], [0, 0, 1], 2, 3, 4),
    [2, 3, 4],
    'STL facet point transform in canonical basis'
  );
  assertArrayEqual(
    makePointOnFacet([0, 0, 1], [0, 1, 0], [1, 0, 0], 2, 3, 4),
    [4, 3, 2],
    'STL facet point transform in rotated basis'
  );
});

test('plans the sockets of the tubes', () => {
  assertEqual(HOLE_TOLERANCE, 0.15, 'STL socket hole tolerance');
  assertEqual(HOLE_RADIUS, 2.15, 'STL socket hole radius');
  assertEqual(TUBE_INSERTION_DEPTH, 4, 'STL socket tube insertion depth');
  assertEqual(HOLE_CLUSTER_CLEARANCE, 0.4, 'STL socket cluster clearance');
  assertEqual(Y_JUNCTION_OUTSIDE, 4.5, 'STL socket external junction distance');
  const socketClusters = clusterHoleEndpoints([
    { connectionId: 1, dir: [1, 0, 0] },
    { connectionId: 2, dir: [0.98, 0.2, 0] },
    { connectionId: 3, dir: [-1, 0, 0] }
  ], 10);
  assertArrayEqual(
    socketClusters.map(cluster => cluster.length).sort((a, b) => a - b),
    [1, 2],
    'STL socket clustering should group physically overlapping holes'
  );
  const mergedDirection = getClusterMergedDirection([{ dir: [1, 0, 0] }, { dir: [0, 1, 0] }]);
  assert(Math.abs(mergedDirection[0] - Math.SQRT1_2) < 1e-12, 'STL socket merged direction x');
  assert(Math.abs(mergedDirection[1] - Math.SQRT1_2) < 1e-12, 'STL socket merged direction y');
  assertArrayEqual(getClusterMergedDirection([{ dir: [1, 0, 0] }, { dir: [-1, 0, 0] }]), [1, 0, 0], 'STL socket opposing merge fallback');
  const endpointMap = buildEndpointMap([{ id: 7, sysA: 'A', sysB: 'B', dirA: [1, 0, 0], dirB: [-1, 0, 0] }]);
  assertEqual(endpointMap.get('A')[0].otherSystem, 'B', 'STL socket endpoint map should include opposite system');
  const forcedSocketPlan = buildSystemSocketPlan('A / B', [
    { connectionId: 11, dir: [1, 0, 0] },
    { connectionId: 12, dir: [0, 1, 0] }
  ], 10, [[11, 12]]);
  assertEqual(forcedSocketPlan.clusters.length, 1, 'STL forced socket merge cluster count');
  assertEqual(forcedSocketPlan.clusters[0].merged, true, 'STL forced socket merge flag');
  assertEqual(forcedSocketPlan.connectionClusters.get(11), forcedSocketPlan.connectionClusters.get(12), 'STL forced socket merge connection map');
  assertEqual(forcedSocketPlan.holeCutters[0].innerDist, 6, 'STL socket hole cutter inner distance');
  assertEqual(forcedSocketPlan.holeCutters[0].outerDist, 11, 'STL socket hole cutter outer distance');
  assert(forcedSocketPlan.clusters[0].id.startsWith('A_B__'), 'STL socket cluster ids should be filename-safe');
  const socketSystemInfo = new Map([
    ['A', { radius: 10, rank: 1, posMM: { x: 0, y: 0, z: 0 } }],
    ['B', { radius: 10, rank: 2, posMM: { x: 20, y: 0, z: 0 } }]
  ]);
  const socketConnections = [{ id: 7, sysA: 'A', sysB: 'B', dirA: [1, 0, 0], dirB: [-1, 0, 0] }];
  const socketPlans = buildSystemSocketPlans(socketSystemInfo, socketConnections);
  const socketComponents = buildTubeComponents(socketSystemInfo, socketPlans, socketConnections);
  assertEqual(socketComponents.length, 1, 'STL socket component count');
  assertEqual(socketComponents[0].edges.length, 1, 'STL socket component edge count');
  assertArrayEqual(socketComponents[0].edges[0].pointA, [6, 0, 0], 'STL socket component world point A');
  assertArrayEqual(socketComponents[0].edges[0].pointB, [14, 0, 0], 'STL socket component world point B');
  assertArrayEqual(toWorldPoint(socketSystemInfo.get('B'), [-1, 2, 3]), [19, 2, 3], 'STL socket local-to-world point');
  assertArrayEqual(mergeConnectionGroups([[3, 2], [2, 1], [8], null]), [[1, 2, 3]], 'STL socket forced merge group union');
  const forcedMergeMap = buildForcedMergeMap([{
    clusters: [
      { systemName: 'A', connectionIds: [1] },
      { systemName: 'A', connectionIds: [2] },
      { systemName: 'B', connectionIds: [3] }
    ]
  }]);
  assertArrayEqual(forcedMergeMap.get('A'), [[1, 2]], 'STL socket forced merge map');
  assertEqual(
    getForcedMergeSignature(new Map([['B', [[2, 3]]], ['A', [[1, 2]]]])),
    '[["A",[[1,2]]],["B",[[2,3]]]]',
    'STL socket forced merge signature should be sorted'
  );
});

test('calculates with vectors', () => {
  assertArrayEqual(vecNormalise(3, 0, 4), [0.6, 0, 0.8], 'STL vector normalisation');
  assertEqual(vecDot([1, 2, 3], [4, -5, 6]), 12, 'STL vector dot product');
  assertArrayEqual(vecCross([1, 0, 0], [0, 1, 0]), [0, 0, 1], 'STL vector cross product');
  assertArrayEqual(vecAdd([1, 2, 3], [4, 5, 6]), [5, 7, 9], 'STL vector addition');
  assertArrayEqual(vecSub([4, 5, 6], [1, 2, 3]), [3, 3, 3], 'STL vector subtraction');
  assertArrayEqual(vecScale([1, -2, 3], 2), [2, -4, 6], 'STL vector scaling');
  assertEqual(vecLength([2, 3, 6]), 7, 'STL vector length');
  assertEqual(vecDistance([1, 2, 3], [4, 6, 3]), 5, 'STL vector distance');
});

test('passes data to the background worker', () => {
  const workerStar = {
    starId: 'worker-a',
    Common_name_of_the_star: 'Worker A',
    Common_name_of_the_star_system: 'Worker System A',
    Stellar_class: 'K2V',
    absoluteMagnitude: 6,
    distance: 3,
    truePosition: { x: '1.5', y: null, z: -2 }
  };
  const serializedStar = serializeStarForWorker(workerStar);
  assertArrayEqual(
    serializedStar.truePosition,
    { x: 1.5, y: 0, z: -2 },
    'STL worker star serialization should clone vector-like positions'
  );
  assertArrayEqual(
    serializeStarsForWorker([workerStar, null]).map(star => star.starId),
    ['worker-a'],
    'STL worker star serialization should skip empty stars'
  );
  assertArrayEqual(
    serializeConnectionsForWorker([{ starA: workerStar, starB: printableStar }, null]).map(connection => [
      connection.starA?.starId ?? null,
      connection.starB?.starId ?? null
    ]),
    [['worker-a', 'sol'], [null, null]],
    'STL worker connection serialization should keep malformed entries non-throwing'
  );
  const workerPayload = createSTLKitWorkerPayload([workerStar], [], {});
  assertEqual(workerPayload.stars[0].starId, 'worker-a', 'STL worker payload stars');
  assertEqual(workerPayload.options.allStars[0].starId, 'worker-a', 'STL worker payload allStars fallback');
  const unsafeWorkerPayload = createSTLKitWorkerPayload([workerStar], [], {
    allStars: [workerStar],
    onProgress() {},
    signal: new AbortController().signal
  });
  assert(!('onProgress' in unsafeWorkerPayload.options), 'STL worker payload should strip progress callbacks');
  assert(!('signal' in unsafeWorkerPayload.options), 'STL worker payload should strip abort signals');
  const transferable = new ArrayBuffer(8);
  const transferableBuffers = getSTLKitTransferableBuffers({ files: [{ buffer: transferable }, { text: 'README' }, { buffer: 'not-a-buffer' }] });
  assertEqual(transferableBuffers.length, 1, 'STL worker transferable buffer count');
  assert(transferableBuffers[0] === transferable, 'STL worker transferable buffer identity');
});

test('draws digits and finds a free side for them', () => {
  assert(Array.isArray(VECTOR_GLYPHS['0']) && VECTOR_GLYPHS['0'].length > 0, 'STL text glyphs should include digit outlines');
  assertArrayEqual(layoutDigits('12'), ['12'], 'STL digit layout should keep two digits on one line');
  assertArrayEqual(layoutDigits('1234'), ['12', '34'], 'STL digit layout should split four digits over two lines');
  assertArrayEqual(layoutDigits('12345'), ['12', '34', '5'], 'STL digit layout should split five digits over three lines');
  assertArrayEqual(
    getGlyphLineMetrics(['12', '34']),
    { maxWidthUnits: 2.22, totalHeightUnits: 2.3 },
    'STL glyph line metrics'
  );
  assertEqual(FEATURE_CANDIDATES.length, 26, 'STL feature direction candidate count');
  assertArrayEqual(findFeatureDirection([]), [0, 1, 0], 'STL feature direction fallback');
  const chosenFeatureDirection = findFeatureDirection([[1, 0, 0], [-1, 0, 0]]);
  assert(
    Math.abs(chosenFeatureDirection[0]) < 0.75,
    'STL feature direction should avoid occupied opposing X tube directions'
  );
});

/** Volume of a closed mesh. A mirrored or open one gives a wrong or negative value. */
function getVolume(triangles) {
  return triangles.reduce((sum, { a, b, c }) => sum + (
    a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0])
  ) / 6, 0);
}

function readTriangles(buffer) {
  const view = new DataView(buffer);
  const readPoint = offset => [0, 4, 8].map(shift => view.getFloat32(offset + shift, true));
  return Array.from({ length: view.getUint32(80, true) }, (_, index) => {
    const offset = 84 + index * 50;
    return { a: readPoint(offset + 12), b: readPoint(offset + 24), c: readPoint(offset + 36) };
  });
}

test('solids can be joined and cut', () => {
  const createBox = ([x, y, z], size) => {
    const corner = (i, j, k) => [x + i * size, y + j * size, z + k * size];
    const faces = [
      [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]], [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
      [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]], [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
      [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]], [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]]
    ].map(face => face.map(point => corner(...point)));
    return CSG.fromTriangles(faces.flatMap(([a, b, c, d]) => [{ a, b, c }, { a, b: c, c: d }]));
  };
  const box = createBox([0, 0, 0], 2);
  const check = (solid, volume, message) => assertClose(getVolume(solid.toTriangles()), volume, 1e-9, message);
  check(box, 8, 'A box');
  check(box.union(createBox([1, 1, 1], 2)), 15, 'Overlapping boxes');
  check(box.union(createBox([5, 0, 0], 2)), 16, 'Boxes apart from each other');
  check(box.union(createBox([2, 0, 0], 2)), 16, 'Boxes side by side');
  check(box.union(box), 8, 'The same box twice');
  check(box.subtract(createBox([1, 1, 1], 2)), 7, 'A corner cut off');
  check(box.subtract(createBox([0.5, 0.5, 0.5], 1)), 7, 'A hollow box');
  check(box.subtract(createBox([5, 0, 0], 2)), 8, 'Nothing to cut');
  check(box.subtract(createBox([-1, -1, -1], 4)), 0, 'Nothing left');
});

test('connections that meet in one hole become a branched tube', async () => {
  const stars = loadCatalogue();
  await loadStellarClassData();
  const { stars: shown } = applyFilters(stars, { ...DEFAULT_FILTERS, maxDistance: 10 });
  const { files } = await buildPrintableSTLKitFiles(shown, computeConnectionPairs(shown, 7), { allStars: stars });
  const tubes = files.filter(({ path }) => path.startsWith('tubes/'));
  assert(tubes.some(({ path }) => path.split('-').length > 2), 'There is a tube between more than two stars');
  files.filter(({ buffer }) => buffer).forEach(({ path, buffer }) => {
    validateBinarySTL(buffer);
    const triangles = readTriangles(buffer);
    assert(getVolume(triangles) > 10, `${path} is a solid body`);
    // On the build plate: nothing below, and something on it.
    assertClose(Math.min(...triangles.flatMap(({ a, b, c }) => [a[2], b[2], c[2]])), 0, 1e-3, `${path} stands on the plate`);
  });
});
