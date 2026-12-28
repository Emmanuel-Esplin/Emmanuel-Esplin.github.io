# Emmanuel Esplin · CV & Portfolio

Personal CV and project portfolio for a Business Analyst and Business Informatics graduate focused on data and automation. The CV points hiring managers to the site, and the site points them to the code on GitHub.
Built with [Astro](https://astro.build) + TypeScript and hosted free on GitHub Pages.

**Live:** <https://emmanuel-esplin.github.io> · **CV (view only):** <https://emmanuel-esplin.github.io/cv>

## Run locally

```bash
npm install
npm run dev        # http://localhost:4321
npm run build      # static site in dist/
npx astro check    # type-check
npm run cv:pdf     # save the CV as Emmanuel-Esplin-CV.pdf (needs Chrome; git-ignored)
```

## Update content

All content lives in two files; components only render it.

| File | What it holds |
| --- | --- |
| `src/data/cv.ts` | Profile, education & modules, experience, certifications, skills |
| `src/data/projects.ts` | Featured GitHub projects (stats are fetched at build time) |

Empty fields are hidden, so nothing half-finished shows. Search for `TODO` in `src/data/cv.ts` to find what still needs filling in.

## Structure

```text
src/
├─ data/          # CV and project content
├─ components/    # one component per page section
├─ scripts/       # pipelines.ts: animated data-pipeline hero background
├─ layouts/       # Base.astro: SEO, fonts, scroll reveal
├─ pages/         # index.astro (portfolio), cv.astro (view-only CV)
└─ styles/        # global.css: HUD theme tokens
```

## Deployment

Every push to `main` runs `.github/workflows/deploy.yml`, which builds and deploys to GitHub Pages.
It also rebuilds every Monday so the project stats stay current.
One-time setup: repo **Settings → Pages → Source: GitHub Actions**.

## Making changes

`main` is protected, so every change goes through a pull request:

```bash
git switch main && git pull
git switch -c feat/short-description     # or fix/, docs/, chore/, security/
# ...edit, then:
git commit -m "feat: short description"  # Conventional Commits
git push -u origin HEAD
gh pr create --fill
```

The CI workflow must pass (type-check, `npm audit`, build) before merging. Merged branches are deleted automatically.
See [SECURITY.md](SECURITY.md) for security safeguards and how to report an issue.
