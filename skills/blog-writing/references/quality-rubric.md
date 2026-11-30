# Quality rubric

Rate every idea, and every existing post, High, Medium or Low. The rating is judged against an outside standard, not the author's taste: Google's guidance on [creating helpful, reliable, people-first content](https://developers.google.com/search/docs/fundamentals/creating-helpful-content), applied to a personal technical blog.

## The gate question

**Could this post exist if the work had not been done?** If yes, it is Low, whatever else it has.

## Questions

Answer each yes or no from the idea and the evidence.

**First-hand experience**

1. Does it come from work the author did: code written, a system run, a decision made?
2. Does it show something only that work revealed: a real error, a measured number, a constraint, a dead end?

**Original value**

3. Does it add information, analysis or a decision that is not in the official docs?
4. Does it go beyond the obvious, so a reader who already searched still learns something?
5. Would a reader bookmark it or send it to a colleague?

**Reader's goal**

6. Does it have one clear purpose, a problem the reader can recognise?
7. Can the reader reach their goal from the post alone, or with the linked sources?
8. Will it still be true and useful in a year?

**Trust**

9. Can every claim be traced to code, git, logs, docs or the author?
10. Can the useful part be published without private code, secrets or employer details?

## Warning signs

Each of these pulls the rating down one level:

- It mostly restates or summarises documentation or other posts.
- It is written because a topic or release is trending, or is tied to a date.
- It is one snippet or one setting, with nothing chosen, measured or changed around it.
- It promises an answer the work did not reach, such as a decision whose outcome is not known yet.
- It needs screenshots, numbers or assets that do not exist.

## Rating

| Rating | Rule |
| --- | --- |
| High | Passes the gate, yes to questions 1, 2, 3, 6, 9 and 10, mostly yes to the rest, no warning signs. |
| Medium | Passes the gate, but one or two answers are no or one warning sign applies, and a named change would fix it. |
| Low | Fails the gate, or is no to question 1, 9 or 10, or has two or more warning signs. |

For an existing post, use **Possible** when a Medium or Low post would become High after a named fix.

Always state the rating with a one-line reason and, for Medium, the change that lifts it to High.
