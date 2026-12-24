# Work on it and release it

## Work on it

```sh
pnpm install
pnpm typecheck
pnpm lint
pnpm test
pnpm build
pnpm check:exports
```

`pnpm install` also installs the Git hooks. In an existing clone, run `pnpm run prepare` once. Pre-commit
lints the staged files and runs the typecheck. Pre-push runs the tests, the build and `check:exports`, which
loads both entries with `import` and with `require`.

The tests mock `fetch` and make no network requests. They use fake API keys only.

## Release

Nothing publishes from CI. A maintainer publishes to npm from their own machine, with the npm account's
2FA.

**Choose the number.** `^0.1.0` takes 0.1.1 by itself, but not 0.2.0. So a change that can break somebody's
code or its type check raises the middle number, and everything else raises the last one.

**Before you start.** Bump `version` in `package.json` in a PR and merge it into `develop`. Check that npm
does not have that version yet.

**Check `develop`.**

```sh
git switch develop && git pull
pnpm install --frozen-lockfile
pnpm typecheck && pnpm lint && pnpm test && pnpm build && pnpm check:exports
npm pack --dry-run   # dist/, LICENSE, README.md and package.json only
```

**Publish.** `V` is the version in `package.json`. `npm publish` runs `pnpm build` first (the `prepack`
script) and asks for the 2FA code. A `@thedevlabs-io:registry` line in an `.npmrc` overrides the
`publishConfig.registry` in `package.json`, so the commands set the scope back to npm.

```sh
V=$(node -p "require('./package.json').version")
npm whoami   # an account that can publish to the @thedevlabs-io scope
npm publish --access public --@thedevlabs-io:registry=https://registry.npmjs.org/
```

**Tag.** Tag only once npm has the version:

```sh
[ "$(npm view "@thedevlabs-io/labd-sdk@$V" version --@thedevlabs-io:registry=https://registry.npmjs.org/)" = "$V" ] && git tag "v$V" && git push origin "v$V"
```

If this makes no tag, the publish did not go through, or npm has not caught up yet. Wait a minute and run it
again.
