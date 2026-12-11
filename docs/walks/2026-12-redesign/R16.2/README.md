# R16.2 — Business reasoning: do the model, the write-up and the app add up?

Written 11 Dec 2026 by the building session, as PRD 9.4 point 1 asks: read
Finance's model and the write-ups, check that they make sense together, and
raise a suggestion where they do not. **No price, allowance or limit was
changed** (`src/config/plans.ts` and `src/lib/plan.ts` are as on `main`).

What was read: Finance's `inputs.yaml` (as of 4 Dec), `gen.py`, `check.py`;
PRD 8.1, 8.2, 9.2, 9.4; the app's `src/config/plans.ts`, `src/lib/plan.ts`,
`src/lib/oc-pay.ts` and the payment webhook. Finance's model was run, and
Loki's real plans were run through its rules with its real costs
(`business-model-parity`, `loadBusinessModel`).

**The company's amounts are not in this file** (the repository is readable
outside the company; decision 7). Where a line says "on Business", the
figure is in Business › Financial model once the inputs file is on the
server, and in the session's private note on the owner's laptop
(`~/.loki/sessions/loki~7ab92eba-R16.2-business-reasoning.md`). Shares of a
price are here: they follow from public prices, the allowances in the code
and public fee lists.

| Question | What was checked | Conclusion |
|---|---|---|
| Does each plan pass "no sale loses money"? | Each paid plan's price against its payment fee, its included AI fully used, and a share of the server | **Yes, all three.** Serving a sale costs at most 40% (Personal), 39% (Pro) and 44% (Team) of its price; Finance's ceiling is 55% |
| Do the prices cover the costs? | What a sale leaves, against the known monthly costs | **Per sale, yes. In total, not yet:** nobody pays today, so the known costs are not covered. How many sales cover them is on Business (the PRD's "24 Personal, 10 Pro or 5 Team" is out of date, see below) |
| Is the business sustainable? | The same, with the cost Finance marks unknown | **Not yet, and the model says so honestly.** One cost has no amount (a subscription) and is left out of the total, with a note wherever the total is shown |
| Does included AI stay under Finance's rule (at most 30% of the price)? | The AI a pass includes in the app (USD 5, 15, 40), plus OpenRouter's 5.5% on credits, at Finance's exchange rate | **No for Pro and Team.** Personal 29.9%, **Pro 33.6%, Team 39.9%**. Personal passes by a hair: above 0.853 CHF to the dollar it fails too. **Suggestion 22** |
| Do the three places that state the AI share agree? | Finance's file, `lib/plan.ts`, PRD 8.2 | **No: three answers.** Finance's file assumes exactly 30% for every Loki plan (it does not know the app's allowances). The code's own note says 35%, 40%, 47% (it counts a dollar as a franc). PRD 8.2 repeats the code's. At Finance's rate it is 29.9%, 33.6%, 39.9% |
| Is there one source for prices and included AI? | Where Pricing, Business and the model read them | **Now yes, for the app.** The model reads the price and the included AI from the same files Pricing reads (`lokiPlans`); a test holds them equal. Finance's own file still carries its own list of Loki's plans for the cross-product admin. **Suggestion 23** |
| Do Finance's plans for Loki match what is sold? | `inputs.yaml` plans against `plans.ts` | **Not quite.** Prices match (15, 40, 90). Finance calls the first "Solo", the app "Personal". Finance also has a paid "own key" plan at CHF 9; the app has no such plan, and PRD 8.2 says own keys are not charged. **Suggestion 24** |
| Do the ways to charge match what is built? | PRD 8.2 against the code | **Yes, with one gap.** Built: a pass on the Bitcoin rail through OrangeCat (its webhook grants once however often it arrives, tested 11 Dec), plans granted by hand, and a switch that keeps paying off (`LOKI_PAYMENTS_OPEN`). Card and TWINT are not built, as 8.2 says. The gap: Finance prices Loki's fee as a card payment (2.9% plus CHF 0.30), a rail that is not built; the fee of the rail that is built is not in Finance's file |
| Are the write-up's own figures current? | PRD 8.2 against Finance's file of 4 Dec | **No.** 8.2 gives the monthly tools cost from receipts of 21 Oct and break-even counts made from it; Finance's file of 4 Dec has a higher total, so the counts are higher too. 8.2 says 19 users, Finance's file 7. The write-up on Business should take these from the model and the metrics, not from typed numbers. **Suggestion 25** |
| Is Team priced for a team? | 8.2, `plans.ts` | **Open, as 8.2 says.** One price for the account, AI shared by its seats; a per-seat price is asked of Finance before the first multi-seat sale. The model treats Team as one sale |

## What was built from this

- The model takes Loki's plans from the app (one source), so its checks run
  on what is really sold. With Finance's inputs on the server, Business
  shows "2 of 12 checks fail" and names them. That is the truth, and it is
  the owner's to resolve: lower the allowances, raise the prices, or say
  that Loki's rule is not 30%.
- Nothing else. The suggestions are on the PRD page (22 to 25).
