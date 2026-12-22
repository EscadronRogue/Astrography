/**
 * @file Tests of the helpers around the browser: storage, downloads, canvases, colors.
 */
import { test } from 'node:test';
import { addFailure, assert, assertArrayEqual, assertEqual } from './assertions.mjs';
import { configureRendererForCanvas, getCanvasDisplaySize, getClampedDevicePixelRatio } from '../src/shared/canvasSizing.js';
import {
  clamp01,
  hexToRgb255,
  hexToRgbaString,
  hexToUnitRgb,
  interpolateHexColor,
  normalizeHexColor,
  rgbToHex,
  writeUnitRgb
} from '../src/shared/colorParsing.js';
import { endPerformanceMeasure, getStoredPerformanceMeasures, startPerformanceMeasure } from '../src/shared/performanceMetrics.js';
import { cancelScheduledAnimationFrame, scheduleAfterPaint, scheduleAnimationFrame } from '../src/shared/renderScheduler.js';
import { readStorageItem, removeStorageItem, writeStorageItem } from '../src/shared/storageUtils.js';
import { addWebGLContextLossHandlers, assertWebGLAvailable, isWebGLAvailable } from '../src/shared/webglSupport.js';
import { downloadBlob, removeElement } from '../src/features/export/downloadUtils.js';

test('a missing WebGL support is reported', () => {
  const fakeWebGlContext = {
    getExtension: name => (name === 'WEBGL_lose_context' ? { loseContext: () => {} } : null)
  };
  assert(isWebGLAvailable({
    createElement: () => ({
      getContext: kind => (kind === 'webgl2' ? fakeWebGlContext : null)
    })
  }), 'WebGL support helper should detect available WebGL contexts');
  try {
    assertWebGLAvailable({ createElement: () => ({ getContext: () => null }) });
    addFailure('WebGL support helper should throw when no WebGL context is available');
  } catch (error) {
    assert(error.message.includes('WebGL') && error.message.includes('hardware acceleration'), 'WebGL unavailable error should be actionable');
  }
  const webglEvents = [];
  const fakeWebGlCanvas = {
    addEventListener: (type, handler) => webglEvents.push(['add', type, handler]),
    removeEventListener: (type, handler) => webglEvents.push(['remove', type, handler])
  };
  const disposeWebGlHandlers = addWebGLContextLossHandlers(fakeWebGlCanvas, {});
  disposeWebGlHandlers();
  assertArrayEqual(
    webglEvents.map(([action, type]) => [action, type]),
    [
      ['add', 'webglcontextlost'],
      ['add', 'webglcontextrestored'],
      ['remove', 'webglcontextlost'],
      ['remove', 'webglcontextrestored']
    ],
    'WebGL context loss helper should register and clean up both listeners'
  );
});

test('settings survive a browser without storage', () => {
  const memoryStorage = new Map();
  const fakeStorage = {
    getItem: key => memoryStorage.get(key) ?? null,
    setItem: (key, value) => memoryStorage.set(key, String(value)),
    removeItem: key => memoryStorage.delete(key)
  };
  assertEqual(writeStorageItem('preset', 'value', { storage: fakeStorage }), true, 'Storage helper write success');
  assertEqual(readStorageItem('preset', { storage: fakeStorage }), 'value', 'Storage helper read success');
  assertEqual(removeStorageItem('preset', { storage: fakeStorage }), true, 'Storage helper remove success');
  assertEqual(readStorageItem('preset', { storage: fakeStorage, fallback: 'missing' }), 'missing', 'Storage helper missing fallback');
  assertEqual(readStorageItem('preset', { storage: null, fallback: 'unavailable' }), 'unavailable', 'Storage helper unavailable fallback');
  const storageErrors = [];
  const throwingStorage = {
    getItem: () => { throw new Error('read denied'); },
    setItem: () => { throw new Error('write denied'); },
    removeItem: () => { throw new Error('remove denied'); }
  };
  assertEqual(
    readStorageItem('preset', { storage: throwingStorage, fallback: 'blocked', onError: error => storageErrors.push(error.message) }),
    'blocked',
    'Storage helper throwing read fallback'
  );
  assertEqual(
    writeStorageItem('preset', 'value', { storage: throwingStorage, onError: error => storageErrors.push(error.message) }),
    false,
    'Storage helper throwing write false'
  );
  assertEqual(
    removeStorageItem('preset', { storage: throwingStorage, onError: error => storageErrors.push(error.message) }),
    false,
    'Storage helper throwing remove false'
  );
  assertArrayEqual(storageErrors, ['read denied', 'write denied', 'remove denied'], 'Storage helper should report storage errors');
});

