// PreToolUse hook (Bash and PowerShell), wired in .claude/settings.json.
//
// The rule .claude/rules/reviewed-merge.md lets an agent merge a pull request
// of this repository that was opened without staging, once the reviewer agent
// approved the commit being merged. A merge into main is published to
// production and a rule is only context, so this hook reads the pull request
// and refuses a `gh pr merge` unless all of this holds:
//   - the command is `gh pr merge <number> --squash --match-head-commit <sha>`;
//   - the pull request is open, is not a draft and lacks the label staging;
//   - <sha> is its head commit;
//   - it changes no file only the maintainer merges (see maintainerPaths);
//   - a comment of the owner of the repository carries the mark of an
//     approving review of that same commit:
//       <!-- forgespark-review: approve <sha> -->
// When all of it holds and the command is that merge alone, the hook allows
// it, so the agent merges without a question to the maintainer. A pull
// request it cannot read is refused. Any other command, or a pull request of
// another repository, passes untouched, and so does a command that only
// quotes a merge in the text of a here-document.

const { execFileSync } = require("node:child_process");

// The repository was renamed from software-factory-manager to forgespark on
// 2026-11-25; GitHub still answers to the old name, so both are matched.
const repositoryNames = ["dannilodms/forgespark", "dannilodms/software-factory-manager"];

// A pull request that changes one of these is merged by the maintainer.
const maintainerPaths = [
  { prefix: ".github/", why: "it changes the pipeline" },
  { prefix: ".claude/", why: "it changes the rules, hooks or agents of the agents themselves" },
  { prefix: "apps/api/migrations/", why: "it changes the database of production, and migrations only go forward" },
  { exact: "VERSION", why: "it is a release (ADR-0023)" },
  { exact: "CHANGELOG.md", why: "it is a release (ADR-0023)" },
];

const rule = ".claude/rules/reviewed-merge.md";

function normalized(text) {
  return String(text || "").replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();
}

// The checkout this session runs in (the main one or a worktree), spelled the
// way Windows writes it (c:/...) and the way Git Bash writes it (/c/...).
function repositoryPaths() {
  const project = normalized(process.env.CLAUDE_PROJECT_DIR);
  if (project === "") {
    return [];
  }
  const drive = /^([a-z]):\//.exec(project);
  return drive ? [project, `/${drive[1]}/${project.slice(3)}`] : [project];
}

