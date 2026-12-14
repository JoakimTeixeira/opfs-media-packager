# Capability-based design

## Substitution through capability types

The Liskov Substitution Principle (LSP) says a value that promises a capability should be replaceable by any other value that satisfies the same promise. Functional TypeScript can express the promise as a type that requires a function.

A general bird does not necessarily fly. A function that calls `fly` must therefore receive a value that explicitly has that capability. An eagle can satisfy the flying capability. A penguin can remain a general bird without pretending it can fly.

**Good example**

```typescript
export type Bird = Readonly<{ name: string }>;
export type FlyingBird = Bird & Readonly<{ fly: () => void }>;

export const makeEagle = (): FlyingBird => ({
  name: "Eagle",
  fly: () => console.log("Flying..."),
});

export const makePenguin = (): Bird => ({ name: "Penguin" });

export const makeBirdFly = (bird: FlyingBird): void => bird.fly();
```

The `makeBirdFly` function cannot receive a penguin value because `Bird` does not promise a `fly` function. This models the domain accurately and keeps the required capability visible. LSP mainly helps make domain models truthful. Its contribution to readability comes from preventing callers from relying on behavior that a value cannot provide.

## Interface Segregation Principle through small function contracts

The Interface Segregation Principle (ISP) says that several small, caller-specific contracts are better than one general-purpose contract. In functional TypeScript, function parameters can describe these contracts. A storage operation needs a `storeData` function. A remote connection operation needs a `connect` function.

A broad database contract that requires both operations forces an in-memory store to provide a meaningless connection function. Split the requirements so each caller receives only the capability it uses.

**Good example**

```typescript
export type DataStore = Readonly<{
  storeData: (contents: string) => Promise<void>;
}>;

export type RemoteConnector = Readonly<{
  connect: (uri: string) => Promise<void>;
}>;

export const saveSettings = (
  store: DataStore,
  settings: string,
): Promise<void> => store.storeData(settings);

export const connectRemoteStore = (
  connector: RemoteConnector,
  uri: string,
): Promise<void> => connector.connect(uri);
```

A remote database adapter supplies both capabilities. An in-memory store supplies only `DataStore`. The callers remain independent because each one receives the smallest contract that supports its task.

## Dependency Inversion Principle through injected operations

The Dependency Inversion Principle (DIP) says high-level rules should depend on abstractions rather than concrete implementations. In functional code, pass the operations a rule needs into a function. Keep connection setup in the composition function at the application boundary.

A settings function should save settings through a storage operation. It should not inspect the concrete database to decide whether it needs to connect. The application setup connects a remote store when required, then supplies the storage capability to the settings function.

**Good example**

```typescript
export type SettingsService = Readonly<{
  saveSettings: (settings: string) => Promise<void>;
}>;

export const createSettingsService = (store: DataStore): SettingsService =>
  Object.freeze({
    saveSettings: (settings: string): Promise<void> =>
      store.storeData(settings),
  });

export const configureRemoteSettings = async (
  connector: RemoteConnector,
  store: DataStore,
  uri: string,
) => {
  await connector.connect(uri);
  return createSettingsService(store);
};
```

The settings service receives the `DataStore` contract, which can be backed by different storage implementations. The composition function owns the remote connection side effect. Callers that create the service must provide a connected remote store when the selected storage requires one. This keeps the settings rule independent from database details.


## Use common sense

Apply each design principle with judgment. Treating every tiny step as a separate responsibility can produce a project with many nearly empty functions or modules. That is not the goal of clean code.

Functions should be focused, but focused does not mean almost empty. Related data and operations can remain together in a cohesive module. Avoid splitting every line into a new function. Consider the concepts and rules above, apply them where they make responsibilities clearer, and keep related code together when that makes the work easier to understand.

## Further reading

- [TypeScript for Functional Programmers](https://www.typescriptlang.org/docs/handbook/typescript-in-5-minutes-func.html) introduces TypeScript function values and object literals.
- [TypeScript object types](https://www.typescriptlang.org/docs/handbook/2/objects.html) explains readonly properties, including their compile-time and shallow behavior.
- [TypeScript functions](https://www.typescriptlang.org/docs/handbook/2/functions.html) documents function types and signatures.
- [JavaScript `Object.freeze`](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/freeze) documents runtime freezing and its shallow behavior.
