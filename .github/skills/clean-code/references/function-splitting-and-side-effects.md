# Function splitting and side effects

## Split functions reasonably

With all these rules, and because you of course definitely don't want to write bad code, you can get into a habit of extracting everything into new functions.

This is dangerous - because this actually also can lead to bad code.

**Bad example**

```javascript
function createUser(email, password, persistUser) {
  validateInput(email, password);
  const user = buildUser(email, password);
  return persistUser(user);
}

function validateInput(email, password) {
  if (!isEmail(email) || isInvalidPassword(password)) {
    throwError("Invalid input");
  }
}

function isEmail(email) {
  return /^[^@]+@[^@]+\.[^@]+$/.test(email);
}

function isInvalidPassword(password) {
  return password.length < 7;
}

function throwError(message) {
  throw new Error(message);
}

function buildUser(email, password) {
  return createUserRecord(email, password);
}

function createUserRecord(email, password) {
  return Object.freeze({ email, password });
}
```

And now compare it to this version:

**Good example**

```javascript
function createUser(email, password, persistUser) {
  validateInput(email, password);
  const user = Object.freeze({ email, password });
  return persistUser(user);
}

function validateInput(email, password) {
  if (!isEmail(email) || isInvalidPassword(password)) {
    throw new Error("Invalid input");
  }
}

function isEmail(email) {
  return /^[^@]+@[^@]+\.[^@]+$/.test(email);
}

function isInvalidPassword(password) {
  return password.length < 7;
}
```

The second version is easier to understand because it removes the unhelpful `buildUser` and `throwError` extractions.

I would argue that the second version is easier to understand, even though (or actually because) it has fewer function extractions.

Splitting functions and keeping them short is important! But pointless extractions lead nowhere - you shouldn't extract just for the extraction's sake.

An extraction adds little value when any of these three conditions apply:

1. The extracted function only renames the operation it contains.
2. You need to scroll much farther to follow the original function’s logic.
3. You cannot give the extracted function a clear name that adds meaning.

In the example above, both the `throwError()` and the `buildUser()` functions in the end just renamed the operation they contained. For `buildUser()`, coming up with a good name was hard because `createUser()` was already taken - and does more than just create a single user object.

## Avoid unexpected side effects

In addition to everything covered above, there's one last important aspect which you should keep in mind to write clean functions.

You should avoid unexpected side effects in functions.

### Side effects

A side effect is an operation which changes the state (data, system status etc.) of the application.

Connecting to a database is a side effect. Sending an Http request is one. Printing output to the console or changing data saved in memory - all these things are side effects.

Side effects are a normal thing in development - after all, we DO build applications in order to derive results and change things.

Problems arise when a side effect is unexpected.

Unexpected Side Effects

A side effect is unexpected, when the name and or context of a function doesn't imply it.

**Bad example**

```javascript
function validateUserInput(email, password) {
  if (!isEmail(email) || passwordIsInvalid(password)) {
    throw new Error("Invalid input!");
  }
  createSession();
}
```

This function has an unexpected side-effect: `createSession()`.

Creating a session (which has an impact on data in memory, maybe even on data in a database or files) is definitely a side-effect.

We might expect this kind of side-effect in a function named `login()`, but in `validateUserInput()`, it's definite not expected. And that's a problem.

Hence you should move this side-effect into another function, or - if it makes sense - rename the function to imply that this side-effect will be caused.
