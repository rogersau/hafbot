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

export default {
  meta: { name: "custom" },
  rules: {
    "no-use-effect": noUseEffect,
    "no-is-record": noIsRecord,
    "no-admin-palette-classes": noAdminPaletteClasses,
    "no-admin-adhoc-type-and-radius": noAdminAdhocTypeAndRadius,
  },
};
