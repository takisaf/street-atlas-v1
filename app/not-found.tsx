export default function NotFound() {
  return (
    <main style={{ padding: "64px max(3vw,16px)" }}>
      <h1 style={{ fontSize: 40, margin: 0 }}>This street is not on the atlas yet</h1>
      <p><a className="open" href="/">← Back to the atlas</a></p>
    </main>
  );
}
