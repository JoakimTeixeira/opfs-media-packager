# Dependency boundaries for TypeScript

Read this guide when a browser API, network client, storage system, or library call prevents a focused test from observing behavior. A dependency boundary is a small function, parameter, or adapter that lets a test control or observe that call while production code keeps using the real dependency. Choose the smallest boundary that preserves the production path.

The examples are TypeScript illustrations. The tables help choose a boundary and explain risks when a technique from another language does not transfer directly to TypeScript.

## Choose a small boundary

| Situation | Possible boundary | Check before using it |
| --- | --- | --- |
| A rule calls one global function | Pass the function as a parameter | Keep existing callers working and preserve default behavior |
| Several operations use one platform API | Wrap that API in a narrow adapter | Keep the adapter at the platform boundary |
| A method constructs its own collaborators | Move construction to the caller or a small factory | Avoid moving unrelated setup responsibilities |
| A side effect is difficult to observe | Wrap the side effect behind a method or function | Assert the externally meaningful result, not private call order |
| The module structure itself blocks loading a unit | Extract a pure rule or use a narrow module boundary | Preserve import behavior and check all callers |

These are options, not a prescribed order. Prefer the existing public boundary when it already exposes the result. Add a new boundary only when the current one cannot reliably observe the behavior.

## Handle code dominated by platform or library calls

Code that calls an external library or browser API can be easier to test when its application rules are separated from those calls:

| Situation | Approach | Example decision |
| --- | --- | --- |
| A small API is used in many places, and its concrete types block tests | Put a thin adapter around the calls the application needs | Wrap a storage library behind `KeyValueStore` and keep translation in one adapter |
| A large API is mixed with application rules in one method | Extract responsibilities from the application code first | Separate message validation from the code that sends the message |
| Both separation and clearer application responsibilities are needed | Use an adapter for external calls, then extract the rules that use the adapter | Test the rule independently and integration-test the adapter wiring |

A thin adapter is valuable when it reduces repeated coupling to an API. Responsibility-based extraction is more direct when the application logic is already distinguishable from API calls. Keep the adapter small enough to preserve the library's error, timing, and data-conversion behavior. Test the adapter against the real API boundary where practical.

Diagnose the obstacle before selecting a technique:

- **Object construction is hard:** move only the difficult construction to a factory or composition boundary, then pass the dependency to the rule that uses it.
- **A parameter is hard to substitute:** define the smallest capability the code needs and adapt the real parameter to it.
- **A global or singleton is hidden in the code:** encapsulate access behind an adapter. Use a scoped fake when tests need to observe or vary it.
- **A method cannot run in isolation:** test through the nearest public caller first, then extract only the side effect or rule that needs separate coverage.
- **A side effect cannot be observed:** introduce a narrow output function or adapter and assert the resulting message, write, or scheduled action.

Treat these situations as prompts to inspect the actual call path. A small boundary may be a function parameter, a wrapper, an extracted function, or a test through a public caller.

## Select a TypeScript technique

The first column keeps technique names from Michael Feathers's book so readers can look them up. The second column describes a TypeScript approach, and the third calls out a risk to check. Use this table when passing a function or adding an adapter does not fit the code. Some book examples rely on older languages or build tools, so follow the TypeScript description rather than copying their exact steps.

