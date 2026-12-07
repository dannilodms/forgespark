---
status: accepted
---

# An agent merges a pull request that a reviewer agent approved

Until 2026-12-07 the maintainer reviewed and merged every pull request. The maintainer does not write the code, agents do, and reading each change by hand held all of them, the small ones included. From that day a pull request opened without staging is reviewed by a second agent and merged by the agent that opened it. The maintainer reviews the pull requests sent to staging, where a change can be looked at as it runs.

- **The question decides.** The question that opens a pull request already offers staging (ADR-0019). Its answer now also says who reviews and merges: with staging, the maintainer; without it, the agents.
- **A reviewer that did not write the change.** The review is done by an agent started for it, which gets the pull request and the ticket and not the author's reasons. It only reads. Its report ends in a verdict, approve or changes requested, and only a problem of correctness, security, spec, a written rule or a missing test blocks.
- **The report is on the pull request.** The agent that opened the pull request posts the report as a comment, with a mark that names the verdict and the commit reviewed. The comment is the record of why the pull request was merged.
- **The commit reviewed is the commit merged.** The merge names the commit, and GitHub refuses it when the head moved. A new commit needs a new review.
- **Three reviews.** The author fixes what blocks and a new reviewer reads the result. After the third review with a blocking finding the pull request goes to the maintainer.
- **What stays with the maintainer.** A pull request that changes the pipeline (`.github/`), the rules, hooks and agents of the agents (`.claude/`) or the migrations of the database; a release (ADR-0023); one that creates a cost at a provider or needs a value set by hand in production. These are reviewed by the agent all the same.
- **A hook holds the conditions.** A rule is only context to an agent, so a hook of the repository refuses a merge by an agent that has the `staging` label, changes one of those paths, or lacks the approving mark for its head commit.

## Considered Options

- **The maintainer merges everything, as before.** Nothing reaches production unread by a person, and every change waits for one.
- **The agent merges, after asking the maintainer each time.** The maintainer would decide each publish without reading the code, which adds a wait and little judgement.
- **A reviewer published by someone else.** A general prompt that does not know the standards, the ADRs or the design system of this repository, and that changes without notice.
- **An approving review of GitHub by a second account or a GitHub App.** The ruleset could then require it, and the merge would not depend on a hook on the maintainer's machine. It needs a second identity with its own token, and the reviewer runs on this machine either way.
- **Merge when the checks pass, with no review.** The checks do not read for what they were not written to catch.
- **Auto-merge of GitHub.** It merges when the checks pass, whatever the review said later, and it is off in the repository.

## Consequences

- A change can reach production with no person having read it. What stands between it and production is the checks, the reviewer and the paths the maintainer kept.
- The reviewer is the same model as the author and may share its blind spots. A fresh context and the written standards reduce that; they do not remove it.
- Nobody looks at a screen in a pull request without staging, so a change to the interface is recommended to staging.
- The token of `gh` on the maintainer's machine needs Contents write to merge, which it did not have while agents never merged. With it, the token can also push to branches; the ruleset of `main` still refuses a direct push.
- The mark and the hook guard against an agent that forgets a step, not against one that means to pass them: both run under the maintainer's account.
- The ruleset of `main` does not change: no approving review is required, and `Checks` is.
