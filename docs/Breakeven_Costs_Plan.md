# Breakeven, running costs and partner pay: open issues and phases

Discussed 11–19 Dec 2026. Data from the DB backup `db backups/dairy_2026-12-18_212935.sql` (to 17 Dec).

## Where the farm stands (normal month, Dec 2026)

| | ₹ / month |
|---|---|
| Milk: 63 L/day × ₹40 × 30 | 75,600 |
| Concentrate (ration plan bag prices) | 44,000 |
| Fodder, dry grass, bran | ~8,000 |
| Family partner pay (Lokesh) | 20,000 |
| Vet | 3,000 |
| **Left** | **≈ 0** |

The family asked for a ₹15,000/month helper. Today that would be a ₹15k/month loss. It's covered by any one of: 20 L/day sold direct at ₹65–70, or ~75 L/day sold, or +2 milking cows (~₹1.5 lakh).

## Issues

1. **Breakeven screen (built, NOT committed, NOT verified with real data).**
   Efficiency → Breakeven tab. What the user asked for: zero explanation text, few colours, readable by family members.
   - Main view: one "Every month" receipt (Milk − Feed − Fodder − Salary − Vet = Left), a "+ Helper ₹15,000" box showing Left and the ways to cover it, and a **Milestones** button.
   - Milestones page: numbered steps (Breakeven, Hire a helper, ₹20k profit, 100 L a day, Investment back in 5 years, Processing unit). Each shows a ✓ or a month at the current pace, the ways to get there (litres / direct sales / cows + capital), an action line and 📄 paperwork. Editable; saved in the new `farm_milestones` table (created by ddl-auto on the shared DB).
   - Files: `BreakevenService.java`, `BreakevenController.java`, `FarmMilestone.java`, `FarmMilestoneRepository.java`, `BreakevenServiceTest.java` (5 tests pass), `dairy-ui/lib/breakeven.ts`, `dairy-ui/components/efficiency/BreakevenTab.tsx`, tab added in `dairy-ui/app/efficiency/page.tsx`.
   - Concentrate cost is priced cow by cow from the ration plan (`/ration` + bag prices). Fodder is a 90-day average of feed bills whose text says grass/fodder/bran/… This keyword match is a stopgap until issue 2 is done.

2. **Feed sub-types on expenses.** When category = Feed, pick a type: Concentrate, Dry grass, Green fodder, Bran, Mineral mix, Calf feed …, plus **quantity + unit** (e.g. dry grass, 1 roll, ₹350, ~25–30 kg). This gives cost per kg/roll, proper running-cost lines, and replaces keyword guessing. Medicine stays under Vet. Old Feed entries need a one-time mapping (from their descriptions).

3. **Feed paid vs feed eaten.** Bulk bills (Cargill ₹46,840 on 15 Dec, dry grass ₹20,650) distort any one month. Cargill bill #2947 (₹46,795) was split by hand into ₹20,000 (4 Nov) + ₹26,795 (3 Dec). Proposal: enter bills in full on the day paid and never split them. Do a 5-minute **month-end stock count** (bags, rolls), then feed eaten = opening stock + bought − closing stock.

4. **Partner pay (Lokesh).** Salary rule: DYNAMIC, 50% of the month's profit (milk earned − cattle bills *paid*), audit amount ₹20,000, ₹67k advance recovered at ₹3,350/month. The user guarantees a ₹20k minimum. Switch profit to *feed eaten* (issue 3). **Open decision:** when 50% of profit < ₹20k, does the farm absorb the top-up, or is it recovered from later months above ₹20k? At ~63 L/day the floor is effectively his salary; his share only exceeds ₹20k above ₹40k profit (~+30 L/day).

5. **Cost tracker "Income received" = ₹0 for Nov/Dec.** The bank feed holds one Kotak CSV only (5–28 Oct, one society credit of ₹22,900). Months from Oct onward use bank data, so months without an import show 0 (`LedgerCostTracker.tsx:59`). Fix: show the AMCS estimate where a month has no statement, and/or import the Nov–Dec Kotak CSVs.

