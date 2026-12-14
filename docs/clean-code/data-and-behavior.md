# Data and behavior

## Data, operations, and named types

This guide applies design guidance in a functional style. Named types describe data. Functions operate on values and expose the actions callers can perform. Some languages use functions and records directly, while other languages require a particular object-construction style. TypeScript supports named data shapes and ordinary functions, so the examples below use those building blocks.

Data types group related information. A function can receive a data value and return a result or perform an explicit action. Keep data and operations distinct when callers need to inspect or transform the data. Use a function boundary when a rule or side effect needs a clear owner.

**Good example**

```typescript
export type UserData = Readonly<{
  name: string;
  age: number;
}>;

export const createUserData = (name: string, age: number): UserData => ({
  name,
  age,
});

export const formatUserGreeting = (user: UserData): string =>
  `Hi! I'm ${user.name} and I'm ${user.age} years old.`;
```

A data container holds values and exposes its fields. This is appropriate when a caller needs to validate or transform those values. For example, a credentials value can be passed to `validateInput`, which checks its email and password fields. Keep related fields together under a named type. Avoid scattering fields across unrelated parameters.

Keeping data access explicit helps maintainers understand which values a function reads. A caller that needs a greeting calls `formatUserGreeting(user)` and receives text. A caller that needs to display that greeting chooses the output mechanism separately. This separation keeps the formatting rule independent of a console, page, or database.

## Shared behavior with strategy functions

A repeated choice can be represented by one strategy function per supported variant. Every strategy can expose the same named operations while calling a different external operation. Selecting the strategy once prevents each operation from repeating the same conditional branches.

The delivery example supports express, insured, and standard shipping. A purchase records its delivery type and product. Each strategy groups the functions for delivering and tracking that type. The strategy registry gives each supported type one owner.

**Good example**

```typescript
export type DeliveryType = "express" | "insured" | "standard";

export type Purchase = Readonly<{
  deliveryType: DeliveryType;
  product: string;
}>;

export type DeliveryStrategy = Readonly<{
  deliverProduct: (product: string) => void;
  trackProduct: (product: string) => void;
}>;

export type Logistics = Readonly<{
  issueExpressDelivery: (product: string) => void;
  trackExpressDelivery: (product: string) => void;
  issueInsuredDelivery: (product: string) => void;
  trackInsuredDelivery: (product: string) => void;
  issueStandardDelivery: (product: string) => void;
  trackStandardDelivery: (product: string) => void;
}>;

export const createDeliveryStrategies = (
  logistics: Logistics,
): Readonly<Record<DeliveryType, DeliveryStrategy>> => ({
  express: {
    deliverProduct: logistics.issueExpressDelivery,
    trackProduct: logistics.trackExpressDelivery,
  },
  insured: {
    deliverProduct: logistics.issueInsuredDelivery,
    trackProduct: logistics.trackInsuredDelivery,
  },
  standard: {
    deliverProduct: logistics.issueStandardDelivery,
    trackProduct: logistics.trackStandardDelivery,
  },
});

export const deliverPurchase = (
  purchase: Purchase,
  strategies: Readonly<Record<DeliveryType, DeliveryStrategy>>,
): void => strategies[purchase.deliveryType].deliverProduct(purchase.product);

export const trackPurchase = (
  purchase: Purchase,
  strategies: Readonly<Record<DeliveryType, DeliveryStrategy>>,
): void => strategies[purchase.deliveryType].trackProduct(purchase.product);
```

The same `deliverPurchase` and `trackPurchase` functions work for every delivery type. The selected delivery type determines which strategy function runs. A new delivery type requires a corresponding strategy entry, so the choice is made in one visible registry rather than repeated in every operation.
