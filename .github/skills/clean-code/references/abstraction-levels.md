# Abstraction levels

## Levels of abstraction

Levels of abstraction can be confusing but in the end, it's quite straightforward concept.

There high-level and low-level operations in programming - and then a huge bandwidth between these two extremes.

**Bad example**

```javascript
function connectToDatabase(uri) {
  if (uri === "") {
    console.log("Invalid URI!");
    return;
  }
  const db = createDatabaseConnection(uri);
  db.connect();
}
```

Calling `db.connect()` is a high level operation - we're not dealing with the internals of the programming language here, we're not establish any network connections in great detail. We just call a function which then does a bunch of things under the hood.

`console.log(...)` on the other hand, just like making that uri === '' comparison is a lower level operation. A higher level equivalent would be code like this:

**Bad example**

```javascript
function connectToDatabase(uri) {
  if (!uriIsValid(uri)) {
    showError("Invalid URI!");
    return;
  }

  connectDatabase(uri);
}
```

Now the implementation details are "abstracted away".

Low levels of abstraction aren't bad though! You just should not mix them with higher level operations since that can cause confusion and make code harder to read.

And you should try to write functions where all operations are on the same level of abstraction which then in turn should be exactly one level below the function name (i.e. the level ob abstraction implied by the function name).

Of course getting this right can be tricky and requires experience (and you'll still not always get it right). But knowing these concepts is an important step towards writing clean functions.

### Keep operations below the function name

In one of the above examples, we can see a couple of operations which are on the same level of abstraction - which then is one level below the level implied by the function name:

**Good example**

```javascript
function login(email, password) {
  validateUserInput(email, password);
  verifyCredentials(email, password);
  createSession();
}
```

The login function clearly wants to do all the steps that are required to log a user in. That definitely includes input validation, credential verification and then the creation of some session, token or anything like that.

And our function does exactly that!

All three operations are on the same level of abstraction (pretty high levels in this case) and one level below the function name.

Of course, the line is blurry though.

The altered example mixes abstraction levels:

**Bad example**

```javascript
function login(email, password) {
  if (inputInvalid(email, password)) {
    showError(email, password);
    return;
  }
  verifyCredentials(email, password);
  createSession();
}
```

Here, we still got relatively high levels of abstraction but we can definitely argue whether all operations are on the same level. `verifyCredentials(...)` seems to be more high- level than doing the if check and caring about the error message manually.

Validation belongs to the work started by `login()`. Calling `showError(...)` directly inside `login()` may be a lower-level detail that belongs in a helper function.

Obviously, this always leaves room for discussion and interpretation.

And more granularity also isn't always better (see further down below, "Split Functions Reasonably").
