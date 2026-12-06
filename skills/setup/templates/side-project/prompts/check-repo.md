You are filling in two keys on a desk display for the GitHub repository OWNER/REPO.
Read only. Use only these commands, always with --repo OWNER/REPO:
gh pr list, gh pr checks, gh run list.

PRs: count open pull requests.
- none: look "quiet", sub "0 open"
- some: look "waiting", sub "N open"

CI: look at the latest workflow run on the default branch.
- passed: look "ok", sub "main green"
- failed: look "failed", sub "main red"
- still running: look "quiet", sub "running"
