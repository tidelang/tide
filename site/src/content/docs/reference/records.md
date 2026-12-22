---
title: Records and types
description: Make your own kinds of value with type, change copies with with, and add methods.
sidebar:
  order: 11
---

`type` makes a new kind of value with named fields. Its name starts with a capital letter. Fields are written like parameters: a type and a default are optional.

```tide
type Item { name: String, price, qty = 1 }
let tea = Item(name: "Tea", price: 3)
print(tea)
print(tea.price * tea.qty)
```

```text title="Output"
Item(name: "Tea", price: 3, qty: 1)
3
```

| Write | Means |
| --- | --- |
| `Item(name: "Tea", price: 3)` | a new record; values by name, or in order: `Item("Tea", 3)` |
| `tea.name` | read a field |
| `tea.qty = 2` | change a field (only in a `var`; a field with a type is checked) |
| `tea with { qty: 2 }` | a copy with some fields changed; the original stays the same |
| `tea.total()` | call a method |

- Making a record works like a call: a missing field without a default, an extra value or a field of the wrong type is an error that names it.
- Fields go on separate lines or are separated by commas.
- A record is a copy, like every value: `var b = a` then changing `b` never changes `a`.
- Two records are equal when they're the same type with equal fields. Types match by name: an `Item` and a `Product` with the same fields are never equal.
- A type is a value too: it prints as `<type Item>`, and can be passed like a function: `map(names, Item)`.
- A type can be used in an annotation: `let tea: Item = …`.

## Methods

Methods are functions written inside the type. They reach the record they were called on through `self`, without listing it as a parameter:

```tide
type Rect {
  width, height
  area() = self.width * self.height
  scaled(by) = self with { width: self.width * by, height: self.height * by }
}
let r = Rect(width: 2, height: 3)
print(r.area())
print(r.scaled(2).area())
```

```text title="Output"
6
24
```

`self` can't change inside a method: give back a changed copy with `self with { … }` instead. A field that holds a function can be called like a method: `button.on_click()`.

So calling a method never changes the record. Use `=` to keep what it gives back:

```tide
type Cart {
  items = []
  add(item) = self with { items: self.items + [item] }
}
var cart = Cart()
cart = cart.add("tea")
print(cart.items)
```

```text title="Output"
["tea"]
```

`cart.add("tea")` on its own would leave the cart empty. [`tide check`](../checking/) warns about that.
