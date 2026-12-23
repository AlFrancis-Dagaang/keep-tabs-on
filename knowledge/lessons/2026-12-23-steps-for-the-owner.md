# Give the owner one exact step at a time
Date: 2026-12-23   Task: T-53
## What happened
While fixing the Telegram webhook, I gave the owner multi-step instructions that left out where to do each step (Terminal vs this chat vs Vercel), what the result should look like, and that the token and the webhook secret are two different values. I also added commands and options they did not need (a Vercel log search, a second route to the same answer, a command to generate a secret before checking that it was needed). The owner mixed up the two values, pasted the token three times, and had to correct me more than once.
## Root cause
I wrote for the quickest path in my head, not for someone doing it by hand with the screen in front of them. I did not check each value against what the step needs before sending it.
## Rule
When the owner must do something by hand, send one step at a time. Each step says where to do it (which app or window), the exact thing to type or click, and what they should see after. Name each value once and say what it is and where it comes from. Skip any step, command or option the next result does not need. Check a value's availability (e.g. Vercel hides sensitive variables) before telling them to copy it.
## Applies when
Any instruction for the owner to run, paste or click something outside this session: secrets, webhooks, dashboards, one-time setup.
