const app = require("./app");
const { port } = require("./config/env");

const server = app.listen(port, "0.0.0.0", () => {
  console.log(`Creator Saathi API running on port ${port}`);
});

process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
});

process.on("SIGINT", () => {
  server.close(() => process.exit(0));
});
