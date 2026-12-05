import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'

/**
 * 之前项目没有 lint：源码里已经出现了 8 处 eslint-disable 注释，
 * 但 hooks 规则其实从未被执行。这里用 flat config 补上最小可用集：
 * - typescript-eslint recommended：类型相关的常见错误
 * - react-hooks：依赖数组、条件调用
 *
 * 不启用 stylistic 规则（格式交给编辑器 / tsc），避免和现有代码风格打架。
 */
export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'src-tauri/**',
      'public/**',
      'scripts/**',
      // 仓库内自带工具链/缓存（.cargo 里的 crate 源码、.tmp 的构建中间产物）
      '.cargo/**',
      '.rustup/**',
      '.tmp/**',
      '.android/**',
      '**/*.d.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // TS 自己就会报未定义标识符，no-undef 在 TS 里只会误报（类型/全局声明它看不到）
      'no-undef': 'off',
      // 项目里大量使用 _ 前缀占位参数
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
      // 动态 import 的插件模块按需加载，类型宽松是刻意的
      '@typescript-eslint/no-explicit-any': 'warn',
      // 与 tsc 的 strict 重复，交给编译器
      '@typescript-eslint/no-non-null-assertion': 'off',
    },
  },
  {
    files: ['**/*.test.ts', '**/*.test.tsx', '**/__tests__/**'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
)
