import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'docs/**/*', 'node_modules/**/*', 'uploads/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
