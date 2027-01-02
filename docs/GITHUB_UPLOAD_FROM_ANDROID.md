# Publish the USEME repository from Android

This guide publishes the existing Git history, not just a folder snapshot. No GitHub password or access token is stored in the repository.

## 1. Create an empty GitHub repository

On GitHub, create a new repository named `USEME` (or another name you choose). For the first push, leave it empty: do not initialize it with a README, licence, or `.gitignore` because the project already contains these files.

Keep the repository **Private** until the legal owner, contributor assignments, and third-party/open-source licence inventory have been reviewed. Making a GitHub repository public is not the same as launching the customer application.

## 2. Copy the Git bundle to the phone

Download `USEME-termux-github-kit.zip` from the project handoff, extract it, and copy `USEME-service-catalog.git.bundle` into the phone's `Download` folder. The bundle preserves the Git commit history.

## 3. Install Git in the Android terminal environment

```bash
pkg update -y && pkg upgrade -y
pkg install git openssh -y
termux-setup-storage
```

Allow Termux storage access when Android asks.

## 4. Set up SSH authentication (recommended)

Use the same email address as your GitHub account if convenient:

```bash
ssh-keygen -t ed25519 -C "YOUR_GITHUB_EMAIL"
cat ~/.ssh/id_ed25519.pub
```

Copy the complete public-key line printed by the second command. On GitHub, open **Settings → SSH and GPG keys → New SSH key**, paste it, and save. Then test:

```bash
ssh -T git@github.com
```

The first connection may ask you to confirm GitHub's host fingerprint. Verify it against GitHub's published SSH fingerprints before accepting. Never share `~/.ssh/id_ed25519` (the private key); only the `.pub` public key goes to GitHub.

## 5. Clone the bundle and push

```bash
mkdir -p ~/projects
cd ~/projects
cp ~/storage/downloads/USEME-service-catalog.git.bundle .
git clone USEME-service-catalog.git.bundle USEME
cd USEME
bash scripts/publish-repository-from-android.sh
```

When prompted, enter the SSH URL of the empty repository, for example:

```text
git@github.com:YOUR-USERNAME/USEME.git
```

The script changes the bundle's local `origin` to your GitHub URL, renames the current release branch to `main`, checks for uncommitted changes and obvious tracked secret files, and pushes `main`.

## 6. Verify on GitHub

Open the repository page and confirm that the `main` branch contains the source, tests and documentation. The GitHub Actions workflow under `.github/workflows/ci.yml` should run the syntax checks and test suite after the push.

## Optional: run tests locally on the phone

The project requires Node.js 22.9 or newer. Install the Termux LTS package and confirm its version first:

```bash
pkg install nodejs-lts -y
node --version
npm --version
```

If `node --version` is older than `v22.9.0`, do not run the app with that version; update Termux packages or use a compatible Node.js 22+ environment. Then:

```bash
npm run check
npm test
```

The project uses Node's built-in SQLite support and may print an experimental-feature warning. The tests create temporary databases; do not upload a real `.env`, local database, user data, or uploaded customer evidence.

## Future updates

After making and testing a change in your local clone:

```bash
git status
git add .
git commit -m "Describe the change"
git push
```

Review `git status` before every push. Never commit `.env`, API keys, private SSH keys, production databases, user uploads, or personal information.
