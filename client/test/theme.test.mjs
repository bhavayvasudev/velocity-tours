import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { applyTheme, readTheme } from "../src/lib/theme.js";

let stored;
let systemDark;
let darkClass;
let meta;

beforeEach(() => {
  stored = null; systemDark = false; darkClass = false; meta = "";
  globalThis.localStorage = { getItem: () => stored };
  globalThis.window = { matchMedia: () => ({ matches: systemDark }) };
  globalThis.document = {
    documentElement: { classList: { toggle: (name, value) => { assert.equal(name, "dark"); darkClass = value; } }, style: {} },
    querySelector: () => ({ setAttribute: (key, value) => { assert.equal(key, "content"); meta = value; } }),
  };
});

test("all saved appearances survive reload; missing and invalid preferences follow the system", () => {
  for (const value of ["light", "dark", "system"]) { stored = value; assert.equal(readTheme(), value); }
  for (const value of [null, "", "navy"]) { stored = value; assert.equal(readTheme(), "system"); }
});

test("unavailable browser storage falls back to the system", () => {
  globalThis.localStorage.getItem = () => { throw new Error("Storage unavailable"); };
  assert.equal(readTheme(), "system");
});

test("explicit light and dark choices override either system preference", () => {
  for (const preference of [true, false]) {
    systemDark = preference;
    applyTheme("dark"); assert.equal(darkClass, true); assert.equal(meta, "#000000"); assert.equal(document.documentElement.style.colorScheme, "dark");
    applyTheme("light"); assert.equal(darkClass, false); assert.equal(meta, "#f1f5fa"); assert.equal(document.documentElement.style.colorScheme, "light");
  }
});

test("system appearance resolves both operating system preferences", () => {
  systemDark = true; applyTheme("system"); assert.equal(darkClass, true); assert.equal(meta, "#000000");
  systemDark = false; applyTheme("system"); assert.equal(darkClass, false); assert.equal(meta, "#f1f5fa");
});

test("a missing theme-color meta tag does not prevent the theme applying", () => {
  document.querySelector = () => null;
  applyTheme("dark"); assert.equal(darkClass, true);
});
