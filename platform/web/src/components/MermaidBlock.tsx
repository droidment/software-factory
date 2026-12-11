import { useEffect, useId, useState } from 'react';
import mermaid from 'mermaid';
import { useTheme } from '../lib/theme';

export function MermaidBlock({ code }: { code: string }) {
  const { theme } = useTheme();
  const rawId = useId();
  const safeId = `mmd-${rawId.replace(/[^a-zA-Z0-9]/g, '')}-${theme}`;
  const [svg, setSvg] = useState<string>('');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    mermaid.initialize({
      startOnLoad: false,
      theme: theme === 'moss' ? 'dark' : 'neutral',
      securityLevel: 'strict',
      fontFamily: 'Inter, system-ui, sans-serif',
    });
    let cancelled = false;
    mermaid
      .render(safeId, code)
      .then((res) => {
        if (!cancelled) {
          setSvg(res.svg);
          setErr(null);
        }
      })
      .catch((e: unknown) => {
        if (!cancelled) {
          setErr((e as Error).message || 'Diagram render failed');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [code, safeId, theme]);

  if (err) {
    return (
      <pre className="rounded-lg border border-warning-border bg-warning-soft p-3 text-xs text-warning overflow-x-auto">
        {code}
      </pre>
    );
  }

  return (
    <div
      className="my-3 overflow-x-auto rounded-lg border border-line bg-surface-subtle p-4 flex justify-center"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}
