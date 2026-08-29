# Contributing to Weave

This is the workflow for getting a change into the repo. Every change goes onto
its own branch, gets pushed, and lands in `main` through a reviewed pull
request. Nobody pushes straight to `main`.

## Before your first change

Read **`CLAUDE.md`** and **`AGENTS.md`** at the repo root. They are the build
contract: stack, conventions, and the Next.js 16 specifics that differ from
older versions. If your task ever conflicts with `CLAUDE.md`, flag it rather
than silently diverging.

## One-time setup

1. **Prerequisites:** Node v24 and npm, git, and a GitHub account.
2. **Repo access:** ask Jesse to add you as a collaborator on
   `jey-breeze/jobmatch`. (If you would rather not be a collaborator, fork the
   repo instead and open pull requests from your fork. The per-change steps
   below are identical; you just push to your fork's remote.)
3. **Authenticate as yourself.** When git asks for credentials, use your own
   GitHub login (a personal access token, `gh auth login`, or an SSH key).
   Never reuse someone else's token.
4. **Clone and install:**
   ```bash
   git clone https://github.com/jey-breeze/jobmatch.git
   cd jobmatch
   npm install
   ```
5. **Environment:** copy the template and fill it in with the real values,
   which Jesse will send you through a secure channel (not email, not the
   repo, not a chat log):
   ```bash
   cp .env.example .env.local
   ```
   `.env.local` is gitignored and holds secrets. **Never commit it**, and never
   paste its values into a commit, a comment, or a pull request.
6. **Confirm it runs:**
   ```bash
   npm run dev
   ```
   Open http://localhost:3000. If the app loads, you are set up.

## Making a change (every time)

1. **Start from the latest `main`:**
   ```bash
   git checkout main
   git pull
   ```
2. **Create a branch** with a short, kebab-case, descriptive name:
   ```bash
   git checkout -b fix-tracker-drag
   ```
   Keep one logical change per branch. Smaller branches are easier to review.
3. **Make your edits**, following the conventions in `CLAUDE.md`.
4. **Verify before you push.** All three must pass:
   ```bash
   npm run typecheck
   npm run build
   npm test
   ```
   If any fail, fix them first. A branch that does not build will not be merged.
5. **Commit:**
   ```bash
   git add -A
   git commit -m "Fix tracker cards going blank on drag"
   ```
   Write the subject in the imperative ("Add", "Fix", "Remove"), present tense,
   describing what the change does.
6. **Push your branch:**
   ```bash
   git push -u origin fix-tracker-drag
   ```
7. **Open a pull request.** The push prints a link like:
   ```
   https://github.com/jey-breeze/jobmatch/pull/new/fix-tracker-drag
   ```
   Open it in the browser, add a title and a short description of what changed
   and why, and click **Create pull request**.
8. **Wait for review.** Jesse reviews and merges. Do not merge your own PR and
   do not push to `main` directly.
9. **After it merges**, sync and clean up:
   ```bash
   git checkout main
   git pull
   git branch -d fix-tracker-drag
   ```

## House rules

- **Never commit secrets** or `.env.local`.
- **Never push to `main`.** Everything goes through a pull request.
- **One logical change per branch/PR.**
- **Verify locally** (`typecheck`, `build`, `test`) before pushing.
- **Style:** no em-dashes in code comments, commit messages, or UI copy.
  Restructure the sentence instead.
- **Tests:** pure logic (feature scoring, learning updates, normalization) must
  have unit tests. Do not write tests that hit the network or a live database.
