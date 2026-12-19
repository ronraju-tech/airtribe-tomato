import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import path from 'node:path';

/**
 * Module boundaries (LLD 2): code in apps/backend/src/modules/<a> may import another module <b> only
 * through modules/<b>/<b>.public.ts.
 */
const boundaries = {
  rules: {
    'module-boundaries': {
      meta: { type: 'problem', messages: { facade: "Import module '{{target}}' through {{target}}.public.ts only" } },
      create(context) {
        const file = context.filename;
        const own = file.match(/modules\/([^/]+)\//)?.[1];
        if (!own) return {};
        return {
          ImportDeclaration(node) {
            const spec = node.source.value;
            if (!spec.startsWith('.')) return;
            const resolved = path.resolve(path.dirname(file), spec);
            const m = resolved.match(/modules\/([^/]+)\/(.+)$/);
            if (!m || m[1] === own) return;
            if (m[2] !== `${m[1]}.public.js` && m[2] !== `${m[1]}.public`) context.report({ node, messageId: 'facade', data: { target: m[1] } });
          },
        };
      },
    },
  },
};

export default tseslint.config(
  { ignores: ['**/dist/**', '**/node_modules/**', '**/*.d.ts', '**/.turbo/**', '**/.next/**', '**/next-env.d.ts'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    plugins: { local: boundaries },
    rules: {
      'local/module-boundaries': 'error',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', ignoreRestSiblings: true }],
    },
  },
);
