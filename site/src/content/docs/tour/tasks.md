---
title: Doing things at once
description: Start slow work in the background with start, run loops together, and fetch web pages.
sidebar:
  order: 19
---

Some things take time: waiting for a timer, or for a web page to arrive. `wait(seconds)` pauses a program:

```tide
print("Ready…")
wait(1)
print("Go!")
```

```text title="Output"
Ready…
Go!
```

## start

Making breakfast, you don't wait for the tea before starting the toast. `start` runs a call in the background, and `.result` gives its value when you need it:

```tide
make(food, minutes) {
  wait(minutes)
  print("{food} is ready")
  food
}

let tea = start make("tea", 3)
let toast = start make("toast", 2)
print("Breakfast: {tea.result} and {toast.result}")
```

```text title="Output"
toast is ready
tea is ready
Breakfast: tea and toast
```

The tea and toast cook at the same time, so breakfast takes 3 minutes, not 5. If a task isn't finished, `.result` waits for it.

## together

`together` in front of a `for` loop runs every turn of the loop at once. The answers come back in the loop's order, however they finish:

```tide
let laps = together for seconds in [3, 1, 2] {
  wait(seconds)
  print("{seconds} done")
  seconds * 10
}
print(laps)
```

```text title="Output"
1 done
2 done
3 done
[30, 10, 20]
```

## Fetching web pages

`fetch` gets a page from the web. Like `wait`, it just waits: there's nothing extra to write:

```tide
let weather = start fetch("https://tidelang.github.io/tide/data/weather.txt")
let news = start fetch("https://tidelang.github.io/tide/data/news.txt")
print("Weather: {trim(weather.result.text)}")
print("News: {trim(news.result.text)}")
```

```text title="Output"
Weather: Sunny, 21 degrees
News: Tide 0.2 is coming soon.
```

When there's no connection, `fetch` fails, and `else err` can handle it, like `int("abc")`. On this page and in [Tidepool](../../tidepool/), most other sites fail too: a browser only lets a page read sites that allow it. In a terminal, `tide run` can fetch any public site.

## Using web data

Many sites answer with JSON, a text format for data. `json` turns that text into maps and lists you already know:

```tide
let page = fetch("https://tidelang.github.io/tide/data/weather.json")
let weather = json(page.text)
print("{weather["city"]}: {weather["temp"]} degrees")
for day in weather["days"] {
  print("{day["day"]}: {day["high"]}")
}
```

```text title="Output"
Lisbon: 21.5 degrees
Monday: 23
Tuesday: 19
Wednesday: 25
```
