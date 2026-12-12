# spawn-ui, vendored

spawn's components and tokens come from the spawn-ui repository (github.com/DueStar/spawn-ui) as these
packed tarballs, installed as devDependencies: Vite bundles them into `dist/`, so nothing here ships in
the app folder, and a clean `npm ci` (the Mac CI) needs no npm registry entry or sibling checkout.

To take a new spawn-ui version:

    # in spawn-ui
    npm run build
    npm pack -w @spawn-ui/tokens -w @spawn-ui/react --pack-destination <spawn>/vendor/spawn-ui
    # in spawn: remove the old tarballs, then (tokens first, so react's dependency on it resolves here)
    npm i -D file:vendor/spawn-ui/spawn-ui-tokens-<v>.tgz
    npm i -D file:vendor/spawn-ui/spawn-ui-react-<v>.tgz

Then `npx vite build` and `node tests/visual/regress.mjs --compare <base> --out <dir>`: every shot the
same to the pixel (tests/visual/README.md).

npm 11 (this PC) drops `node_modules/@spawn-ui/react/node_modules/date-fns` (base-ui's optional peer) from the
lock on every `npm i`; npm 10's `npm ci` (the Mac CI) wants it. Put that entry back after each install (as
commit 6cf3b09 added it) and check `git diff package-lock.json` shows only the tarball's name, version and integrity.
