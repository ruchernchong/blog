# Incident post

For something that broke: the symptom, how it was traced, the fix, and what stops it happening again.

```markdown
<Hook: the symptom as the reader would see it, in one or two lines.>

## <What broke>
The symptom, real error output, and who or what it affected.

## <How I found the cause>
The steps taken, in the order git or the author confirms, including dead ends.

## <The cause>
The root cause, explained so a non-specialist can follow.

## <The fix>
The change, as a diff or real code.

## <What stops it happening again>
Tests, checks, alerts or docs added. Leave out if nothing was added.

## <Closing heading>
What a reader should check in their own setup.
```

Never invent a timeline, impact or duration. Ask the author.
