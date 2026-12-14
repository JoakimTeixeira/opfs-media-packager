# Errors

## Embrace errors

Thrown errors are useful for failures that should interrupt the normal path and be handled by a caller. Expected validation outcomes can also be represented as typed result values. Choose the form that makes failure handling clear, and avoid repeating numeric status checks throughout the call flow.

**Bad example**

```javascript
function createUser(email, password) {
  const inputValidity = validateInput(email, password);
  if (inputValidity.code === 1 || inputValidity.code === 2) {
    console.log(inputValidity.message);
    return;
  }
  return createUserRecord(email, password);
}

function validateInput(email, password) {
  if (!email.includes("@") || password.length < 7) {
    return { code: 1, message: "Invalid input" };
  }
  const existingUser = findUserByEmail(email);
  if (existingUser) {
    return { code: 2, message: "Email is already in use!" };
  }
}
```

The `validateInput()` function returns an object with details about the validation result instead of logging or returning only true or false. Returning a result value is a valid approach when callers handle that result explicitly. This example makes the caller inspect numeric codes and keeps the failure handling inside the `createUser()` flow, which can make control flow harder to follow. Thrown errors are an alternative when invalid input should interrupt ordinary processing.

**Bad example**

```javascript
function createUser(email, password) {
  try {
    validateInput(email, password);
  } catch (error) {
    console.log(error.message);
    return undefined;
  }
  return createUserRecord(email, password);
}
function validateInput(email, password) {
  if (!email.includes("@") || password.length < 7) {
    throw new Error("Input is invalid!");
  }
  const existingUser = findUserByEmail(email);
  if (existingUser) {
    throw new Error("Email is already taken!");
  }
}
```

This example catches and logs validation errors inside `createUser`, then returns `undefined`. That makes the function's result unclear and handles the error before the caller can decide how to respond. Let the error reach the request boundary instead.

`throw` is a keyword in JavaScript (and many other languages) which can be used to generate an error.

Once an error is "on its way", it'll bubble up through the entire call stack and cancel any function execution until it's handled (via try-catch).

This removes the need for extra if checks and return statements.

And we could even move the entire error handling logic out of the `createUser()` function.

**Good example**

```javascript
function handleSignupRequest(request) {
  try {
    createUser(request.email, request.password);
  } catch (error) {
    console.log(error.message);
  }
}
function createUser(email, password) {
  validateInput(email, password);
  return createUserRecord(email, password);
}

function validateInput(email, password) {
  if (!email.includes("@") || password.length < 7) {
    throw new Error("Input is invalid!");
  }
  const existingUser = findUserByEmail(email);
  if (existingUser) {
    throw new Error("Email is already taken!");
  }
}
```

Indeed, error handling should typically be considered to be "one thing" (remember: functions should do one thing), so moving it up into a separate function is a good idea.
