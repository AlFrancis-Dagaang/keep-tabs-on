# Check which models the owner can pay for before choosing one
Date: 2026-12-23   Task: T-55
## What happened
The T-55 criterion said Sonnet 5.5, and I planned it as written. The owner has no paid AI Gateway credit and uses only the free Mistral model. T-54's plan already said this: its question about the model noted that Haiku needs prepaid credit. I asked "does your Gateway have paid credit?" instead of using that note, and the owner had to correct me.
## Root cause
I took the model name in the task criteria as given and priced it. I did not re-read what the repo already knew about the owner's AI budget.
## Rule
Before planning a feature that calls a model, read the earlier plans and decisions for which models the owner can use, and what they said about paid credit. If a criterion names a model the owner cannot pay for, use the free one, state the change in the plan, and change the criterion wording. Do not ask for something the repo already says.
## Applies when
Any task that adds or changes a model call, picks a model, or prices model use.
