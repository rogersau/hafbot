import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import test from "node:test";

const STYLESHEET = readFileSync(resolve("src/admin/styles.css"), "utf8");
const TOKENS = readFileSync(resolve("src/admin/styles/tokens.css"), "utf8");
const tailwindConfig: unknown = createRequire(resolve("package.json"))(
  resolve("tailwind.config.js"),
);
const LAYER_IMPORTS = [
  "./styles/tokens.css",
  "./styles/components.css",
  "./styles/shell.css",
  "./styles/pages.css",
];

function kebabCase(name: string): string {
  return name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function colorNames(colors: Record<string, unknown>, prefix = ""): string[] {
  return Object.entries(colors).flatMap(([key, value]) => {
    const name = key === "DEFAULT" ? prefix : prefix ? `${prefix}-${key}` : key;
    if (typeof value === "string") return [name];
    if (value && !Array.isArray(value)) return colorNames(value as Record<string, unknown>, name);
    return [];
  });
}

function themeBlock(selector: string): string | undefined {
  return new RegExp(`${selector}\\s*\\{([^}]*)\\}`).exec(TOKENS)?.[1];
}

test("admin stylesheet imports the design system layers in order", () => {
  const positions = LAYER_IMPORTS.map((layer) => STYLESHEET.indexOf(`@import "${layer}"`));

  assert.ok(
    positions.every((position) => position >= 0),
    `styles.css must import ${LAYER_IMPORTS.join(", ")}`,
  );
  assert.ok(
    LAYER_IMPORTS.every((layer) => existsSync(resolve("src/admin", layer))),
    "every imported layer must exist",
  );
  assert.deepEqual(
    positions,
    [...positions].sort((left, right) => left - right),
    "styles.css must import tokens, then components, then shell, then pages",
  );
});

test("every Tailwind colour has a custom property in both admin themes", () => {
  const config = tailwindConfig as {
    theme?: { extend?: { colors?: Record<string, unknown> } };
  };
  const colors = config.theme?.extend?.colors;
  const dark = themeBlock("html.dark");
  const light = themeBlock("html.light");

  assert.ok(colors, "tailwind.config.js must declare theme.extend.colors");
  assert.ok(dark, "tokens.css must define the html.dark theme block");
  assert.ok(light, "tokens.css must define the html.light theme block");

  const names = colorNames(colors).sort();
  assert.ok(names.includes("background"), "expected the shared background colour token");
  assert.ok(names.includes("accent-soft"), "expected a nested colour token to be flattened");

  const missing = names.flatMap((name) => {
    const property = `--${kebabCase(name)}:`;
    return [
      ...(dark.includes(property) ? [] : [`html.dark ${property}`]),
      ...(light.includes(property) ? [] : [`html.light ${property}`]),
    ];
  });

  assert.deepEqual(missing, [], "each Tailwind colour must have a matching custom property");
});
