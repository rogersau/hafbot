# Third-party notices

The root [MIT license](LICENSE) applies to HAF Bot's original work. Dependencies and copied
components retain their own copyright notices and licenses.

| Component                            | License and notice                                                                               | Use                                                       |
| ------------------------------------ | ------------------------------------------------------------------------------------------------ | --------------------------------------------------------- |
| `sentry-to-github-issues` derivative | [MIT, copyright caezium](LICENSES/sentry-to-github-issues-MIT.txt)                               | Sentry issue-monitor tooling                              |
| Oxanium font                         | [SIL Open Font License 1.1, copyright the Oxanium Project Authors](LICENSES/Oxanium-OFL-1.1.txt) | Dashboard font supplied by `@fontsource-variable/oxanium` |

## Data attribution

The Gold Exchange price feed uses the public WARDOGS Server List API. Its
[API terms](https://wardogserverlist.com/terms) require visible attribution for the collected
statistics. The dashboard links to WARDOGS Server List and the Discord price chart credits the
source under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

JavaScript packages carry their notices in their installed package directories. Inspect the locked
dependency trees separately: the root manifest includes frontend and development tooling, while the
production container tree is generated from the root manifest and root lockfile by
`scripts/container-runtime-manifest.mjs` (Node runtime externals only, at the versions the root
lockfile resolved). There is no second lockfile, so the container cannot drift from the tested tree.

The production Gold Exchange chart renderer includes `@resvg/resvg-js` 2.6.2 under MPL-2.0.
Its [source and license](https://github.com/thx/resvg-js/tree/v2.6.2) are available upstream.

```sh
pnpm licenses list --prod --json
mkdir -p /tmp/haf-runtime
cp package.json pnpm-lock.yaml pnpm-workspace.yaml scripts/container-runtime-manifest.mjs /tmp/haf-runtime/
node /tmp/haf-runtime/container-runtime-manifest.mjs /tmp/haf-runtime/package.json
pnpm --dir /tmp/haf-runtime install --prod --prefer-frozen-lockfile --ignore-scripts
pnpm --dir /tmp/haf-runtime licenses list --prod --json
```

Review the output before publishing it: package paths can contain the operator's local username
and checkout location. Keep required notices when redistributing bundles, fonts or images.
An inventory of package metadata is not a complete notice bundle or a rights review.

The locked Sentry Node 11 dependency tree includes the `sentry` CLI package, version 0.45.0,
under [FSL-1.1-Apache-2.0](https://github.com/getsentry/cli/blob/0.45.0/LICENSE.md).
HAF's MIT license does not relicense that dependency or remove its conditions. This source
archive contains locked manifests rather than installed dependencies or a prebuilt image.
Retain the package's copyright and license when distributing copies of that dependency.

The root tree currently includes MPL-2.0 `lightningcss` packages and an LGPL-3.0-or-later libvips
package through development tooling. Their presence in the source-build environment does not mean
they ship in the final application image. Verify each actual distributed artifact and retain the
applicable notices/source obligations rather than labelling all dependencies MIT.

On 10 November 2026 the owner confirmed that HAF's logo/banner artwork and the older
`docs-site/public/images/admin-overview.png` screenshot are cleared for MIT redistribution;
the screenshot contains only demo data. Generated dashboard captures use fictional fixtures,
as documented in `scripts/admin-docs/README.md`.
The source license does not grant rights to Discord, provider or other third-party trademarks,
or endorsement by HAF's hosted service. See the release guidance.
