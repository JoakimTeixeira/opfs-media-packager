# Responsibility and cohesion

## Focused functions and cohesion

Functions should be small and should perform one related purpose. “One purpose” means the operations in a function belong together, rather than each function containing exactly one statement. A user-related function can handle login or logout. A payment-related function can handle a refund. Keep unrelated payment behavior out of a user function, even if the implementation is only a few lines.

A function has high cohesion when its input values support the work it performs. If every operation in a module uses the same named values and rules, those operations belong together. If a function or module has unrelated inputs and responsibilities, separate the unrelated work into focused functions or modules. In practice, cohesion is a goal rather than a score that must reach a theoretical maximum. Splitting a capability into many nearly empty functions or modules makes the code harder to follow.

## Limit access to nested data

The Law of Demeter is also called the principle of least knowledge. It advises code to work with values it directly receives or owns, instead of reaching through long chains of other values. A chain such as `customer.lastPurchase.date` couples the caller to the internal shape of both `customer` and `lastPurchase`. If the purchase date field changes, every caller using that chain needs an update.

In a functional design, pass the value required by an operation or provide a focused function that performs the needed behavior. For example, a function can receive a `Purchase` value and deliver it, rather than having a caller fetch nested fields and ask another operation what to do with them. A named function such as `getLastPurchaseDate(customer)` can hide the shape when a caller truly needs a date.

This guidance concerns chains through domain behavior. Reading fields from a data container is reasonable when the container exists to expose those fields. Keep data containers simple, and avoid using deep property chains as a substitute for meaningful domain operations. Calling a focused operation and then another operation is clear when each name expresses the action. Avoid long property-access chains because they create strong dependencies on internal data shapes.

## Single Responsibility Principle

The Single Responsibility Principle (SRP) says that a unit of code should have one reason to change. In a functional TypeScript project, apply this principle to functions and modules. A report formatter changes when report formatting rules change. A PDF writer adapter changes when PDF output changes.

**Good example**

```typescript
export type Report = Readonly<{ title: string; body: string }>;
export type PdfWriter = (contents: string) => Promise<void>;

export const formatReport = (report: Report): string =>
  `${report.title}\n\n${report.body}`;

export const writeReportAsPdf = (
  report: Report,
  writePdf: PdfWriter,
): Promise<void> => writePdf(formatReport(report));
```

A report function that both creates report content and prints a PDF changes for at least two reasons. Report requirements and PDF presentation may also be owned by different people. Keep report data, report formatting, and PDF writing in focused responsibilities. This makes the code smaller and easier to read without forcing every expression into a separate function.

## Open-Closed Principle through extension points

The Open-Closed Principle (OCP) says a design should allow supported behavior to be extended without repeatedly editing stable decision logic. In functional code, a registry of strategy functions can provide that extension point. Keep the format union, validation, and registry explicit.

A printer that adds a separate conditional or function branch for every format grows each time a format is added. A typed registry associates each supported format with a printer function. Adding a format requires adding its name to the union and supplying its implementation in the registry. Common validation can be shared through a focused helper function.

**Good example**

```typescript
export type DocumentFormat = "web" | "pdf" | "page";
export type Printer = (contents: string) => Promise<void>;
export type PrinterRegistry = Readonly<Record<DocumentFormat, Printer>>;

export const printDocument = (
  format: DocumentFormat,
  contents: string,
  printers: PrinterRegistry,
): Promise<void> => printers[format](contents);
```

This design keeps the common call stable while allowing new, named strategies. Extension remains explicit because the type and registry must both include the new format. OCP is useful when the supported variants are expected to grow. For a stable, tiny choice, a direct conditional may be easier to understand.