| Technique | TypeScript direction | Risk or limit |
| --- | --- | --- |
| Adapt Parameter | Adapt an external object to a narrow local interface at the boundary | A test interface that does not match production behavior can hide errors |
| Break Out Method Object | Extract a focused operation object when a method's local state belongs together | Avoid turning temporary state into broadly shared mutable state |
| Definition Completion | Use the API's actual TypeScript types, or add a `.d.ts` declaration that describes the real external API when its types are missing | A type declaration does not add behavior at runtime |
| Encapsulate Global References | Put global access behind a module adapter and pass the capability inward | Verify the adapter uses the same global instance and lifecycle in production |
| Expose Static Method | Extract a pure module function or export a deliberate public API | A test-only export can make internals part of the supported API |
| Extract and Override Call | Wrap the call behind a method or injected function | Override-based tests can diverge from real dispatch. Passing a function is usually clearer |
| Extract and Override Factory Method | Isolate object creation in a factory or composition function | Keep construction changes from changing initialization order |
| Extract and Override Getter | Isolate access behind an adapter method or getter | Getter overrides can change behavior through inheritance and initialization |
| Extract Implementer | Move concrete work to a focused class that satisfies a stable interface | Preserve the old caller contract while implementation moves |
| Extract Interface | Define a small TypeScript interface for the capability the code actually uses | Avoid broad interfaces that mirror every method of a platform object |
| Introduce Instance Delegator | Add a small instance method that delegates to the existing collaborator | The extra layer should clarify ownership or provide a real boundary |
| Introduce Static Setter | Prefer constructor injection or a scoped factory over a mutable static dependency | Shared static state can leak between tests and parallel runs |
| Link Substitution | Use the test runner's module mock or build alias when production uses the same module connection | Test and production imports can resolve to different modules |
| Parameterize Constructor | Inject the collaborator through a constructor or factory | Update all construction sites and preserve defaults and lifecycle |
| Parameterize Method | Pass a function or collaborator to a focused internal operation | Avoid widening stable public method signatures for one unit test |
| Primitivize Parameter | Pass only the simple values a rule needs when they form a clear contract | Replacing a meaningful type with unrelated values weakens validation |
| Pull Up Feature | Move shared behavior to a base class only when callers share the same contract | Do not create inheritance solely to remove similar-looking code |
| Push Down Dependency | Keep a dependency with the subclass or module that actually uses it | Verify inherited behavior and construction paths remain unchanged |
| Replace Function with Function Pointer | Pass a function value or callback as the dependency | Preserve callback order, `this` binding, error behavior, and async semantics |
| Replace Global Reference with Getter | Centralize global access in a getter or adapter | A mutable getter can introduce shared test state. Prefer an immutable adapter |
| Subclass and Override Method | Use a test subclass only when an existing override point is part of the design | Check dispatch, inherited members, and initialization behavior |
| Supersede Instance Variable | Replace an internal field with an injected collaborator or delegated accessor | Keep state ownership and initialization timing consistent |
| Template Redefinition | Use a TypeScript generic only for type-level variation; use injected functions for runtime variation | Generics do not replace runtime behavior or a test boundary |
| Text Redefinition | Use source transformation only when the project's build explicitly relies on it | Text rewriting can bypass types and make test code differ from shipped code |

Prefer an explicit function, constructor parameter, or adapter when it makes the production dependency visible. Use module mocks, mutable static values, or overrides only when the existing design supports them and tests can still verify how production connects the real dependency.

## Example: pass in a function for one browser call

When a rule depends on a single global operation, pass that operation to the extracted rule. The production composition supplies the real operation.

```ts
type Schedule = (callback: () => void, delayMs: number) => void;

export function scheduleRetry(run: () => void, schedule: Schedule): void {
  schedule(run, 250);
}

export function scheduleBrowserRetry(run: () => void): void {
  scheduleRetry(run, (callback, delayMs) => {
    globalThis.setTimeout(callback, delayMs);
  });
}
```

The unit test can supply a function that records the delay. The production adapter continues using the global timer. If callers already depend on a public function signature, preserve it as a wrapper and route it to the extracted rule.

## Wrap a platform API behind an adapter

When several operations use one platform API, define the small capability the service needs. The service depends on that capability, while the adapter translates it to the platform API.

```ts
interface KeyValueStore {
  read(key: string): Promise<string | undefined>;
}

async function loadDisplayName(store: KeyValueStore): Promise<string> {
  return (await store.read("displayName")) ?? "Guest";
}
```

A unit test supplies an in-memory substitute for `KeyValueStore`, called a fake. An integration test can verify that the browser-storage adapter converts the browser response to `string | undefined`. Keep error handling and missing-value behavior covered where each result can be observed.

## Keep construction at the boundary

If a service creates a browser API client, network client, or storage adapter internally, move only that setup to a caller or factory. Pass the resulting object into the extracted service so its dependency is visible. Avoid adding a general dependency container for one test.

```ts
interface Clock {
  now(): number;
}

function isExpired(expirationTime: number, clock: Clock): boolean {
  return clock.now() >= expirationTime;
}
```

The unit test supplies a clock with a fixed time. The application supplies its real clock at the composition boundary. Tests should verify the expiration decision and its important boundary values, such as a time just before and exactly at expiration.

## Keep the break safe

- Record the current result before changing how the dependency is reached.
- Change one dependency path at a time, then run focused checks and inspect callers.
- Preserve public signatures with a wrapper when the new parameter is only for extracted internal code.
- Keep browser, network, and persistence adapters at their existing architectural boundaries.
- Check subclasses, inherited members, and shadowed names after moving methods.
- Do not expose private members or add production-only branching solely to make tests pass.
- If a safe boundary remains unavailable, use a conservative move and report that the behavior evidence is limited.

Passing a dependency into a service makes the connection explicit. It does not prove that the refactor preserves behavior. Characterization tests and comparison with the original code provide that evidence.
