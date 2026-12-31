import React from 'react';

interface JsonLdProps {
  data: Record<string, unknown>;
}

/**
 * Renders structured data (JSON-LD) safely for search engines.
 * Escapes `<` to `\u003c` to prevent script-tag breakout.
 */
export function JsonLd({ data }: JsonLdProps) {
  const safeJson = JSON.stringify(data).replace(/</g, '\\u003c');
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeJson }}
    />
  );
}
