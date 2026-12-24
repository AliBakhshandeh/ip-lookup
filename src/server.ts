import { createApp } from "./app.ts";
import { loadData } from "./lookup.ts";

const port = Number(process.env.PORT ?? 4000);
const server = createApp(await loadData());
server.listen(port, () => console.log(`ip-lookup on http://localhost:${port}`));

// Containers are stopped with SIGTERM: finish the open requests, then exit.
for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => server.close());
