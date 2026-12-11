import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // useEffect／useMemo 的相依少列一個，那個值改變時畫面就不會更新（例如換了數字、圖還是舊的）。
  // eslint-config-next 只把這條設成 warn，npm run lint 照樣通過；設成 error，CI 才會擋下來。
  // 曾經的問題：ChartCanvas 資料 effect 的相依改成 [hooks]（審查的變異 M16），測試和 lint 都沒有擋。
  {
    rules: {
      "react-hooks/exhaustive-deps": "error",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
]);

export default eslintConfig;
