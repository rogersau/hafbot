# Admin documentation screenshots

The capture script renders production Admin routes against fictional, deterministic API fixtures. It
never signs in to Discord or reads live customer data.

Run `pnpm exec playwright install chromium` once on a new development machine, then use:

- `pnpm docs:screenshots` to update checked-in screenshots.
- `pnpm docs:screenshots:check` to capture into `.artifacts/admin-docs` and fail when visual changes
  exceed the small tolerance for live status text and browser anti-aliasing. Failed comparisons also
  write a `.diff.png` image.

Add scenarios in `scenarios.mjs`. A missing fixture response fails the capture, so a newly
introduced UI dependency cannot silently reach an external service. A documentation annotation
whose target is missing also fails the capture instead of producing a misleading image.

For stable comparisons, update and check screenshots with the same operating system and Playwright
version.
