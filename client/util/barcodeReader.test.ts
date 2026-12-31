import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { expect, it } from "vitest";

import { ZXING_WASM_SHA256, ZXING_WASM_VERSION } from "barcode-detector/ponyfill";

// After upgrading `barcode-detector`, replace the file with node_modules/zxing-wasm/dist/reader's,
// and put the new version in its name
it("has a self-hosted .wasm file that matches the installed barcode-detector package", () => {
  const readerFile = readFileSync(`static/public/zxing/zxing_reader-${ZXING_WASM_VERSION}.wasm`);

  expect(createHash("sha256").update(readerFile).digest("hex")).toBe(ZXING_WASM_SHA256);
});
