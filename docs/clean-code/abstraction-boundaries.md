# Abstraction boundaries

### Avoid mixing abstraction levels

As mentioned above, levels of abstractions shouldn't be mixed, since that decreases readability and can cause confusion.

**Bad example**

```javascript
function printDocument(documentPath) {
  const fsConfig = { mode: "read", onError: "retry" };
  const document = fileSystem.readFile(documentPath, fsConfig);
  const printer = createPrinter("pdf");
  printer.print(document);
}
```

It's not a lot of code but it mixes levels of abstractions. Configuring the `readFile()` operation and executing all these individual steps side-by-side with the pretty high- level printing operations adds unnecessary complexity to this function.

**Good example**

```javascript
function printDocument(documentPath) {
  const document = readFromFile(documentPath);
  const printer = createPrinter("pdf");
  printer.print(document);
}
```

Here, `readFromFile()` can take care about the exact steps that need to be performed in order to read the document.

One possible split delegates the printing step to a named function:

**Illustrative example**

```javascript
function printDocument(documentPath) {
  const document = readFromFile(documentPath);
  printFile(document);
}
```

This split is useful when `printFile()` represents a distinct responsibility in the surrounding code. If it only forwards to the same printing operation, it adds a layer without clarifying the work. A helper called by this snippet must be supplied by the surrounding application.

### Rules of thumb

The concept of "levels of abstraction" can be scary and you absolutely should NOT spend hours on your code, just to analyze which abstraction levels appear there.

Instead, there are two easy rules of thumb I came up with, which help you decide when to split:

1. Extract code that performs closely related work.
2. Extract code that requires more interpretation than the surrounding code.

**Bad example**

```javascript
function updateUserBad(userData) {
  const user = findUserById(userData.id);
  user.setAge(userData.age);
  user.setName(userData.name);
  savePendingChanges();
}
```

The setter calls in the bad example update the same user value, while `save()` persists the changed value. The good example returns a new value and leaves persistence to the caller.

You could therefore split the function:

**Good example**

```javascript
function updateUser(currentUser, userData) {
  validateUserData(userData);
  return Object.freeze({
    ...currentUser,
    age: userData.age,
    name: userData.name,
  });
}
```

This version also removes another problem: Mixed levels of abstraction in the original function.

**Bad example**

```javascript
function processTransaction(transaction) {
  if (transaction.type === "UNKNOWN") {
    throw new Error("Invalid transaction type.");
  }
  if (transaction.type === "PAYMENT") {
    processPayment(transaction);
  }
}
```

The validation for whether the transaction type is 'UNKNOWN' is of course not difficult to read but it definitely needs more interpretation from your side than just reading `processPayment(...)`.

Hence, you could refactor this to:

**Good example**

```javascript
function processTransaction(transaction) {
  validateTransaction(transaction);
  if (isPayment(transaction)) {
    processPayment(transaction);
  }
}
```

This is now all very readable and no step requires extra interpretation from the reader's side.

Again, "behind the scenes", we got rid of mixed levels of abstraction and a too big distance between the level implied by the function name and some code in that function.
