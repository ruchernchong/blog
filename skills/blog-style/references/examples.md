# Before and after

Written examples of each rule. They are models, not quotes from published posts, and the facts in them are placeholders.

## Opening

Before:
> In today's fast-paced world of web development, environment variables are more important than ever. In this post, we will explore how to manage them.

After:
> Every project I work on needs a different set of environment variables. I got tired of exporting them by hand, so I let the shell load them for me.

## Broad audience

Before:
> The Worker verifies the JWT against the JWKS and 401s on a mismatch.

After:
> The Worker checks each access token against the public keys the auth server publishes, its JWKS. If the token does not match, the request is rejected with a 401.

## Dashes

Before:
> I moved the server to Workers — mostly for cold starts — and it paid off.

After:
> I moved the server to Workers, mostly for cold starts. It paid off.

## Hype and hedging

Before:
> This is a very powerful approach that could arguably make your builds blazingly fast.

After:
> Builds went from 4 minutes to 90 seconds.

(Only with the real, measured numbers. Without them, cut the claim.)

## Passive voice

Before:
> The bug was fixed by changing the SSL mode.

After:
> I fixed it by switching the zone's SSL mode to Full (strict).

## Trade-off list

Before:
> There are several options. One option is to wait, which might be okay. Another option could be to fork, which may potentially be better.

After:
> - Wait for upstream: no effort, but the release stays blocked.
> - Override the dependency: quick, but breaks if the version is pinned.
> - Fork and patch: more work, unblocks the release today.
>
> Given this, I forked and patched.

## Code framing

Before:
> Here is the code:
>
> ```
> export AWS_PROFILE=dev
> ```

After:
> direnv loads this file whenever I enter the project folder.
>
> ```sh .envrc
> export AWS_PROFILE=dev
> ```
>
> Leaving the folder unloads it again.

## Links

Before:
> You can read more about it [here](https://direnv.net).

After:
> The [direnv documentation](https://direnv.net) lists every shell it supports.

## Ending

Before:
> In conclusion, we learned how to set up direnv, how to write an .envrc file and how to use it. That is all for this post!

After:
> If you switch between projects all day, let the shell carry the context. You stop exporting variables by hand, and you stop leaking one project's settings into another.
