---
title: Tasks and fetch
description: Do several things at once with start and together, pause with wait, and get web pages with fetch.
sidebar:
  order: 15
---

Tide has no `async` or `await`. Any function can wait, for `wait` or `fetch`, and the program simply carries on when the wait is over. Two words run things at the same time:

| Write | Means |
| --- | --- |
| `let t = start f(x)` | run the call in the background; `t` is a `Task` right away |
| `t.result` | the call's value, waiting for it if it isn't finished |
| `together for x in xs { … }` | run every iteration at once; a `List` of each one's last line, in the loop's order |

```tide
cook(dish, minutes) {
  wait(minutes)
  print("{dish} is ready")
  dish
}

let soup = start cook("soup", 3)
let bread = start cook("bread", 1)
print("{soup.result} and {bread.result}")
```

```text title="Output"
bread is ready
soup is ready
soup and bread
```

Both dishes cook at once, so this takes 3 seconds, not 4.

- `start` needs a call. Its values are worked out at the `start`, and passed in as copies.
- A task prints `<task: running>` or `<task: done>`. Its type is `Task`.
- If the call fails, the failure comes out when `.result` is read, for `else err` to handle: `t.result else err { … }`.
- The program ends only when every task it started has finished. A task that failed when nothing read its `.result` stops the program with its error.
- `return` can't be used inside `together`: the last line of the block is each iteration's value.

If an iteration of `together` fails, the others still finish. Then the first failure, in the loop's order, goes to an `else` after the block. To keep the results that worked, handle each failure inside the block instead:

```tide
let numbers = together for text in ["7", "ten", "9"] {
  int(text) else { 0 }
}
print(numbers)

let all_or_nothing = together for text in ["7", "ten", "9"] {
  int(text)
} else err { err.message }
print(all_or_nothing)
```

```text title="Output"
[7, 0, 9]
int can't turn "ten" into a whole number.
```

## Taking turns

Tasks take turns: one runs until it waits (for `wait`, `fetch`, a `.result` or a `together` loop), then another gets a turn. Code between two waits never stops halfway, so tasks changing the same `var` never lose a change:

```tide
var count = 0
add_ten() {
  repeat 10 {
    count = count + 1
  }
}
let tasks = [start add_ten(), start add_ten()]
for t in tasks {
  t.result
}
print(count)
```

```text title="Output"
20
```

While `input()` waits for an answer, everything waits, so two tasks never ask questions at once.

## fetch

`fetch(url)` gets a web page. It gives a `Response` record:

| Field | Holds |
| --- | --- |
| `status` | the status code, like `200` or `404` |
| `ok` | `true` for a status from 200 to 299 |
| `text` | the page's text |

```tide
let page = fetch("https://tidelang.github.io/tide/data/hello.txt")
print(page.status)
print(trim(page.text))
```

```text title="Output"
200
Hello from the web!
```

- Its type is `Response`, for annotations: `show(page: Response) { … }`.
- A page that isn't there still answers: check `page.ok` or `page.status`.
- No answer at all (no connection, an address that doesn't exist, or 30 seconds without a reply) is a failure for `else err`.
- The address must start with `https://` or `http://`.
- In Tidepool, `fetch` only gets sites that let pages in a browser read them, and most sites don't: they fail with "the site doesn't let pages in a browser read it, or there's no connection". The files under `https://tidelang.github.io/tide/data/` always work. `tide run`, in a terminal, can fetch any public site.
- In a terminal, two things need `tide run --allow-web`: fetching after the program has looked at your files (see [Files and the web](../files/#files-and-the-web)), and addresses on your own computer or network, like `http://localhost:8000`. [Running programs safely](../../start/safety/) has the details.

## JSON

Most web APIs answer with JSON, a text format for data. `json(text)` turns it into Tide values:

| JSON | Tide |
| --- | --- |
| `{"temp": 21.5}` | a `Map`: `["temp": 21.5]` |
| `[1, 2]` | a `List` |
| `"text"`, `true`, `false` | a `String` or `Bool` |
| `21`, `21.50`, `2e3` | an `Int`, or an exact `Decimal` for a number with a point or an exponent |
| `null` | `none` |

```tide
let page = fetch("https://tidelang.github.io/tide/data/weather.json")
let weather = json(page.text)
print(weather["city"])
print(weather["days"][1]["high"])
print(weather["warning"] ?? "No warnings")
```

```text title="Output"
Lisbon
23
No warnings
```

- Text that isn't JSON is a failure for `else err`. The message says what's wrong and where in the text.
- A key that isn't there gives `none`, as in any map.
- To write JSON, use [`to_json`](../data/#writing-json).
- JSON can have at most 200 lists or maps inside each other.
