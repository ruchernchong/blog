# Evidence

A post may only say what a source supports. Gather the sources before drafting.

## Allowed sources

- **The code as it is now**, in this repo or another repo the author points to.
- **Git history**: commits with their message bodies, in order, plus PRs and issues. For example `git log --format='%h %ad %s%n%b'` on the relevant paths.
- **Migrations, logs, error output and config.**
- **Official documentation**, for how a tool behaves. Link the exact page in the post.
- **Measurements taken while drafting**: a command or benchmark the agent runs to get a real number. The post says how it was measured.
- **The author's answers.**

Blog posts, forum answers and AI output are not evidence. They can point to a primary source, which is then read and cited instead.

## Without repo access

In a chat project (ChatGPT or Claude) with no repo, git or MCP access, ask the author to paste what the post needs: the diff, the commits, the error, the config, the docs page. Ask for all of it in one message. Treat only what was pasted, and the author's answers, as evidence.

## What only the author knows

Why they chose something, what they tried first, how long it took, a number nobody recorded. Collect these questions with the request for sources, in the same single message. Never fill a gap with a guess.

## Recording evidence

Keep a list while reading: each claim the post will make and its source (file, commit, link, measurement or "the author"). It becomes the **Confirmed** section of the hand-over.

## History

Check the order of events in git before writing a sequence. A commit date is when it landed, not when the idea came. If the order is unclear, ask.
