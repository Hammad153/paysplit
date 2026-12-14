'use client';

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body style={{ fontFamily: 'system-ui', display: 'grid', placeItems: 'center', minHeight: '100vh', margin: 0 }}>
        <div style={{ textAlign: 'center' }}>
          <h1>Something went wrong</h1>
          <p>PaySplit hit an unexpected problem. Your money and records are safe.</p>
          <button onClick={reset} style={{ padding: '12px 20px', borderRadius: 12, border: 0, background: '#2ea3f2', color: '#fff', fontWeight: 600 }}>
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
