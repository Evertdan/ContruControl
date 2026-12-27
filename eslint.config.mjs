import boundaries from 'eslint-plugin-boundaries';
import coreWebVitals from 'eslint-config-next/core-web-vitals';
import typescript from 'eslint-config-next/typescript';

// Layers of docs/02-arquitectura.md. The first matching pattern wins.
const elements = [
  { type: 'route', pattern: 'app/api' },
  { type: 'screen', pattern: 'app' },
  { type: 'component', pattern: 'components' },
  { type: 'shared', pattern: 'core/shared' },
  { type: 'domain', pattern: 'core/*/domain', capture: ['module'] },
  { type: 'application', pattern: 'core/*/application', capture: ['module'] },
  { type: 'data', pattern: 'db' },
  { type: 'offline', pattern: 'lib/offline' },
  { type: 'server', pattern: 'lib/server' },
].map((element) => ({ ...element, partialMatch: false }));

const to = (...types) => types.map((type) => ({ element: { type } }));
const own = (type) => ({ element: { type, captured: { module: '{{ from.element.captured.module }}' } } });
const allow = (type, targets) => ({ from: { element: { type } }, allow: { to: targets } });
const clock = 'El dominio no lee el reloj: recibe la fecha como parámetro.';

const config = [
  { ignores: ['.next/', 'docs/', 'coverage/', 'playwright-report/', 'test-results/', 'next-env.d.ts'] },
  ...coreWebVitals,
  ...typescript,
  { rules: { '@typescript-eslint/no-unused-vars': ['error', { ignoreRestSiblings: true }] } },
  {
    files: ['**/*.{ts,tsx}'],
    ignores: ['**/*.test.{ts,tsx}', 'tests/**', '*.config.ts', 'instrumentation.ts', 'proxy.ts'],
    plugins: { boundaries },
    settings: {
      'boundaries/elements': elements,
      'import/resolver': { typescript: { alwaysTryTypes: true } },
    },
    rules: {
      'boundaries/no-unknown-files': 'error',
      'boundaries/dependencies': [
        'error',
        {
          default: 'disallow',
          policies: [
            allow('screen', to('screen', 'component', 'offline', 'domain', 'shared')),
            allow('component', to('component', 'offline', 'domain', 'shared')),
            allow('offline', to('offline', 'domain', 'shared')),
            allow('route', to('route', 'application', 'shared', 'server')),
            allow('application', [own('domain'), ...to('application', 'data', 'shared', 'server')]),
            allow('domain', [own('domain'), ...to('shared')]),
            allow('data', to('data', 'shared', 'server')),
            allow('server', to('server', 'shared')),
            allow('shared', to('shared')),
          ],
        },
      ],
    },
  },
  {
    files: ['core/*/application/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: { 'no-restricted-imports': ['error', { patterns: ['next', 'next/*', 'react', 'react/*'] }] },
  },
  {
    files: ['core/*/domain/**/*.ts', 'core/shared/**/*.ts'],
    ignores: ['**/*.test.ts'],
    rules: {
      'no-restricted-imports': ['error', { patterns: [{ regex: '^(?!\\.|@/core/)', message: 'El dominio no usa nada externo.' }] }],
      'no-restricted-globals': ['error', 'fetch', 'process', 'performance', 'globalThis', 'window', 'document', 'localStorage', 'indexedDB'],
      'no-restricted-syntax': [
        'error',
        { selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']", message: clock },
        { selector: "CallExpression[callee.name='Date']", message: clock },
        { selector: "NewExpression[callee.name='Date'][arguments.length=0]", message: clock },
      ],
    },
  },
];

export default config;
