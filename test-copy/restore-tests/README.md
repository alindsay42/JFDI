# Restore test files

Four small backups for trying Restore by hand. Every session, check-in and weigh-in says which file it came from, and the files overlap on purpose. Use them on a test version, which starts empty. `scripts/make-restore-tests.mjs` makes them, and the end-to-end test "the restore test files do what their README says" checks every step below.

| File | Person | Sessions (bench press weight) | Check-ins | Weigh-ins |
|---|---|---|---|---|
| 1-andrew-start | Andrew, blue | S1 1 Dec (40kg), S2 3 Dec (40kg) | 1 Dec Green | 1 Dec 90kg |
| 2-andrew-more | Andrew, **red** | S2 3 Dec (**45kg**, a different version), S3 5 Dec (42.5kg) | 1 Dec **Red** (different), 5 Dec Amber | 1 Dec **85kg** (different), 5 Dec 89kg |
| 3-diane | Diane, purple | D1 2 Dec (20kg) | 2 Dec Green | 2 Dec 60kg |
| 4-andrew-old | Andrew, blue | S1 1 Dec (40kg, "from file 4") | none | 1 Dec 90kg |

## Steps, and what to expect

1. **Restore file 1** (Restore a backup instead). The device is empty, so there's just a **Restore** button. You have Andrew in blue, with S1 and S2, a Green check-in on 1 December, and 90kg on 1 December.
2. **Restore file 2, Add what's missing.** It says it adds 1 session, 1 day of check-ins and walks and 1 weigh-in. Afterwards:
   - S3 (5 Dec), the Amber check-in on 5 December and 89kg on 5 December are added.
   - **Nothing already there changes:** Andrew stays blue, S2 stays at 40kg with "from file 1", 1 December stays Green, and 1 December stays 90kg.
3. **Restore file 3, Add what's missing.** It adds 1 person, 1 session, 1 day and 1 weigh-in. Diane appears in purple, with her own session, check-in and weigh-in. Andrew's are untouched.
4. **Restore file 4, Replace everything….** Add what's missing says it adds nothing. Choose **Replace everything…** and it warns:
   - the backup is older: the newest session here is 5 December, the backup's is 1 December
   - it would remove 1 person, 3 sessions, 3 days of check-ins and walks and 2 weigh-ins, and names Diane
   - **Replace everything** stays greyed out until you tick the box.

   Afterwards only Andrew is left, with one session, S1 "from file 4", no check-ins, and 90kg on 1 December. Replacing also swaps in the backup's version of a record both had, which is why S1 now says "from file 4".
5. **Undo this restore.** Everything from step 3 comes back: Andrew and Diane, all four sessions, three check-ins and three weigh-ins.

## Where to look

- **Sessions and their notes:** Progress, then a day's log, or the Sessions table on the PC dashboard.
- **Check-ins:** the Progress calendar (Green, Amber, Red), and the notes under it.
- **Weigh-ins:** Progress, Bodyweight.
- **Andrew's colour:** the circle at the top of the screen.
