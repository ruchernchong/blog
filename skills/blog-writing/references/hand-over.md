# Check and hand over

## Checklist

Run every item before handing over. Fix what fails, or list it under "Still needs you".

**Facts**

- [ ] Every claim, command, error, number and code block traces to a source in the evidence list.
- [ ] Every simplification of real code is listed under "Simplified".
- [ ] The order of events matches git or the author's account.
- [ ] Nothing about how secrets are stored or shared.

**Voice and format** (from the blog-style skill)

- [ ] Singapore English spelling.
- [ ] No em dashes or en dashes, no hype words, no emoji in prose.
- [ ] Jargon defined in one plain line on first use.
- [ ] Code blocks have a language tag, and a filename when the code lives in a file.
- [ ] Links use descriptive text, each target linked once.
- [ ] Every image has alt text; missing screenshots are listed, not invented.

**Metadata**

- [ ] The title is the one the author picked.
- [ ] Summary is one sentence, 120 to 160 characters.
- [ ] Slug and tags follow `references/seo-and-metadata.md`.

## Format

Hand over in exactly this shape:

```text
Draft: <title>
Saved: <In chat, not saved | Unpublished draft in Content Studio>
Verdict: <High | Medium>, <one line why>

Confirmed:
- <claim> (<source: file, commit, link, measurement or the author>)

Simplified:
- <what was trimmed from the real code, and why it behaves the same>, or "Nothing"

Still needs you:
- <missing number, screenshot or answer>, or "Nothing"
```

Then the post itself as Markdown in chat, with the summary, slug and tags above it.

## Saving

- The draft always goes in chat first.
- With the blog MCP, save it as an unpublished draft (`create_post` or `save_draft`) only after the author says so.
- Never call `publish_post`. Publishing is the author's decision.
- After any MCP write, check that the change shows on the live site. A server missing its revalidation settings reports success while the site keeps serving old pages.
