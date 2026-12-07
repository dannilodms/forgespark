---
description: A pull request opened without staging is reviewed by the reviewer agent and, once approved with the checks passing, merged by the agent that opened it; some pull requests stay with the maintainer
---

# A pull request without staging is reviewed and merged by agents

Whenever an agent opened a pull request in this repository with the answer "without staging" to the question of [staging](staging.md), it has the agent `pull-request-reviewer` review it, posts the report on the pull request and, once the report approves the head commit and the checks pass, merges it. A pull request opened with staging is reviewed and merged by the maintainer.

Reason: the maintainer does not write or read every change, and reviewing each pull request by hand held all of them. A merge into `main` is published to production (ADR-0019), so nothing is merged that a second agent, which did not write it, has not read. The report stays on the pull request as the record of why it was merged (ADR-0028).

Apply proactively — without the maintainer having to ask.

## What the answer covers

The answer "without staging" approves, for that pull request: the push, the commits and pushes that fix what the review or a failed check asks for, and the merge. A fix commit takes only the files the fix touched, by path. Anything else on the branch is a new question.

## What only the maintainer merges

The pull request is reviewed and the report posted all the same. Then the agent says the merge is the maintainer's, and why. This is so when the pull request:

- has the label `staging`;
- changes a file under `.github/`, `.claude/` or `apps/api/migrations/`, or `VERSION` or `CHANGELOG.md` (a release, ADR-0023);
- once in production, creates something at an outside provider or makes one cost more ([provider-cost-approval](provider-cost-approval.md));
- needs a value set by hand in production before the merge, such as a new variable in `.env.example`;
- still has a blocking finding after the third review.

When the agent knows this before it opens the pull request, the question says that the merge stays with the maintainer.

## The review

1. Wait for the checks: `gh pr checks <n> --watch --fail-fast`, in the background. A check that fails is fixed first; the reviewer reads a commit whose checks pass.
2. Start the agent `pull-request-reviewer` with the number of the pull request, the ticket or spec the work came from, and nothing about why the change is right. In a session that started before the agent existed in the checkout, start a `general-purpose` agent told to read `.claude/agents/pull-request-reviewer.md` and follow it.
3. Post the report as it came, with `gh pr comment <n> --body-file <file>`, and one line added at its end, with the full head commit the reviewer read:
   - `<!-- forgespark-review: approve <sha> -->` when the verdict is `approve`;
   - `<!-- forgespark-review: changes <sha> -->` when it is `changes requested`.
4. With changes requested: fix each blocking finding. A finding that looks wrong is not dropped by the author: answer it in a comment on the pull request, and the next review judges the answer. Commit, push, wait for the checks, and start a new reviewer, giving it the earlier report.
5. Three reviews at most. After the third with a blocking finding, stop and hand the pull request to the maintainer with what is still open.

## The merge

1. Merge with `gh pr merge <n> --squash --match-head-commit <sha>`, the commit of the approving mark. GitHub refuses it if the head moved, and deletes the branch after the merge.
2. The hook `.claude/hooks/reviewed-merge.js` reads the pull request and refuses a `gh pr merge` of this repository that is not in that form, that has the label `staging`, that changes one of the paths above, or whose head commit has no approving mark in a comment of the owner. Do not write the mark by hand to pass it: it stands for a report the reviewer wrote about that commit.
3. Follow the run of `main`: `gh run list --workflow ci.yml --branch main --limit 1`, then `gh run watch <id> --exit-status` in the background. A run that fails on `main` is reported at once, since it is what publishes to production.
4. Report to the maintainer, in Portuguese: the link of the pull request, the verdict and how many reviews it took, the findings that were not blocking and were left, and how the run of `main` ended. Leave the local branch; say it is still there.
