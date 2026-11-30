# Formatting

The blog renders MDX with GitHub-flavoured Markdown, Shiki code highlighting and Mermaid diagrams. Posts have no frontmatter; title, summary, slug and tags are separate fields.

## Code blocks

- Always a language tag. Never an unlabelled fence.
- Add the filename after the tag when the code lives in a file: ` ```ts src/lib/auth.ts`, ` ```json package.json`, ` ```text .env.example`.
- Omit the filename only for genuinely fileless snippets: a one-off shell command, a REPL line.
- Use real code from the evidence. Trim to what matters; every trim is listed under "Simplified" in the hand-over.
- After a command, show its real output or error when it helps the reader. Use a `text` block.
- To show a change, use a `diff` block with only the relevant lines.
- One sentence before a block, one after. No walls of code: split long snippets with a line of prose.
- Inline code for file names, commands, functions, flags and environment variables.

## Links

Follow the common technical writing convention (as in Google's developer documentation style guide):

- Link inline, where the claim is made. No reference list at the end.
- The link text names the target: "the [direnv documentation](https://direnv.net)", never "click here", "this" or a bare URL.
- Link each target once, where it is most useful.
- Keep punctuation outside the link and do not put link text in quotation marks.
- Prefer primary sources: official docs, the PR, the issue, the commit.
- Define a term in a line rather than link to a page that defines it.

## Images and screenshots

- Text first. A code block, table or list beats a screenshot of text.
- Never invent or describe a screenshot that does not exist. Leave a placeholder and list it under "Still needs you".
- Every image has alt text that says what it shows, not "screenshot".

Placeholder form:

```markdown
![Vercel dashboard showing the Active CPU chart for November](TODO: screenshot from the author)
```

## Diagrams

- Mermaid is allowed for flows, sequences and architecture.
- Build it only from the real code or config. Every box and arrow must exist.
- Keep it under about ten nodes. Write one sentence before it saying what it shows.

```mermaid
sequenceDiagram
  Client->>Worker: POST /mcp with bearer token
  Worker->>Auth: Fetch JWKS
  Auth-->>Worker: Keys
  Worker-->>Client: Result
```

## Emphasis

- Italics for a term being defined or light emphasis.
- Bold rarely. Never ALL CAPS.
- No emoji.
