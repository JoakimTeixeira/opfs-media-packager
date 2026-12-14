# Horizontal formatting

Horizontal formatting of course is about using the horizontal space in your code file - that primarily means that lines should be kept short and readable.

### Line length

Nowadays, you can of course fit extremely long lines onto your screen - at least if you can read small text/ fonts.

But just because it fits into a line technically, doesn't mean that it's good code.

Good code should use relatively short lines and you should consider splitting code across multiple lines if it becomes too long.

**Good example**

```javascript
const loggedInUser =
  email && password
    ? login(email, password)
    : login(getValidatedEmail(), getValidatedPassword());
```

This is too long - and too much code in one line.

This snippet holds the same logic but is easier to read:

**Good example**

```javascript
const credentials = hasCredentials(input) ? input : getValidatedCredentials();
const loggedInUser = login(credentials);
```

### Concise names

Names should be descriptive - you learned that.

But you shouldn't waste space and make them harder to read by being too specific.

**Bad example**

```javascript
const loggedInUserAuthenticatedByEmailAndPassword = login(email, password);
```

This name is too specific. `loggedInUser` says enough.
