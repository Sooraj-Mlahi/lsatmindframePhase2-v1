import DOMPurify from "dompurify";
import { useMemo, type ElementType } from "react";

interface SafeHTMLProps {
  html: string;
  className?: string;
  as?: ElementType;
}

export function SafeHTML({ html, className, as: Component = "div" }: SafeHTMLProps) {
  const sanitizedHTML = useMemo(() => ({
    __html: DOMPurify.sanitize(html)
  }), [html]);

  return (
    <Component 
      className={className}
      dangerouslySetInnerHTML={sanitizedHTML}
    />
  );
}