// withoutHeredocs drops the text of every here-document of a command, and
// keeps the line that opens it. The text of a pull request or of a commit
// message, written to a file this way, may quote a command that this hook
// guards, and quoting one runs nothing. A here-document may be empty, its
// lines may end in CRLF, and `<<<` opens a here-string, which has no text.
function withoutHeredocs(command) {
  return String(command).replace(/((?<!<)<<-?[ \t]*(["']?)([A-Za-z_]\w*)\2[^\n]*)(?:\n[\s\S]*?)??\n[ \t]*\3[ \t\r]*(?=\n|$)/g, "$1");
}

function mergesPullRequest(command) {
  return /\bgh(\.exe)?["']?\s+pr\s+merge\b/i.test(command);
}

function inRepository(command, cwd) {
  const where = normalized(cwd);
  const what = normalized(command);
  return (
    repositoryPaths().some((path) => where.startsWith(path) || what.includes(path)) ||
    repositoryNames.some((name) => what.includes(name))
  );
}

// The one form the rule gives: the number, a squash, and the commit reviewed.
// `rtk` in front is the maintainer's output filter.
const mergeAlone = /^\s*(rtk\s+)?gh\s+pr\s+merge\s+(\d+)\s+--squash\s+--match-head-commit\s+([0-9a-f]{40})\s*$/i;
const mergeAnywhere = /\bgh(?:\.exe)?["']?\s+pr\s+merge\s+(\d+)\s+--squash\s+--match-head-commit\s+([0-9a-f]{40})(?=\s|$|[;&|)])/i;

function decide(permissionDecision, permissionDecisionReason) {
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision, permissionDecisionReason },
    }),
  );
}

function deny(reason) {
  decide("deny", `${reason} See the rule ${rule}.`);
}

// gh gives what the command printed, or null when it failed or took too long.
function gh(args, cwd) {
  const commands = ["gh", "C:\\Program Files\\GitHub CLI\\gh.exe"];
  for (const command of commands) {
    try {
      return execFileSync(command, args, {
        cwd,
        timeout: 15000,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        windowsHide: true,
      });
    } catch (error) {
      if (error.code !== "ENOENT") {
        return null;
      }
    }
  }
  return null;
}

function readPullRequest(number, cwd) {
  const fields = "state,isDraft,labels,headRefOid,changedFiles,files,comments";
  const printed = gh(["pr", "view", number, "--repo", repositoryNames[0], "--json", fields], cwd);
  if (!printed) {
    return null;
  }
  try {
    return JSON.parse(printed);
  } catch {
    return null;
  }
}

function maintainerReason(files) {
  for (const file of files) {
    const found = maintainerPaths.find((entry) =>
      entry.exact ? file.path === entry.exact : file.path.startsWith(entry.prefix),
    );
    if (found) {
      return `${file.path}: ${found.why}`;
    }
  }
  return "";
}

function approvedByReview(comments, commit) {
  const mark = `<!-- forgespark-review: approve ${commit} -->`;
  return comments.some((comment) => comment.authorAssociation === "OWNER" && String(comment.body).includes(mark));
}

function judge(input) {
  const command = (input.tool_input && input.tool_input.command) || "";
  const run = withoutHeredocs(command);
  if (!mergesPullRequest(run) || !inRepository(command, input.cwd)) {
    return;
  }
  const match = mergeAnywhere.exec(run);
  if (!match) {
    deny(
      "In this repository an agent merges only with `gh pr merge <number> --squash --match-head-commit <sha>`, " +
        "the full 40 characters of the commit the reviewer approved, in that order.",
    );
    return;
  }
  const number = match[1];
  const commit = match[2].toLowerCase();
  const pullRequest = readPullRequest(number, input.cwd);
  if (!pullRequest) {
    deny(`Could not read pull request #${number} with gh, so it is not merged.`);
    return;
  }
  if (pullRequest.state !== "OPEN" || pullRequest.isDraft) {
    deny(`Pull request #${number} is ${pullRequest.isDraft ? "a draft" : pullRequest.state.toLowerCase()}.`);
    return;
  }
  if ((pullRequest.labels || []).some((label) => label.name === "staging")) {
    deny(`Pull request #${number} has the label staging: the maintainer reviews and merges it.`);
    return;
  }
  if (String(pullRequest.headRefOid).toLowerCase() !== commit) {
    deny(`The head of pull request #${number} is ${pullRequest.headRefOid}, not ${commit}: review the new commit first.`);
    return;
  }
  const files = pullRequest.files || [];
  if (files.length !== pullRequest.changedFiles) {
    deny(`Pull request #${number} changes more files than gh lists, so its paths cannot be checked: the maintainer merges it.`);
    return;
  }
  const reason = maintainerReason(files);
  if (reason !== "") {
    deny(`The maintainer merges pull request #${number}, because of ${reason}.`);
    return;
  }
  if (!approvedByReview(pullRequest.comments || [], commit)) {
    deny(
      `Pull request #${number} has no comment with the mark of an approving review of ${commit}. ` +
        "Run the reviewer on this commit and post its report with the mark first.",
    );
    return;
  }
  if (mergeAlone.test(command)) {
    decide("allow", `The reviewer approved ${commit}, and the rule ${rule} lets the agent merge it.`);
  }
}

let raw = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  raw += chunk;
});
process.stdin.on("end", () => {
  let input;
  try {
    input = JSON.parse(raw || "{}");
  } catch {
    // A payload this hook cannot read is left to the other checks.
    return;
  }
  try {
    judge(input);
  } catch {
    deny("The hook that guards `gh pr merge` failed, so the pull request is not merged.");
  }
});
