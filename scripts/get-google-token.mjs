// One-time helper: prints a Google refresh token for GOOGLE_REFRESH_TOKEN.
// Usage: GOOGLE_CLIENT_ID=... GOOGLE_CLIENT_SECRET=... npm run google-token
import http from "node:http";
import { google } from "googleapis";

const { GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret } = process.env;
if (!id || !secret) {
  console.error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET first.");
  process.exit(1);
}
const PORT = 5173;
const client = new google.auth.OAuth2(id, secret, `http://localhost:${PORT}`);
const url = client.generateAuthUrl({
  access_type: "offline",
  prompt: "consent",
  scope: ["https://www.googleapis.com/auth/spreadsheets", "https://www.googleapis.com/auth/drive"],
});

http
  .createServer(async (req, res) => {
    const code = new URL(req.url, `http://localhost:${PORT}`).searchParams.get("code");
    if (!code) return res.end("Waiting for Google…");
    const { tokens } = await client.getToken(code);
    res.end("Done. Go back to the terminal.");
    console.log("\nGOOGLE_REFRESH_TOKEN=" + tokens.refresh_token + "\n");
    process.exit(0);
  })
  .listen(PORT, () => console.log("Open this link and sign in with the Google account that owns the Sheet and Drive folder:\n\n" + url));
