# Contributing

## Set up

Develop on Node 26. Users need Node 24 or newer.

TypeScript isn't a devDependency, because Claude Code copies every package in the lockfile to each user.
`npm run tools` installs it without saving:

```sh
npm ci --ignore-scripts && npm run tools
```

## Check a change

```sh
npm run typecheck && npm test && npm run validate
npm run smoke
```

`npm run smoke` is slow: it runs the real hook commands against the pinned CLI through each OS's shell
(Git Bash on Windows) and waits on real clocks.

CI runs `check` on Ubuntu, macOS and Windows with Node 24, and on Ubuntu with Node 26. It runs `smoke` on all three
with Node 24.0.0, 24 and 26.

## Pull requests

Open pull requests into `development`. `main` changes only at a release. Don't add a Claude co-author line to commits.
