---
name: blog-writing
description: >
  Runs the fixed process for every blog post on ruchern.dev, from an idea to a
  draft ready for the author: start from real work, rate the idea High, Medium
  or Low, gather evidence, agree the kind, outline and title, draft, check and
  hand over. Also covers editing one existing post and auditing many. Use when
  asked for post ideas, whether a topic is worth writing, or to outline, draft,
  edit, review or audit a ruchern.dev post. Works with or without repo and blog
  MCP access. Use the blog-style skill alongside it for voice and formatting.
  Not for marketing copy.
---

# Blog Writing (ruchern.dev)

Posts are evergreen technical write-ups of work the author has actually done. Evergreen means a lasting problem solved through real work, not a lasting topic. Readers range from engineers looking for a fix to hiring managers, the author's future self and AI agents, so a post must make sense to a broad audience.

Follow the six steps in order. At every **Stop**, wait for the author's answer. Outside the stops, ask whenever something is unclear rather than guess, and put every question for the author in **one** message.

## Step 1: Start from the work

The author brings work, not just a topic: a commit, PR, migration, issue, incident or decision. If they bring only a topic, ask what work it came from. **Stop.** No work, no post.

## Step 2: Triage

Rate the idea High, Medium or Low with [references/quality-rubric.md](references/quality-rubric.md), and give a one-line reason.

- **High:** continue.
- **Medium:** name what would lift it to High. **Stop** until the author says to go on.
- **Low:** say why and what is missing. **Stop.** Do not draft.

Re-rate after step 3 if the evidence changes the picture.

## Step 3: Gather evidence

Read the sources before writing a word: [references/evidence.md](references/evidence.md). With no repo access, ask the author to paste what is needed. Ask everything only the author knows in the same message. **Stop** until they answer.

## Step 4: Plan

Propose, in one message:

- The kind of post and its outline, from a template in `assets/` (decision, incident, build, setup, or freeform when none fits).
- Two or three title options, the summary, slug and tags, following [references/seo-and-metadata.md](references/seo-and-metadata.md).

**Stop** until the author picks the title and approves the outline.

## Step 5: Draft

Write the post with the blog-style skill. Every claim, command, number and code block comes from step 3.

## Step 6: Check and hand over

Run the checklist and hand over in the fixed format in [references/hand-over.md](references/hand-over.md). The draft goes in chat as Markdown. Save it as an unpublished draft through the blog MCP only after the author says so. Never publish.

## Never

- Invent an event, fix, incident, motive, feeling or number. If a section needs something that has not happened, leave the section out.
- Write history from inference. Check the order in git, or ask, before writing "first I did X".
- Put an assumption into the prose silently. It goes under "Still needs you".
- Write about how secrets are stored or shared. The blog and its repo are public.
- Hand over a Low draft.

## Existing posts

To edit one post or audit many, follow [references/existing-posts.md](references/existing-posts.md).
