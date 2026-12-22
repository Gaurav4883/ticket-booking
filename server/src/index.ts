import express from "express";

const app = express();
const PORT = 4000;

//check that the server is alive or not
app.get("/health", (_req, res) => {
  res.json({ status: "ok" });
});

app.listen(PORT, () => {
  console.log(`API listening on http://localhost:${PORT}`);
});
