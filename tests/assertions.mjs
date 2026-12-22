import assertStrict from 'node:assert/strict';

export function assert(condition, message) {
  assertStrict.ok(condition, message);
}

export function assertEqual(actual, expected, message) {
  assertStrict.equal(actual, expected, message);
}

export function assertArrayEqual(actual, expected, message) {
  assertStrict.equal(JSON.stringify(actual), JSON.stringify(expected), message);
}

export function assertClose(actual, expected, tolerance, message) {
  assertStrict.ok(Math.abs(actual - expected) <= tolerance, `${message}: expected ${expected}, got ${actual}`);
}

export function addFailure(message) {
  assertStrict.fail(message);
}
