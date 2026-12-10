// Tests of the two PreToolUse hooks, run with `node --test .claude/hooks/hooks.test.js`.
// Each test gives a hook the payload Claude Code would and reads its answer.
// No command here reaches GitHub: the hooks answer these before they read a
// pull request.

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const path = require("node:path");
const { test } = require("node:test");

const project = "C:/work/forgespark";

// decision gives "deny", "allow", or "" when the hook leaves the command alone.
function decision(hook, command) {
  const result = spawnSync(process.execPath, [path.join(__dirname, hook)], {
    input: JSON.stringify({ cwd: project, tool_input: { command } }),
    env: { ...process.env, CLAUDE_PROJECT_DIR: project },
    encoding: "utf8",
  });
  assert.equal(result.status, 0);
  return result.stdout === "" ? "" : JSON.parse(result.stdout).hookSpecificOutput.permissionDecision;
}

const quotedInAHeredoc = (quoted) => `cat > body.md <<'EOF'\nBefore: \`${quoted}\` was refused.\nEOF\ngit status`;

test("a merge that names no commit is refused", () => {
  assert.equal(decision("reviewed-merge.js", "gh pr merge 29 --squash"), "deny");
});

test("a merge quoted in the text of a here-document is left alone", () => {
  assert.equal(decision("reviewed-merge.js", quotedInAHeredoc("gh pr merge 30 --squash")), "");
});

test("a merge run after a here-document is still refused", () => {
  assert.equal(decision("reviewed-merge.js", `${quotedInAHeredoc("some text")}\ngh pr merge 29 --squash`), "deny");
});

test("a merge on the line that opens a here-document is still refused", () => {
  assert.equal(decision("reviewed-merge.js", "gh pr merge 29 --squash --body-file - <<EOF\ntext\nEOF"), "deny");
});

test("a merge run after an empty here-document is still refused", () => {
  const command = "cat > a <<EOF\nEOF\ngh pr merge 29 --squash\ncat > b <<EOF\ntext\nEOF";
  assert.equal(decision("reviewed-merge.js", command), "deny");
});

test("a merge run after a here-string is still refused", () => {
  const command = "cat <<<EOF\ngh pr merge 29 --squash\ncat > b <<EOF\ntext\nEOF";
  assert.equal(decision("reviewed-merge.js", command), "deny");
});

test("a merge quoted in a here-document whose lines end in CRLF is left alone", () => {
  assert.equal(decision("reviewed-merge.js", quotedInAHeredoc("gh pr merge 30 --squash").replaceAll("\n", "\r\n")), "");
});

test("gh pr create run after an empty here-document is still refused", () => {
  const command = "cat > a <<EOF\nEOF\ngh pr create --title x\ncat > b <<EOF\ntext\nEOF";
  assert.equal(decision("staging-question.js", command), "deny");
});

test("a pull request opened without the answer to the staging question is refused", () => {
  assert.equal(decision("staging-question.js", "gh pr create --title x"), "deny");
});

test("a pull request opened with the answer is left alone", () => {
  assert.equal(decision("staging-question.js", "STAGING_QUESTION=without gh pr create --title x"), "");
});

test("gh pr create quoted in the text of a here-document is left alone", () => {
  assert.equal(decision("staging-question.js", quotedInAHeredoc("gh pr create --label staging")), "");
});

test("an answer quoted in a here-document does not stand for the answer", () => {
  const command = `${quotedInAHeredoc("STAGING_QUESTION=without")}\ngh pr create --title x`;
  assert.equal(decision("staging-question.js", command), "deny");
});
