# UK licensed sponsors – daily data

Small JSON files built every day from the **Home Office Register of licensed sponsors: workers**
(GOV.UK, https://www.gov.uk/government/publications/register-of-licensed-sponsors-workers).

Contains public sector information licensed under the **Open Government Licence v3.0**
(https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/).

- `data/sponsors/<abc>.json`: sponsors whose normalised name starts with those 3 letters.
- `data/sponsors/meta.json`: register date, source CSV, counts.
- Built by `.github/workflows/sponsors.yml` (06:30 UTC daily). `scripts/sponsors-lib.mjs` is a bundled copy of the
  builder from the (private) app repo – regenerate it there, do not edit it here.

This is not an official government data set and is not affiliated with the Home Office or GOV.UK.
