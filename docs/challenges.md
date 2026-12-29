# Challenges

Short exercises at the end of Tour lessons. The rules are in "Challenges" in the spec; this is how they work and how to write one.

**Built so far:** one or two for each of the 22 lessons. **Not yet:** a page listing them all, and links that open one in Tidepool. For now, a link to one is its place in the lesson: `/tide/tour/lists/#challenge-playlist`.

## The files

```
challenges/lists/playlist.tide             the challenge: title, task, starting code, tests
challenges/solutions/lists/playlist.tide   the solution: the learner's part only, no tests
```

The folder is the lesson's name, and the lesson shows whatever is in it, in the order of the file names. Nothing in the lesson's Markdown mentions them.

```
## Even or odd
## Write `is_even(n)`, giving `true` when `n` is even.
##
## An empty ## line starts a new paragraph.

is_even(n) = false

test "7 is odd" {
  assert is_even(7) == false
}
```

The first `##` line is the title and the rest is the task. The code up to the first `test` is what the learner starts with. The tests come last, and the site doesn't show them. It's an ordinary Tide file, so `tide test challenges/lists/playlist.tide` runs it in a terminal.

## Writing one

- Use only what that lesson and the ones before it teach. Functions come in lesson 8. Before that, check the values of names, or give the learner a finished function to fill in and say what it is.
- Compare with the answer itself (`assert total == 53.50`), not with how to get it (`assert total == bill + tip`): a failing test shows its code. When even the value gives it away, as in `text/quotes.tide`, compare first and `assert` the result.
- The learner's code runs once, before the tests. When it leaves something behind, like a file, each test clears it first (`files/shopping_list.tide`).
- For `input`, test a function that's given the typed text, so Check doesn't stop to ask (`input/checkout.tide`).
- Test the edges (17 and 18, not only 12 and 40), and give each test a name that says what should be true.
- **Don't rename a file once it's on the site.** Its folder and name are what a learner's progress is kept under.

`tests/challenges.test.ts` checks each one: the solution passes every test, the starting code doesn't, a failing test doesn't show the solution, both files are tidy, and every lesson has at least one. `npm run browser:check` solves each one in Chrome.

## How Check works

`checkChallenge` in `src/challenge.ts` runs the learner's code, then the tests, in the same interpreter but read separately. Joined into one program, a forgotten `}` would swallow the tests and the error would point at code the learner never wrote. A wrong answer is one line, `❌ "4 is even": assert is_even(4) == true, but is_even(4) gave false.` An error in the learner's own code is shown in full, once.

"Hidden" only means not shown: the tests are in the page for anyone who looks. The solutions never reach the site.

## What the site remembers

`site/src/tidepool/progress.ts` keeps the learner's code and whether they solved it in the browser's `localStorage`, one entry per challenge (`tide:challenge:lists/playlist`). Nothing is sent anywhere. Reset forgets the code and keeps the tick. In a browser that refuses to store anything, challenges still work and are forgotten when the page closes.

## The pieces on the site

| File | What it does |
| --- | --- |
| `site/src/challenges.ts` | Reads `challenges/` while the site is built (not `solutions/`) |
| `site/src/components/Challenges.astro` | Writes them into the lesson, as ordinary headings, text and code blocks |
| `site/src/components/TourExamples.astro` | Turns them into editors, like the lesson's examples, with Check and the saved code |
| `site/src/route-data.ts` | Adds them to the lesson's "On this page" menu |