test('canvases never have a size of zero', () => {
  assertArrayEqual(
    getCanvasDisplaySize({ clientWidth: 0, clientHeight: 0, width: 0, height: 0 }),
    { width: 1, height: 1 },
    'Canvas sizing should never return zero dimensions'
  );
  assertArrayEqual(
    getCanvasDisplaySize({
      clientWidth: 0,
      clientHeight: 0,
      width: 300,
      height: 150,
      getBoundingClientRect: () => ({ width: 123.4, height: 56.6 })
    }),
    { width: 123, height: 57 },
    'Canvas sizing should prefer rendered bounds when client dimensions are unavailable'
  );
  const originalWindowForSizing = globalThis.window;
  try {
    globalThis.window = { devicePixelRatio: 5 };
    assertEqual(getClampedDevicePixelRatio(), 2, 'Canvas sizing should clamp high device pixel ratios');
  } finally {
    globalThis.window = originalWindowForSizing;
  }
  const rendererCalls = [];
  configureRendererForCanvas({
    setPixelRatio: ratio => rendererCalls.push(['ratio', ratio]),
    setSize: (width, height, updateStyle) => rendererCalls.push(['size', width, height, updateStyle])
  }, { clientWidth: 0, clientHeight: 0, width: 64, height: 32 }, { maxPixelRatio: 1.5 });
  assertArrayEqual(
    rendererCalls,
    [['ratio', 1], ['size', 64, 32, false]],
    'Canvas renderer configuration should set safe pixel ratio and size without mutating CSS size'
  );
});

test('drawing is scheduled with the browser', async () => {
  let frameStamp = null;
  const frameResult = scheduleAnimationFrame(stamp => {
    frameStamp = stamp;
  }, {
    requestAnimationFrame: callback => {
      callback(123);
      return 17;
    }
  });
  assertEqual(frameResult, 17, 'Render scheduler should return native animation-frame handles');
  assertEqual(frameStamp, 123, 'Render scheduler should use native animation-frame timestamps');

  const fallbackFrameCalls = [];
  const fallbackFrameResult = scheduleAnimationFrame(() => {
    fallbackFrameCalls.push('frame');
  }, {
    setTimeout: (callback, delay) => {
      fallbackFrameCalls.push(delay);
      callback();
      return 23;
    }
  });
  assertEqual(fallbackFrameResult, 23, 'Render scheduler should return fallback timeout handles');
  assertArrayEqual(fallbackFrameCalls, [16, 'frame'], 'Render scheduler should fall back to a 16ms timeout');

  const nativeCancelCalls = [];
  cancelScheduledAnimationFrame(44, {
    cancelAnimationFrame: handle => nativeCancelCalls.push(handle)
  });
  assertArrayEqual(nativeCancelCalls, [44], 'Render scheduler should use native animation-frame cancellation');

  const fallbackCancelCalls = [];
  cancelScheduledAnimationFrame(55, {
    clearTimeout: handle => fallbackCancelCalls.push(handle)
  });
  assertArrayEqual(fallbackCancelCalls, [55], 'Render scheduler should fall back to timeout cancellation');

  const afterPaintCalls = [];
  await new Promise(resolve => {
    scheduleAfterPaint(() => {
      afterPaintCalls.push('paint');
      resolve();
    }, {
      requestAnimationFrame: callback => {
        afterPaintCalls.push('raf');
        callback(456);
        return 31;
      },
      setTimeout: (callback, delay) => {
        afterPaintCalls.push(delay);
        callback();
        return 32;
      }
    });
  });
  assertArrayEqual(afterPaintCalls, ['raf', 0, 'paint'], 'After-paint scheduling should yield through RAF then timeout');
});

test('durations are recorded', () => {
  const perfMeasureCount = getStoredPerformanceMeasures().length;
  const perfToken = startPerformanceMeasure('verify.performance', { phase: 'start' });
  const perfEntry = endPerformanceMeasure(perfToken, { phase: 'end' });
  assertEqual(perfEntry.name, 'verify.performance', 'Performance helper should preserve measure name');
  assert(perfEntry.durationMs >= 0, 'Performance helper should record non-negative durations');
  assertEqual(
    getStoredPerformanceMeasures().length,
    perfMeasureCount + 1,
    'Performance helper should store completed measures'
  );
});

