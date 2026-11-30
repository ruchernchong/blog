# Existing posts

Two flows: editing one post the author points to, and auditing many. Both report before changing anything.

## Editing one post

1. Read the post as it is now. With the blog MCP, use `get_post`; otherwise ask the author to paste it.
2. Rate it with `references/quality-rubric.md`.
3. Check it against its sources, as in `references/evidence.md`: code that contradicts the prose, outdated commands, dead links.
4. Check the voice with the blog-style skill.
5. Report the rating and a list of proposed changes. **Stop** until the author picks which to make.
6. Make only the approved changes and hand over as in `references/hand-over.md`. Keep the slug unchanged.

## Auditing many posts

1. Read every post from production, read-only. The database is the source of truth.
2. For each post, check factual errors, code that contradicts the prose, dead links and voice problems.
3. Rate each High, Medium, Low or Possible (with the fix it depends on).
4. Report the whole list before changing anything. The author decides what to fix, rewrite or drop.
5. Fix through the blog MCP (`update_post`), one post at a time, after approval.

## Removing a post

- `delete_post` is a soft delete that `restore_post` can undo. Use it only when the author asks.
- A permanent delete is a direct production write: show the SQL and the row count, and wait for approval.
