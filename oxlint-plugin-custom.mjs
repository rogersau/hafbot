/** @type {import("oxlint/plugins-dev").Rule} */
const noUseEffect = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        "Disallows using useEffect in .tsx files. Are you sure this needs to be an Effect?",
      url: "https://react.dev/learn/you-might-not-need-an-effect",
    },
    messages: {
      unexpected:
        "Are you sure this needs to be an Effect? See https://react.dev/learn/you-might-not-need-an-effect",
    },
  },
  create(context) {
    const filename = context.filename ?? context.physicalFilename ?? "";
    if (!filename.endsWith(".tsx")) {
      return {};
    }

    return {
      CallExpression(node) {
        if (node.callee.type === "Identifier" && node.callee.name === "useEffect") {
          context.report({
            node,
            messageId: "unexpected",
          });
        }
      },
    };
  },
};

const SHARED_MODULE = "unknown-parse.ts";

/** @type {import("oxlint/plugins-dev").Rule} */
const noIsRecord = {
  meta: {
    type: "suggestion",
    docs: {
      description:
        'Disallows local isRecord helpers and inline `typeof x === "object"` object-shape checks. Use the single canonical isRecord from src/unknown-parse.ts, or a domain-typed parser built on it (unknown -> object-shaped -> validate properties -> return a real domain type).',
    },
    messages: {
      localDef:
        "Do not define a local isRecord helper. Import the canonical isRecord from src/unknown-parse.ts instead.",
      bareObjectCheck:
        'Do not inline `typeof x === "object"` for object narrowing. Use isRecord from src/unknown-parse.ts (or a domain-typed parser) so every unknown -> object transition is centralized.',
    },
  },
  create(context) {
    const filename = context.filename ?? context.physicalFilename ?? "";
    if (filename.endsWith(SHARED_MODULE)) {
      return {};
    }

    return {
      FunctionDeclaration(node) {
        if (node.id?.type === "Identifier" && node.id.name === "isRecord") {
          context.report({ node, messageId: "localDef" });
        }
      },
      BinaryExpression(node) {
        if (node.operator !== "===" && node.operator !== "!==") {
          return;
        }
        const leftHasTypeof =
          node.left.type === "UnaryExpression" && node.left.operator === "typeof";
        const rightHasTypeof =
          node.right.type === "UnaryExpression" && node.right.operator === "typeof";
        const leftIsObjectLiteral = node.left.type === "Literal" && node.left.value === "object";
        const rightIsObjectLiteral = node.right.type === "Literal" && node.right.value === "object";
        if ((leftHasTypeof && rightIsObjectLiteral) || (rightHasTypeof && leftIsObjectLiteral)) {
          context.report({ node, messageId: "bareObjectCheck" });
        }
      },
    };
  },
};

/* ── Admin design system ───────────────────────────────────────────────────
 *
 * These rules keep admin pages on the shared design system documented in
 * docs/admin-ui.md. They only inspect class strings in src/admin.
 */

const ADMIN_PATH = /(^|[\\/])src[\\/]admin[\\/]/;
const CLASS_UTILITY =
  "bg|text|border|ring|outline|fill|stroke|from|via|to|divide|decoration|caret|shadow|accent";
const PALETTE =
  "slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const PALETTE_CLASS = new RegExp(
  `\\b(?:${CLASS_UTILITY})-(?:${PALETTE})-\\d{2,3}(?:\\/\\d{1,3})?\\b`,
);
const ARBITRARY_COLOR_CLASS = new RegExp(
  `\\b(?:${CLASS_UTILITY})-\\[(?:#|rgb|hsl|oklch|oklab|color:)`,
);
const DISPLAY_FONT_CLASS = /(?:^|\s)font-display(?:\s|$)/;
const ARBITRARY_RADIUS_CLASS = /\brounded(?:-[a-z]+)?-\[\d+(?:\.\d+)?(?:px|rem)\]/;

function isAdminSource(filename) {
  return ADMIN_PATH.test(filename) && /\.tsx?$/.test(filename);
}

