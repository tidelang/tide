library.tide works. Change it (your version goes in first.tide and program.tide; leave library.tide alone), and keep its style:

- loans.csv now has a column called extended. A loan with `yes` there is for 28 days, and any other for 14.
- Pretend today is 2026-03-10. A loan is late if its due date is before that day. The fine is 0.25 for each day late in the first week, and 0.50 for each day after that.
- Print each loan as before, and add ` (N days late, fine AMOUNT)` to the end of a late one's line. Always write `days`, even for 1. Amounts have two decimal places.
- Then print a line for each reader who owes something, the largest amount first: `NAME owes AMOUNT`.