6. **Owner investment in calves and heifers.** The user is the sole investor and owns the herd. Young-stock costs (their share of Cargill bills, e.g. Calf Grower; their medicines) are the owner's investment and must stay out of Lokesh's profit share. Today the user does this by cutting the amount from the bill and marking it "unaccounted". That hides it from every report, so the cost of raising calves and heifers can't be seen. Proposal:
   - On an expense (and later on each feed line, phase 2), choose **who it's for: Milking herd** (counts in running cost and the partner share) or **Calves & heifers** (owner investment), optionally per animal (expenses already have `herd_id`). Keep "unaccounted" only for money that truly never went through the farm.
   - Feed young stock eat can also be worked out automatically from the ration plan (the heifer and calf batches, e.g. 3 heifers × Calf Grower ≈ ₹56/day each), so the bill needs no manual split.
   - Optionally count milk fed to calves (milk dispatches of type CALF, e.g. 54 L in Nov) at the milk price.
   - Track each animal's **raising cost to date**. When a heifer calves, that becomes her cost to the owner (compare: buying a cow ≈ ₹76,500). On Breakeven, show "Calves & heifers ₹X a month" as its own line, apart from the milking herd's Left.
   - **Decided (19 Dec):** dry cows (e.g. Radha) count with the **milking herd**: their costs are running costs and count in the partner share. Only calves and heifers that haven't calved yet are owner investment.

7. **Farm-level actions (from the review).** Yield per cow ~7–9 L (Lakshmi 20 L shows the potential). Keep feed steady (SNF 7.7 → 8.6 after Cargill moved the price ₹33 → ₹40). Fat is stuck at 3.2%: more dry fodder. Inseminate within 60–90 days of calving. Start direct sales (FSSAI basic registration). Park side projects. Radha calves ~17 Jan (+~10 L); Amudha goes dry ~Mar (calving ~May).

## Decided design: monthly settlement (19 Dec, replaces the feed-eaten and ration ideas for pay)

The user's process: partner pay is settled every month at a monthly discussion, never from a formula on the ration (feeding changes with prices, lactation, dry spells and cow changes, and the user visits only some weekends).