/** Collects the class strings of a file so the rules can inspect them once. */
function classStringVisitors(context, check) {
  return {
    Literal(node) {
      if (typeof node.value === "string") check(node, node.value);
    },
    TemplateElement(node) {
      check(node, node.value.raw);
    },
  };
}

/** @type {import("oxlint/plugins-dev").Rule} */
const noAdminPaletteClasses = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallows Tailwind palette colours and arbitrary colour values in admin class strings. Use the semantic tokens (bg-card, text-muted-foreground, text-success, bg-warning/15, text-accent, …) so pages inherit the admin theme in both dark and light mode.",
      url: "docs/admin-ui.md",
    },
    messages: {
      palette:
        "Admin UI must not use the `{{match}}` palette class. Use a semantic token instead (for example text-muted-foreground, bg-raised, text-success, bg-warning/15, text-destructive, text-accent). See docs/admin-ui.md.",
      arbitrary:
        "Admin UI must not use the arbitrary colour class `{{match}}`. Use a semantic token, or an inline style when the colour is data-driven. See docs/admin-ui.md.",
    },
  },
  create(context) {
    const filename = context.filename ?? context.physicalFilename ?? "";
    if (!isAdminSource(filename)) {
      return {};
    }

    return classStringVisitors(context, (node, value) => {
      const palette = value.match(PALETTE_CLASS);
      if (palette) {
        context.report({ node, messageId: "palette", data: { match: palette[0] } });
        return;
      }
      const arbitrary = value.match(ARBITRARY_COLOR_CLASS);
      if (arbitrary) {
        context.report({ node, messageId: "arbitrary", data: { match: arbitrary[0] } });
      }
    });
  },
};

/** @type {import("oxlint/plugins-dev").Rule} */
const noAdminAdhocTypeAndRadius = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallows the Oxanium display font utility and arbitrary border radii in admin class strings. Oxanium is reserved for the brand and the admin-eyebrow label; radii come from the rounded-sm/md/lg/xl scale.",
      url: "docs/admin-ui.md",
    },
    messages: {
      displayFont:
        "Admin UI must not use `font-display` for content. Oxanium is reserved for the brand and section eyebrows: use the admin-eyebrow class for a label, or the default sans font for headings and body text. See docs/admin-ui.md.",
      arbitraryRadius:
        "Admin UI must not use the arbitrary radius `{{match}}`. Use the radius scale (rounded-sm, rounded-md, rounded-lg, rounded-xl). See docs/admin-ui.md.",
    },
  },
  create(context) {
    const filename = context.filename ?? context.physicalFilename ?? "";
    if (!isAdminSource(filename)) {
      return {};
    }

    return classStringVisitors(context, (node, value) => {
      if (DISPLAY_FONT_CLASS.test(value)) {
        context.report({ node, messageId: "displayFont" });
      }
      const radius = value.match(ARBITRARY_RADIUS_CLASS);
      if (radius) {
        context.report({ node, messageId: "arbitraryRadius", data: { match: radius[0] } });
      }
    });
  },
};

/* ── Test quality ──────────────────────────────────────────────────────────
 *
 * These rules keep test/ focused on observable behaviour: every test asserts
 * something, tests do not re-read src/ implementation files, and assertions do
 * not encode Tailwind utility classes or tautologies.
 */

const TEST_FILE = /(?:^|\/)test\/.*\.test\.(?:ts|tsx|mjs)$/;
const TEST_TSX_FILE = /(?:^|\/)test\/.*\.test\.tsx$/;
const ARCHITECTURE_TEST_FILE = /(?:^|\/)test\/.*-architecture\.test\.ts$/;
const STATIC_CONTRACT_TEST_FILE = /(?:^|\/)test\/admin-design-system-contract\.test\.ts$/;
const READ_FILE_METHODS = new Set(["readFile", "readFileSync"]);

function pluginFilename(context) {
  return (context.filename ?? context.physicalFilename ?? "").replaceAll("\\", "/");
}

function isTestFile(filename) {
  return TEST_FILE.test(filename);
}