test('downloads clean up after themselves', () => {
  const removedViaParent = [];
  const removable = { parentNode: { removeChild: element => removedViaParent.push(element) } };
  removeElement(removable);
  assert(removedViaParent[0] === removable, 'Download helper should remove elements without HTMLElement.remove');
  const downloadLog = [];
  let lastLink = null;
  const fakeDocument = {
    body: {
      appendChild: link => {
        link.parentNode = fakeDocument.body;
        downloadLog.push(['append', link.download]);
      },
      removeChild: link => downloadLog.push(['remove', link.download])
    },
    createElement: tagName => {
      const link = {
        tagName,
        style: {},
        click: () => downloadLog.push(['click', link.href])
      };
      lastLink = link;
      return link;
    }
  };
  const fakeUrlApi = {
    createObjectURL: blob => {
      downloadLog.push(['create', blob.size]);
      return 'blob:download-test';
    },
    revokeObjectURL: url => downloadLog.push(['revoke', url])
  };
  downloadBlob(new Blob(['x'], { type: 'text/plain' }), 'test.txt', {
    URLApi: fakeUrlApi,
    documentRef: fakeDocument,
    setTimeoutFn: callback => callback()
  });
  assertEqual(lastLink.download, 'test.txt', 'Download helper should set filename on the link');
  assertArrayEqual(
    downloadLog,
    [
      ['create', 1],
      ['append', 'test.txt'],
      ['click', 'blob:download-test'],
      ['remove', 'test.txt'],
      ['revoke', 'blob:download-test']
    ],
    'Download helper should append, click, remove, and revoke via injectable browser APIs'
  );
});

test('colors are parsed and mixed', () => {
  assertEqual(clamp01(-1), 0, 'UV alpha clamp lower bound');
  assertEqual(clamp01(2), 1, 'UV alpha clamp upper bound');
  assertEqual(clamp01('not-a-number'), 0, 'UV alpha clamp invalid input');
  assertEqual(clamp01(Number.NaN), 0, 'Shared color alpha clamp invalid input');
  assertEqual(hexToRgbaString('#336699', 0.5), 'rgba(51, 102, 153, 0.5)', 'UV hex color conversion');
  assertEqual(hexToRgbaString('not-a-color', 2), 'rgba(255, 255, 255, 1)', 'UV invalid color fallback');
  assertEqual(hexToRgbaString('not-a-color', Number.NaN), 'rgba(255, 255, 255, 0)', 'UV invalid alpha fallback');
  assertEqual(normalizeHexColor('#abc'), '#aabbcc', 'Shared color parsing should expand short hex');
  assertEqual(normalizeHexColor(0x123abc), '#123abc', 'Shared color parsing should normalize numeric colors');
  assertEqual(normalizeHexColor('not-a-color', '#010203'), '#010203', 'Shared color parsing should use fallback colors');
  assertArrayEqual(hexToRgb255('#336699'), { r: 51, g: 102, b: 153 }, 'Shared color parsing 8-bit RGB');
  assertArrayEqual(hexToUnitRgb('#804020'), {
    r: 128 / 255,
    g: 64 / 255,
    b: 32 / 255
  }, 'Shared color parsing unit RGB');
  assertArrayEqual(hexToRgb255('bad-color'), { r: 255, g: 255, b: 255 }, 'Shared color parsing should use invalid color fallback');
  assertEqual(rgbToHex(300, -5, 15.4), '#ff000f', 'Shared color parsing should clamp RGB-to-hex channels');
  assertEqual(interpolateHexColor('bad-color', '#000000', 0.5), '#808080', 'Shared color parsing should interpolate invalid colors from fallback white');
  assertEqual(interpolateHexColor('#000000', '#ffffff', 2), '#ffffff', 'Shared color parsing should clamp interpolation factors above 1');
  assertEqual(interpolateHexColor('#000000', '#ffffff', -1), '#000000', 'Shared color parsing should clamp interpolation factors below 0');
  assertEqual(hexToRgbaString('bad-color', 0.25), 'rgba(255, 255, 255, 0.25)', 'Shared color parsing RGBA should use invalid color fallback');
  assertEqual(hexToRgbaString('bad-color', Number.NaN), 'rgba(255, 255, 255, 0)', 'Shared color parsing RGBA should clamp invalid alpha');
  const colorBuffer = [0, 0, 0, 0, 0, 0];
  writeUnitRgb(colorBuffer, 3, 'bad-color', '#0f0');
  assertArrayEqual(colorBuffer, [0, 0, 0, 0, 1, 0], 'Shared color parsing should write fallback unit RGB into render buffers');
});
