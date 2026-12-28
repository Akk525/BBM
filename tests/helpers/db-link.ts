import net from "node:net";
import type { AddressInfo } from "node:net";

/**
 * A local link to the test database that can fail. `silent` keeps connections open but delivers
 * nothing, like a network partition: no reset arrives, so only our own timeouts can end them.
 */
export async function databaseLink(target: string) {
  const { hostname, port } = new URL(target);
  let mode: "pass" | "silent" | "refuse" = "pass";
  const open = new Set<net.Socket>();
  let opened = 0;
  let peak = 0;
  const server = net.createServer((client) => {
    opened += 1;
    if (mode === "refuse") return void client.destroy();
    open.add(client);
    peak = Math.max(peak, open.size);
    client.on("error", () => {});
    const upstream = mode === "pass" ? net.connect(Number(port), hostname) : null;
    upstream?.on("error", () => client.destroy());
    client.on("close", () => {
      open.delete(client);
      upstream?.destroy();
    });
    // A connection that met a silent link stays dead after the link returns, as a real one would.
    let dead = mode === "silent";
    const forward = (to: net.Socket | null) => (data: Buffer) => {
      if (mode === "silent") dead = true;
      if (!dead) to?.write(data);
    };
    client.on("data", forward(upstream));
    upstream?.on("data", forward(client));
    upstream?.on("close", () => {
      if (!dead) client.destroy();
    });
  });
  server.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const url = new URL(target);
  url.port = String((server.address() as AddressInfo).port);
  const cut = () => {
    for (const socket of open) socket.destroy();
  };
  return {
    url: url.toString(),
    set(next: typeof mode) {
      mode = next;
      if (next === "refuse") cut();
    },
    cut,
    stats: () => ({ open: open.size, opened, peak }),
    resetPeak() {
      peak = open.size;
    },
    async close() {
      cut();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
