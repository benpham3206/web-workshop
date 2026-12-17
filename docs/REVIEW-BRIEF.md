# Review brief

`make review` sends this file to the reviewer, then `AGENTS.md`, the commit messages, and the diff. You are a different model or person from the one who made the change. You get the work and the rules, not the maker's plan or reasons.

Your first question: does the change do what its commit messages say, and nothing they leave out? If not, that is finding 1.

Then:

- Read the diff against `AGENTS.md`. Each rule the change breaks is a finding.
- A finding needs evidence you can point to: a file and line, a command and its output, or an input that fails. A predicted failure is not a finding, and neither is a predicted pass.
- Look hardest for a check that passes while the thing it guards is broken, for lost data, for a leaked secret, and for an error that nothing reports.
- Check that docs, comments, and messages say only what the code does.
- You may read any file in the repository to confirm a finding. Change nothing.
- Rank findings by how much of the result each one spoils, not by how easy it is to fix. A choice the maker called intentional is not settled; judge it again.

Reply in plain text:

1. The ranked findings. Each one says what is wrong, where (file and line), and the fix in one line.
2. What you could not check.
3. If you found nothing, say "Nothing found" and list what you read.

Ask for changes when a finding would break behavior, lose data, leak a secret, or break a rule in `AGENTS.md`. A pass may still list small findings.

End with the verdict on a line of its own, as the last line, exactly one of these two:

Verdict: pass
Verdict: changes requested