/** Walks an AST subtree, skipping parent pointers, until visit returns true. */
function containsNode(node, visit) {
  if (!node) return false;
  if (Array.isArray(node)) return node.some((child) => containsNode(child, visit));
  if (typeof node.type !== "string") return false;
  if (visit(node)) return true;
  return Object.entries(node).some(
    ([key, value]) => key !== "parent" && containsNode(value, visit),
  );
}

function isAssertionCall(node) {
  if (node.type !== "CallExpression") return false;
  const callee = node.callee;
  if (callee.type === "Identifier") {
    return /^(?:assert|expect|verify)/.test(callee.name);
  }
  if (callee.type !== "MemberExpression" || callee.computed) return false;
  return callee.object.type === "Identifier" && callee.object.name === "assert";
}

function isTestCall(callee) {
  if (callee.type === "Identifier") {
    return callee.name === "test" || callee.name === "it";
  }
  return (
    callee.type === "MemberExpression" &&
    !callee.computed &&
    callee.object.type === "Identifier" &&
    (callee.object.name === "test" || callee.object.name === "it") &&
    callee.property.type === "Identifier" &&
    callee.property.name === "only"
  );
}

function testCallback(node) {
  const callback = node.arguments.at(-1);
  if (
    callback &&
    (callback.type === "ArrowFunctionExpression" || callback.type === "FunctionExpression")
  ) {
    return callback;
  }
  return undefined;
}

/** @type {import("oxlint/plugins-dev").Rule} */
const noAssertionlessTest = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallows test/it callbacks with no assertion. A test that cannot fail does not protect the behaviour it names.",
    },
    messages: {
      missing:
        "This test has no assertions. Call assert.*, expect(...), or a clearly named assert*/expect*/verify* helper so the test fails when the behaviour regresses.",
    },
  },
  create(context) {
    if (!isTestFile(pluginFilename(context))) {
      return {};
    }

    return {
      CallExpression(node) {
        if (!isTestCall(node.callee)) return;
        const callback = testCallback(node);
        if (!callback) return;
        if (!containsNode(callback.body, isAssertionCall)) {
          context.report({ node, messageId: "missing" });
        }
      },
    };
  },
};

function calleeMethodName(callee) {
  if (callee.type === "Identifier") return callee.name;
  if (callee.type === "MemberExpression" && !callee.computed) {
    return callee.property.type === "Identifier" ? callee.property.name : undefined;
  }
  return undefined;
}

/** Returns the statically known path text of a readFile argument, if any. */
function staticPathText(node) {
  if (!node) return undefined;
  if (node.type === "Literal") {
    return typeof node.value === "string" ? node.value : undefined;
  }
  if (node.type === "TemplateLiteral") {
    let text = "";
    for (let index = 0; index < node.quasis.length; index += 1) {
      text += node.quasis[index].value.raw;
      if (index < node.expressions.length) text += "\u0000";
    }
    return text;
  }
  if (node.type === "CallExpression") {
    const name = calleeMethodName(node.callee);
    if (name !== "join" && name !== "resolve") return undefined;
    const parts = node.arguments.map((argument) => staticPathText(argument));
    const known = parts.filter((part) => part !== undefined);
    return known.length === 0 ? undefined : known.join("/");
  }
  if (node.type === "NewExpression" && node.callee.type === "Identifier") {
    if (node.callee.name !== "URL") return undefined;
    return staticPathText(node.arguments[0]);
  }
  return undefined;
}

/** True when a relative path starts at the repository's src directory. */
function targetsSource(text) {
  if (!text) return false;
  const segments = text.split(/[/\\]+/).filter(Boolean);
  for (const segment of segments) {
    if (segment === "." || segment === ".." || segment === "\u0000") continue;
    return segment === "src";
  }
  return false;
}

/** @type {import("oxlint/plugins-dev").Rule} */
const noSourceReadInTests = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallows tests reading src/ implementation files. Exercise the public behaviour instead; architecture and static design-system contract tests are the only exceptions.",
    },
    messages: {
      sourceRead:
        "Tests must not read src/ files to assert implementation details. Exercise the exported behaviour instead. Only test/*-architecture.test.ts and the static design-system contract test may inspect source files.",
    },
  },
  create(context) {
    const filename = pluginFilename(context);
    if (
      !isTestFile(filename) ||
      ARCHITECTURE_TEST_FILE.test(filename) ||
      STATIC_CONTRACT_TEST_FILE.test(filename)
    ) {
      return {};
    }

    return {
      CallExpression(node) {
        const method = calleeMethodName(node.callee);
        if (!method || !READ_FILE_METHODS.has(method)) return;
        if (targetsSource(staticPathText(node.arguments[0]))) {
          context.report({ node, messageId: "sourceRead" });
        }
      },
    };
  },
};

