import test from "node:test";
import assert from "node:assert/strict";
import { parseLinks } from "../src/records.ts";

test("reading the links record skips anything that isn't an https link", () => {
  assert.deepEqual(parseLinks('[{"label":"Docs","url":"https://d.example"},{"label":"Bad","url":"javascript:alert(1)"},3]'), [{ label: "Docs", url: "https://d.example" }]);
  assert.deepEqual(parseLinks("not json"), []);
});
