import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig(
  globalIgnores(['dist/**', 'coverage/**']),
  ...tseslint.configs.recommended,
)
