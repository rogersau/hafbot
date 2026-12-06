# Admin UI design system

The admin dashboard shares one look across every page: the public site's palette and
type, a small set of primitives, and a handful of page patterns. A new page inherits
the design by using those tokens and components; it should not need its own colours,
fonts, radii or header markup.

Two lint rules keep pages on the system (see [Enforced rules](#enforced-rules)).

## Layers

| Layer           | Lives in                                                              | What it owns                                                                         |
| --------------- | --------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Tokens          | `src/admin/styles/tokens.css`, `tailwind.config.js`                   | Colour, radius and type values for the dark and light themes                         |
| Primitives      | `src/admin/components/ui/`                                            | Button, Card, Badge, Input, Select, Tabs, Table, Dialog, and so on                   |
| Patterns        | `src/admin/components/admin-*.tsx`                                    | Page header, section header, settings block, form field, tabs bar, bottom action bar |
| Shell           | `src/admin/styles/shell.css`, `src/admin/components/admin-shell*.tsx` | Sidebar, header, open-page tabs, content width                                       |
| Page exceptions | `src/admin/styles/pages.css`                                          | Layout that only one page needs                                                      |

`src/admin/styles.css` imports the layers in that order. Component CSS sits in
Tailwind's `components` layer, so a utility class passed through `className` still
wins over a component default.

## Tokens

Tokens are HSL triplets, exposed as Tailwind colour names. Use the names, never a
palette class or a hex value.

| Token                                       | Use                                                                                 |
| ------------------------------------------- | ----------------------------------------------------------------------------------- |
| `background`                                | Page, sidebar and header background                                                 |
| `card`                                      | Cards, panels and the bottom action bar                                             |
| `raised`                                    | Inputs, hover fills, pills and inactive tabs                                        |
| `popover`                                   | Dialogs, dropdowns and menus                                                        |
| `primary`                                   | The one brand action colour (Discord blurple): primary buttons, active switches     |
| `accent`, `accent-soft`                     | Brand-coloured text and links; selected backgrounds such as the active sidebar item |
| `foreground`, `muted-foreground`            | Primary and secondary text                                                          |
| `success`, `warning`, `destructive`, `info` | Status only: a healthy state, something to review, a failure, neutral information   |
| `border`, `input`, `ring`                   | Borders, form borders, focus outline                                                |

Use them with opacity where a tint is needed (`bg-warning/15`, `border-destructive/40`).

Shape and type:

- Radius comes from the scale: `rounded-sm` for dense inline controls, `rounded-md` for
  buttons and inputs, `rounded-lg` for larger controls, `rounded-xl` for cards and panels.
- Body and headings use the default sans font (DM Sans with a system fallback, as on the
  public site). Oxanium is reserved for the brand and the `admin-eyebrow` label.
- Status is shown with a dot and a short label (`StatusDot`, `Badge`), not with colour alone.

## Page recipe

```tsx
<section className="admin-feature-page admin-page-settings space-y-5">
  <AdminPageHeader
    title="Image Rules"
    description="Classify image attachments against a topic."
    readinessFeature="image-rules"
    selectedGuildId={selectedGuildId}
    selectedWorkspaceId={selectedWorkspaceId}
    hasUnsavedChanges={hasUnsavedChanges}
  />
  <AdminTabs tabs={tabs} activeTab={tab} ariaLabel="Image Rules settings" onTabChange={setTab} />
  <SettingsPanel>
    <SettingsBlock>
      <SectionHeader title="Configuration" description="Tell the bot what images belong." />
      <FormField label="Topic" htmlFor="topic" hint="Shown to staff in the review queue." required>
        <Input id="topic" value={topic} onChange={…} />
      </FormField>
    </SettingsBlock>
  </SettingsPanel>
  <AdminBottomActionBar actions={[{ label: "Save", variant: "accent", onClick: save }]} />
</section>
```

- The wrapper class carries the page family, which sets the content width:
  `admin-page-settings`, `admin-page-workflow`, `admin-page-data` or `admin-page-system`.
- `AdminPageHeader` renders the eyebrow (the sidebar section, or `eyebrow` when the page
  needs its own), the title, one description line, and the page's status and actions.
  Page utilities such as copy link and the guide live in the shell header.
- Sections use `SettingsBlock` with `SectionHeader`; fields use `FormField` so labels,
  hints, required markers and errors look the same everywhere.
- A page with several sections uses `AdminTabs`; a page with unsaved edits uses
  `AdminBottomActionBar`.
- Read-only state uses `Card`, `Badge`, `StatusDot`, `Alert` and `EmptyState`.

## Enforced rules

`pnpm lint` fails on these in `src/admin/**`:

- `custom/no-admin-palette-classes`: no Tailwind palette colours (`text-amber-200`,
  `bg-emerald-500/10`) and no arbitrary colours (`bg-[#101010]`) in class strings.
- `custom/no-admin-adhoc-type-and-radius`: no `font-display` utility and no arbitrary
  radii (`rounded-[4px]`).

The one documented exception is a preview that deliberately reproduces another
product's interface, such as a Discord message preview. Keep that product's colours and
disable the rules on the offending lines with a reason:

```tsx
// eslint-disable-next-line custom/no-admin-palette-classes, custom/no-admin-adhoc-type-and-radius -- Discord message preview uses Discord's own colours
```

## Adding to the system

- A new colour, radius or type value goes in `tokens.css` for both themes and, if it needs
  a Tailwind name, in `tailwind.config.js`. Update the table above.
- A new shared component goes in `src/admin/components/ui/` (a primitive) or beside the
  other `admin-*` pattern components. Express it with token-based utilities.
- CSS belongs in `components.css` only when utilities cannot express it (nested elements,
  pseudo-elements, media queries). A layout that only one page needs goes in `pages.css`
  with a comment saying which page and why.

## Checks for a new page

1. `pnpm lint` and `pnpm typecheck:admin`.
2. `pnpm build:web`, which also checks the admin bundle budgets.
3. `pnpm qa:admin` for the browser scenarios, and `pnpm docs:screenshots` when the page
   appears in the documentation screenshots.
