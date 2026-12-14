# Control structures

## Avoid deep nesting

This is very important! You should absolutely avoid deeply nested control structures since such code is highly unreadable, hard to maintain and also often error-prone.

The examples below show how guards and focused functions can flatten deeply nested control structures.

There are a couple of techniques that can help you with getting rid of deeply nested control structures and code duplication:

1. Use guards and fail fast.
2. Extract control structures and logic into separate functions.
3. Use polymorphism and factory functions.
4. Replace if checks with errors.

### Use guards and fail fast

Guards are a great concept! Often, you can extract a nested if check and move it right to the start of a function to fail fast if some condition is (not) met and only continue with the rest of the code otherwise.

Here's an example without a guard:

**Bad example**

```javascript
function messageUser(user, message) {
  if (user) {
    if (message) {
      if (user.acceptsMessages) {
        const success = user.sendMessage(message);
        if (success) {
          console.log("Message sent!");
        }
      }
    }
  }
}
```

**Good example**

```javascript
function messageUser(user, message) {
  if (!user || !message || !user.acceptsMessages) {
    return;
  }
  const success = user.sendMessage(message);
  if (success) {
    console.log("Message sent!");
  }
}
```

By extracting and combining conditions, three `if` checks can become one guard that returns when any required condition fails.

Guards are these if checks right at the start of your functions.

You simply take your nested checks, invert the logic (i.e. check for the user not accepting messages etc.) and you then return or throw an error to avoid that the rest of the function executes.

### Extract control structures and logic into functions

We already learned that splitting functions and keeping functions small ([see the functions guide](functions.md)) is important. Applying this knowledge is always great, it also helps with removing deeply nested control structures.

**Bad example**

```javascript
function connectDatabase(uri) {
  if (!uri) {
    throw new Error("An URI is required!");
  }
  const db = createDatabaseConnection(uri);
  let success = db.connect();
  if (!success) {
    if (db.fallbackConnection) {
      return db.fallbackConnectionDetails;
    } else {
      throw new Error("Could not connect!");
    }
  }
  return db.connectionDetails;
}
```

**Good example**

```javascript
function connectDatabase(uri) {
  validateUri(uri);
  const db = createDatabaseConnection(uri);
  const connectionSucceeded = db.connect();
  if (!connectionSucceeded) {
    return connectFallbackDatabase(db);
  }
  return db.connectionDetails;
}

function validateUri(uri) {
  if (!uri) {
    throw new Error("An URI is required!");
  }
}
function connectFallbackDatabase(db) {
  if (db.fallbackConnection) {
    return db.fallbackConnectionDetails;
  }
  throw new Error("Could not connect!");
}
```

You might be able to optimize this code even more, but you can already see that the nested control structure was removed by extracting a separate `connectFallbackDatabase()` function.

### Strategy functions and factory functions

Sometimes, you end up with duplicated if statements and duplicated checks just because the code inside of these statements differs slightly.

In such cases, polymorphism and factory functions can help you.

The following branching example repeats checks for each transaction type:

**Bad example**

```javascript
function processTransaction(transaction) {
  if (isPayment(transaction)) {
    if (usesCreditCard(transaction)) {
      processCreditCardPayment(transaction);
    }
    if (usesPayPal(transaction)) {
      processPayPalPayment(transaction);
    }
  } else {
    if (usesCreditCard(transaction)) {
      processCreditCardRefund(transaction);
    }
    if (usesPayPal(transaction)) {
      processPayPalRefund(transaction);
    }
  }
}
```

In this example, we repeat the `usesCreditCard()` and `usesPayPal()` checks because we run different code depending on whether we have payment or refund.

We can solve this by writing a factory function which returns a polymorphic object:

**Good example**

```javascript
const processorsByMethod = Object.freeze({
  creditCard: Object.freeze({
    processPayment: processCreditCardPayment,
    processRefund: processCreditCardRefund,
  }),
  payPal: Object.freeze({
    processPayment: processPayPalPayment,
    processRefund: processPayPalRefund,
  }),
});

function getProcessors(transaction) {
  const processors = processorsByMethod[transaction.paymentMethod];
  if (!processors) {
    throw new Error("Unsupported payment method");
  }
  return processors;
}

function processTransaction(transaction) {
  const processors = getProcessors(transaction);
  if (isPayment(transaction)) {
    processors.processPayment(transaction);
    return;
  }
  processors.processRefund(transaction);
}
```

The immutable registry selects the processor functions once. Each transaction then calls the matching payment or refund function without mutating the registry.

`getProcessors()` selects and returns an immutable strategy record. A factory function is any function that creates and returns a value.

The returned strategy record contains function values. The functions run only when the caller invokes `processPayment()` or `processRefund()`.

The strategy record supports the same `processPayment()` and `processRefund()` operations for each payment method, while each method selects different behavior.

The same problem can also be solved with strategy functions and a factory function, as explained in the functional design section below.
