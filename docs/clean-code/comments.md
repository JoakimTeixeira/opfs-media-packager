# Comments

You could think that comments help with code readability. In reality, the opposite is often the case though.

Proper code formatting (i.e. keeping lines short, adding blank lines etc.) on the other hand helps a lot with reading and understanding code.

## Bad comments

There are plenty of bad comments which you can add to your code. In the best case, "bad" means "redundant" in the worst case, it means "confusing" or even "misleading".

### Dividers and markers

**Bad example**

```javascript
// !!!!!!!
// DATA AND FUNCTIONS
// !!!!!!!
const createUser = (email, password) => ({ email, password });

const createProduct = (name) => ({ name });
// !!!!!!!
// MAIN
// !!!!!!!

const user = createUser(email, password);
```

Dividers and markers are redundant. If you code is written in a clean way (i.e. you use proper names etc.), it's obvious what your different code parts are about.

You don't need extra markers for that. They only stop your reading flow and make analyzing the code file harder.

### Redundant information

**Bad example**

```javascript
function createUser() {
  // creating a new user
  return { id: "user-1" };
}
```

Comments like in this example add nothing. Instead, you stop and spend time reading them - just to learn what you already knew because the code used proper names.

This command could be useful if you had poor naming:

**Bad example**

```javascript
function build() {
  // creating a new user
  return { id: "user-1" };
}
```

But of course you should avoid such poor names in the first place.

### Commented-out code

**Bad example**

```javascript
function createUser() {
  return { id: "user-1" };
}
// function createProduct() {
//   return { name: "Example product" };
// }
```

We all do that from time to time.

But you should try to avoid commenting out code. Instead: Just delete it.

When using source control (e.g. Git), you can always bring back old code if you need it - commented-out code just clutters your code file and makes going through it harder.

### Misleading comments

**Bad example**

```javascript
function login() {
  // create a new user
  return { id: "user-1" };
}
```

Probably the worst kind of comments are comments which actually mislead the reader.

Is the above function logging a user in (as the name implies) or creating a brand-new user (as the comment implies).

We don't know - and now we have to analyze the complete function (and any other functions it might call) to find out.

Definitely avoid these kinds of comments.

## Useful comments

Whilst comments don't improve your code, there are couple of comments which could make sense.

### Legal information

In some projects and/ or companies, you could be required to add legal information to your code files.

For example:

**Good example**

```javascript
// (c) Example Organization
```

Obviously, there's little you can do about that. But since the comment is right at the top of the code file, it's also not a big issue.

So of course, there's nothing wrong with such kinds of comments.

### Explanations

In rare cases, adding extra explanations next to your code does help - even if you named everything properly.

A good example would be regular expressions:

**Good example**

```javascript
// Minimum 8 characters, with a letter, a number, and a special character
const passwordRegex =
  /^(?=.*[A-Za-z])(?=.*\d)(?=.*[@$!%*#?&])[A-Za-z\d@$!%*#?&]{8,}$/;
```

Even though the name passwordRegex tells us that this regular expression will be used to validate passwords, it's not clear immediately, which specific rule will apply.

Regular expressions are not that easy to read, hence adding that extra comment doesn't hurt.

### Warnings

Also in rare cases, warnings next to some code could make sense - for example if a unit test may take a long time to complete or if a certain functionality won't work in certain environments.

**Illustrative example**

```javascript
function fetchTestData() {
  return fetch("http://localhost:3000/test-data");
} // requires local dev server
```

### TODO notes

Even though, you shouldn't over-do it, adding "Todo" notes can also be okay.

**Illustrative example**

```javascript
function login(email, password) {
  // todo: add password validation
}
```

Of course it's better to implement a feature completely or not at all - or in incremental steps which don't require "Todo" comments - but leaving a "Todo" comment here and there won't hurt, especially since modern IDEs help you find these comments.

Obviously, it will not help readability (and your code in general), if you just have a bunch of "Todo" comments everywhere!