- **Auto-split of the month's cost sheet into two sides:**
  - **Lactation cows** (milking + dry cows): shared. Lokesh gets 50% of (milk money − this side's costs).
  - **Heifers & calves**: owned by the company (the user is the sole investor). Tracked per animal, not in the partner share.
  - Each bill line says its side: by product (Calf Grower → heifers, Milkgen → lactation), by animal for vet bills (the animal's status on the bill date). Fodder always goes to the lactation side (see below). A heifer moves to the lactation side on her calving date.
- **Carry-forward:** at the monthly settlement, part of a bill can be moved to a later month (e.g. a bulk Cargill bill). Each carry-forward keeps the bill it came from, the date paid, its purpose, the amount and the month it is charged in. Next month's sheet opens with it. It replaces splitting bills in the ledger: bills stay whole and true to the bank.
- **Settle month:** the sheet shows milk money (society slip), lactation costs (+ carried in − carried out), profit, Lokesh's 50%, the ₹20k minimum, the heifer side's total, and the carry-forward list. "Settle" locks the month with the date and who settled it.
- **Decided (19 Dec): the ₹20k minimum top-up is carried forward.** When 50% of profit is under ₹20k, Lokesh is paid ₹20k and the difference becomes a carry-forward (purpose "minimum pay top-up"), recovered from later months where his 50% is above ₹20k. It shows in the same carry-forward list.
- **Decided (19 Dec): no fodder on the heifers & calves side.** Calves and heifers eat green fodder from the user's own 5 guntas, grown separately, so no fodder is charged to them and there is no head-count split. Fodder bills (dry grass, bran, green fodder loads) go wholly to the lactation side. The heifers side carries only their own concentrate (Calf Grower, calf starter) and their own vet bills.

## Phases

1. **Verify and ship the Breakeven screen.** Restart the backend; check the numbers in the browser against the table above; apply the user's UI feedback; commit. Keep the uncommitted sire-predictor WIP (`SireYieldPredictor*`, `SireAnalysisCard.tsx`, `herds/page.tsx`) out of the commit.
2. **Feed sub-types + quantity on expenses** (issue 2), plus **who it's for: milking herd / calves & heifers** (issue 6); map old entries, including today's "unaccounted" young-stock amounts; Breakeven reads the types instead of keywords; a raising-cost-per-animal view.
3. **Monthly settlement screen** (see "Decided design" above): the two-sided cost sheet, carry-forwards with their history, Lokesh's 50% with the ₹20k minimum, and a Settle lock. This replaces the stock-count / feed-eaten idea for pay. The salary rule's profit then comes from the settled lactation side.
4. **Cost tracker received fix** (issue 5) and the Kotak CSV import for Nov–Dec.
5. **Deploy:** cherry-pick the finished commits to `main` (the GitHub Actions deploy), not the FeedShop WIP.

## Status (19 Dec, on FeedShop, not deployed)

| Phase | Commit | Where to look |
|---|---|---|
| 1 Breakeven screen | 108fa25 | `/efficiency?tab=breakeven` |
| 2 Feed type, quantity, side on bills | 7c6e883 | Ledger → any expense (Feed bills show the feed chips); Breakeven → "Calves & heifers" row |
| 3 Monthly settlement | 7468e67 | `/efficiency?tab=settle` |
| 4 Cost tracker received | 801f3aa | `/efficiency?tab=costs` (hollow points = estimate) |

Notes:
- Older bills are not rewritten: their feed type and side are read from the text (`CostSide`). Picking a type/side on a bill overrides it. Unaccounted bills that read as calves & heifers (Calf starter, Calf Grower) now show on the owner's side; other unaccounted bills stay out.
- Minimum pay = the partner's salary rule "audit amount" (₹20,000). Share % = the rule's (50%).
- The partner's own salary entry (Labour/Salary whose text names them) is not a bill on the settlement sheet.
- Settled months win in Bank → salary calculation and breakdown.
- Still to do by hand: download the Nov–Dec Kotak CSVs and import them on `/bank` (no files on disk).
- Not checked on screen (sign-in needed): all four screens.

## Redesign (agreed 19 Dec, after reviewing phases 1–4)

The user disliked the Breakeven and Settle screens: the good parts of the first Breakeven version were lost, and partner accounts don't belong under Efficiency. Keep the calculations, feed types, sides and carry-forwards underneath (phases 2–4); rebuild the screens:

**Efficiency → one "Cost" tab** (replaces the Breakeven, Settle, Cost tracker and Expenses tabs; their useful parts move into it):
- Opens on the **current month**; ◀ ▶ (or a picker) for earlier months.
- **Breakeven crosser:** cumulative milk money vs cumulative running cost, day by day through the month, with a dot on the day milk money overtook cost ("crossed on 22 Dec ✓" / "not crossed yet"). Totals under it: Milk, Cost, Left.
- **Cost movement:** Feed (concentrate), Fodder, Salary, Vet (+ Transport): this month vs last month (▲/▼ amount).
- **Each cow: milk money vs her feed** (the per-cow bars from the first Breakeven version, restored).
- **Analyzer** button: month-by-month earned vs paid chart (what Cost tracker showed), the normal-month receipt, the "+ Helper ₹15,000 — can we afford it?" box, breakeven L/day.
- **Milestones** button: the numbered list, each with ✓ or a target month, its actions (+X L/day, or Y L/day direct at ₹70, or +N cows for ₹Z) and paperwork; editable.
- Few colours, no explanatory text.

**"Digital Ledger" → renamed "Ledger"** (page title + sidebar/nav), and the partner accounts live here:
- Month picker; a strip with **Lactation (shared) ₹X** and **Heifers & calves (owner) ₹Y**.
- Filter chips on the expense list: All / Lactation / Heifers. Each expense shows its side (auto, changeable on the bill).
- **→ carry forward** on an expense row (amount, keeps the bill, date paid, purpose).
- The view shows both **this month's expenses and the carry-forwards** (carried in and carried out).
- **"Salary this month"** button: Lokesh's pay step by step (milk money − lactation costs + carried in − carried out = profit → × 50% → ₹20k minimum → top-up carried forward), plus the open carry-forward list.
- **Monthly meeting tick:** a tick with notes ("monthly meeting held"). Ticking it for a month locks that month's expenses and carry-forwards. No automatic lock; from the 6th onward, show a reminder if last month isn't ticked yet.
- **Unlock: admin only.**

Unchanged: the Reproduction, Milk target, Lactation and Milk forecast tabs. Old links (`?tab=breakeven`, `?tab=settle`, `?tab=costs`, `?tab=expenses`) should land on the new Cost tab.

### Redesign status (19 Dec, on FeedShop, not deployed)
- Efficiency → **Cost** (`/efficiency?tab=cost`; old `breakeven/settle/costs/expenses` links land here): month ◀ ▶, breakeven crosser with the crossing day, Milk/Cost/Left, cost movement vs last month to the same day, each cow's milk money vs her ration feed; **Analyzer** (cost tracker chart, normal-month receipt, breakeven L/day, calves & heifers, + Helper box, expenses breakdown) and **Milestones**.
- Crosser cost = the lactation side's Feed, Fodder, Salary, Vet, Transport bills on the day paid, carried in on the 1st, carried out off the bill's day; the partner's pay spread evenly (agreed pay once locked, else the ₹20k minimum). Milk money = milk sent to customers.
- **Ledger** (renamed): with a month picked, a Lactation | Heifers & calves strip, All / Lactation / Heifers chips, a side label on each bill, → carry forward on lactation bills, carried in/out list, "Salary this month" steps, and the "Monthly meeting held" tick with notes that locks the month (bills can't be added, changed or deleted; carry-forwards frozen). Unlock: admin only, latest locked month. From the 6th, a reminder while last month isn't ticked.
