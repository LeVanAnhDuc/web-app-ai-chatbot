import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';

/**
 * Which layers a folder of src/ may not import (ADR-0016):
 * app -> views -> layouts, components -> contexts, hooks -> requests -> libs, constants
 */
const FORBIDDEN = {
  views: ['app', 'views'],
  layouts: ['app', 'views'],
  components: ['app', 'views', 'layouts'],
  contexts: ['app', 'views', 'layouts', 'components'],
  hooks: ['app', 'views', 'layouts', 'components', 'contexts'],
  requests: ['app', 'views', 'layouts', 'components', 'contexts', 'hooks'],
  libs: ['app', 'views', 'layouts', 'components', 'contexts', 'hooks', 'requests'],
  constants: ['app', 'views', 'layouts', 'components', 'contexts', 'hooks', 'requests', 'libs'],
};

/** The parts of a view, a layout or a shared component belong to that folder alone. */
const INTERNALS = {
  regex: '^@/(views|layouts|components)/[A-Z]\\w*/',
  caseSensitive: true, // components/ui is shadcn: one file per component
  message: 'Import the folder itself; move a part that others need to a shared folder.',
};

/** A test may reach into the parts of another folder, to render or reset them. */
const TESTS = ['src/**/*.test.{ts,tsx}'];

const layerRules = Object.entries(FORBIDDEN).map(([layer, above]) => ({
  files: [`src/${layer}/**/*.{ts,tsx}`],
  ignores: TESTS,
  rules: {
    'no-restricted-imports': [
      'error',
      {
        patterns: [
          {
            regex: `^@/(${above.join('|')})(/|$)`,
            message: `src/${layer} may not import from these layers (ADR-0016). Inside one folder use a relative path.`,
          },
          INTERNALS,
        ],
      },
    ],
  },
}));

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unused-vars': 'error',
      // `typeof import('...')` is how the tests type a partial mock.
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { disallowTypeAnnotations: false, fixStyle: 'inline-type-imports' },
      ],
    },
  },
  {
    files: ['src/app/**/*.{ts,tsx}'],
    ignores: TESTS,
    rules: { 'no-restricted-imports': ['error', { patterns: [INTERNALS] }] },
  },
  ...layerRules,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
  ]),
]);

export default eslintConfig;
