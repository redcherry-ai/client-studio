'use client';

// Last-resort boundary when the root layout itself fails. Must render <html>.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="en-NZ">
      <body style={{ fontFamily: 'system-ui, sans-serif', background: '#f8f5f3', color: '#2b2523', display: 'grid', placeItems: 'center', minHeight: '100vh', margin: 0 }}>
        <div style={{ textAlign: 'center', padding: 24 }}>
          <h1 style={{ fontSize: 22 }}>Red Cherry Client Studio is temporarily unavailable</h1>
          <p>Please try again in a moment.</p>
          {error.digest && <p style={{ fontSize: 12, color: '#8a817c' }}>Reference: {error.digest}</p>}
          <button onClick={reset} style={{ marginTop: 16, background: '#c6012b', color: '#fff', border: 0, borderRadius: 999, padding: '10px 20px', cursor: 'pointer' }}>Try again</button>
        </div>
      </body>
    </html>
  );
}
