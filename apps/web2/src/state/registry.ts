/** A slot the component that's shown fills, so commands elsewhere can reach it; empty while none is shown. */
export function createRegistry<T>() {
  let current: T | undefined;
  return {
    register(value: T | undefined) {
      current = value;
    },
    get: () => current,
  };
}
