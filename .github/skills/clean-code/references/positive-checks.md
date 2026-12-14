# Positive checks

No matter which kind of application you're building - you will most likely also use control structures in your code: if statements, for loops, maybe also while loops or switch-case statements.

Control structures are extremely important to coordinate code flow and of course you should use them.

But control structures can also lead to bad or suboptimal code and hence play an important role when it comes to writing clean code.

There are three main areas of improvement, you should be aware of:

1. Prefer positive checks.
2. Avoid deep nesting.
3. Embrace errors.

"Avoid deep nesting" is closely related to the clean-code practices for focused functions. This guide also covers control-structure-specific techniques.

## Prefer positive checks

This is a simple one. It can make sense to use positive wording in your if checks instead of negative wording.

Though - in my opinion at least - sometimes a short negative phrase is better than a constructed positive one.

**Comparison example**

```javascript
if (isEmpty(blogContent)) {
  // throw error
}
if (!hasContent(blogContent)) {
  // throw error
}
```

The first snippet is quite readable and requires zero thinking.

The second snippet uses the ! operator to check for the opposite - slightly more thinking and interpretation is required from the reader.

Hence option #1 is preferrable.

However, sometimes, I do prefer the negative version:

**Comparison example**

```javascript
if (!isOpen(transaction)) {
  // throw error
}
if (isClosed(transaction)) {
  // throw error
}
```

On first sight, it looks like option #2 is better.

A transaction can also have an Unknown state. In that case, checking that it is not Open handles every other state in one condition.

**Comparison example**

```javascript
if (!isOpen(transaction)) {
  // throw error
}
if (isClosed(transaction) || isUnknown(transaction)) {
  // throw error
}
```

This quickly adds up! The more possible options we have, the more checks we need to combine.

Or we simply check for the opposite - in this example, simply for the transaction NOT being open.
