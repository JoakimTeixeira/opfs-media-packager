# Naming

Naming variables, properties, functions, and data types clearly is an important part of writing clean code.

Indeed, if poor names are chosen, the other clean-code principles will not help much.

## Be descriptive

Names have one simple purpose: They should describe what a variable or property stores and what a function does or returns.

If you keep that in mind, coming up with good names should actually be straightforward

Though coming up with the best name for a given `variable`, `property`, or `function` will still require some practice and often multiple iterations. That's normal. Clean code is written by iterating and improving code over time!

## Naming rules

### Variables and properties

Variables and properties hold data - numbers, text (strings), boolean values, objects, lists, arrays, maps etc.

Hence the name should imply which kind of data is being stored.

Therefore, variables and properties should typically receive a noun as a name. For example: `user`, `product`, `customer`, `database`, or `transaction`.

Alternatively, you could use a short phrase with an adjective, typically for storing boolean values. For example: `isValid`, `didAuthenticate`, `isLoggedIn`, or `emailExists`.

Typically, if you can be more specific, you should be more specific.

For example, prefer `customer` over `user` if the code at hand is doing customer-specific operations with that data. This makes your code easier to read and understand.

### Functions

Functions can be called to execute operations and return values.

Functions should typically receive a verb as a name. For example: `login()`, `createUser()`, `database.insert()`, or `log()`.

Functions can also produce values. When producing booleans, you could also go for short phrases with adjectives. For example: `isValid(...)`, `isEmail(...)`, or `isEmpty(...)`.

You should try to avoid names like `email()` and `user()`. These names sound like properties. Prefer `getEmail()`.

As with variables and properties, if you can be more specific, it typically makes sense to use such more specific names. For example: `createUser()` instead of just `create()`.

Types and factory functions

A named type describes the shape of stored values. Use nouns such as `UserData`, `Product`, or `Payment` for types. A factory function creates and returns a value when creation requires validation or defaults. Name factory functions with verbs such as `createUser` or `createProduct`.

## Avoid generic names

In most situations, you should avoid generic names like `handle()`, `process()`, `data`, or `item`.

There can always be situations where it makes sense but typically, you should either make these names more specific (e.g. `processTransaction()`) or go for a different kind of name (e.g. `product` instead of `item`).

## Be consistent

An important part of using proper names is consistency.

If you used `fetchUsers()` in one part of your code, you should also use `fetchProducts()` rather than `getProducts()` in another part of that same code.

Generally, it doesn't matter if you prefer `fetch...()`, `get...()`, `retrieve...()`, or any other term, as long as you stay consistent.
