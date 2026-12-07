export default [
    {
        files: ['extension/**/*.js'],
        languageOptions: {
            ecmaVersion: 'latest',
            sourceType: 'module',
            globals: {
                ARGV: 'readonly',
                TextDecoder: 'readonly',
                TextEncoder: 'readonly',
                URL: 'readonly',
                URLSearchParams: 'readonly',
                clearTimeout: 'readonly',
                console: 'readonly',
                global: 'readonly',
                print: 'readonly',
                setTimeout: 'readonly',
            },
        },
        rules: {
            'eqeqeq': ['error', 'always'],
            'indent': ['error', 4, {SwitchCase: 1}],
            'max-len': ['error', {code: 160, ignoreUrls: true}],
            'no-empty': ['error', {allowEmptyCatch: false}],
            'no-undef': 'error',
            'no-unused-vars': ['error', {argsIgnorePattern: '^_', varsIgnorePattern: '^_'}],
            'no-var': 'error',
            'prefer-const': 'error',
            'semi': ['error', 'always'],
        },
    },
];
