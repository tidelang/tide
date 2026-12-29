---
title: Your own types
description: Group related values into a record with type, and give it methods.
sidebar:
  order: 15
---

A shopping cart item has a name, a price and a quantity. `type` makes a new kind of value that holds all three, each with a name:

```tide
type Item { name, price, qty = 1 }
let coffee = Item(name: "Coffee", price: 4.50)
print(coffee)
print(coffee.name)
```

```text title="Output"
Item(name: "Coffee", price: 4.50, qty: 1)
Coffee
```

`qty = 1` is a default, so it can be left out. There's no `new` and no constructor to write: you make a record by calling the type, like a function.

## Records in a list

Records work with everything else you know. Here's a cart total with a pipeline:

```tide
type Item { name, price, qty = 1 }
let cart = [
  Item(name: "Coffee", price: 4.50),
  Item(name: "Bagel", price: 2.25, qty: 2),
]
let total = cart then map(i => i.price * i.qty) then sum
print("Total: {total}")
```

```text title="Output"
Total: 9.00
```

## Changed copies

`with` makes a copy with some fields changed. The original stays as it was:

```tide
type Point { x, y }
let home = Point(x: 1, y: 2)
let moved = home with { x: 5 }
print(home)
print(moved)
```

```text title="Output"
Point(x: 1, y: 2)
Point(x: 5, y: 2)
```

A record made with `var` can also change a field in place: `door.height = 3`.

## Methods

A function written inside a type is a method. It uses `self` for the record it was called on:

```tide
type Rect {
  width, height
  area() = self.width * self.height
}
let room = Rect(width: 4, height: 5)
print(room.area())
```

```text title="Output"
20
```

## Records in a match

A `match` case can check which type a record is, and give its fields names to use after the `=>`:

```tide
type Circle { radius }
type Rect { width, height }

area(shape) = match shape {
  Circle(r) => 3.14 * r * r
  Rect(w, h) => w * h
}
print(area(Circle(2)))
print(area(Rect(4, 5)))
```

```text title="Output"
12.56
20
```

## A missing field

Forget a field, and Tide tells you which one:

```tide
type Item { name, price, qty = 1 }
let tea = Item(name: "Tea")
```

```text title="Output"
Error E208 on line 2, column 11 in main.tide
'Item' is missing a value for 'price'.

  2 | let tea = Item(name: "Tea")
    |           ^^^^^^^^^^^^^^^^^

Hint: It needs: Item(name, price, qty = …)
More: tide explain E208
```