const TAILWIND_VARIANTS =
  "sm|md|lg|xl|2xl|dark|hover|focus|active|disabled|motion-safe|motion-reduce|print";
const TAILWIND_PREFIXES =
  "bg|text|border|ring|outline|fill|stroke|from|via|to|divide|decoration|caret|accent|shadow|rounded|px|py|pt|pr|pb|pl|p|mx|my|mt|mr|mb|ml|m|gap|grid-cols|grid-rows|col-span|row-span|items|justify|font|leading|tracking|opacity|overflow|z|top|bottom|left|right|inset|space-x|space-y|order|basis|grow|shrink|size|w|h|min-w|min-h|max-w|max-h|translate-x|translate-y|scale|rotate|transition|duration|ease|animate";
const TAILWIND_TOKEN = String.raw`(?:[a-z0-9][a-z0-9/.#%-]*|\[[^\]]*\])`;
const TAILWIND_UTILITY = new RegExp(
  String.raw`(?:^|[\s"'\u0060/])((?:(?:${TAILWIND_VARIANTS}):)?(?:${TAILWIND_PREFIXES})-(?:${TAILWIND_TOKEN})(?:\/(?:${TAILWIND_TOKEN}))?)`,
);
const TAILWIND_VARIANT = new RegExp(
  String.raw`(?:^|[\s"'\u0060/])((?:${TAILWIND_VARIANTS}):[a-z][a-z0-9-]*)`,
);

function assertedText(node) {
  if (!node) return undefined;
  if (node.type === "Literal") {
    if (typeof node.value === "string") return node.value;
    return node.regex?.pattern;
  }
  if (node.type === "TemplateLiteral") {
    return node.quasis.map((quasi) => quasi.value.raw).join(" ");
  }
  if (node.type === "BinaryExpression" && node.operator === "+") {
    const left = assertedText(node.left);
    const right = assertedText(node.right);
    return left === undefined || right === undefined ? undefined : `${left}${right}`;
  }
  if (
    (node.type === "NewExpression" || node.type === "CallExpression") &&
    node.callee.type === "Identifier" &&
    node.callee.name === "RegExp"
  ) {
    return assertedText(node.arguments[0]);
  }
  return undefined;
}

function tailwindMatch(text) {
  if (!text) return undefined;
  return text.match(TAILWIND_UTILITY)?.[1] ?? text.match(TAILWIND_VARIANT)?.[1];
}

/** @type {import("oxlint/plugins-dev").Rule} */
const noTailwindClassAssertions = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallows asserting Tailwind utility class strings in .tsx tests. Assert observable structure, text, roles, or state instead of styling.",
    },
    messages: {
      tailwind:
        "Do not assert the Tailwind utility class `{{match}}`. Assert user-visible structure, text, roles, or state instead of styling.",
    },
  },
  create(context) {
    if (!TEST_TSX_FILE.test(pluginFilename(context))) {
      return {};
    }

    return {
      CallExpression(node) {
        const callee = node.callee;
        if (callee.type !== "MemberExpression" || callee.computed) return;
        if (callee.property.type !== "Identifier") return;

        let candidate;
        if (
          callee.object.type === "Identifier" &&
          callee.object.name === "assert" &&
          (callee.property.name === "match" || callee.property.name === "doesNotMatch")
        ) {
          candidate = assertedText(node.arguments[1]);
        } else if (callee.property.name === "includes") {
          candidate = assertedText(node.arguments[0]);
        }

        const match = tailwindMatch(candidate);
        if (match) {
          context.report({ node, messageId: "tailwind", data: { match } });
        }
      },
    };
  },
};

