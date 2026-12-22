---
title: Named arguments
description: Say what each value means, and give parameters default values.
sidebar:
  order: 11
---

What does `resize(photo, 800, true)` do? It's hard to tell without looking it up. In Tide, a call can name its values so it explains itself:

```tide
describe_pizza(size, cheese, slices) {
  "A {size} pizza with {cheese}, cut into {slices} slices"
}
print(describe_pizza("large", cheese: "feta", slices: 6))
```

```text title="Output"
A large pizza with feta, cut into 6 slices
```

Values given by name come after the ones given in order, and the named ones can be in any order. Any parameter can be given by name.

## Default values

A parameter with a default value can be left out of a call:

```tide
describe_pizza(size, cheese = "mozzarella", slices = 8) {
  "A {size} pizza with {cheese}, cut into {slices} slices"
}
print(describe_pizza("large"))
print(describe_pizza("small", slices: 4))
print(describe_pizza("medium", slices: 6, cheese: "cheddar"))
```

```text title="Output"
A large pizza with mozzarella, cut into 8 slices
A small pizza with mozzarella, cut into 4 slices
A medium pizza with cheddar, cut into 6 slices
```

Parameters with defaults come after those without. A default is worked out fresh on every call, and it can use the parameters before it:

```tide
rectangle_area(width, height = width) = width * height
print(rectangle_area(4))
print(rectangle_area(4, height: 2))
```

```text title="Output"
16
8
```

## Built-ins too

Tide's own functions take names as well:

```tide
print(value: "Done!")
```

```text title="Output"
Done!
```
