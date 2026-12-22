import globals from 'globals';

export default [
  { ignores: ['vendor/**', 'artifacts/**'] },
  {
    languageOptions: { globals: { ...globals.browser, ...globals.worker } },
    linterOptions: { reportUnusedDisableDirectives: true },
    rules: {
      'no-const-assign': 'error',
      'no-constant-condition': ['error', { checkLoops: false }],
      'no-dupe-else-if': 'error',
      'no-dupe-keys': 'error',
      'no-empty': 'error',
      'no-fallthrough': 'error',
      'no-loss-of-precision': 'error',
      'no-self-assign': 'error',
      'no-undef': 'error',
      'no-unreachable': 'error',
      'no-unused-vars': 'error',
      'no-useless-escape': 'error',
      'prefer-const': 'error',
      'use-isnan': 'error',
      'valid-typeof': 'error'
    }
  },
  { files: ['scripts/**', 'tests/**'], languageOptions: { globals: globals.node } }
];
