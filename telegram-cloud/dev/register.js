import { registerHooks } from "node:module";
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "sdk" || specifier === "sdk/db")
      return {
        url: new URL("./sdk.js", import.meta.url).href,
        shortCircuit: true,
      };
    return next(specifier, context);
  },
});
