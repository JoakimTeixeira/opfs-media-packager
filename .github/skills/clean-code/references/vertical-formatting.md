# Vertical formatting

Vertical formatting is all about using the - well - vertical space in your code file. So it's all about adding blank lines but also about grouping related concepts together and adding space between distinct concepts.

### Blank lines

**Bad example**

```javascript
function login(email, password) {
  if (!email.includes("@") || password.length < 7) {
    throw new Error("Invalid input!");
  }
  const user = findUserByEmail(email);
  const passwordIsValid = compareEncryptedPassword(user.password, password);
  if (!passwordIsValid) {
    throw new Error("Invalid credentials!");
  }
  createSession();
}
```

The bad example is harder to scan because validation and credential checks run together. The improved version separates those steps with blank lines:

**Good example**

```javascript
function login(email, password) {
  if (!email.includes("@") || password.length < 7) {
    throw new Error("Invalid input!");
  }

  const user = findUserByEmail(email);
  const passwordIsValid = compareEncryptedPassword(user.password, password);

  if (!passwordIsValid) {
    throw new Error("Invalid credentials!");
  }

  createSession();
}
```

The two login examples perform the same actions. Blank lines make the validation, credential lookup, and session creation easier to scan.

Place blank lines according to vertical density and vertical distance. Keep related statements close, and separate unrelated concepts.

### Related and separate concepts

Vertical density simply means that related concepts should be kept closely together.

Vertical distance means that concepts which are not closely related should be separated.

That affects both individual statements inside of a function as well as functions as a whole.

**Good example**

```javascript
function signup(email, password, persistUser) {
  validateInput(email, password);

  const user = Object.freeze(createUser(email, password));
  return persistUser(user);
}
```

Here, we have two main concepts in this function: Validation and creating the new user in the database.

These concepts should be separated by a blank line therefore.

On the other hand, creating the user object and then calling `saveToDatabase()` on it belongs closely together, hence no blank line should be added in between.

If we had multiple functions, then functions that call other functions should be kept close together - with blank lines in between but not on different ends of the code file.

If functions are not directly working together (i.e. not directly calling each other) it is okay if there is more space (e.g. other functions) in between.

### Function order

When it comes to ordering functions, it is a good practice to follow the "stepdown rule".

A function A which is called by function B should be (closely) below function B - at least if your programming language allows such an ordering.

**Good example**

```javascript
function login(email, password) {
  validate(email, password);
  return createSession();
}

function validate(email, password) {
  if (!email.includes("@") || password.length < 7) {
    throw new Error("Invalid input");
  }
}
```

### File boundaries

If your code file gets bigger and/ or if you have a lot of different "things" in one file (e.g. multiple function definitions), it is considered a good practice to split that code across multiple files and to then use import and export statements to connect your code. This ensures that your individual code files as a whole stay readable.
