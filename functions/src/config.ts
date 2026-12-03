/**
 * Backend runtime config.
 *
 * Reuses the SAME env -> typed config mapping the repo already defines in
 * `books-frontend/src/core/config/serverEnv.ts`. Plain settings come from
 * `process.env`; every name in the secret registry is answered by the runtime
 * secret store instead (Secret Manager in the cloud, `functions/.env.local`
 * under the emulator) — see `secretStore.ts`.
 */
import { loadServerConfig, type EnvBag, type ServerConfig } from "../../books-frontend/src/core/config/serverEnv";
import { cachedRuntimeEnv } from "./runtimeConfig";
import { isSecretName } from "./secretRegistry";
import { getSecret } from "./secretStore";

/** `process.env`, except that secret names resolve through the secret store. */
function envWithSecrets(): EnvBag {
  return new Proxy(process.env as EnvBag, {
    get(target, key) {
      if (typeof key === "string" && isSecretName(key)) return getSecret(key);
      return typeof key === "string" ? target[key] : undefined;
    },
  });
}

export function serverConfig(): ServerConfig {
  const override = cachedRuntimeEnv();
  return loadServerConfig(envWithSecrets(), override ? { envOverride: override } : {});
}