const OK_METHODS = new Set(["ok"]);
const EQUALITY_METHODS = new Set(["equal", "strictEqual", "deepEqual", "deepStrictEqual"]);

function isAssertMethod(node, methods) {
  if (node.type !== "CallExpression") return false;
  const callee = node.callee;
  if (callee.type !== "MemberExpression" || callee.computed) return false;
  if (callee.object.type !== "Identifier" || callee.object.name !== "assert") return false;
  return callee.property.type === "Identifier" && methods.has(callee.property.name);
}

function isLiteral(node) {
  return node?.type === "Literal";
}

function sameLiteral(left, right) {
  if (!isLiteral(left) || !isLiteral(right)) return false;
  if (left.regex || right.regex) return false;
  if (typeof left.value === "number" && Number.isNaN(left.value)) return false;
  return typeof left.value === typeof right.value && Object.is(left.value, right.value);
}

function isSameIdentifier(left, right) {
  return left?.type === "Identifier" && right?.type === "Identifier" && left.name === right.name;
}

/** @type {import("oxlint/plugins-dev").Rule} */
const noTautologicalAssert = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallows assertions that cannot fail: typeof checks that TypeScript already guarantees, assert.ok(true), and comparisons of a value with itself.",
    },
    messages: {
      typeofFunction:
        '`typeof` is already guaranteed by TypeScript. Assert the value or behaviour instead of `typeof {{name}} === "function"`.',
      truthy: "`assert.ok(true)` cannot fail. Assert a real value instead.",
      sameOperand: "This assertion compares the same operand with itself and cannot fail.",
      sameLiteral: "This assertion compares identical literals and cannot fail.",
    },
  },
  create(context) {
    if (!isTestFile(pluginFilename(context))) {
      return {};
    }

    return {
      CallExpression(node) {
        if (isAssertMethod(node, OK_METHODS)) {
          if (node.arguments[0]?.type === "Literal" && node.arguments[0].value === true) {
            context.report({ node, messageId: "truthy" });
          }
          return;
        }
        if (!isAssertMethod(node, EQUALITY_METHODS)) return;
        const left = node.arguments[0];
        const right = node.arguments[1];
        if (!left || !right) return;

        if (
          left.type === "UnaryExpression" &&
          left.operator === "typeof" &&
          left.argument.type === "Identifier" &&
          right.type === "Literal" &&
          right.value === "function"
        ) {
          context.report({ node, messageId: "typeofFunction", data: { name: left.argument.name } });
          return;
        }
        if (isSameIdentifier(left, right)) {
          context.report({ node, messageId: "sameOperand" });
          return;
        }
        if (sameLiteral(left, right)) {
          context.report({ node, messageId: "sameLiteral" });
        }
      },
    };
  },
};

/** @type {import("oxlint/plugins-dev").Rule} */
const noConsoleLogInTests = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallows console.log in test files. Use assertions (and assertion messages) instead of log output.",
    },
    messages: {
      consoleLog:
        "Remove console.log from tests. Assert the value instead; assertion failures already print the actual and expected values.",
    },
  },
  create(context) {
    if (!isTestFile(pluginFilename(context))) {
      return {};
    }

    return {
      CallExpression(node) {
        const callee = node.callee;
        if (
          callee.type === "MemberExpression" &&
          !callee.computed &&
          callee.object.type === "Identifier" &&
          callee.object.name === "console" &&
          callee.property.type === "Identifier" &&
          callee.property.name === "log"
        ) {
          context.report({ node, messageId: "consoleLog" });
        }
      },
    };
  },
};

export default {
  meta: { name: "custom" },
  rules: {
    "no-use-effect": noUseEffect,
    "no-is-record": noIsRecord,
    "no-admin-palette-classes": noAdminPaletteClasses,
    "no-admin-adhoc-type-and-radius": noAdminAdhocTypeAndRadius,
    "no-assertionless-test": noAssertionlessTest,
    "no-source-read-in-tests": noSourceReadInTests,
    "no-tailwind-class-assertions": noTailwindClassAssertions,
    "no-tautological-assert": noTautologicalAssert,
    "no-console-log-in-tests": noConsoleLogInTests,
  },
};
