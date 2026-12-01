# Releasing

Steps for a release of `@akrodyn/bexio-mcp-server`, using 3.0.0 as the example. Run them on
the maintainer's machine from the repository root.

## 1. Version and changelog

The version lives in five places and `src/version.test.ts` fails if they disagree:
`src/package.json`, `src/package-lock.json`, `manifest.json`, `server.json` (twice),
`src/version.ts`. Move `## [Unreleased]` in `CHANGELOG.md` to `## [x.y.z] - date` and write
the release notes to `docs/releases/vx.y.z.md`.

## 2. Check

```bash
cd src
npm ci
npx tsc --noEmit
npx vitest run
npm run notices          # regenerates ../THIRD_PARTY_NOTICES.txt; commit it if it changed
```

## 3. Build the Claude Desktop extension

```bash
cd src
npm run build && npm run bundle:mcpb && npm run copy:bundle
cd ..
npx @anthropic-ai/mcpb validate manifest.json
npx @anthropic-ai/mcpb pack . bexio-mcp-server-3.0.0.mcpb
shasum -a 256 bexio-mcp-server-3.0.0.mcpb > SHA256SUMS.txt
```

Check the archive: `unzip -l bexio-mcp-server-3.0.0.mcpb` must list only `manifest.json`,
`server.json`, `icon.png`, `README.md`, `LICENSE`, `THIRD_PARTY_NOTICES.txt`,
`.gitattributes`, `dist/index.js`, `dist/index.mjs`, `dist/package.json` and the three
`dist/ui/**.html` panels. No `.env`, no `.bexio-oauth*.json`.

## 4. Tag and push

```bash
git tag -a v3.0.0 -m "v3.0.0: Akrodyn edition"
git push origin master --follow-tags
```

## 5. GitHub release

```bash
gh release create v3.0.0 -R AkroBJ/bexio-mcp-server \
  --title "v3.0.0: Akrodyn edition" \
  --notes-file docs/releases/v3.0.0.md \
  bexio-mcp-server-3.0.0.mcpb SHA256SUMS.txt
```

`-R` matters in a fork: without it `gh` may target the upstream repository. Without `gh`:
GitHub → Releases → *Draft a new release* → tag `v3.0.0`, paste `docs/releases/v3.0.0.md`,
attach both files.

The README links to `releases/latest`, so the newest release is what users download.

## 6. npm

Needs an npm account that may publish under the `@akrodyn` scope (create the organisation
`akrodyn` on npmjs.com once).

```bash
cd src
npm login
npm publish            # prepublishOnly rebuilds dist/; publishConfig.access is public
```

`npm publish` rebuilds `dist/` unbundled, which is what npm users get (dependencies are
installed by npm). Build the `.mcpb` (step 3) before or after, not in between.

## 7. MCP registry (optional)

`server.json` names the package `io.github.AkroBJ/bexio-mcp-server`; the registry accepts
that namespace only from the GitHub account `AkroBJ`. After the npm publish:

```bash
mcp-publisher login github
mcp-publisher publish
```
