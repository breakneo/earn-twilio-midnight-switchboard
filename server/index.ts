import { createSwitchboardServer } from "./app.js";
import { resolveActiveLlmMode } from "./config.js";

const instance = createSwitchboardServer();
const { port } = instance.config;

instance.server.listen(port, () => {
  const llmMode = resolveActiveLlmMode(instance.config);
  console.log(
    `[Midnight Switchboard] Station 9 console online at http://localhost:${port} (engine: ${llmMode})`
  );
});

const shutdown = async () => {
  await instance.close();
  process.exit(0);
};

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
