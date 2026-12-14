# Parameters and focused functions

Functions are the building blocks of a program. They call other functions and provide reusable behavior.

That's why it's extremely important to write clean functions.

Functions are made up of three main parts:

- A name.
- Parameters, when needed.
- A body.

The naming of functions is covered in the "Naming" section already. This section cheat sheet focuses on the parameters and body therefore.

## Limit parameters

The fewer parameters a function has, the easier it is to read and call (and the easier it is to read and understand statements where a function is called).

See this example:

**Bad example**

```javascript
createUser("Max", "Max", "test@test.com", "testers", 31, ["Sports", "Cooking"]);
```

Calling this function is no fun. We have to remember which parameters are required and in which order they have to be provided.

Reading this code is no fun either - for example, it's not immediately clear why we have two 'Max' values in the list.

### Choosing a parameter count

Generally, fewer is better.

Functions without parameters are of course very easy to read and digest. For example:

**Illustrative example**

```javascript
createSession();
savePendingChanges();
```

But "no parameters" is not always an option - after all it is the capability to take parameters that makes functions dynamic and flexible.

Thankfully, functions with one parameter are also straightforward:

**Illustrative example**

```javascript
isValid(email);
file.write(data);
```

Functions with two parameters can be okay - it really depends on the context and the kind of function.

For example, this code should be straightforward and easy to use and understand:

**Good example**

```javascript
login("test@test.com", "testers");
createProduct("Carpet", 12.99);
```

On the other hand, you can encounter functions where two parameters can already be confusing and it's not obvious / common sense which value should go where:

**Bad example**

```javascript
createSession("abc", "temp");
sortUsers("email", "asc");
```

Of course modern IDEs help you with understanding the expected values and order but having to hover over these functions is an extra step which definitely hurts code readability.

More than two parameters should mostly be avoided - such functions can be hard to call and read:

**Bad example**

```javascript
createRectangle(10, 9, 30, 12);
createUser("test@test.com", 31, "max");
```

### Group related parameters

Group related parameters when a function needs several values that describe one concept.

You can replace multiple parameters with a map or an array!

**Good example**

```javascript
createRectangle(Object.freeze({ x: 10, y: 9, width: 30, height: 12 }));
```

This is much more readable!

## Keep functions small

Besides the number of parameters, the function body should also be kept small.

Because a smaller body means less code to read and understand. But in addition, it also forces you (ideally) to write highly readable code - for example by extracting other functions which use good naming.

**Bad example**

```javascript
function login(email, password) {
  if (!email.includes("@") || password.length < 7) {
    throw new Error("Invalid input!");
  }

  const existingUser = database.find("users", "email", "==", email);
  if (!existingUser) {
    throw new Error("Could not find a user for the provided email.");
  }

  if (existingUser.password !== password) {
    throw new Error("Invalid credentials!");
  }

  createSession();
}
```

If you read this snippet, you will probably understand pretty quickly what it's doing. Because it's a short, simple snippet.

Nonetheless, it'll definitely take you a few moments.

**Good example**

```javascript
function login(email, password) {
  validateUserInput(email, password);
  const existingUser = findUserByEmail(email);
  validatePassword(existingUser, password);
}
```

The improved version is shorter and easier to follow.

And that's the goal! Having short, focused functions which are easy to read, to understand and to maintain!

## Give each function one purpose

In order to be small, functions should just do one thing. Exactly one thing.

This ensures that a function doesn't do too much.

A function has one purpose when all its operations contribute to one outcome.

### Identify a function purpose

The concept of functions doing "just one thing" can be confusing.

**Good example**

```javascript
function login(email, password) {
  validateUserInput(email, password);
  verifyCredentials(email, password);
  createSession();
}
```

This function combines three responsibilities:

The function validates input, verifies credentials, and creates a session:

- Validate the user input.
- Verify the credentials.
- Create a session.

And of course you would be right - it does all these things.

The idea of a function doing "one thing" is linked to another concept: The levels of abstraction the various operations in a function have.

A function is considered to do just one thing if all operations in the function body are on the same level of abstraction and one level below the function name.
